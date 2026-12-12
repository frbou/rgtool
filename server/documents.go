package main

import (
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode"
)

// Pièces jointes : fichiers libres (PDF, plans, photos…) rattachés à un projet
// ou à un lieu. Stockés tels quels dans data/…/documents/ ; ils ne sont pas
// inclus dans les sauvegardes automatiques (voir backup.go).

const tailleMaxDocument = 50 << 20 // 50 Mo

var (
	validLieuID      = regexp.MustCompile(`^lieu_[a-z0-9]{1,40}$`)
	validStructureID = regexp.MustCompile(`^str_[a-z0-9]{1,40}$`)
	validSpectacleID = regexp.MustCompile(`^spc_[a-z0-9]{1,40}$`)
	validProgID      = regexp.MustCompile(`^prg_[a-z0-9]{1,40}$`)
)

type DocInfo struct {
	Nom    string `json:"nom"`
	Taille int64  `json:"taille"`
	Date   string `json:"date"`
}

func (s *Store) dossierDocuments(portee, id string) (string, error) {
	switch portee {
	case "projets":
		if !s.projectExists(id) {
			return "", ErrNotFound
		}
		return s.path("projets", id, "documents"), nil
	case "lieux":
		if !validLieuID.MatchString(id) {
			return "", ErrNotFound
		}
		return s.path("lieux", id, "documents"), nil
	case "structures":
		if !validStructureID.MatchString(id) {
			return "", ErrNotFound
		}
		return s.path("structures", id, "documents"), nil
	case "spectacles":
		if !validSpectacleID.MatchString(id) {
			return "", ErrNotFound
		}
		return s.path("spectacles", id, "documents"), nil
	case "contrats":
		if !validProgID.MatchString(id) {
			return "", ErrNotFound
		}
		return s.path("contrats", id, "documents"), nil
	case "bureau":
		// Bureau : documents administratifs et justificatifs de frais
		if id != "admin" && id != "frais" && id != "prospection" {
			return "", ErrNotFound
		}
		return s.path("bureau", id), nil
	}
	return "", ErrNotFound
}

// nomDocument valide un nom de fichier : pas de chemin, pas de caractère de
// contrôle, pas de fichier caché.
func nomDocument(nom string) (string, error) {
	nom = strings.TrimSpace(nom)
	if nom == "" || nom == "." || nom == ".." || strings.HasPrefix(nom, ".") || strings.ContainsAny(nom, `/\:`) || len(nom) > 180 {
		return "", errors.Join(errBadRequest, fmt.Errorf("nom de fichier invalide : %q", nom))
	}
	for _, r := range nom {
		if unicode.IsControl(r) {
			return "", errors.Join(errBadRequest, errors.New("nom de fichier invalide"))
		}
	}
	return nom, nil
}

func nomLibre(dir, nom string) string {
	ext := filepath.Ext(nom)
	base := strings.TrimSuffix(nom, ext)
	for i := 1; ; i++ {
		essai := nom
		if i > 1 {
			essai = fmt.Sprintf("%s (%d)%s", base, i, ext)
		}
		if _, err := os.Stat(filepath.Join(dir, essai)); errors.Is(err, os.ErrNotExist) {
			return essai
		}
	}
}

func (s *Store) ListDocuments(portee, id string) ([]DocInfo, error) {
	dir, err := s.dossierDocuments(portee, id)
	if err != nil {
		return nil, err
	}
	entries, _ := os.ReadDir(dir)
	out := []DocInfo{}
	for _, e := range entries {
		if e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		out = append(out, DocInfo{e.Name(), info.Size(), info.ModTime().Format(time.RFC3339)})
	}
	sort.Slice(out, func(i, j int) bool { return strings.ToLower(out[i].Nom) < strings.ToLower(out[j].Nom) })
	return out, nil
}

func (s *Store) AjouterDocument(portee, id, nom string, contenu io.Reader) (DocInfo, error) {
	dir, err := s.dossierDocuments(portee, id)
	if err != nil {
		return DocInfo{}, err
	}
	if nom, err = nomDocument(nom); err != nil {
		return DocInfo{}, err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return DocInfo{}, err
	}
	s.mu.Lock()
	final := nomLibre(dir, nom)
	s.mu.Unlock()
	tmp, err := os.CreateTemp(dir, ".tmp-upload-*")
	if err != nil {
		return DocInfo{}, err
	}
	n, err := io.Copy(tmp, contenu)
	if err == nil {
		err = tmp.Sync()
	}
	tmp.Close()
	if err != nil {
		os.Remove(tmp.Name())
		return DocInfo{}, err
	}
	if err := os.Rename(tmp.Name(), filepath.Join(dir, final)); err != nil {
		os.Remove(tmp.Name())
		return DocInfo{}, err
	}
	return DocInfo{final, n, time.Now().Format(time.RFC3339)}, nil
}

func (s *Store) cheminDocument(portee, id, nom string) (string, error) {
	dir, err := s.dossierDocuments(portee, id)
	if err != nil {
		return "", err
	}
	if nom, err = nomDocument(nom); err != nil {
		return "", err
	}
	p := filepath.Join(dir, nom)
	if _, err := os.Stat(p); err != nil {
		return "", ErrNotFound
	}
	return p, nil
}

func (a *API) routesDocuments(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/documents/{portee}/{id}", func(w http.ResponseWriter, r *http.Request) {
		l, err := a.store.ListDocuments(r.PathValue("portee"), r.PathValue("id"))
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, l)
	})
	mux.HandleFunc("POST /api/documents/{portee}/{id}", func(w http.ResponseWriter, r *http.Request) {
		nom, _ := url.QueryUnescape(r.Header.Get("X-Nom-Fichier"))
		corps := http.MaxBytesReader(w, r.Body, tailleMaxDocument)
		info, err := a.store.AjouterDocument(r.PathValue("portee"), r.PathValue("id"), nom, corps)
		if err != nil {
			var mbe *http.MaxBytesError
			if errors.As(err, &mbe) {
				err = errors.Join(errBadRequest, fmt.Errorf("fichier trop volumineux (50 Mo maximum)"))
			}
			writeErr(w, err)
			return
		}
		writeJSON(w, 201, info)
	})
	mux.HandleFunc("GET /api/documents/{portee}/{id}/{nom}", func(w http.ResponseWriter, r *http.Request) {
		p, err := a.store.cheminDocument(r.PathValue("portee"), r.PathValue("id"), r.PathValue("nom"))
		if err != nil {
			writeErr(w, err)
			return
		}
		nom := filepath.Base(p)
		if t := mime.TypeByExtension(strings.ToLower(filepath.Ext(nom))); t != "" {
			w.Header().Set("Content-Type", t)
		}
		disposition := "inline"
		if r.URL.Query().Has("telecharger") {
			disposition = "attachment"
		}
		w.Header().Set("Content-Disposition", mime.FormatMediaType(disposition, map[string]string{"filename": nom}))
		w.Header().Set("Content-Security-Policy", "sandbox")
		http.ServeFile(w, r, p)
	})
	mux.HandleFunc("DELETE /api/documents/{portee}/{id}/{nom}", func(w http.ResponseWriter, r *http.Request) {
		p, err := a.store.cheminDocument(r.PathValue("portee"), r.PathValue("id"), r.PathValue("nom"))
		if err == nil {
			err = os.Remove(p)
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	})
}
