package main

import (
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

// accents : lettres accentuées du français et quelques ligatures (sans dépendance externe).
var accents = map[rune]string{
	'à': "a", 'â': "a", 'ä': "a", 'á': "a", 'ã': "a", 'å': "a",
	'ç': "c", 'é': "e", 'è': "e", 'ê': "e", 'ë': "e",
	'î': "i", 'ï': "i", 'í': "i", 'ì': "i", 'ñ': "n",
	'ô': "o", 'ö': "o", 'ó': "o", 'ò': "o", 'õ': "o", 'ø': "o",
	'ù': "u", 'û': "u", 'ü': "u", 'ú': "u", 'ÿ': "y",
	'œ': "oe", 'æ': "ae", 'ß': "ss",
}

var validID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,79}$`)

// slugify transforme « Aux confins de l'univers » en « aux-confins-de-l-univers ».
func slugify(s string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(s) {
		if rep, ok := accents[r]; ok {
			b.WriteString(rep)
			dash = false
			continue
		}
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
			dash = false
		default:
			if !dash && b.Len() > 0 {
				b.WriteByte('-')
				dash = true
			}
		}
	}
	out := strings.Trim(b.String(), "-")
	if len(out) > 60 {
		out = strings.Trim(out[:60], "-")
	}
	if out == "" {
		out = "projet"
	}
	return out
}

func (s *Store) projectsDir() string { return s.path("projets") }

func (s *Store) ListProjects() ([]Doc, error) {
	entries, err := os.ReadDir(s.projectsDir())
	if errors.Is(err, os.ErrNotExist) {
		return []Doc{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := []Doc{}
	for _, e := range entries {
		if !e.IsDir() || !validID.MatchString(e.Name()) {
			continue
		}
		d, err := s.Read(nil, "projets", e.Name(), "projet.json")
		if err != nil {
			continue // dossier sans projet.json : ignoré
		}
		d["id"] = e.Name()
		out = append(out, d)
	}
	sort.Slice(out, func(i, j int) bool {
		di, _ := out[i]["debut"].(string)
		dj, _ := out[j]["debut"].(string)
		return di > dj
	})
	return out, nil
}

func (s *Store) uniqueProjectID(base string) string {
	id := base
	for n := 2; ; n++ {
		if _, err := os.Stat(filepath.Join(s.projectsDir(), id)); errors.Is(err, os.ErrNotExist) {
			return id
		}
		id = fmt.Sprintf("%s-%d", base, n)
	}
}

func (s *Store) CreateProject(in Doc) (Doc, error) {
	nom, _ := in["nom"].(string)
	nom = strings.TrimSpace(nom)
	if nom == "" {
		return nil, errors.New("le nom du projet est obligatoire")
	}
	year := time.Now().Format("2006")
	if debut, _ := in["debut"].(string); len(debut) >= 4 {
		year = debut[:4]
	}
	s.mu.Lock()
	id := s.uniqueProjectID(year + "-" + slugify(nom))
	if err := os.MkdirAll(filepath.Join(s.projectsDir(), id), 0o755); err != nil {
		s.mu.Unlock()
		return nil, err
	}
	s.mu.Unlock()
	d := Doc{
		"nom": nom, "structure": "", "statut": "Option", "debut": "", "fin": "",
		"couleur": "#b8452f", "lieux": []any{}, "contacts": []any{}, "notes": "",
		"cree": time.Now().Format(time.RFC3339),
	}
	for k, v := range in {
		if k != "id" && k != "rev" && k != "schema" {
			d[k] = v
		}
	}
	d["nom"] = nom
	d["rev"] = 0
	saved, err := s.Write(d, "projets", id, "projet.json")
	if err != nil {
		return nil, err
	}
	saved["id"] = id
	if _, err := s.dossierProjet(id); err != nil {
		log.Printf("dossier du projet %s impossible : %v", id, err)
	}
	signalerMiroir()
	return saved, nil
}

// DuplicateProject copie un projet (planning, équipe, tâches, logistique)
// sous un nouveau nom. Les documents joints, le pointage (heures réelles),
// les notes, le journal de bord, le partage Nextcloud et les signalements VHSS ne sont pas copiés.
func (s *Store) DuplicateProject(srcID, nom string) (Doc, error) {
	src, err := s.Read(nil, "projets", srcID, "projet.json")
	if err != nil {
		return nil, err
	}
	copyDoc := Doc{}
	for k, v := range src {
		copyDoc[k] = v
	}
	if strings.TrimSpace(nom) == "" {
		nom = fmt.Sprint(src["nom"]) + " (copie)"
	}
	copyDoc["nom"] = nom
	copyDoc["statut"] = "Option"
	delete(copyDoc, "cree")
	dst, err := s.CreateProject(copyDoc)
	if err != nil {
		return nil, err
	}
	dstID := dst["id"].(string)
	for name := range projectFiles {
		if name == "pointage" || name == "notes" || name == "journal" || name == "partage" {
			continue
		}
		d, err := s.Read(nil, "projets", srcID, name+".json")
		if err != nil {
			continue
		}
		d["rev"] = 0
		if name == "vhss" { // réglages de la procédure seulement, jamais les signalements
			d["items"] = []any{}
		}
		if name == "prestations" { // budget et réglages seulement : devis, commandes et factures sont propres au projet
			d["items"] = []any{}
		}
		if _, err := s.Write(d, "projets", dstID, name+".json"); err != nil {
			return nil, err
		}
	}
	return dst, nil
}

func (s *Store) projectExists(id string) bool {
	if !validID.MatchString(id) {
		return false
	}
	_, err := os.Stat(filepath.Join(s.projectsDir(), id, "projet.json"))
	return err == nil
}

// DeleteProject efface définitivement le dossier du projet (fichiers) et son
// dossier visible sur la clé (documents joints) ; la copie dans le dossier
// synchronisé (Drive…) est gardée. Le dossier est d'abord renommé
// (effacement atomique vu des autres requêtes), puis supprimé.
func (s *Store) DeleteProject(id string) error {
	if !s.projectExists(id) {
		return ErrNotFound
	}
	visible := s.dossierProjetExistant(id)
	s.mu.Lock()
	defer s.mu.Unlock()
	dir := filepath.Join(s.projectsDir(), id)
	tmp := filepath.Join(s.projectsDir(), ".tmp-suppr-"+id)
	if err := os.Rename(dir, tmp); err != nil {
		return err
	}
	s.dirty = true
	if visible != "" {
		if err := os.RemoveAll(visible); err != nil {
			log.Printf("dossier du projet %s non effacé : %v", id, err)
		}
	}
	return os.RemoveAll(tmp)
}
