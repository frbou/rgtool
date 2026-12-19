package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"path/filepath"
	"runtime"
	"strings"
)

type API struct {
	store      *Store
	version    string
	quit       chan struct{}
	redemarrer chan string // mise à jour installée : version attendue au redémarrage
	maj        etatMaj
	backupFn   func() (string, error)
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, err error) {
	code := http.StatusInternalServerError
	switch {
	case errors.Is(err, ErrNotFound):
		code = http.StatusNotFound
	case errors.Is(err, ErrConflict):
		code = http.StatusConflict
	case errors.Is(err, errBadRequest), errors.Is(err, ErrPhraseCourte), errors.Is(err, ErrDejaChiffre), errors.Is(err, ErrPasChiffre):
		code = http.StatusBadRequest
	case errors.Is(err, ErrVerrouille):
		code = http.StatusLocked
	case errors.Is(err, ErrPhrase):
		code = http.StatusForbidden
	}
	if code == http.StatusInternalServerError {
		log.Printf("erreur : %v", err)
	}
	writeJSON(w, code, map[string]string{"erreur": err.Error()})
}

var errBadRequest = errors.New("requête invalide")

func readBody(r *http.Request) (Doc, error) {
	var d Doc
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 20<<20))
	if err := dec.Decode(&d); err != nil {
		return nil, errors.Join(errBadRequest, err)
	}
	if d == nil {
		d = Doc{}
	}
	return d, nil
}

