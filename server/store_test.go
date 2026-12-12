package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func TestSlugify(t *testing.T) {
	cases := map[string]string{
		"Aux confins de l'univers": "aux-confins-de-l-univers",
		"  Été 2026 — Tournée !! ": "ete-2026-tournee",
		"***":                      "projet",
	}
	for in, want := range cases {
		if got := slugify(in); got != want {
			t.Errorf("slugify(%q) = %q, attendu %q", in, got, want)
		}
	}
}

func TestWriteConflictAndRev(t *testing.T) {
	s := NewStore(t.TempDir())
	d, err := s.Write(Doc{"rev": 0, "items": []any{}}, "taches.json")
	if err != nil || d.Rev() != 1 {
		t.Fatalf("première écriture : rev=%v err=%v", d.Rev(), err)
	}
	if _, err := s.Write(Doc{"rev": 0}, "taches.json"); !errors.Is(err, ErrConflict) {
		t.Fatalf("attendu un conflit, obtenu %v", err)
	}
	d2, err := s.Write(Doc{"rev": 1, "items": []any{"a"}}, "taches.json")
	if err != nil || d2.Rev() != 2 {
		t.Fatalf("deuxième écriture : rev=%v err=%v", d2.Rev(), err)
	}
	// aucun fichier temporaire ne doit traîner
	left, _ := filepath.Glob(filepath.Join(s.Root, ".tmp-*"))
	if len(left) != 0 {
		t.Fatalf("fichiers temporaires restants : %v", left)
	}
}

func TestInterruptedWriteKeepsPreviousFile(t *testing.T) {
	s := NewStore(t.TempDir())
	s.Write(Doc{"rev": 0, "v": "bon"}, "config.json")
	// Simule une écriture interrompue : un .tmp orphelin, la cible intacte.
	os.WriteFile(filepath.Join(s.Root, ".tmp-config.json-123"), []byte(`{"v":"cass`), 0o644)
	d, err := s.Read(nil, "config.json")
	if err != nil || d["v"] != "bon" {
		t.Fatalf("lecture après interruption : %v %v", d, err)
	}
}

func TestProjectsAndBackup(t *testing.T) {
	s := NewStore(t.TempDir())
	p, err := s.CreateProject(Doc{"nom": "Aux confins de l'univers", "debut": "2026-10-12"})
	if err != nil {
		t.Fatal(err)
	}
	if p["id"] != "2026-aux-confins-de-l-univers" {
		t.Fatalf("id inattendu : %v", p["id"])
	}
	p2, _ := s.CreateProject(Doc{"nom": "Aux confins de l'univers", "debut": "2026-11-01"})
	if p2["id"] != "2026-aux-confins-de-l-univers-2" {
		t.Fatalf("id en double non géré : %v", p2["id"])
	}
	s.Write(Doc{"rev": 0, "items": []any{map[string]any{"titre": "x"}}}, "projets", p["id"].(string), "taches.json")
	s.Write(Doc{"rev": 0, "items": []any{map[string]any{"personneId": "per_x"}}}, "projets", p["id"].(string), "pointage.json")
	s.Write(Doc{"rev": 0, "items": []any{map[string]any{"titre": "Réunion"}}}, "projets", p["id"].(string), "notes.json")
	dup, err := s.DuplicateProject(p["id"].(string), "")
	if err != nil {
		t.Fatal(err)
	}
	td, err := s.Read(nil, "projets", dup["id"].(string), "taches.json")
	if err != nil || len(td["items"].([]any)) != 1 {
		t.Fatalf("tâches non dupliquées : %v %v", td, err)
	}
	if pt, err := s.Read(projectFiles["pointage"], "projets", dup["id"].(string), "pointage.json"); err != nil || len(pt["items"].([]any)) != 0 {
		t.Fatalf("le pointage ne doit pas être dupliqué : %v %v", pt, err)
	}
	if nt, err := s.Read(projectFiles["notes"], "projets", dup["id"].(string), "notes.json"); err != nil || len(nt["items"].([]any)) != 0 {
		t.Fatalf("les notes ne doivent pas être dupliquées : %v %v", nt, err)
	}
	list, _ := s.ListProjects()
	if len(list) != 3 {
		t.Fatalf("attendu 3 projets, obtenu %d", len(list))
	}
	for i := 0; i < 3; i++ {
		if _, err := s.Backup(2); err != nil {
			t.Fatal(err)
		}
	}
	if n := len(s.ListBackups()); n > 2 {
		t.Fatalf("rotation des sauvegardes : %d conservées", n)
	}
}

