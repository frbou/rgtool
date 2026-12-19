package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

// Routes du partage Nextcloud : réglages et connexion (Paramètres), dossier,
// documents et accès des régisseurs pour chaque projet (projets/<id>/partage.json).

func defaultPartage() Doc { return Doc{"dossier": "", "acces": []any{}} }

// ncErr : non connecté → 401, erreur du serveur Nextcloud → 502.
func ncErr(w http.ResponseWriter, err error) {
	var en *ErreurNextcloud
	switch {
	case errors.Is(err, ErrNCNonConnecte):
		writeJSON(w, http.StatusUnauthorized, map[string]string{"erreur": err.Error()})
	case errors.Is(err, ErrNCIntrouvable):
		writeJSON(w, http.StatusNotFound, map[string]string{"erreur": "Nextcloud : dossier ou fichier introuvable (supprimé ou renommé sur le serveur ?)"})
	case errors.As(err, &en), strings.Contains(err.Error(), "injoignable"):
		writeJSON(w, http.StatusBadGateway, map[string]string{"erreur": err.Error()})
	default:
		writeErr(w, err)
	}
}

func (a *API) routesPartage(mux *http.ServeMux) {
	nc := a.store.nextcloud() // même client (et même verrou d'écriture) que le miroir
	ctxReq := func(r *http.Request) (context.Context, context.CancelFunc) {
		return context.WithTimeout(r.Context(), 10*time.Minute)
	}

	etat := func(w http.ResponseWriter) {
		reg := nc.reglages()
		writeJSON(w, 200, map[string]any{
			"url": reg.URL, "racine": a.store.racinePartage(), "envoiManuel": reg.EnvoiManuel,
			"connecte": reg.connecte(), "nom": reg.Nom, "email": reg.Email, "login": reg.Login,
			"connexion": nc.EtatConnexion(),
		})
	}
	mux.HandleFunc("GET /api/nextcloud", func(w http.ResponseWriter, r *http.Request) { etat(w) })
	mux.HandleFunc("PUT /api/nextcloud/reglages", func(w http.ResponseWriter, r *http.Request) {
		d, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		nc.ecriture.Lock()
		reg := nc.reglages()
		if v, ok := d["racine"].(string); ok {
			reg.Racine = strings.Trim(strings.TrimSpace(v), "/")
			verrouSync.Lock()
			rs := a.store.reglagesSync()
			rs["racine"] = nettoyerRacine(v) // réglage commun (partage-dossier.json)
			_, err = a.store.Write(rs, fichierReglagesSync)
			verrouSync.Unlock()
			if err != nil {
				nc.ecriture.Unlock()
				writeErr(w, err)
				return
			}
		}
		if v, ok := d["envoiManuel"].(bool); ok {
			reg.EnvoiManuel = v
		}
		if v, ok := d["url"].(string); ok && !reg.connecte() {
			reg.URL = normaliserURL(v)
		}
		err = nc.enregistrerReglages(reg)
		nc.ecriture.Unlock()
		if err != nil {
			writeErr(w, err)
			return
		}
		etat(w)
	})
	mux.HandleFunc("POST /api/nextcloud/connexion", func(w http.ResponseWriter, r *http.Request) {
		d, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		adresse, _ := d["url"].(string)
		ctx, annule := ctxReq(r)
		defer annule()
		login, err := nc.DemarrerConnexion(ctx, adresse)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"erreur": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]string{"login": login})
	})
	mux.HandleFunc("POST /api/nextcloud/deconnexion", func(w http.ResponseWriter, r *http.Request) {
		ctx, annule := ctxReq(r)
		defer annule()
		if err := nc.Deconnecter(ctx); err != nil {
			writeErr(w, err)
			return
		}
		etat(w)
	})

	// --- Par projet ---
	projet := func(w http.ResponseWriter, r *http.Request) (string, Doc, bool) {
		id := r.PathValue("id")
		if !a.store.projectExists(id) {
			writeErr(w, ErrNotFound)
			return "", nil, false
		}
		p, err := a.store.Read(defaultPartage, "projets", id, "partage.json")
		if err != nil {
			writeErr(w, err)
			return "", nil, false
		}
		return id, p, true
	}
	ecrire := func(id string, modif func(p Doc)) (Doc, error) {
		nc.ecriture.Lock()
		defer nc.ecriture.Unlock()
		p, err := a.store.Read(defaultPartage, "projets", id, "partage.json")
		if err != nil {
			return nil, err
		}
		modif(p)
		return a.store.Write(p, "projets", id, "partage.json")
	}
	dossierDe := func(p Doc) string { s, _ := p["dossier"].(string); return s }
	accesDe := func(p Doc) []any { l, _ := p["acces"].([]any); return l }

	// État du partage : dossier, fichiers sur Nextcloud, accès
	mux.HandleFunc("GET /api/nextcloud/projets/{id}", func(w http.ResponseWriter, r *http.Request) {
		_, p, ok := projet(w, r)
		if !ok {
			return
		}
		out := map[string]any{"dossier": dossierDe(p), "acces": accesDe(p), "fichiers": nil, "erreur": "", "webUrl": ""}
		if d := dossierDe(p); d != "" && nc.reglages().connecte() {
			ctx, annule := ctxReq(r)
			defer annule()
			if e, err := nc.Element(ctx, d); err != nil {
				out["erreur"] = messageNC(err)
			} else {
				out["webUrl"] = e.WebURL
				if f, err := nc.Enfants(ctx, d); err != nil {
					out["erreur"] = messageNC(err)
				} else {
					out["fichiers"] = a.store.fichiersNC(r.PathValue("id"), p, f)
				}
			}
		}
		writeJSON(w, 200, out)
	})

	// Création (ou rattachement) du dossier du projet : <racine>/<nom du projet>
	mux.HandleFunc("POST /api/nextcloud/projets/{id}/dossier", func(w http.ResponseWriter, r *http.Request) {
		id, p, ok := projet(w, r)
		if !ok {
			return
		}
		if dossierDe(p) != "" {
			writeJSON(w, 200, p)
			return
		}
		if _, err := a.store.dossierProjet(id); err != nil {
			writeErr(w, err)
			return
		}
		nom := a.store.nomDossierEnregistre(id) // même nom que sur la clé
		ctx, annule := ctxReq(r)
		defer annule()
		e, err := nc.CreerDossier(ctx, a.store.racinePartage(), nom)
		if err != nil {
			ncErr(w, err)
			return
		}
		res, err := ecrire(id, func(p Doc) { p["dossier"] = e.Chemin })
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, res)
	})

	// Dépôt d'un fichier (corps brut, nom dans X-Nom-Fichier)
	mux.HandleFunc("POST /api/nextcloud/projets/{id}/fichiers", func(w http.ResponseWriter, r *http.Request) {
		_, p, ok := projet(w, r)
		if !ok {
			return
		}
		nom, _ := url.QueryUnescape(r.Header.Get("X-Nom-Fichier"))
		nom, err := nomDocument(nom)
		if err != nil || dossierDe(p) == "" || r.ContentLength < 0 {
			writeErr(w, errors.Join(errBadRequest, errors.New("fichier ou dossier manquant")))
			return
		}
		ctx, annule := ctxReq(r)
		defer annule()
		e, err := nc.Envoyer(ctx, dossierDe(p), nom, r.ContentLength, r.Body)
		if err != nil {
			ncErr(w, err)
			return
		}
		writeJSON(w, 201, e)
	})

	// Copie de documents déjà joints au projet dans RG
	mux.HandleFunc("POST /api/nextcloud/projets/{id}/copier", func(w http.ResponseWriter, r *http.Request) {
		id, p, ok := projet(w, r)
		if !ok {
			return
		}
		d, err := readBody(r)
		if err != nil || dossierDe(p) == "" {
			writeErr(w, errors.Join(errBadRequest, errors.New("dossier Nextcloud manquant")))
			return
		}
		noms, _ := d["noms"].([]any)
		ctx, annule := ctxReq(r)
		defer annule()
		envoyes := []any{}
		for _, x := range noms {
			nom, _ := x.(string)
			chemin, err := a.store.cheminDocument("projets", id, nom)
			if err != nil {
				writeErr(w, err)
				return
			}
			f, err := os.Open(chemin)
			if err != nil {
				writeErr(w, err)
				return
			}
			st, _ := f.Stat()
			e, err := nc.Envoyer(ctx, dossierDe(p), nom, st.Size(), f)
			f.Close()
			if err != nil {
				ncErr(w, err)
				return
			}
			envoyes = append(envoyes, e)
		}
		writeJSON(w, 200, envoyes)
	})

	// Fichier déposé par un·e régisseur·euse → documents du projet (sous-dossier Partage)
	mux.HandleFunc("POST /api/nextcloud/projets/{id}/importer", func(w http.ResponseWriter, r *http.Request) {
		id, p, ok := projet(w, r)
		if !ok {
			return
		}
		in, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		nom, _ := in["nom"].(string)
		if nom, err = nomDocument(nom); err != nil || dossierDe(p) == "" {
			writeErr(w, errors.Join(errBadRequest, errors.New("fichier ou dossier manquant")))
			return
		}
		ctx, annule := ctxReq(r)
		defer annule()
		resp, err := nc.dav(ctx, "GET", dossierDe(p)+"/"+nom, nil, nil)
		if err != nil {
			ncErr(w, err)
			return
		}
		defer resp.Body.Close()
		doc, err := a.store.ajouterDocument("projets", id, nom, resp.Body, true)
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, doc)
	})

	// Suppression d'un fichier du dossier (corbeille Nextcloud)
	mux.HandleFunc("DELETE /api/nextcloud/projets/{id}/fichiers", func(w http.ResponseWriter, r *http.Request) {
		_, p, ok := projet(w, r)
		if !ok {
			return
		}
		nom := r.URL.Query().Get("nom")
		if nom == "" || strings.ContainsAny(nom, "/\\") || dossierDe(p) == "" {
			writeErr(w, errBadRequest)
			return
		}
		ctx, annule := ctxReq(r)
		defer annule()
		if err := nc.Supprimer(ctx, dossierDe(p)+"/"+nom); err != nil {
			ncErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	})

	// Accès d'un régisseur (personne de l'annuaire avec e-mail)
	mux.HandleFunc("POST /api/nextcloud/projets/{id}/acces", func(w http.ResponseWriter, r *http.Request) {
		id, p, ok := projet(w, r)
		if !ok {
			return
		}
		d, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		pid, _ := d["personneId"].(string)
		ecriture, _ := d["ecriture"].(bool)
		message, _ := d["message"].(string)
		if dossierDe(p) == "" {
			writeErr(w, errors.Join(errBadRequest, errors.New("créer d'abord le dossier Nextcloud du projet")))
			return
		}
		for _, x := range accesDe(p) {
			if m, _ := x.(map[string]any); m["personneId"] == pid {
				writeErr(w, errors.Join(errBadRequest, errors.New("cette personne a déjà un accès : utiliser « Renvoyer »")))
				return
			}
		}
		pers, err := a.personne(pid)
		if err != nil {
			writeErr(w, err)
			return
		}
		ctx, annule := ctxReq(r)
		defer annule()
		pt, err := nc.Partager(ctx, dossierDe(p), pers.email, pers.nom, ecriture, message)
		if err != nil {
			ncErr(w, err)
			return
		}
		res, err := ecrire(id, func(p Doc) {
			p["acces"] = append(accesDe(p), map[string]any{
				"id": "acc_" + strings.ReplaceAll(pt.ID, "/", ""), "personneId": pid, "nom": pers.nom, "email": pers.email,
				"ecriture": ecriture, "shareId": pt.ID, "lien": pt.Lien, "motDePasse": pt.MotDePasse,
				"sansMail": pt.SansMail, "envoyeLe": time.Now().Format(time.RFC3339),
			})
		})
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, res)
	})

	trouverAcces := func(w http.ResponseWriter, r *http.Request) (string, map[string]any, bool) {
		id, p, ok := projet(w, r)
		if !ok {
			return "", nil, false
		}
		for _, x := range accesDe(p) {
			if m, _ := x.(map[string]any); m["id"] == r.PathValue("acces") {
				return id, m, true
			}
		}
		writeErr(w, ErrNotFound)
		return "", nil, false
	}
	majAcces := func(id, aid string, f func(m map[string]any)) (Doc, error) {
		return ecrire(id, func(p Doc) {
			for _, x := range accesDe(p) {
				if m, _ := x.(map[string]any); m["id"] == aid {
					f(m)
				}
			}
		})
	}
	mux.HandleFunc("PUT /api/nextcloud/projets/{id}/acces/{acces}", func(w http.ResponseWriter, r *http.Request) {
		id, m, ok := trouverAcces(w, r)
		if !ok {
			return
		}
		d, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		ecriture, _ := d["ecriture"].(bool)
		ctx, annule := ctxReq(r)
		defer annule()
		if err := nc.ChangerDroit(ctx, fmt.Sprint(m["shareId"]), ecriture); err != nil {
			ncErr(w, err)
			return
		}
		res, err := majAcces(id, r.PathValue("acces"), func(m map[string]any) { m["ecriture"] = ecriture })
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, res)
	})
	mux.HandleFunc("POST /api/nextcloud/projets/{id}/acces/{acces}/renvoyer", func(w http.ResponseWriter, r *http.Request) {
		id, m, ok := trouverAcces(w, r)
		if !ok {
			return
		}
		envoye := false
		if sm, _ := m["sansMail"].(bool); !sm {
			ctx, annule := ctxReq(r)
			defer annule()
			var err error
			if envoye, err = nc.RenvoyerMail(ctx, fmt.Sprint(m["shareId"])); err != nil {
				ncErr(w, err)
				return
			}
		}
		res, err := majAcces(id, r.PathValue("acces"), func(m map[string]any) {
			if envoye {
				m["envoyeLe"] = time.Now().Format(time.RFC3339)
			}
		})
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]any{"partage": res, "envoye": envoye})
	})
	mux.HandleFunc("DELETE /api/nextcloud/projets/{id}/acces/{acces}", func(w http.ResponseWriter, r *http.Request) {
		id, m, ok := trouverAcces(w, r)
		if !ok {
			return
		}
		ctx, annule := ctxReq(r)
		defer annule()
		if err := nc.Retirer(ctx, fmt.Sprint(m["shareId"])); err != nil {
			ncErr(w, err)
			return
		}
		res, err := ecrire(id, func(p Doc) {
			garde := []any{}
			for _, x := range accesDe(p) {
				if mm, _ := x.(map[string]any); mm["id"] != r.PathValue("acces") {
					garde = append(garde, x)
				}
			}
			p["acces"] = garde
		})
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, res)
	})
}

