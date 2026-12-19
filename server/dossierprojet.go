package main

import (
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Dossier visible de chaque projet, sur la clé à côté de data/ :
// <clé>/Projets/<année> <nom du projet>/. Les documents joints du projet y
// sont rangés ; un fichier déposé dedans depuis le Finder ou l'Explorateur
// apparaît dans RG. Projet → dossier : projets/<id>/dossier.json {nom}
// (le dossier garde son nom si le projet est renommé).
// Données hors d'un dossier « data » (démo, tests) : <données>/documents/<nom>,
// déjà exclu des sauvegardes et des restaurations.
//
// Seul le sous-dossier Partage/ contient ce qui peut être partagé avec les
// régisseurs. Partage par dossier synchronisé réglé (Google Drive, OneDrive…) :
// miroir de Partage/ dans <dossier synchronisé>/<racine>/<dossier du projet> —
// ajouts et modifications recopiés, un fichier déposé là-bas par quelqu'un
// d'autre n'est jamais écrasé ; seul « ne plus partager » retire la copie de RG.

const (
	fichierDossierProjet = "dossier.json"
	sousDossierPartage   = "Partage"
)

var verrouDossiers sync.Mutex

func (s *Store) racineProjets() string {
	if filepath.Base(s.Root) == "data" {
		return filepath.Join(filepath.Dir(s.Root), "Projets")
	}
	return s.path("documents")
}

// nomDossierProjet : « 2027 Nom du projet » (année tirée de l'identifiant).
func nomDossierProjet(id, nom string) string {
	nom = strings.TrimSpace(nom)
	if len(id) > 5 && id[4] == '-' && strings.Trim(id[:4], "0123456789") == "" && !strings.HasPrefix(nom, id[:4]) {
		nom = id[:4] + " " + nom
	}
	for utf8.RuneCountInString(nom) > 100 {
		_, n := utf8.DecodeLastRuneInString(nom)
		nom = nom[:len(nom)-n]
	}
	return nomDossierNC(nom)
}

// nomDossierEnregistre : nom lu dans dossier.json, "" s'il est absent ou invalide.
func (s *Store) nomDossierEnregistre(id string) string {
	d, err := s.Read(func() Doc { return Doc{} }, "projets", id, fichierDossierProjet)
	if err != nil {
		return ""
	}
	nom, _ := d["nom"].(string)
	if nom == "" || nomDossierNC(nom) != nom {
		return ""
	}
	return nom
}

// dossierProjet renvoie le dossier visible du projet, créé au besoin, et y
// range les documents de l'ancien emplacement (data/projets/<id>/documents).
func (s *Store) dossierProjet(id string) (string, error) {
	if !s.projectExists(id) {
		return "", ErrNotFound
	}
	verrouDossiers.Lock()
	defer verrouDossiers.Unlock()
	racine := s.racineProjets()
	nom := s.nomDossierEnregistre(id)
	if nom == "" {
		p, err := s.Read(nil, "projets", id, "projet.json")
		if err != nil {
			return "", err
		}
		nom = s.nomDossierLibre(racine, id, nomDossierProjet(id, fmt.Sprint(p["nom"])))
		d, err := s.Read(func() Doc { return Doc{} }, "projets", id, fichierDossierProjet)
		if err != nil {
			return "", err
		}
		d["nom"] = nom
		if _, err := s.Write(d, "projets", id, fichierDossierProjet); err != nil {
			return "", err
		}
	}
	dir := filepath.Join(racine, nom)
	if err := os.MkdirAll(filepath.Join(dir, sousDossierPartage), 0o755); err != nil {
		return "", err
	}
	if err := deplacerDocuments(s.path("projets", id, "documents"), dir); err != nil {
		log.Printf("documents du projet %s non déplacés : %v", id, err)
	}
	return dir, nil
}

// nomDossierLibre : base, sinon « base (2) »… parmi les noms non pris par un
// autre projet. Un dossier existant non attribué est repris (restauration
// d'une sauvegarde plus ancienne, dossier créé à la main).
func (s *Store) nomDossierLibre(racine, id, base string) string {
	pris := map[string]bool{}
	if entries, err := os.ReadDir(s.projectsDir()); err == nil {
		for _, e := range entries {
			if e.IsDir() && e.Name() != id && validID.MatchString(e.Name()) {
				if n := s.nomDossierEnregistre(e.Name()); n != "" {
					pris[strings.ToLower(n)] = true
				}
			}
		}
	}
	for i := 1; ; i++ {
		essai := base
		if i > 1 {
			essai = fmt.Sprintf("%s (%d)", base, i)
		}
		if !pris[strings.ToLower(essai)] {
			return essai
		}
	}
}

// deplacerDocuments vide l'ancien dossier des documents dans le nouveau
// (renommage, sinon copie puis effacement), puis le retire.
func deplacerDocuments(ancien, dir string) error {
	entries, err := os.ReadDir(ancien)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, e := range entries {
		n := e.Name()
		src := filepath.Join(ancien, n)
		if e.IsDir() {
			continue
		}
		if strings.HasPrefix(n, ".") {
			os.Remove(src) // ._ de l'exFAT, .DS_Store, temporaires : sans valeur
			continue
		}
		dst := filepath.Join(dir, nomLibre(dir, n))
		if err := os.Rename(src, dst); err != nil {
			if err := copierFichier(src, dst); err != nil {
				return err
			}
			if err := os.Remove(src); err != nil {
				return err
			}
		}
	}
	os.Remove(ancien) // au mieux : reste en place s'il contient encore un sous-dossier
	return nil
}

func copierFichier(src, dst string) error {
	f, err := os.Open(src)
	if err != nil {
		return err
	}
	defer f.Close()
	if err := ecrireFichier(dst, f); err != nil {
		return err
	}
	if st, err := f.Stat(); err == nil {
		os.Chtimes(dst, st.ModTime(), st.ModTime()) // au mieux : garde la date d'origine
	}
	return nil
}

// dossierProjetExistant : chemin du dossier visible s'il a déjà été attribué ("" sinon).
func (s *Store) dossierProjetExistant(id string) string {
	if nom := s.nomDossierEnregistre(id); nom != "" {
		return filepath.Join(s.racineProjets(), nom)
	}
	return ""
}

// CreerDossiersProjets : un dossier pour chaque projet existant (au démarrage).
func (s *Store) CreerDossiersProjets() {
	entries, err := os.ReadDir(s.projectsDir())
	if err != nil {
		return
	}
	for _, e := range entries {
		if e.IsDir() && s.projectExists(e.Name()) {
			if _, err := s.dossierProjet(e.Name()); err != nil {
				log.Printf("dossier du projet %s impossible : %v", e.Name(), err)
			}
		}
	}
}

// --- Miroir vers le dossier synchronisé ---

var (
	verrouMiroir    sync.Mutex
	declencheMiroir = make(chan struct{}, 1)
)

// signalerMiroir demande une recopie prochaine (document ajouté, projet créé).
func signalerMiroir() {
	select {
	case declencheMiroir <- struct{}{}:
	default:
	}
}

// DemarrerMiroir recopie au démarrage, toutes les 2 minutes (fichiers déposés
// à la main dans le dossier de la clé) et après chaque ajout dans RG.
func (s *Store) DemarrerMiroir() {
	go func() {
		t := time.NewTicker(2 * time.Minute)
		defer t.Stop()
		for {
			s.MiroirTous()
			select {
			case <-t.C:
			case <-declencheMiroir:
				time.Sleep(time.Second) // regroupe les envois de plusieurs fichiers
			}
		}
	}()
}

func (s *Store) MiroirTous() {
	reg := s.reglagesSync()
	if m, _ := reg["mode"].(string); m != "dossier" {
		s.miroirNCTous() // mode par défaut : Nextcloud (miroirnc.go)
		return
	}
	if !estDossier(cheminSyncPoste(reg)) {
		return
	}
	entries, err := os.ReadDir(s.projectsDir())
	if err != nil {
		return
	}
	for _, e := range entries {
		if e.IsDir() && s.projectExists(e.Name()) {
			if err := s.miroirProjet(e.Name(), reg); err != nil {
				log.Printf("copie du projet %s vers le dossier synchronisé : %v", e.Name(), err)
			}
		}
	}
}

// cheminMiroir : dossier synchronisé du projet ("" si le partage par dossier
// n'est pas réglé sur cet ordinateur).
func (s *Store) cheminMiroir(id string, reg Doc) string {
	ch := cheminSyncPoste(reg)
	if m, _ := reg["mode"].(string); m != "dossier" || !estDossier(ch) {
		return ""
	}
	p, err := s.Read(defaultPartage, "projets", id, "partage.json")
	if err != nil {
		return ""
	}
	sy, _ := p["sync"].(map[string]any)
	nom, _ := sy["dossier"].(string)
	if nom == "" {
		nom = s.nomDossierEnregistre(id)
	}
	if nom == "" {
		return ""
	}
	return filepath.Join(ch, racineSync(reg), nom)
}

func (s *Store) miroirProjet(id string, reg Doc) error {
	verrouMiroir.Lock()
	defer verrouMiroir.Unlock()
	if _, err := s.dossierProjet(id); err != nil {
		return err
	}
	cible := s.cheminMiroir(id, reg)
	if cible == "" {
		return nil
	}
	p, err := s.Read(defaultPartage, "projets", id, "partage.json")
	if err != nil {
		return err
	}
	sy, _ := p["sync"].(map[string]any)
	copies, _ := sy["copies"].(map[string]any)
	docs, err := s.ListDocuments("projets", id)
	if err != nil {
		return err
	}
	nouvelles := map[string]string{}
	retires := []string{}
	existait := estDossier(cible)
	for _, d := range docs {
		if !d.Partage {
			continue // privé : reste sur la clé
		}
		if err := os.MkdirAll(cible, 0o755); err != nil {
			return err
		}
		dst := filepath.Join(cible, d.Nom)
		deja, deRG := copies[d.Nom].(string)
		if fichierExiste(dst) && (!deRG || deja == d.Date) {
			continue // à jour, ou déposé là-bas par quelqu'un d'autre : jamais écrasé
		}
		if existait && deRG && deja == d.Date && !fichierExiste(dst) {
			// Copie supprimée dans le service : retiré du partage → privé sur la clé
			if err := s.rendrePrive(id, d.Nom); err != nil {
				return err
			}
			retires = append(retires, d.Nom)
			continue
		}
		src, err := s.cheminDocument("projets", id, d.Nom)
		if err != nil {
			continue
		}
		if err := copierFichier(src, dst); err != nil {
			return err
		}
		nouvelles[d.Nom] = d.Date
	}
	nom := filepath.Base(cible)
	if len(nouvelles) == 0 && len(retires) == 0 {
		return nil
	}
	verrouSync.Lock()
	defer verrouSync.Unlock()
	p, err = s.Read(defaultPartage, "projets", id, "partage.json")
	if err != nil {
		return err
	}
	sy, _ = p["sync"].(map[string]any)
	if sy == nil {
		sy = map[string]any{}
	}
	if d, _ := sy["dossier"].(string); d == "" {
		sy["dossier"] = nom
	}
	copies, _ = sy["copies"].(map[string]any)
	if copies == nil {
		copies = map[string]any{}
	}
	for k, v := range nouvelles {
		copies[k] = v
	}
	for _, k := range retires {
		delete(copies, k)
	}
	sy["copies"] = copies
	p["sync"] = sy
	_, err = s.Write(p, "projets", id, "partage.json")
	return err
}

// rendrePrive : document de Partage/ remis à la racine du dossier du projet
// (privé), sans toucher au service en ligne — sa copie y a déjà disparu.
func (s *Store) rendrePrive(id, nom string) error {
	dir, err := s.dossierProjet(id)
	if err != nil {
		return err
	}
	src := filepath.Join(dir, sousDossierPartage, nom)
	if !fichierExiste(src) {
		return nil
	}
	s.mu.Lock()
	dst := filepath.Join(dir, nomLibre(dir, nom))
	s.mu.Unlock()
	log.Printf("projet %s : un document partagé a été retiré du service en ligne, il redevient privé sur la clé", id)
	return os.Rename(src, dst)
}

func (a *API) routesDossierProjet(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/projets/{id}/dossier", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		dir, err := a.store.dossierProjet(id)
		if err != nil {
			writeErr(w, err)
			return
		}
		reg := a.store.reglagesSync()
		ch := a.store.cheminMiroir(id, reg)
		service := nomsServices[serviceDe(ch)]
		if m, _ := reg["mode"].(string); m != "dossier" {
			ch, service = a.store.cheminMiroirNC(id), "Nextcloud"
		}
		rel, err := filepath.Rel(filepath.Dir(a.store.Root), dir)
		if err != nil {
			rel = dir
		}
		writeJSON(w, 200, map[string]any{
			"chemin": dir, "relatif": rel, "miroir": ch, "service": service,
		})
	})
	// Partager (→ Partage/) ou ne plus partager (→ dossier du projet) un document.
	// Ne plus partager retire aussi la copie de RG du dossier synchronisé, si
	// personne ne l'a modifiée là-bas.
	mux.HandleFunc("POST /api/projets/{id}/documents/{nom}/partage", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		in, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		partager, _ := in["partage"].(bool)
		d, err := a.store.changerPartage(id, r.PathValue("nom"), partager)
		if err != nil {
			writeErr(w, err)
			return
		}
		signalerMiroir()
		writeJSON(w, 200, d)
	})
	mux.HandleFunc("POST /api/projets/{id}/dossier/ouvrir", func(w http.ResponseWriter, r *http.Request) {
		dir, err := a.store.dossierProjet(r.PathValue("id"))
		if err == nil {
			err = ouvrirDansExplorateur(dir)
		}
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	})
}

