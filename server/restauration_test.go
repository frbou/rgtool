package main

import (
	"archive/zip"
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func requete(t *testing.T, h http.Handler, methode, url string, corps []byte) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(methode, url, bytes.NewReader(corps))
	r.Host = "127.0.0.1:8765"
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestRestaurerSauvegarde(t *testing.T) {
	s := NewStore(t.TempDir())
	a := &API{store: s, quit: make(chan struct{}, 1), backupFn: func() (string, error) { return s.Backup(5) }}
	h := a.routes(fstest.MapFS{"index.html": {Data: []byte("<html>")}})
	if _, err := s.Write(Doc{"identite": map[string]any{"nom": "Avant"}}, "config.json"); err != nil {
		t.Fatal(err)
	}
	nom, err := s.Backup(5)
	if err != nil {
		t.Fatal(err)
	}

	// Après la sauvegarde : config modifiée, nouveau projet avec un document joint
	time.Sleep(1100 * time.Millisecond) // noms de sauvegarde à la seconde
	cfg, _ := s.Read(nil, "config.json")
	cfg["identite"] = map[string]any{"nom": "Après"}
	if _, err := s.Write(cfg, "config.json"); err != nil {
		t.Fatal(err)
	}
	p, err := s.CreateProject(Doc{"nom": "Nouveau", "debut": "2027-01-10"})
	if err != nil {
		t.Fatal(err)
	}
	doc := filepath.Join(s.Root, "projets", p["id"].(string), "documents", "plan.pdf")
	os.MkdirAll(filepath.Dir(doc), 0o755)
	os.WriteFile(doc, []byte("%PDF"), 0o644)

	// Téléchargement
	w := requete(t, h, "GET", "/api/sauvegardes/"+nom, nil)
	if w.Code != 200 || !strings.Contains(w.Header().Get("Content-Disposition"), nom) {
		t.Fatalf("téléchargement : %d %s", w.Code, w.Header())
	}
	zipTelecharge := w.Body.Bytes()
	if w := requete(t, h, "GET", "/api/sauvegardes/..%2Fconfig.json", nil); w.Code == 200 {
		t.Fatal("nom invalide accepté")
	}

	// Restauration depuis la liste
	w = requete(t, h, "POST", "/api/sauvegardes/restaurer?nom="+nom, nil)
	if w.Code != 200 {
		t.Fatalf("restauration : %d %s", w.Code, w.Body)
	}
	cfg, _ = s.Read(nil, "config.json")
	if cfg["identite"].(map[string]any)["nom"] != "Avant" {
		t.Fatalf("config non restaurée : %v", cfg["identite"])
	}
	if _, err := os.Stat(filepath.Join(s.Root, "projets", p["id"].(string), "projet.json")); !os.IsNotExist(err) {
		t.Fatal("projet créé après la sauvegarde encore présent")
	}
	if _, err := os.Stat(doc); err != nil {
		t.Fatal("document joint effacé par la restauration")
	}
	if len(s.ListBackups()) != 2 {
		t.Fatalf("sauvegarde de l'état d'avant absente : %v", s.ListBackups())
	}

	// Restauration d'un zip envoyé (celui téléchargé), après une nouvelle modification
	cfg["identite"] = map[string]any{"nom": "Encore"}
	s.Write(cfg, "config.json")
	if w := requete(t, h, "POST", "/api/sauvegardes/restaurer", zipTelecharge); w.Code != 200 {
		t.Fatalf("restauration d'un fichier : %d %s", w.Code, w.Body)
	}
	cfg, _ = s.Read(nil, "config.json")
	if cfg["identite"].(map[string]any)["nom"] != "Avant" {
		t.Fatal("fichier envoyé non restauré")
	}

	// Archive qui n'est pas une sauvegarde RG, ou qui sort du dossier
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	f, _ := zw.Create("../evasion.json")
	f.Write([]byte("{}"))
	zw.Close()
	if w := requete(t, h, "POST", "/api/sauvegardes/restaurer", buf.Bytes()); w.Code != 400 {
		t.Fatalf("zip sans config.json accepté : %d", w.Code)
	}
	if w := requete(t, h, "POST", "/api/sauvegardes/restaurer", []byte("pas un zip")); w.Code != 400 {
		t.Fatalf("fichier quelconque accepté : %d", w.Code)
	}
	fichiers, err := fichiersArchive(zipAvec(t, map[string]string{"data/config.json": "{}", "data/../x.json": "{}", "data/_backups/a.zip": "z", "data/projets/p/documents/d.pdf": "%PDF"}))
	if err != nil || len(fichiers) != 1 || fichiers["config.json"] == nil {
		t.Fatalf("archive du dossier data/ mal lue : %v %v", fichiers, err)
	}
}

func zipAvec(t *testing.T, contenu map[string]string) []byte {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for n, c := range contenu {
		f, err := zw.Create(n)
		if err != nil {
			t.Fatal(err)
		}
		f.Write([]byte(c))
	}
	zw.Close()
	return buf.Bytes()
}