func TestAPIGuardAndWhitelist(t *testing.T) {
	s := NewStore(t.TempDir())
	a := &API{store: s, quit: make(chan struct{}, 1), backupFn: func() (string, error) { return s.Backup(5) }}
	h := a.routes(fstest.MapFS{"index.html": {Data: []byte("<html>")}})

	do := func(method, path, host, origin string, body any) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		if body != nil {
			json.NewEncoder(&buf).Encode(body)
		}
		r := httptest.NewRequest(method, path, &buf)
		r.Host = host
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}

	if w := do("GET", "/api/sante", "evil.example:8765", "", nil); w.Code != http.StatusForbidden {
		t.Errorf("hôte externe accepté : %d", w.Code)
	}
	if w := do("POST", "/api/projets", "127.0.0.1:8765", "https://evil.example", Doc{"nom": "x"}); w.Code != http.StatusForbidden {
		t.Errorf("origine externe acceptée : %d", w.Code)
	}
	w := do("POST", "/api/projets", "127.0.0.1:8765", "http://127.0.0.1:8765", Doc{"nom": "Test"})
	if w.Code != http.StatusCreated {
		t.Fatalf("création : %d %s", w.Code, w.Body)
	}
	var p Doc
	json.Unmarshal(w.Body.Bytes(), &p)
	id := p["id"].(string)
	if w := do("GET", "/api/projets/"+id+"/fichiers/../../config", "127.0.0.1:8765", "", nil); w.Code == 200 {
		t.Errorf("traversée de chemin acceptée")
	}
	if w := do("GET", "/api/projets/"+id+"/fichiers/secret", "127.0.0.1:8765", "", nil); w.Code != 404 {
		t.Errorf("fichier hors liste blanche : %d", w.Code)
	}
	if w := do("GET", "/api/projets/"+id+"/fichiers/planning", "127.0.0.1:8765", "", nil); w.Code != 200 {
		t.Errorf("planning par défaut : %d", w.Code)
	}
	if w := do("PUT", "/api/projets/"+id, "127.0.0.1:8765", "", Doc{"rev": 0, "nom": "Test"}); w.Code != http.StatusConflict {
		t.Errorf("conflit non détecté : %d", w.Code)
	}
	if w := do("GET", "/planning/xyz", "localhost:8765", "", nil); w.Code != 200 {
		t.Errorf("route de l'interface : %d", w.Code)
	}
	if w := do("PUT", "/api/projets/"+id+"/fichiers/taches", "127.0.0.1:8765", "", Doc{"rev": 0, "items": []any{map[string]any{"id": "tch_1", "titre": "Appeler le lieu"}}}); w.Code != 200 {
		t.Errorf("écriture tâches projet : %d %s", w.Code, w.Body)
	}
	w = do("GET", "/api/taches", "127.0.0.1:8765", "", nil)
	var agg []struct {
		Cle string `json:"cle"`
		Doc Doc    `json:"doc"`
	}
	json.Unmarshal(w.Body.Bytes(), &agg)
	if w.Code != 200 || len(agg) != 2 || agg[0].Cle != "general" || agg[1].Cle != id || len(agg[1].Doc["items"].([]any)) != 1 {
		t.Errorf("vue agrégée des tâches : %d %s", w.Code, w.Body)
	}
	if w := do("GET", "/api/agrege/equipe", "127.0.0.1:8765", "", nil); w.Code != 200 || !bytes.Contains(w.Body.Bytes(), []byte(`"cle":"`+id+`"`)) {
		t.Errorf("vue agrégée équipe : %d %s", w.Code, w.Body)
	}
	if w := do("GET", "/api/agrege/programmation", "127.0.0.1:8765", "", nil); w.Code != 200 {
		t.Errorf("agrégat programmation : %d", w.Code)
	}
	if w := do("GET", "/api/agrege/secret", "127.0.0.1:8765", "", nil); w.Code != 404 {
		t.Errorf("agrégat hors liste blanche : %d", w.Code)
	}
	if w := do("POST", "/api/sauvegardes", "127.0.0.1:8765", "", nil); w.Code != 201 {
		t.Errorf("sauvegarde manuelle : %d", w.Code)
	}
}

