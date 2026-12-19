package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

// Partage par dossier synchronisé : réglage, dossier du projet, copie des
// documents RG, mise à jour, fichier déposé repris dans RG, suppression.
func TestPartageDossierSync(t *testing.T) {
	s := NewStore(t.TempDir())
	a := &API{store: s, quit: make(chan struct{}, 1), backupFn: func() (string, error) { return s.Backup(5) }}
	h := a.routes(fstest.MapFS{"index.html": {Data: []byte("<html>")}})
	appel := func(methode, chemin string, corps any, entete ...string) (int, map[string]any) {
		var r *http.Request
		if b, ok := corps.([]byte); ok {
			r = httptest.NewRequest(methode, chemin, bytes.NewReader(b))
		} else {
			var buf bytes.Buffer
			if corps != nil {
				_ = json.NewEncoder(&buf).Encode(corps)
			}
			r = httptest.NewRequest(methode, chemin, &buf)
		}
		r.Host = "127.0.0.1:8765"
		for i := 0; i+1 < len(entete); i += 2 {
			r.Header.Set(entete[i], entete[i+1])
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		var out map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &out)
		return w.Code, out
	}
	drive := filepath.Join(t.TempDir(), "GoogleDrive-moi", "Mon Drive")
	os.MkdirAll(drive, 0o755)

	if c, out := appel("GET", "/api/dossier-sync", nil); c != 200 || out["mode"] != "nextcloud" {
		t.Fatalf("état initial : %d %v", c, out)
	}
	if c, _ := appel("PUT", "/api/dossier-sync", Doc{"chemin": "/n/existe/pas"}); c != 400 {
		t.Fatalf("chemin inexistant accepté : %d", c)
	}
	c, out := appel("PUT", "/api/dossier-sync", Doc{"mode": "dossier", "chemin": drive})
	if c != 200 || out["mode"] != "dossier" || out["existe"] != true || out["service"] != "google" || out["racine"] != "RG" {
		t.Fatalf("réglage : %d %v", c, out)
	}

	p, err := s.CreateProject(Doc{"nom": "10 ans / Les Lilas", "debut": "2026-06-01"})
	if err != nil {
		t.Fatal(err)
	}
	id := p["id"].(string)
	base := "/api/dossier-sync/projets/" + id
	if c, out := appel("GET", base, nil); c != 200 || out["dossier"] != "" {
		t.Fatalf("avant création : %d %v", c, out)
	}
	if c, out := appel("POST", base+"/dossier", nil); c != 200 || out["dossier"] != "2026 10 ans - Les Lilas" {
		t.Fatalf("création : %d %v", c, out)
	}
	dossier := filepath.Join(drive, "RG", "2026 10 ans - Les Lilas")
	if !estDossier(dossier) {
		t.Fatal("dossier non créé")
	}

	// Document RG copié, puis modifié dans RG → plus à jour
	if _, err := s.AjouterDocument("projets", id, "plan.pdf", strings.NewReader("v1")); err != nil {
		t.Fatal(err)
	}
	if c, out := appel("POST", base+"/copier", Doc{"noms": []any{"plan.pdf"}}); c != 200 || out["copies"] != 1.0 {
		t.Fatalf("copie : %d %v", c, out)
	}
	fichiers := func() map[string]map[string]any {
		_, out := appel("GET", base, nil)
		m := map[string]map[string]any{}
		l, _ := out["fichiers"].([]any)
		for _, x := range l {
			f := x.(map[string]any)
			m[f["nom"].(string)] = f
		}
		return m
	}
	if f := fichiers()["plan.pdf"]; f == nil || f["deRG"] != true || f["aJour"] != true {
		t.Fatalf("copie non suivie : %v", f)
	}

	// Dépôt direct et fichier ajouté « par un régisseur »
	if c, _ := appel("POST", base+"/fichiers", []byte("conduite"), "X-Nom-Fichier", "conduite%20v2.txt"); c != 201 {
		t.Fatalf("dépôt : %d", c)
	}
	os.WriteFile(filepath.Join(dossier, "fiche technique.pdf"), []byte("ft"), 0o644)
	os.WriteFile(filepath.Join(dossier, ".DS_Store"), []byte("x"), 0o644)
	l := fichiers()
	if len(l) != 3 || l["fiche technique.pdf"]["depose"] != true || l["conduite v2.txt"] == nil {
		t.Fatalf("liste : %v", l)
	}
	if c, _ := appel("POST", base+"/fichiers", []byte("x"), "X-Nom-Fichier", "..%2Fevasion.txt"); c != 400 {
		t.Fatalf("nom avec chemin accepté : %d", c)
	}
	if c, out := appel("POST", base+"/importer", Doc{"nom": "fiche technique.pdf"}); c != 200 || out["nom"] != "fiche technique.pdf" {
		t.Fatalf("import : %d %v", c, out)
	}
	if _, err := s.cheminDocument("projets", id, "fiche technique.pdf"); err != nil {
		t.Fatal("document non repris dans RG")
	}
	if c, _ := appel("DELETE", base+"/fichiers?nom=plan.pdf", nil); c != 200 {
		t.Fatalf("suppression : %d", c)
	}
	if fichierExiste(filepath.Join(dossier, "plan.pdf")) {
		t.Fatal("fichier non supprimé")
	}
	if c, out := appel("PUT", base+"/invites", Doc{"invites": []any{map[string]any{"email": "a@b.fr"}}}); c != 200 || len(out["invites"].([]any)) != 1 {
		t.Fatalf("invités : %d %v", c, out)
	}
	if c, _ := appel("PUT", "/api/dossier-sync", Doc{"racine": ""}); c != 200 {
		t.Fatal("racine")
	}
}