func (a *API) routes(static fs.FS) http.Handler {
	mux := http.NewServeMux()

	a.routesCalendriers(mux)
	a.routesContactsMac(mux)
	a.routesSMTP(mux)
	a.routesInvitationLocale(mux)
	a.routesPartage(mux)
	a.routesDossierSync(mux)
	a.routesDossierProjet(mux)
	a.routesDiffusion(mux)
	a.routesMiseAJour(mux)
	a.routesSoutien(mux)

	mux.HandleFunc("GET /api/sante", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"ok": true, "version": a.version, "data": a.store.Root, "os": runtime.GOOS})
	})

	mux.HandleFunc("GET /api/config", func(w http.ResponseWriter, r *http.Request) {
		d, err := a.store.Read(defaultConfig, "config.json")
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, d)
	})
	mux.HandleFunc("PUT /api/config", func(w http.ResponseWriter, r *http.Request) {
		d, err := readBody(r)
		if err == nil {
			d, err = a.store.Write(d, "config.json")
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, d)
	})

	// --- Projets ---
	mux.HandleFunc("GET /api/projets", func(w http.ResponseWriter, r *http.Request) {
		list, err := a.store.ListProjects()
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, list)
	})
	mux.HandleFunc("POST /api/projets", func(w http.ResponseWriter, r *http.Request) {
		d, err := readBody(r)
		if err == nil {
			d, err = a.store.CreateProject(d)
		}
		if err != nil {
			if !errors.Is(err, errBadRequest) && strings.Contains(err.Error(), "obligatoire") {
				err = errors.Join(errBadRequest, err)
			}
			writeErr(w, err)
			return
		}
		writeJSON(w, 201, d)
	})
	mux.HandleFunc("GET /api/projets/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !a.store.projectExists(id) {
			writeErr(w, ErrNotFound)
			return
		}
		d, err := a.store.Read(nil, "projets", id, "projet.json")
		if err != nil {
			writeErr(w, err)
			return
		}
		d["id"] = id
		writeJSON(w, 200, d)
	})
	mux.HandleFunc("PUT /api/projets/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !a.store.projectExists(id) {
			writeErr(w, ErrNotFound)
			return
		}
		d, err := readBody(r)
		if err == nil {
			delete(d, "id")
			d, err = a.store.Write(d, "projets", id, "projet.json")
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		d["id"] = id
		writeJSON(w, 200, d)
	})
	// Suppression définitive : sauvegarde automatique d'abord (sans les documents joints)
	mux.HandleFunc("DELETE /api/projets/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !a.store.projectExists(id) {
			writeErr(w, ErrNotFound)
			return
		}
		sauvegarde := ""
		if a.backupFn != nil {
			nom, err := a.backupFn()
			if err != nil {
				writeErr(w, fmt.Errorf("sauvegarde avant suppression impossible : %w", err))
				return
			}
			sauvegarde = nom
		}
		if err := a.store.DeleteProject(id); err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, Doc{"ok": true, "sauvegarde": filepath.Base(sauvegarde)})
	})
	mux.HandleFunc("POST /api/projets/{id}/dupliquer", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !a.store.projectExists(id) {
			writeErr(w, ErrNotFound)
			return
		}
		in, _ := readBody(r)
		nom, _ := in["nom"].(string)
		d, err := a.store.DuplicateProject(id, nom)
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 201, d)
	})

	// --- Fichiers de données d'un projet (planning, équipe, tâches, logistique) ---
	mux.HandleFunc("GET /api/projets/{id}/fichiers/{nom}", func(w http.ResponseWriter, r *http.Request) {
		id, nom := r.PathValue("id"), r.PathValue("nom")
		def, ok := projectFiles[nom]
		if !ok || !a.store.projectExists(id) {
			writeErr(w, ErrNotFound)
			return
		}
		d, err := a.store.Read(def, "projets", id, nom+".json")
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, d)
	})
	mux.HandleFunc("PUT /api/projets/{id}/fichiers/{nom}", func(w http.ResponseWriter, r *http.Request) {
		id, nom := r.PathValue("id"), r.PathValue("nom")
		if _, ok := projectFiles[nom]; !ok || !a.store.projectExists(id) {
			writeErr(w, ErrNotFound)
			return
		}
		d, err := readBody(r)
		if err == nil {
			d, err = a.store.Write(d, "projets", id, nom+".json")
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, d)
	})

	// --- Fichiers globaux (annuaire, lieux, to-do générale) ---
	mux.HandleFunc("GET /api/global/{nom}", func(w http.ResponseWriter, r *http.Request) {
		nom := r.PathValue("nom")
		def, ok := globalFiles[nom]
		if !ok {
			writeErr(w, ErrNotFound)
			return
		}
		d, err := a.store.Read(def, nom+".json")
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, d)
	})
	mux.HandleFunc("PUT /api/global/{nom}", func(w http.ResponseWriter, r *http.Request) {
		nom := r.PathValue("nom")
		if _, ok := globalFiles[nom]; !ok {
			writeErr(w, ErrNotFound)
			return
		}
		d, err := readBody(r)
		if err == nil {
			d, err = a.store.Write(d, nom+".json")
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, d)
	})

	// --- Vue agrégée d'un fichier de projet sur tous les projets (ex. equipe) ---
	mux.HandleFunc("GET /api/agrege/{nom}", func(w http.ResponseWriter, r *http.Request) {
		nom := r.PathValue("nom")
		def, ok := projectFiles[nom]
		if !ok {
			writeErr(w, ErrNotFound)
			return
		}
		type source struct {
			Cle     string `json:"cle"`
			Nom     string `json:"nom"`
			Couleur string `json:"couleur"`
			Statut  string `json:"statut"`
			Debut   string `json:"debut"`
			Fin     string `json:"fin"`
			Doc     Doc    `json:"doc"`
		}
		projets, err := a.store.ListProjects()
		if err != nil {
			writeErr(w, err)
			return
		}
		out := []source{}
		for _, p := range projets {
			id := p["id"].(string)
			d, err := a.store.Read(def, "projets", id, nom+".json")
			if err != nil {
				writeErr(w, err)
				return
			}
			s := source{Cle: id, Doc: d}
			s.Nom, _ = p["nom"].(string)
			s.Couleur, _ = p["couleur"].(string)
			s.Statut, _ = p["statut"].(string)
			s.Debut, _ = p["debut"].(string)
			s.Fin, _ = p["fin"].(string)
			out = append(out, s)
		}
		writeJSON(w, 200, out)
	})

	// --- Vue agrégée des tâches : to-do générale + to-do de chaque projet ---
	mux.HandleFunc("GET /api/taches", func(w http.ResponseWriter, r *http.Request) {
		type source struct {
			Cle     string `json:"cle"` // "general" ou id du projet
			Nom     string `json:"nom"`
			Couleur string `json:"couleur"`
			Statut  string `json:"statut"`
			Doc     Doc    `json:"doc"`
		}
		out := []source{}
		g, err := a.store.Read(defaultCollection, "taches.json")
		if err != nil {
			writeErr(w, err)
			return
		}
		out = append(out, source{Cle: "general", Nom: "Bureau", Doc: g})
		projets, err := a.store.ListProjects()
		if err != nil {
			writeErr(w, err)
			return
		}
		for _, p := range projets {
			id := p["id"].(string)
			d, err := a.store.Read(defaultCollection, "projets", id, "taches.json")
			if err != nil {
				writeErr(w, err)
				return
			}
			nom, _ := p["nom"].(string)
			couleur, _ := p["couleur"].(string)
			statut, _ := p["statut"].(string)
			out = append(out, source{Cle: id, Nom: nom, Couleur: couleur, Statut: statut, Doc: d})
		}
		writeJSON(w, 200, out)
	})

	a.routesDocuments(mux)

	// --- Sécurité : chiffrement des données RH ---
	mux.HandleFunc("GET /api/securite", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, a.store.Securite())
	})
	mux.HandleFunc("POST /api/securite/{action}", func(w http.ResponseWriter, r *http.Request) {
		d, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		phrase, _ := d["phrase"].(string)
		nouvelle, _ := d["nouvelle"].(string)
		switch r.PathValue("action") {
		case "deverrouiller":
			err = a.store.Deverrouiller(phrase)
			if err == nil {
				migrerDonnees(a.store) // annuaire chiffré : renommage en attente
			}
		case "activer":
			err = a.store.ActiverChiffrement(phrase)
			if err == nil {
				// Les anciennes sauvegardes contiennent l'annuaire en clair :
				// on les remplace par une sauvegarde chiffrée.
				if _, e := a.backupFn(); e == nil {
					a.store.PurgerSauvegardesSauf(1)
				}
			}
		case "changer":
			err = a.store.ChangerPhrase(phrase, nouvelle)
		case "desactiver":
			err = a.store.DesactiverChiffrement(phrase)
		default:
			err = ErrNotFound
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, a.store.Securite())
	})

	// --- Sauvegardes ---
	mux.HandleFunc("GET /api/sauvegardes", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, a.store.ListBackups())
	})
	mux.HandleFunc("POST /api/sauvegardes", func(w http.ResponseWriter, r *http.Request) {
		name, err := a.backupFn()
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 201, map[string]string{"nom": name})
	})
	a.routesSauvegardes(mux)

	mux.HandleFunc("POST /api/quitter", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]bool{"ok": true})
		select {
		case a.quit <- struct{}{}:
		default:
		}
	})

	// --- Interface web embarquée (application monopage) ---
	files := http.FileServer(http.FS(static))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeErr(w, ErrNotFound)
			return
		}
		p := strings.TrimPrefix(r.URL.Path, "/")
		if p == "" {
			p = "index.html"
		}
		if _, err := fs.Stat(static, p); err != nil {
			r.URL.Path = "/" // route de l'interface : on sert index.html
		}
		if strings.HasPrefix(p, "assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		files.ServeHTTP(w, r)
	})

	return a.guard(mux)
}

// guard n'accepte que les requêtes locales et bloque les pages web tierces
// qui tenteraient d'appeler l'API depuis le navigateur.
func (a *API) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		if i := strings.LastIndex(host, ":"); i >= 0 {
			host = host[:i]
		}
		if host != "127.0.0.1" && host != "localhost" {
			http.Error(w, "accès refusé", http.StatusForbidden)
			return
		}
		if o := r.Header.Get("Origin"); o != "" && r.Method != http.MethodGet {
			if !strings.HasPrefix(o, "http://127.0.0.1:") && !strings.HasPrefix(o, "http://localhost:") {
				http.Error(w, "origine refusée", http.StatusForbidden)
				return
			}
		}
		w.Header().Set("X-RG-Data", a.store.Root)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}