func TestMigrations(t *testing.T) {
	s := NewStore(t.TempDir())
	// Ancienne config : sans les nouveaux profils ni le type Repas.
	old := Doc{"rev": 0, "listes": map[string]any{
		"metiers":        []any{"Régisseur général", "Régisseur lumière", "Régisseur son", "Machiniste"},
		"typesEvenement": []any{"Montage", "Représentation", "Démontage"},
	}}
	s.Write(old, "config.json")
	if err := migrerConfig(s); err != nil {
		t.Fatal(err)
	}
	cfg, _ := s.Read(nil, "config.json")
	l := cfg["listes"].(map[string]any)
	got := fmt.Sprint(l["metiers"])
	want := "[Directeur technique Régisseur général Régisseur lumière Technicien lumière Régisseur son Technicien son Machiniste]"
	if got != want {
		t.Errorf("métiers : %s", got)
	}
	if sv, ok := l["services"].([]any); !ok || len(sv) < 5 {
		t.Errorf("services non ajoutés : %v", l["services"])
	}
	if fmt.Sprint(l["typesEvenement"]) != "[Montage Représentation Repas Démontage]" {
		t.Errorf("types : %v", l["typesEvenement"])
	}
	rev := cfg.Rev()
	// Deuxième passage : rien ne change.
	migrerConfig(s)
	cfg2, _ := s.Read(nil, "config.json")
	if cfg2.Rev() != rev {
		t.Errorf("migration rejouée")
	}
	// Une config neuve contient déjà tout, marquée comme migrée.
	d := defaultConfig()
	if fmt.Sprint(d["migrations"]) == "" || fmt.Sprint(d["migrations"]) == "<nil>" {
		t.Errorf("config par défaut sans marqueur de migrations")
	}
}

func TestChiffrementRH(t *testing.T) {
	s := NewStore(t.TempDir())
	s.Write(Doc{"rev": 0, "items": []any{map[string]any{"id": "per_1", "nom": "Martin"}}}, "personnes.json")
	if err := s.ActiverChiffrement("court"); !errors.Is(err, ErrPhraseCourte) {
		t.Fatalf("phrase courte acceptée : %v", err)
	}
	if err := s.ActiverChiffrement("phrase de test solide"); err != nil {
		t.Fatal(err)
	}
	brut, _ := os.ReadFile(filepath.Join(s.Root, "personnes.json"))
	if bytes.Contains(brut, []byte("Martin")) {
		t.Fatal("le nom apparaît en clair dans le fichier chiffré")
	}
	// Lecture/écriture transparentes une fois déverrouillé
	d, err := s.Read(nil, "personnes.json")
	if err != nil || fmt.Sprint(d["items"]) == "[]" {
		t.Fatalf("lecture déverrouillée : %v %v", d, err)
	}
	if _, err := s.Write(Doc{"rev": d.Rev(), "items": []any{map[string]any{"id": "per_2", "nom": "Roux"}}}, "personnes.json"); err != nil {
		t.Fatal(err)
	}
	// Redémarrage : verrouillé
	s2 := NewStore(s.Root)
	s2.InitChiffrement()
	if st := s2.Securite(); !st.Chiffre || st.Deverrouille {
		t.Fatalf("état après redémarrage : %+v", st)
	}
	if _, err := s2.Read(nil, "personnes.json"); !errors.Is(err, ErrVerrouille) {
		t.Fatalf("lecture verrouillée : %v", err)
	}
	if err := s2.Deverrouiller("mauvaise phrase"); !errors.Is(err, ErrPhrase) {
		t.Fatalf("mauvaise phrase : %v", err)
	}
	if err := s2.Deverrouiller("phrase de test solide"); err != nil {
		t.Fatal(err)
	}
	d2, _ := s2.Read(nil, "personnes.json")
	if !strings.Contains(fmt.Sprint(d2["items"]), "Roux") || d2.Rev() != 2 {
		t.Fatalf("contenu après redémarrage : %v", d2)
	}
	// Changement puis désactivation
	if err := s2.ChangerPhrase("phrase de test solide", "nouvelle phrase solide"); err != nil {
		t.Fatal(err)
	}
	if err := s2.DesactiverChiffrement("phrase de test solide"); !errors.Is(err, ErrPhrase) {
		t.Fatalf("ancienne phrase encore valable : %v", err)
	}
	if err := s2.DesactiverChiffrement("nouvelle phrase solide"); err != nil {
		t.Fatal(err)
	}
	brut, _ = os.ReadFile(filepath.Join(s.Root, "personnes.json"))
	if !bytes.Contains(brut, []byte("Roux")) {
		t.Fatal("fichier non déchiffré après désactivation")
	}
}