// changerPartage déplace un document entre le dossier du projet et Partage/.
func (s *Store) changerPartage(id, nom string, partager bool) (DocInfo, error) {
	dir, err := s.dossierProjet(id)
	if err != nil {
		return DocInfo{}, err
	}
	if nom, err = nomDocument(nom); err != nil {
		return DocInfo{}, err
	}
	src, dst := filepath.Join(dir, nom), filepath.Join(dir, sousDossierPartage, nom)
	if !partager {
		src, dst = dst, src
	}
	if !fichierExiste(src) {
		if fichierExiste(dst) {
			return docInfo(dst, partager)
		}
		return DocInfo{}, ErrNotFound
	}
	if fichierExiste(dst) {
		return DocInfo{}, errors.Join(errBadRequest, fmt.Errorf("« %s » existe déjà de l'autre côté", nom))
	}
	if err := os.Rename(src, dst); err != nil {
		return DocInfo{}, err
	}
	if !partager {
		s.retirerCopieMiroir(id, nom)
		s.retirerCopieNC(id, nom)
	}
	return docInfo(dst, partager)
}

func docInfo(p string, partage bool) (DocInfo, error) {
	st, err := os.Stat(p)
	if err != nil {
		return DocInfo{}, err
	}
	return DocInfo{filepath.Base(p), st.Size(), st.ModTime().Format(time.RFC3339), partage}, nil
}

// retirerCopieMiroir efface du dossier synchronisé la copie faite par RG, si
// elle n'a pas été modifiée là-bas depuis (taille et date d'origine gardées
// par copierFichier) ; au mieux, sans erreur.
func (s *Store) retirerCopieMiroir(id, nom string) {
	verrouMiroir.Lock()
	defer verrouMiroir.Unlock()
	cible := s.cheminMiroir(id, s.reglagesSync())
	if cible == "" {
		return
	}
	verrouSync.Lock()
	defer verrouSync.Unlock()
	p, err := s.Read(defaultPartage, "projets", id, "partage.json")
	if err != nil {
		return
	}
	sy, _ := p["sync"].(map[string]any)
	copies, _ := sy["copies"].(map[string]any)
	date, deRG := copies[nom].(string)
	if !deRG {
		return
	}
	dst := filepath.Join(cible, nom)
	if st, err := os.Stat(dst); err == nil && st.ModTime().Format(time.RFC3339) == date {
		if err := os.Remove(dst); err != nil {
			log.Printf("copie partagée non retirée (projet %s) : %v", id, err)
			return
		}
	}
	delete(copies, nom)
	s.Write(p, "projets", id, "partage.json") // au mieux : la copie est déjà retirée
}