func TestServiceDe(t *testing.T) {
	cas := map[string]string{
		"/Users/x/Library/CloudStorage/GoogleDrive-a@b.fr/Mon Drive": "google",
		`G:\Mon Drive`: "google",
		"/Users/x/Library/CloudStorage/OneDrive-Personal":       "onedrive",
		"/Users/x/Library/CloudStorage/Dropbox":                 "dropbox",
		"/Users/x/Library/Mobile Documents/com~apple~CloudDocs": "icloud",
	}
	for p, v := range cas {
		if serviceDe(p) != v {
			t.Errorf("%s → %s, attendu %s", p, serviceDe(p), v)
		}
	}
	if u := lienWebService("dropbox", "/Users/x/Library/CloudStorage/Dropbox/RG/30 ans"); u != "https://www.dropbox.com/home/RG/30%20ans" {
		t.Errorf("lien Dropbox : %s", u)
	}
}

func TestZipDiffusion(t *testing.T) {
	racine := t.TempDir()
	for _, l := range fichiersDiffusion {
		for _, rel := range l {
			p := filepath.Join(racine, filepath.FromSlash(rel))
			os.MkdirAll(filepath.Dir(p), 0o755)
			os.WriteFile(p, []byte("contenu "+rel), 0o644)
		}
	}
	os.MkdirAll(filepath.Join(racine, "data"), 0o755)
	os.WriteFile(filepath.Join(racine, "data", "personnes.json"), []byte("secret"), 0o644)
	var buf bytes.Buffer
	if err := zipDiffusion(racine, "mac", &buf); err != nil {
		t.Fatal(err)
	}
	z, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if err != nil {
		t.Fatal(err)
	}
	vus := map[string]os.FileMode{}
	for _, f := range z.File {
		vus[f.Name] = f.Mode()
		if strings.Contains(f.Name, "data") || strings.Contains(f.Name, "windows") {
			t.Errorf("fichier en trop : %s", f.Name)
		}
	}
	if len(vus) != 8 || vus["RG/app/RG-mac-arm64"]&0o111 == 0 || vus["RG/Lancer RG.command"]&0o111 == 0 || vus["RG/LICENSE.txt"] == 0 {
		t.Fatalf("contenu : %v", vus)
	}
	// Installation antérieure à la 1.78.2 : sans les fichiers de licence, le paquet se fait quand même
	os.Remove(filepath.Join(racine, "LICENSE.txt"))
	os.Remove(filepath.Join(racine, "LICENCES-TIERCES.txt"))
	buf.Reset()
	if err := zipDiffusion(racine, "mac", &buf); err != nil {
		t.Fatalf("paquet sans licence : %v", err)
	}
	ancien, _ := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if len(ancien.File) != 6 {
		t.Fatalf("paquet sans licence : %d fichiers", len(ancien.File))
	}
	// … et s'installe (fichiers de licence facultatifs)
	cible := t.TempDir()
	os.MkdirAll(filepath.Join(cible, "app"), 0o755)
	if faits, err := installerPaquet(cible, "mac", buf.Bytes()); err != nil || len(faits) != 6 {
		t.Fatalf("installation d'un paquet sans licence : %v %v", faits, err)
	}
	buf.Reset()
	if err := zipDiffusion(racine, "linux", &buf); err == nil {
		t.Fatal("système inconnu accepté")
	}
}

func TestInstallerPaquet(t *testing.T) {
	neuf, racine := t.TempDir(), t.TempDir()
	for _, rel := range fichiersDiffusion["mac"] {
		for d, txt := range map[string]string{neuf: "v2", racine: "v1"} {
			p := filepath.Join(d, filepath.FromSlash(rel))
			os.MkdirAll(filepath.Dir(p), 0o755)
			os.WriteFile(p, []byte(txt), 0o644)
		}
	}
	os.MkdirAll(filepath.Join(racine, "data"), 0o755)
	os.WriteFile(filepath.Join(racine, "data", "config.json"), []byte("mes données"), 0o644)
	var buf bytes.Buffer
	if err := zipDiffusion(neuf, "mac", &buf); err != nil {
		t.Fatal(err)
	}
	if _, err := installerPaquet(racine, "mac", []byte("pas un zip")); err == nil {
		t.Fatal("zip invalide accepté")
	}
	faits, err := installerPaquet(racine, "mac", buf.Bytes())
	if err != nil || len(faits) != len(fichiersDiffusion["mac"]) {
		t.Fatalf("installation : %v %v", faits, err)
	}
	lire := func(rel string) string { b, _ := os.ReadFile(filepath.Join(racine, rel)); return string(b) }
	if lire("app/RG-mac-intel") != "v2" || lire("app/RG-mac-intel.maj-old") != "v1" || lire("data/config.json") != "mes données" {
		t.Fatal("remplacement incorrect")
	}
	restaurer(faits)
	if lire("app/RG-mac-intel") != "v1" || lire("Lancer RG.command") != "v1" {
		t.Fatal("restauration incorrecte")
	}
}