func TestDocuments(t *testing.T) {
	s := NewStore(t.TempDir())
	p, _ := s.CreateProject(Doc{"nom": "Doc test"})
	id := p["id"].(string)
	a := &API{store: s, quit: make(chan struct{}, 1), backupFn: func() (string, error) { return s.Backup(5) }}
	h := a.routes(fstest.MapFS{"index.html": {Data: []byte("<html>")}})
	envoyer := func(portee, id, nom, contenu string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "/api/documents/"+portee+"/"+id, strings.NewReader(contenu))
		r.Host = "127.0.0.1:8765"
		r.Header.Set("X-Nom-Fichier", url.QueryEscape(nom))
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	if w := envoyer("projets", id, "Fiche technique é.pdf", "%PDF-1.4"); w.Code != 201 {
		t.Fatalf("envoi : %d %s", w.Code, w.Body)
	}
	if w := envoyer("projets", id, "Fiche technique é.pdf", "v2"); !strings.Contains(w.Body.String(), "(2)") {
		t.Errorf("doublon non renommé : %s", w.Body)
	}
	for _, mauvais := range []string{"../evil.txt", ".cache", "a/b.pdf"} {
		if w := envoyer("projets", id, mauvais, "x"); w.Code != 400 {
			t.Errorf("nom %q accepté : %d", mauvais, w.Code)
		}
	}
	if w := envoyer("lieux", "../../x", "a.pdf", "x"); w.Code == 201 {
		t.Errorf("lieu invalide accepté : %d", w.Code)
	}
	if w := envoyer("structures", "str_abc", "rider.pdf", "x"); w.Code != 201 {
		t.Errorf("document de compagnie : %d", w.Code)
	}
	if w := envoyer("spectacles", "spc_abc", "fiche.pdf", "x"); w.Code != 201 {
		t.Errorf("document de spectacle : %d", w.Code)
	}
	if w := envoyer("contrats", "prg_abc", "contrat-cession.pdf", "x"); w.Code != 201 {
		t.Errorf("document de contrat : %d", w.Code)
	}
	if w := envoyer("structures", "lieu_abc", "rider.pdf", "x"); w.Code != 404 {
		t.Errorf("id de compagnie invalide accepté : %d", w.Code)
	}
	if w := envoyer("lieux", "lieu_abc", "plan.pdf", "x"); w.Code != 201 {
		t.Errorf("document de lieu : %d", w.Code)
	}
	l, _ := s.ListDocuments("projets", id)
	if len(l) != 2 {
		t.Fatalf("liste : %v", l)
	}
	r := httptest.NewRequest("GET", "/api/documents/projets/"+id+"/"+url.PathEscape("Fiche technique é.pdf"), nil)
	r.Host = "127.0.0.1:8765"
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 200 || w.Body.String() != "%PDF-1.4" || w.Header().Get("Content-Type") != "application/pdf" {
		t.Errorf("lecture : %d %q %s", w.Code, w.Body, w.Header().Get("Content-Type"))
	}
	// Les documents ne sont pas dans les sauvegardes
	nom, _ := s.Backup(5)
	zr, _ := zip.OpenReader(filepath.Join(s.Root, "_backups", nom))
	defer zr.Close()
	for _, f := range zr.File {
		if strings.Contains(f.Name, "documents/") {
			t.Errorf("document présent dans la sauvegarde : %s", f.Name)
		}
	}
}

func TestSeedDemo(t *testing.T) {
	s := NewStore(t.TempDir())
	if err := seedDemo(s, time.Date(2026, 10, 1, 10, 0, 0, 0, time.Local)); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{"personnes", "lieux", "structures", "taches"} {
		d, err := s.Read(globalFiles[f], f+".json")
		if err != nil || len(d["items"].([]any)) == 0 {
			t.Fatalf("%s vide ou illisible : %v", f, err)
		}
	}
	projets, _ := s.ListProjects()
	if len(projets) != 1 {
		t.Fatalf("attendu 1 projet de démo, obtenu %d", len(projets))
	}
	for nom, def := range projectFiles {
		if _, err := s.Read(def, "projets", projets[0]["id"].(string), nom+".json"); err != nil {
			t.Fatalf("%s illisible : %v", nom, err)
		}
	}
	// Deuxième lancement : rien n'est réécrit
	if err := seedDemo(s, time.Now()); err != nil {
		t.Fatal(err)
	}
	if d, _ := s.Read(nil, "personnes.json"); d.Rev() != 1 {
		t.Fatalf("le jeu de démo a été réécrit (rev %d)", d.Rev())
	}
}
