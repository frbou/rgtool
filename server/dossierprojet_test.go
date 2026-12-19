package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func lire(t *testing.T, p string) string {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestDossierProjet(t *testing.T) {
	cle := t.TempDir()
	s := NewStore(filepath.Join(cle, "data"))

	// Projet d'avant cette version : documents dans data/projets/<id>/documents
	ancien := filepath.Join(s.Root, "projets", "2026-ancien", "documents")
	if err := os.MkdirAll(ancien, 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Write(Doc{"nom": "Ancien / test"}, "projets", "2026-ancien", "projet.json"); err != nil {
		t.Fatal(err)
	}
	os.WriteFile(filepath.Join(ancien, "plan.pdf"), []byte("%PDF"), 0o644)
	os.WriteFile(filepath.Join(ancien, "._plan.pdf"), []byte("x"), 0o644)
	s.CreerDossiersProjets()
	dir := filepath.Join(cle, "Projets", "2026 Ancien - test")
	if lire(t, filepath.Join(dir, "plan.pdf")) != "%PDF" {
		t.Fatal("document non déplacé")
	}
	if _, err := os.Stat(ancien); !os.IsNotExist(err) {
		t.Fatalf("ancien dossier encore là : %v", err)
	}

	// Nouveau projet du même nom : dossier distinct ; fichier déposé à la main vu par RG
	p, err := s.CreateProject(Doc{"nom": "Ancien / test", "debut": "2026-03-01"})
	if err != nil {
		t.Fatal(err)
	}
	id := p["id"].(string)
	dir2 := filepath.Join(cle, "Projets", "2026 Ancien - test (2)")
	if !estDossier(dir2) {
		t.Fatal("dossier du nouveau projet absent")
	}
	os.WriteFile(filepath.Join(dir2, "fiche.pdf"), []byte("a"), 0o644)
	os.WriteFile(filepath.Join(dir2, "Partage", "plan.pdf"), []byte("b"), 0o644)
	docs, err := s.ListDocuments("projets", id)
	if err != nil || len(docs) != 2 || docs[0].Nom != "fiche.pdf" || docs[0].Partage || !docs[1].Partage {
		t.Fatalf("documents : %v %v", docs, err)
	}
	// Nom unique pour tout le projet ; document partagé lisible
	if d, _ := s.AjouterDocument("projets", id, "plan.pdf", strings.NewReader("c")); d.Nom != "plan (2).pdf" {
		t.Fatalf("nom en double : %v", d)
	}
	if p, err := s.cheminDocument("projets", id, "plan.pdf"); err != nil || lire(t, p) != "b" {
		t.Fatalf("document partagé introuvable : %v", err)
	}

	// Projet renommé : le dossier garde son nom
	p["nom"] = "Autre nom"
	if _, err := s.Write(p, "projets", id, "projet.json"); err != nil {
		t.Fatal(err)
	}
	if d, _ := s.dossierProjet(id); d != dir2 {
		t.Fatalf("dossier après renommage : %s", d)
	}

	// Suppression définitive : dossier visible effacé, l'autre gardé
	if err := s.DeleteProject(id); err != nil {
		t.Fatal(err)
	}
	if estDossier(dir2) || !estDossier(dir) {
		t.Fatal("suppression : mauvais dossier effacé")
	}

	// Données hors de « data » (démo) : <données>/documents/<nom>
	demo := NewStore(filepath.Join(cle, "data-demo"))
	pd, err := demo.CreateProject(Doc{"nom": "Démo", "debut": "2027-01-01"})
	if err != nil {
		t.Fatal(err)
	}
	if d, _ := demo.dossierProjet(pd["id"].(string)); d != filepath.Join(cle, "data-demo", "documents", "2027 Démo") {
		t.Fatalf("dossier de la démo : %s", d)
	}
}

func TestMiroirDrive(t *testing.T) {
	cle, drive := t.TempDir(), t.TempDir()
	s := NewStore(filepath.Join(cle, "data"))
	p, err := s.CreateProject(Doc{"nom": "Festival", "debut": "2027-06-01"})
	if err != nil {
		t.Fatal(err)
	}
	id := p["id"].(string)
	if _, err := s.ajouterDocument("projets", id, "plan.pdf", strings.NewReader("v1"), true); err != nil {
		t.Fatal(err)
	}
	if _, err := s.AjouterDocument("projets", id, "contrat.pdf", strings.NewReader("privé")); err != nil {
		t.Fatal(err)
	}

	// Partage par dossier non réglé : rien n'est copié
	s.MiroirTous()
	if entries, _ := os.ReadDir(drive); len(entries) != 0 {
		t.Fatal("copie sans réglage")
	}

	if _, err := s.Write(Doc{"mode": "dossier", "chemins": map[string]any{nomOrdinateur(): drive}}, fichierReglagesSync); err != nil {
		t.Fatal(err)
	}
	cible := filepath.Join(drive, "RG", "2027 Festival")
	os.MkdirAll(cible, 0o755)
	os.WriteFile(filepath.Join(cible, "regie.pdf"), []byte("déposé"), 0o644) // déposé par un·e régisseur·euse
	if _, err := s.ajouterDocument("projets", id, "regie.pdf", strings.NewReader("de RG"), true); err != nil {
		t.Fatal(err)
	}
	s.MiroirTous()
	if lire(t, filepath.Join(cible, "plan.pdf")) != "v1" {
		t.Fatal("document non copié")
	}
	if lire(t, filepath.Join(cible, "regie.pdf")) != "déposé" {
		t.Fatal("fichier déposé écrasé")
	}
	if fichierExiste(filepath.Join(cible, "contrat.pdf")) {
		t.Fatal("document privé copié")
	}
	pa, _ := s.Read(defaultPartage, "projets", id, "partage.json")
	sy, _ := pa["sync"].(map[string]any)
	if sy["dossier"] != "2027 Festival" || sy["copies"].(map[string]any)["plan.pdf"] == nil {
		t.Fatalf("partage.json : %v", sy)
	}

	// Document modifié sur la clé : recopié ; supprimé : gardé côté Drive
	src := filepath.Join(cle, "Projets", "2027 Festival", "Partage", "plan.pdf")
	os.WriteFile(src, []byte("v2"), 0o644)
	plusTard := time.Now().Add(time.Minute)
	os.Chtimes(src, plusTard, plusTard)
	s.MiroirTous()
	if lire(t, filepath.Join(cible, "plan.pdf")) != "v2" {
		t.Fatal("modification non recopiée")
	}
	os.Remove(src)
	s.MiroirTous()
	if lire(t, filepath.Join(cible, "plan.pdf")) != "v2" {
		t.Fatal("copie Drive effacée")
	}

	// Partager puis ne plus partager : copie de RG retirée du Drive
	if _, err := s.changerPartage(id, "contrat.pdf", true); err != nil {
		t.Fatal(err)
	}
	s.MiroirTous()
	if lire(t, filepath.Join(cible, "contrat.pdf")) != "privé" {
		t.Fatal("document partagé non copié")
	}
	if d, err := s.changerPartage(id, "contrat.pdf", false); err != nil || d.Partage {
		t.Fatalf("ne plus partager : %v %v", d, err)
	}
	if fichierExiste(filepath.Join(cible, "contrat.pdf")) {
		t.Fatal("copie encore dans le Drive")
	}
	if !fichierExiste(filepath.Join(cle, "Projets", "2027 Festival", "contrat.pdf")) {
		t.Fatal("document perdu sur la clé")
	}

	// Copie supprimée dans le Drive : redevient privé sur la clé, pas recopiée
	s.changerPartage(id, "contrat.pdf", true)
	s.MiroirTous()
	os.Remove(filepath.Join(cible, "contrat.pdf"))
	s.MiroirTous()
	if fichierExiste(filepath.Join(cible, "contrat.pdf")) || !fichierExiste(filepath.Join(cle, "Projets", "2027 Festival", "contrat.pdf")) {
		t.Fatal("document supprimé dans le Drive : pas remis en privé")
	}
}
