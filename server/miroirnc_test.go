package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMiroirNextcloud(t *testing.T) {
	f := nouveauNCFactice()
	defer f.srv.Close()
	cle := t.TempDir()
	s := NewStore(filepath.Join(cle, "data"))
	b, _ := json.Marshal(ncReglages{URL: f.srv.URL, Login: "fred", MotDePasse: "mdp-app", UserID: "fred"})
	os.MkdirAll(s.Root, 0o755)
	os.WriteFile(s.path(ncFichier), b, 0o600)
	contenu := func(p string) (string, bool) {
		f.mu.Lock()
		defer f.mu.Unlock()
		c, ok := f.fichiers[p]
		return string(c), ok
	}

	p, err := s.CreateProject(Doc{"nom": "Tournée", "debut": "2027-02-01"})
	if err != nil {
		t.Fatal(err)
	}
	id := p["id"].(string)
	s.AjouterDocument("projets", id, "contrat.pdf", strings.NewReader("privé"))
	s.MiroirTous()
	if _, ok := contenu("RG/2027 Tournée"); ok {
		t.Fatal("dossier Nextcloud créé sans document partagé")
	}

	s.ajouterDocument("projets", id, "fiche.pdf", strings.NewReader("v1"), true)
	s.MiroirTous()
	if c, _ := contenu("RG/2027 Tournée/fiche.pdf"); c != "v1" {
		t.Fatalf("document partagé non envoyé : %q", c)
	}
	if _, ok := contenu("RG/2027 Tournée/contrat.pdf"); ok {
		t.Fatal("document privé envoyé")
	}

	// Fichier déposé par un·e régisseur·euse : jamais remplacé
	f.mu.Lock()
	f.fichiers["RG/2027 Tournée/plan.pdf"] = []byte("régie")
	f.mu.Unlock()
	s.ajouterDocument("projets", id, "plan.pdf", strings.NewReader("RG"), true)
	// Document modifié sur la clé : renvoyé (même nom, pas de « fiche 2.pdf »)
	src := filepath.Join(cle, "Projets", "2027 Tournée", "Partage", "fiche.pdf")
	os.WriteFile(src, []byte("v2"), 0o644)
	plusTard := time.Now().Add(time.Minute)
	os.Chtimes(src, plusTard, plusTard)
	s.MiroirTous()
	if c, _ := contenu("RG/2027 Tournée/plan.pdf"); c != "régie" {
		t.Fatal("fichier déposé remplacé")
	}
	if c, _ := contenu("RG/2027 Tournée/fiche.pdf"); c != "v2" {
		t.Fatalf("modification non renvoyée : %q", c)
	}
	if _, ok := contenu("RG/2027 Tournée/fiche 2.pdf"); ok {
		t.Fatal("copie en double")
	}

	// Ne plus partager : copie retirée de Nextcloud, document gardé sur la clé
	if _, err := s.changerPartage(id, "fiche.pdf", false); err != nil {
		t.Fatal(err)
	}
	if _, ok := contenu("RG/2027 Tournée/fiche.pdf"); ok {
		t.Fatal("copie encore sur Nextcloud")
	}
	if !fichierExiste(filepath.Join(cle, "Projets", "2027 Tournée", "fiche.pdf")) {
		t.Fatal("document perdu sur la clé")
	}

	// Copie supprimée directement sur Nextcloud : redevient privé sur la clé
	s.changerPartage(id, "fiche.pdf", true)
	s.MiroirTous()
	f.mu.Lock()
	delete(f.fichiers, "RG/2027 Tournée/fiche.pdf")
	f.mu.Unlock()
	s.MiroirTous()
	if !fichierExiste(filepath.Join(cle, "Projets", "2027 Tournée", "fiche.pdf")) || fichierExiste(src) {
		t.Fatal("document supprimé sur Nextcloud resté dans Partage")
	}
	if _, ok := contenu("RG/2027 Tournée/fiche.pdf"); ok {
		t.Fatal("copie renvoyée sur Nextcloud")
	}
}
