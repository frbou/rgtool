package main

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

// Taille maximale d'une sauvegarde à restaurer (archive et contenu décompressé).
// Les sauvegardes ne contiennent pas les documents joints : quelques Mo d'ordinaire.
const tailleMaxSauvegarde = 300 << 20

var nomSauvegardeValide = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.zip$`)

// DossierSauvegardes renvoie le chemin de data/_backups (créé s'il manque).
func (s *Store) DossierSauvegardes() (string, error) {
	dir := s.path(backupDirName)
	return dir, os.MkdirAll(dir, 0o755)
}

// cheminSauvegarde valide le nom d'une sauvegarde et renvoie son chemin.
func (s *Store) cheminSauvegarde(nom string) (string, error) {
	if !nomSauvegardeValide.MatchString(nom) {
		return "", errors.Join(errBadRequest, fmt.Errorf("nom de sauvegarde invalide"))
	}
	p := s.path(backupDirName, nom)
	if _, err := os.Stat(p); err != nil {
		return "", ErrNotFound
	}
	return p, nil
}

// fichiersArchive lit une sauvegarde zip en mémoire et renvoie ses fichiers
// (chemin relatif à data/ → contenu). Rien n'est écrit tant que tout n'est pas lu.
// Une archive du dossier data/ lui-même (data/config.json…) est acceptée.
func fichiersArchive(archive []byte) (map[string][]byte, error) {
	zr, err := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if err != nil {
		return nil, errors.Join(errBadRequest, fmt.Errorf("ce fichier n'est pas une archive zip lisible"))
	}
	// Préfixe : dossier qui contient config.json le moins profond
	prefixe, trouve := "", false
	for _, f := range zr.File {
		n := path.Clean(strings.TrimPrefix(f.Name, "./"))
		if path.Base(n) != "config.json" || strings.Contains(n, "__MACOSX") {
			continue
		}
		p := strings.TrimSuffix(n, "config.json")
		if !trouve || len(p) < len(prefixe) {
			prefixe, trouve = p, true
		}
	}
	if !trouve {
		return nil, errors.Join(errBadRequest, fmt.Errorf("ce zip n'est pas une sauvegarde RG (config.json absent)"))
	}
	out := map[string][]byte{}
	var total int64
	for _, f := range zr.File {
		if f.FileInfo().IsDir() {
			continue
		}
		n := path.Clean(strings.TrimPrefix(f.Name, "./"))
		if !strings.HasPrefix(n, prefixe) {
			continue
		}
		rel := strings.TrimPrefix(n, prefixe)
		if !cheminRestaurable(rel) {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return nil, err
		}
		b, err := io.ReadAll(io.LimitReader(rc, tailleMaxSauvegarde-total+1))
		rc.Close()
		if err != nil {
			return nil, fmt.Errorf("%s illisible dans l'archive : %w", rel, err)
		}
		total += int64(len(b))
		if total > tailleMaxSauvegarde {
			return nil, errors.Join(errBadRequest, fmt.Errorf("sauvegarde trop volumineuse"))
		}
		out[rel] = b
	}
	return out, nil
}

// cheminRestaurable : chemin relatif sûr, hors sauvegardes, documents joints,
// verrou et fichiers parasites du Mac.
func cheminRestaurable(rel string) bool {
	if rel == "" || rel == "." || path.IsAbs(rel) || rel == ".." || strings.HasPrefix(rel, "../") || strings.ContainsAny(rel, `\:`) {
		return false
	}
	for _, part := range strings.Split(rel, "/") {
		if part == backupDirName || part == "documents" || part == "__MACOSX" || part == ".DS_Store" || strings.HasPrefix(part, "._") || strings.HasPrefix(part, ".tmp-") {
			return false
		}
	}
	return rel != lockFileName
}

// Restaurer remplace les données par celles de la sauvegarde : fichiers de
// l'archive réécrits, fichiers absents de l'archive supprimés. Les documents
// joints (jamais sauvegardés), les sauvegardes et le verrou sont laissés en place.
func (s *Store) Restaurer(archive []byte) error {
	fichiers, err := fichiersArchive(archive)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	// 1. Fichiers actuels absents de la sauvegarde
	var aSupprimer []string
	err = filepath.Walk(s.Root, func(p string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(s.Root, p)
		rel = filepath.ToSlash(rel)
		if info.IsDir() {
			if rel != "." && (info.Name() == backupDirName || info.Name() == "documents") {
				return filepath.SkipDir
			}
			return nil
		}
		if _, garde := fichiers[rel]; !garde && cheminRestaurable(rel) {
			aSupprimer = append(aSupprimer, p)
		}
		return nil
	})
	if err != nil {
		return err
	}
	// 2. Écriture des fichiers de la sauvegarde (chacun de façon atomique)
	for rel, b := range fichiers {
		cible := s.path(filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(cible), 0o755); err != nil {
			return err
		}
		if err := writeAtomic(cible, b); err != nil {
			return fmt.Errorf("%s : %w", rel, err)
		}
	}
	for _, p := range aSupprimer {
		if err := os.Remove(p); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	s.reinitialiserCoffre()
	s.dirty = true
	return nil
}

// reinitialiserCoffre relit l'état du chiffrement après une restauration :
// la clé en mémoire est gardée seulement si elle ouvre le fichier restauré
// (sinon l'annuaire est verrouillé et la phrase de la sauvegarde est demandée).
// Appelée sous s.mu.
func (s *Store) reinitialiserCoffre() {
	ancienne := s.coffre.cle
	s.coffre = coffre{}
	b, err := os.ReadFile(s.path(fichierChiffre))
	if err != nil {
		return
	}
	env := lireEnveloppe(b)
	if env == nil {
		return
	}
	s.coffre = coffre{actif: true, sel: env.Sel, iter: env.Iterations}
	if ancienne != nil {
		if _, err := ouvrir(ancienne, env); err == nil {
			s.coffre.cle = ancienne
		}
	}
}

func (a *API) routesSauvegardes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/sauvegardes/emplacement", func(w http.ResponseWriter, r *http.Request) {
		dir, err := a.store.DossierSauvegardes()
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]string{"chemin": dir})
	})
	mux.HandleFunc("POST /api/sauvegardes/emplacement/ouvrir", func(w http.ResponseWriter, r *http.Request) {
		dir, err := a.store.DossierSauvegardes()
		if err == nil {
			err = ouvrirDansExplorateur(dir)
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]string{"chemin": dir})
	})
	mux.HandleFunc("GET /api/sauvegardes/{nom}", func(w http.ResponseWriter, r *http.Request) {
		p, err := a.store.cheminSauvegarde(r.PathValue("nom"))
		if err != nil {
			writeErr(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", `attachment; filename="RG-sauvegarde-`+r.PathValue("nom")+`"`)
		http.ServeFile(w, r, p)
	})
	// Restaurer : ?nom= (sauvegarde de data/_backups) ou zip envoyé dans le corps.
	// Une sauvegarde de l'état actuel est faite juste avant.
	mux.HandleFunc("POST /api/sauvegardes/restaurer", func(w http.ResponseWriter, r *http.Request) {
		var archive []byte
		var err error
		if nom := r.URL.Query().Get("nom"); nom != "" {
			var p string
			if p, err = a.store.cheminSauvegarde(nom); err == nil {
				archive, err = os.ReadFile(p)
			}
		} else {
			archive, err = io.ReadAll(http.MaxBytesReader(w, r.Body, tailleMaxSauvegarde))
			var mbe *http.MaxBytesError
			if errors.As(err, &mbe) {
				err = errors.Join(errBadRequest, fmt.Errorf("sauvegarde trop volumineuse"))
			}
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		if _, err := fichiersArchive(archive); err != nil {
			writeErr(w, err)
			return
		}
		avant, err := a.backupFn()
		if err != nil {
			writeErr(w, fmt.Errorf("sauvegarde de l'état actuel impossible, restauration annulée : %w", err))
			return
		}
		if err := a.store.Restaurer(archive); err != nil {
			writeErr(w, fmt.Errorf("restauration interrompue (état d'avant dans %s) : %w", avant, err))
			return
		}
		// Sauvegarde ancienne : mise au format de cette version
		if err := migrerConfig(a.store); err != nil {
			writeErr(w, fmt.Errorf("données restaurées, mais migration de la configuration impossible : %w", err))
			return
		}
		migrerDonnees(a.store)
		writeJSON(w, 200, map[string]any{"ok": true, "sauvegardeAvant": avant, "securite": a.store.Securite()})
	})
}
