package main

import (
	"bytes"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"net/url"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// Envoi d'e-mails par le serveur SMTP de la personne (Mac, Windows, Linux) : demandes de
// disponibilité. Réglages dans data/smtp.json ; le mot de passe n'est jamais renvoyé à l'interface.
// Bibliothèque standard seulement (net/smtp) ; TLS obligatoire hors 127.0.0.1 (tests).

const smtpFichier = "smtp.json"

type smtpReglages struct {
	Hote        string `json:"hote"`
	Port        int    `json:"port"`
	Securite    string `json:"securite"` // ssl (port 465) | starttls (port 587) | aucune (127.0.0.1 seulement)
	Utilisateur string `json:"utilisateur"`
	MotDePasse  string `json:"motDePasse"`
	Expediteur  string `json:"expediteur"` // adresse d'envoi (souvent = utilisateur)
	Nom         string `json:"nom"`
}

func (r smtpReglages) complet() bool { return r.Hote != "" && r.Port > 0 && r.Expediteur != "" }

type emailSortant struct {
	A     string `json:"a"`
	Sujet string `json:"sujet"`
	Corps string `json:"corps"`
}

func (a *API) smtpReglages() smtpReglages {
	var r smtpReglages
	if b, err := os.ReadFile(a.store.path(smtpFichier)); err == nil {
		_ = json.Unmarshal(b, &r) // fichier illisible : comme non réglé
	}
	return r
}

func local(hote string) bool { return hote == "127.0.0.1" || hote == "localhost" || hote == "::1" }

func adresseValide(a string) bool {
	x, err := mail.ParseAddress(strings.TrimSpace(a))
	return err == nil && x.Address == strings.TrimSpace(a) && strings.Contains(a[strings.Index(a, "@"):], ".")
}

// Message texte brut UTF-8 (sujet et nom encodés RFC 2047, corps quoted-printable)
func composerEmail(r smtpReglages, m emailSortant, maintenant time.Time) []byte {
	var b bytes.Buffer
	de := (&mail.Address{Name: r.Nom, Address: r.Expediteur}).String()
	id := make([]byte, 12)
	_, _ = rand.Read(id) // crypto/rand ne peut pas échouer sur les systèmes pris en charge
	domaine := r.Expediteur[strings.LastIndex(r.Expediteur, "@")+1:]
	fmt.Fprintf(&b, "From: %s\r\nTo: %s\r\nSubject: %s\r\nDate: %s\r\nMessage-ID: <%s@%s>\r\n",
		de, m.A, mime.QEncoding.Encode("utf-8", m.Sujet), maintenant.Format(time.RFC1123Z), hex.EncodeToString(id), domaine)
	b.WriteString("MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n")
	q := quotedprintable.NewWriter(&b)
	_, _ = q.Write([]byte(strings.ReplaceAll(strings.ReplaceAll(m.Corps, "\r\n", "\n"), "\n", "\r\n"))) // écrit dans un tampon : sans erreur
	_ = q.Close()
	return b.Bytes()
}

// Connexion authentifiée au serveur SMTP
func connecterSMTP(r smtpReglages) (*smtp.Client, error) {
	adr := net.JoinHostPort(r.Hote, strconv.Itoa(r.Port))
	tlsConf := &tls.Config{ServerName: r.Hote, MinVersion: tls.VersionTLS12}
	var c *smtp.Client
	switch r.Securite {
	case "ssl":
		conn, err := tls.DialWithDialer(&net.Dialer{Timeout: 20 * time.Second}, "tcp", adr, tlsConf)
		if err != nil {
			return nil, fmt.Errorf("connexion à %s impossible : %w", adr, err)
		}
		if c, err = smtp.NewClient(conn, r.Hote); err != nil {
			conn.Close()
			return nil, err
		}
	case "starttls", "aucune":
		if r.Securite == "aucune" && !local(r.Hote) {
			return nil, errors.New("connexion non chiffrée refusée : choisissez SSL ou STARTTLS")
		}
		conn, err := net.DialTimeout("tcp", adr, 20*time.Second)
		if err != nil {
			return nil, fmt.Errorf("connexion à %s impossible : %w", adr, err)
		}
		if c, err = smtp.NewClient(conn, r.Hote); err != nil {
			conn.Close()
			return nil, err
		}
		if r.Securite == "starttls" {
			if ok, _ := c.Extension("STARTTLS"); !ok {
				c.Close()
				return nil, errors.New("le serveur ne propose pas STARTTLS : essayez SSL (port 465)")
			}
			if err := c.StartTLS(tlsConf); err != nil {
				c.Close()
				return nil, fmt.Errorf("STARTTLS : %w", err)
			}
		}
	default:
		return nil, errors.New("sécurité inconnue (ssl ou starttls)")
	}
	if r.Utilisateur != "" {
		if err := c.Auth(smtp.PlainAuth("", r.Utilisateur, r.MotDePasse, r.Hote)); err != nil {
			c.Close()
			return nil, fmt.Errorf("identifiant ou mot de passe refusé par le serveur d'envoi (%v) : pour Gmail ou iCloud, utilisez un mot de passe d'application", err)
		}
	}
	return c, nil
}

func envoyerUn(c *smtp.Client, r smtpReglages, m emailSortant) error {
	if err := c.Mail(r.Expediteur); err != nil {
		return err
	}
	if err := c.Rcpt(m.A); err != nil {
		return err
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(composerEmail(r, m, time.Now())); err != nil {
		w.Close()
		return err
	}
	return w.Close()
}

type resultatEnvoi struct {
	A      string `json:"a"`
	Ok     bool   `json:"ok"`
	Erreur string `json:"erreur,omitempty"`
}

// Envoie les messages sur une seule connexion ; une erreur de destinataire n'arrête pas les autres.
func envoyerEmails(r smtpReglages, msgs []emailSortant) ([]resultatEnvoi, error) {
	if !r.complet() {
		return nil, errors.New("envoi des e-mails non réglé (Paramètres → Envoi des e-mails)")
	}
	c, err := connecterSMTP(r)
	if err != nil {
		return nil, err
	}
	defer c.Close()
	var res []resultatEnvoi
	for _, m := range msgs {
		if !adresseValide(m.A) {
			res = append(res, resultatEnvoi{A: m.A, Erreur: "adresse e-mail invalide"})
			continue
		}
		if err := envoyerUn(c, r, m); err != nil {
			res = append(res, resultatEnvoi{A: m.A, Erreur: err.Error()})
			_ = c.Reset() // au mieux : repartir propre pour le message suivant
			continue
		}
		res = append(res, resultatEnvoi{A: m.A, Ok: true})
	}
	_ = c.Quit() // au mieux : les messages sont déjà acceptés
	return res, nil
}

// Sans SMTP : message ouvert dans l'app de messagerie par défaut du système (Outlook, Mail,
// Thunderbird…) par un lien mailto:, ouvert par le système plutôt que par le navigateur.
func lienMailto(m emailSortant) string {
	esc := func(t string) string { return strings.ReplaceAll(url.QueryEscape(t), "+", "%20") }
	corps := strings.ReplaceAll(strings.ReplaceAll(m.Corps, "\r\n", "\n"), "\n", "\r\n")
	return "mailto:" + strings.ReplaceAll(esc(m.A), "%40", "@") + "?subject=" + esc(m.Sujet) + "&body=" + esc(corps)
}

func ouvrirLien(u string) error {
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", u).Run()
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Run()
	default:
		return exec.Command("xdg-open", u).Run()
	}
}

func (a *API) routesSMTP(mux *http.ServeMux) {
	// Réglages sans le mot de passe
	mux.HandleFunc("GET /api/smtp", func(w http.ResponseWriter, r *http.Request) {
		s := a.smtpReglages()
		enregistre := s.MotDePasse != ""
		s.MotDePasse = ""
		writeJSON(w, http.StatusOK, map[string]any{"reglages": s, "motDePasseEnregistre": enregistre, "pret": s.complet()})
	})
	// Enregistrement (mot de passe vide = garder l'ancien)
	mux.HandleFunc("PUT /api/smtp", func(w http.ResponseWriter, r *http.Request) {
		var s smtpReglages
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&s); err != nil {
			writeErr(w, errBadRequest)
			return
		}
		s.Hote, s.Utilisateur, s.Expediteur, s.Nom = strings.TrimSpace(s.Hote), strings.TrimSpace(s.Utilisateur), strings.TrimSpace(s.Expediteur), strings.TrimSpace(s.Nom)
		if s.Expediteur == "" {
			s.Expediteur = s.Utilisateur
		}
		if s.Hote == "" || s.Port <= 0 || s.Port > 65535 || !adresseValide(s.Expediteur) || (s.Securite != "ssl" && s.Securite != "starttls") {
			writeJSON(w, http.StatusBadRequest, map[string]string{"erreur": "Serveur, port, sécurité ou adresse d'envoi invalide"})
			return
		}
		if s.MotDePasse == "" {
			s.MotDePasse = a.smtpReglages().MotDePasse
		}
		b, err := json.MarshalIndent(s, "", "  ")
		if err == nil {
			err = writeAtomic(a.store.path(smtpFichier), append(b, '\n'))
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})
	mux.HandleFunc("DELETE /api/smtp", func(w http.ResponseWriter, r *http.Request) {
		if err := os.Remove(a.store.path(smtpFichier)); err != nil && !errors.Is(err, os.ErrNotExist) {
			writeErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})
	// POST /api/ouvrir-email {a, sujet, corps} : ouvre le message dans la messagerie par défaut
	mux.HandleFunc("POST /api/ouvrir-email", func(w http.ResponseWriter, r *http.Request) {
		var m emailSortant
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 256<<10)).Decode(&m); err != nil || (m.A != "" && !adresseValide(m.A)) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"erreur": "Adresse e-mail invalide"})
			return
		}
		if err := ouvrirLien(lienMailto(m)); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"erreur": "Aucune messagerie ne s'est ouverte : choisissez une app de messagerie par défaut (Mac : Mail → Réglages → Général ; Windows : Paramètres → Applications par défaut), ou utilisez « Copier »"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})
	// POST /api/emails {messages: [{a, sujet, corps}]} → {resultats}
	mux.HandleFunc("POST /api/emails", func(w http.ResponseWriter, r *http.Request) {
		var d struct {
			Messages []emailSortant `json:"messages"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<20)).Decode(&d); err != nil || len(d.Messages) == 0 || len(d.Messages) > 200 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"erreur": "Aucun message, ou plus de 200"})
			return
		}
		res, err := envoyerEmails(a.smtpReglages(), d.Messages)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"erreur": "Envoi impossible : " + err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"resultats": res})
	})
}
