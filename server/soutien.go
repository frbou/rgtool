package main

import (
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Clé Soutien : RG est libre et gratuit ; une personne qui soutient le projet
// reçoit une clé signée (ECDSA P-256 / SHA-256, vérifiable aussi par OpenSSL en PHP) qui retire le rappel mensuel et la mention
// « Réalisé avec RGtool » des impressions. La clé est vérifiée sans connexion.
// Format : RGS1.<charge utile base64url>.<signature base64url>, la charge utile
// étant {"nom": "...", "fin": "AAAA-MM-JJ"} (fin vide = sans limite).
// La clé privée n'est jamais dans le dépôt : voir outils/cle-soutien.
var clePubliqueSoutien = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE/KtG6qw81Cj0NxikzCL0rW0T/f2yVS41oQwllaIpYOHgMj5e6TMBrHburgodqf2nz+rdWqVSZR40gwFAHziLpQ==" // PKIX DER en base64

var errCleSoutien = errors.New("clé Soutien non valide")

type chargeSoutien struct {
	Nom string `json:"nom"`
	Fin string `json:"fin"`
}

func verifierCleSoutien(cle string) (chargeSoutien, error) {
	var c chargeSoutien
	parties := strings.Split(strings.TrimSpace(cle), ".")
	if len(parties) != 3 || parties[0] != "RGS1" {
		return c, errCleSoutien
	}
	charge, err1 := base64.RawURLEncoding.DecodeString(parties[1])
	sig, err2 := base64.RawURLEncoding.DecodeString(parties[2])
	der, err3 := base64.StdEncoding.DecodeString(clePubliqueSoutien)
	if err1 != nil || err2 != nil || err3 != nil {
		return c, errCleSoutien
	}
	pk, err := x509.ParsePKIXPublicKey(der)
	pub, ok := pk.(*ecdsa.PublicKey)
	if err != nil || !ok {
		return c, errCleSoutien
	}
	empreinte := sha256.Sum256(charge)
	if !ecdsa.VerifyASN1(pub, empreinte[:], sig) {
		return c, errCleSoutien
	}
	if err := json.Unmarshal(charge, &c); err != nil {
		return c, errCleSoutien
	}
	return c, nil
}

// etatSoutien : ce que l'interface affiche (et la clé, que RG d'un·e invité·e envoie à son serveur).
func etatSoutien(d Doc, maintenant time.Time) map[string]any {
	cle, _ := d["cle"].(string) // absente = pas de clé
	rappel, _ := d["dernierRappel"].(string)
	e := map[string]any{"actif": false, "dernierRappel": rappel}
	if cle == "" {
		return e
	}
	c, err := verifierCleSoutien(cle)
	if err != nil {
		return e
	}
	expiree := c.Fin != "" && c.Fin < maintenant.Format("2006-01-02")
	e["nom"], e["fin"], e["expiree"], e["actif"] = c.Nom, c.Fin, expiree, !expiree
	e["cle"] = strings.TrimSpace(cle) // pour l'envoyer au serveur de la personne qui invite (synchro.js)
	return e
}

func defaultSoutien() Doc { return Doc{} }

func avecFabrique(e map[string]any) map[string]any {
	e["peutFabriquer"] = peutFabriquerSoutien()
	return e
}

// Clé privée du mainteneur (jamais dans le dépôt ni sur la clé USB) : si elle est sur cet ordinateur,
// RG peut fabriquer des licences perpétuelles pour les testeur·euses invité·es.
var fichierClePrivee = func() string {
	maison, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(maison, ".rgtool", "cle-soutien-privee.pem")
}

func peutFabriquerSoutien() bool {
	f := fichierClePrivee()
	if f == "" {
		return false
	}
	_, err := os.Stat(f)
	return err == nil
}

// fabriquerCleSoutien signe {nom, fin} (fin vide = sans limite) avec la clé privée PEM PKCS#8.
func fabriquerCleSoutien(nom, fin string) (string, error) {
	b, err := os.ReadFile(fichierClePrivee())
	if err != nil {
		return "", errors.New("clé privée absente de cet ordinateur")
	}
	bloc, _ := pem.Decode(b)
	if bloc == nil {
		return "", errors.New("clé privée non valide")
	}
	k, err := x509.ParsePKCS8PrivateKey(bloc.Bytes)
	priv, ok := k.(*ecdsa.PrivateKey)
	if err != nil || !ok {
		return "", errors.New("clé privée non valide")
	}
	charge, err := json.Marshal(chargeSoutien{Nom: nom, Fin: fin})
	if err != nil {
		return "", err
	}
	empreinte := sha256.Sum256(charge)
	sig, err := ecdsa.SignASN1(rand.Reader, priv, empreinte[:])
	if err != nil {
		return "", err
	}
	cle := "RGS1." + base64.RawURLEncoding.EncodeToString(charge) + "." + base64.RawURLEncoding.EncodeToString(sig)
	if _, err := verifierCleSoutien(cle); err != nil {
		return "", errors.New("la clé privée ne correspond pas à la clé publique de RG")
	}
	return cle, nil
}

func (a *API) routesSoutien(mux *http.ServeMux) {
	modifier := func(w http.ResponseWriter, f func(d Doc) error) {
		d, err := a.store.Read(defaultSoutien, "soutien.json")
		if err == nil {
			err = f(d)
		}
		if err == nil {
			d, err = a.store.Write(d, "soutien.json")
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, avecFabrique(etatSoutien(d, time.Now())))
	}
	mux.HandleFunc("GET /api/soutien", func(w http.ResponseWriter, r *http.Request) {
		d, err := a.store.Read(defaultSoutien, "soutien.json")
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, avecFabrique(etatSoutien(d, time.Now())))
	})
	mux.HandleFunc("PUT /api/soutien", func(w http.ResponseWriter, r *http.Request) {
		corps, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		cle, _ := corps["cle"].(string) // absente = clé vide, refusée ci-dessous
		if _, err := verifierCleSoutien(cle); err != nil {
			writeErr(w, errors.Join(errBadRequest, err))
			return
		}
		modifier(w, func(d Doc) error { d["cle"] = strings.TrimSpace(cle); return nil })
	})
	mux.HandleFunc("DELETE /api/soutien", func(w http.ResponseWriter, r *http.Request) {
		modifier(w, func(d Doc) error { delete(d, "cle"); return nil })
	})
	// Licence perpétuelle d'un·e testeur·euse invité·e (seulement là où se trouve la clé privée)
	mux.HandleFunc("POST /api/soutien/fabriquer", func(w http.ResponseWriter, r *http.Request) {
		corps, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		nom, _ := corps["nom"].(string) // absent = vide, refusé ci-dessous
		nom = strings.TrimSpace(nom)
		if nom == "" || len(nom) > 120 {
			writeErr(w, errors.Join(errBadRequest, errors.New("nom manquant")))
			return
		}
		cle, err := fabriquerCleSoutien(nom, "")
		if err != nil {
			writeErr(w, errors.Join(errBadRequest, err))
			return
		}
		writeJSON(w, 200, map[string]any{"cle": cle})
	})
	mux.HandleFunc("POST /api/soutien/rappel", func(w http.ResponseWriter, r *http.Request) {
		modifier(w, func(d Doc) error { d["dernierRappel"] = time.Now().Format("2006-01-02"); return nil })
	})
}