type personneNC struct{ nom, email string }

// personne : nom et e-mail d'une fiche de l'annuaire (données RH, déverrouillées).
func (a *API) personne(id string) (personneNC, error) {
	d, err := a.store.Read(defaultCollection, "personnes.json")
	if err != nil {
		return personneNC{}, err
	}
	items, _ := d["items"].([]any)
	for _, x := range items {
		m, _ := x.(map[string]any)
		if m["id"] != id {
			continue
		}
		s := func(k string) string { v, _ := m[k].(string); return strings.TrimSpace(v) }
		p := personneNC{nom: strings.TrimSpace(s("prenom") + " " + s("nom")), email: s("email")}
		if p.email == "" {
			return p, errors.Join(errBadRequest, fmt.Errorf("%s n'a pas d'e-mail dans le répertoire", p.nom))
		}
		return p, nil
	}
	return personneNC{}, ErrNotFound
}

// nomDossierNC : nom de projet utilisable comme nom de dossier.
func nomDossierNC(nom string) string {
	nom = strings.Map(func(r rune) rune {
		if strings.ContainsRune(`/\:*?"<>|`, r) || r < 32 {
			return '-'
		}
		return r
	}, strings.TrimSpace(nom))
	nom = strings.Trim(nom, ". ")
	if nom == "" {
		nom = "Projet"
	}
	return nom
}

func messageNC(err error) string {
	switch {
	case errors.Is(err, ErrNCIntrouvable):
		return "Le dossier n'existe plus sur Nextcloud (supprimé ou renommé ?)."
	case errors.Is(err, ErrNCNonConnecte):
		return "Connexion Nextcloud perdue : se reconnecter dans Paramètres."
	}
	return err.Error()
}
