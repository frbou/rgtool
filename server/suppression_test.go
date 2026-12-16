package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"
)

func TestSupprimerProjet(t *testing.T) {
	s := NewStore(t.TempDir())
	a := &API{store: s, quit: make(chan struct{}, 1), backupFn: func() (string, error) { return s.Backup(5) }}
	h := a.routes(fstest.MapFS{"index.html": {Data: []byte("<html>")}})
	p, err := s.CreateProject(Doc{"nom": "À effacer", "debut": "2027-01-10"})
	if err != nil {
		t.Fatal(err)
	}
	id := p["id"].(string)
	doc := filepath.Join(s.Root, "projets", id, "documents", "plan.pdf")
	if err := os.MkdirAll(filepath.Dir(doc), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(doc, []byte("%PDF"), 0o644); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("DELETE", "/api/projets/"+id, nil)
	r.Host = "127.0.0.1:8765"
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusOK {
		t.Fatalf("suppression refusée : %d %s", w.Code, w.Body)
	}
	var res Doc
	json.Unmarshal(w.Body.Bytes(), &res)
	if res["sauvegarde"] == "" || len(s.ListBackups()) != 1 {
		t.Fatalf("pas de sauvegarde avant suppression : %v", res)
	}
	if _, err := os.Stat(filepath.Join(s.Root, "projets", id)); !os.IsNotExist(err) {
		t.Fatalf("dossier du projet encore présent : %v", err)
	}
	if list, _ := s.ListProjects(); len(list) != 0 {
		t.Fatalf("projet encore listé : %v", list)
	}
	r = httptest.NewRequest("DELETE", "/api/projets/"+id, nil)
	r.Host = "127.0.0.1:8765"
	w = httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusNotFound {
		t.Fatalf("seconde suppression : %d", w.Code)
	}
	if err := s.DeleteProject("../config"); err != ErrNotFound {
		t.Fatalf("identifiant invalide accepté : %v", err)
	}
}
