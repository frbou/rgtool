package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path"
	"sort"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"
)

// ncFactice : faux serveur Nextcloud en mémoire (WebDAV + OCS + Login Flow v2),
// assez fidèle pour les tests et la démonstration.
type ncFactice struct {
	mu        sync.Mutex
	srv       *httptest.Server
	fichiers  map[string][]byte // chemin → contenu ; dossiers : nil
	versions  map[string]int
	partages  map[string]url.Values
	n         int
	sansMail  bool // application « Share by mail » désactivée
	sondages  int  // nombre de sondages avant que la connexion aboutisse
	mailsEnv  []string
	morceaux  map[string]map[string][]byte
	mdpPublic string
}

func nouveauNCFactice() *ncFactice {
	f := &ncFactice{fichiers: map[string][]byte{"": nil}, versions: map[string]int{}, partages: map[string]url.Values{},
		morceaux: map[string]map[string][]byte{}, sondages: 1}
	f.srv = httptest.NewServer(f)
	return f
}

func (f *ncFactice) estDossier(p string) bool {
	c, ok := f.fichiers[p]
	return ok && c == nil
}

func (f *ncFactice) etag(p string) string { return fmt.Sprintf(`"%x-%d"`, len(p), f.versions[p]) }

func ocsRepondre(w http.ResponseWriter, statut int, msg string, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(statut)
	_ = json.NewEncoder(w).Encode(map[string]any{"ocs": map[string]any{
		"meta": map[string]any{"statuscode": statut, "message": msg}, "data": data}})
}

func (f *ncFactice) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	p := r.URL.Path

	switch {
	case p == "/index.php/login/v2":
		_ = json.NewEncoder(w).Encode(map[string]any{
			"poll":  map[string]string{"token": "jt", "endpoint": f.srv.URL + "/index.php/login/v2/poll"},
			"login": f.srv.URL + "/index.php/login/v2/flow/abc"})
		return
	case p == "/index.php/login/v2/poll":
		if f.sondages > 0 {
			f.sondages--
			w.WriteHeader(404)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]string{"server": f.srv.URL, "loginName": "fred", "appPassword": "mdp-app"})
		return
	}

	if u, m, ok := r.BasicAuth(); !ok || u != "fred" || m != "mdp-app" {
		w.WriteHeader(401)
		return
	}

	const dav = "/remote.php/dav/files/fred"
	const up = "/remote.php/dav/uploads/fred/"
	switch {
	case p == "/ocs/v2.php/cloud/user":
		ocsRepondre(w, 200, "OK", map[string]string{"id": "fred", "displayname": "Fred B", "email": "fred@exemple.fr"})
	case p == "/ocs/v2.php/core/apppassword":
		ocsRepondre(w, 200, "OK", []any{})
	case strings.HasPrefix(p, "/ocs/v2.php/apps/files_sharing/api/v1/shares"):
		_ = r.ParseForm()
		id := strings.TrimPrefix(strings.TrimPrefix(p, "/ocs/v2.php/apps/files_sharing/api/v1/shares"), "/")
		switch {
		case r.Method == "POST" && id == "":
			if r.PostForm.Get("shareType") == "4" && f.sansMail {
				ocsRepondre(w, 403, "Sharing by mail is not enabled", nil)
				return
			}
			if !f.estDossier(strings.TrimPrefix(r.PostForm.Get("path"), "/")) {
				ocsRepondre(w, 404, "Wrong path, file/folder does not exist", nil)
				return
			}
			f.n++
			nid := fmt.Sprint(f.n)
			f.partages[nid] = r.PostForm
			if r.PostForm.Get("shareType") == "4" {
				f.mailsEnv = append(f.mailsEnv, r.PostForm.Get("shareWith"))
			}
			ocsRepondre(w, 200, "OK", map[string]any{"id": f.n, "token": "tok" + nid, "url": ""})
		case strings.HasSuffix(id, "/send-email"):
			pid := strings.TrimSuffix(id, "/send-email")
			if _, ok := f.partages[pid]; !ok {
				ocsRepondre(w, 404, "Wrong share ID", nil)
				return
			}
			f.mailsEnv = append(f.mailsEnv, f.partages[pid].Get("shareWith"))
			ocsRepondre(w, 200, "OK", []any{})
		case r.Method == "PUT":
			if _, ok := f.partages[id]; !ok {
				ocsRepondre(w, 404, "Wrong share ID", nil)
				return
			}
			f.partages[id].Set("permissions", r.PostForm.Get("permissions"))
			ocsRepondre(w, 200, "OK", map[string]any{"id": id})
		case r.Method == "DELETE":
			if _, ok := f.partages[id]; !ok {
				ocsRepondre(w, 404, "Wrong share ID", nil)
				return
			}
			delete(f.partages, id)
			ocsRepondre(w, 200, "OK", []any{})
		}

	case strings.HasPrefix(p, up):
		rel := strings.TrimPrefix(p, up)
		dossier, morceau, _ := strings.Cut(rel, "/")
		switch r.Method {
		case "MKCOL":
			f.morceaux[dossier] = map[string][]byte{}
			w.WriteHeader(201)
		case "PUT":
			b, _ := io.ReadAll(r.Body)
			f.morceaux[dossier][morceau] = b
			w.WriteHeader(201)
		case "DELETE":
			delete(f.morceaux, dossier)
			w.WriteHeader(204)
		case "MOVE":
			dest := f.cheminDestination(r)
			var noms []string
			for k := range f.morceaux[dossier] {
				noms = append(noms, k)
			}
			sort.Strings(noms)
			var tout []byte
			for _, k := range noms {
				tout = append(tout, f.morceaux[dossier][k]...)
			}
			if r.Header.Get("OC-Total-Length") != fmt.Sprint(len(tout)) {
				w.WriteHeader(400)
				return
			}
			f.fichiers[dest] = tout
			f.versions[dest]++
			delete(f.morceaux, dossier)
			w.WriteHeader(201)
		}

	case strings.HasPrefix(p, dav):
		rel := strings.Trim(strings.TrimPrefix(p, dav), "/")
		switch r.Method {
		case "PROPFIND":
			if _, ok := f.fichiers[rel]; !ok {
				w.WriteHeader(404)
				return
			}
			chemins := []string{rel}
			if r.Header.Get("Depth") == "1" && f.estDossier(rel) {
				for k := range f.fichiers {
					if k != "" && k != rel && path.Dir(k) == rel || (rel == "" && k != "" && !strings.Contains(k, "/")) {
						chemins = append(chemins, k)
					}
				}
			}
			var b strings.Builder
			b.WriteString(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">`)
			for _, c := range chemins {
				href := dav + "/" + cheminEncode(c)
				typ, taille := "", fmt.Sprintf("<d:getcontentlength>%d</d:getcontentlength>", len(f.fichiers[c]))
				if f.estDossier(c) {
					href += "/"
					typ, taille = "<d:collection/>", "<oc:size>0</oc:size>"
				}
				fmt.Fprintf(&b, `<d:response><d:href>%s</d:href><d:propstat><d:prop><d:getlastmodified>%s</d:getlastmodified>%s<d:resourcetype>%s</d:resourcetype><d:getetag>%s</d:getetag><oc:fileid>%d</oc:fileid></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`,
					href, time.Now().UTC().Format(http.TimeFormat), taille, typ, f.etag(c), len(c))
			}
			b.WriteString(`</d:multistatus>`)
			w.WriteHeader(207)
			_, _ = io.WriteString(w, b.String())
		case "MKCOL":
			if _, ok := f.fichiers[rel]; ok {
				w.WriteHeader(405)
				return
			}
			if !f.estDossier(path.Dir(rel)) && strings.Contains(rel, "/") {
				w.WriteHeader(409)
				return
			}
			f.fichiers[rel] = nil
			w.WriteHeader(201)
		case "GET":
			c, ok := f.fichiers[rel]
			if !ok || c == nil {
				w.WriteHeader(404)
				return
			}
			w.Header().Set("ETag", f.etag(rel))
			_, _ = w.Write(c)
		case "PUT":
			_, existe := f.fichiers[rel]
			if (r.Header.Get("If-None-Match") == "*" && existe) ||
				(r.Header.Get("If-Match") != "" && (!existe || r.Header.Get("If-Match") != f.etag(rel))) {
				w.WriteHeader(412)
				return
			}
			b, _ := io.ReadAll(r.Body)
			if b == nil {
				b = []byte{}
			}
			f.fichiers[rel] = b
			f.versions[rel]++
			w.WriteHeader(201)
		case "DELETE":
			if _, ok := f.fichiers[rel]; !ok {
				w.WriteHeader(404)
				return
			}
			for k := range f.fichiers {
				if k == rel || strings.HasPrefix(k, rel+"/") {
					delete(f.fichiers, k)
				}
			}
			w.WriteHeader(204)
		case "MOVE":
			dest := f.cheminDestination(r)
			if _, ok := f.fichiers[dest]; ok {
				w.WriteHeader(412)
				return
			}
			for k, v := range f.fichiers {
				if k == rel || strings.HasPrefix(k, rel+"/") {
					f.fichiers[dest+strings.TrimPrefix(k, rel)] = v
					delete(f.fichiers, k)
				}
			}
			w.WriteHeader(201)
		}
	default:
		w.WriteHeader(404)
	}
}

func (f *ncFactice) cheminDestination(r *http.Request) string {
	u, _ := url.Parse(r.Header.Get("Destination"))
	return strings.Trim(strings.TrimPrefix(u.Path, "/remote.php/dav/files/fred"), "/")
}

// --- Partage Nextcloud dans RG : de la connexion au retrait d'un accès ---

func TestPartageNextcloud(t *testing.T) {
	pauseSondage = 10 * time.Millisecond
	f := nouveauNCFactice()
	defer f.srv.Close()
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

	// Connexion (Login Flow v2) puis réglages
	if c, out := appel("POST", "/api/nextcloud/connexion", Doc{"url": f.srv.URL}); c != 200 || out["login"] == "" {
		t.Fatalf("connexion : %d %v", c, out)
	}
	var etat map[string]any
	for i := 0; i < 200; i++ {
		_, etat = appel("GET", "/api/nextcloud", nil)
		if etat["connecte"] == true && etat["connexion"] == "ok" {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if etat["connecte"] != true || etat["nom"] != "Fred B" || etat["connexion"] != "ok" {
		t.Fatalf("non connecté : %v", etat)
	}
	if b, _ := os.ReadFile(s.path(ncFichier)); !strings.Contains(string(b), "mdp-app") {
		t.Fatal("mot de passe d'application non enregistré")
	}
	if strings.Contains(fmt.Sprint(etat), "mdp-app") {
		t.Fatal("le mot de passe d'application ne doit pas être renvoyé à l'interface")
	}
	appel("PUT", "/api/nextcloud/reglages", Doc{"racine": "Régie/Projets"})

	// Projet, personnes, dossier
	pr, err := s.CreateProject(Doc{"nom": "10 ans des Lilas", "debut": "2026-06-01"})
	if err != nil {
		t.Fatal(err)
	}
	id := pr["id"].(string)
	if _, err := s.Write(Doc{"items": []any{
		map[string]any{"id": "per_a", "prenom": "Anne", "nom": "Lambert", "email": "anne@exemple.fr"},
		map[string]any{"id": "per_b", "prenom": "Bob", "nom": "Sans", "email": ""},
		map[string]any{"id": "per_c", "prenom": "Cléo", "nom": "Martin", "email": "cleo@exemple.fr"},
	}}, "personnes.json"); err != nil {
		t.Fatal(err)
	}
	base := "/api/nextcloud/projets/" + id
	if c, out := appel("POST", base+"/acces", Doc{"personneId": "per_a"}); c != 400 {
		t.Fatalf("partage sans dossier accepté : %d %v", c, out)
	}
	if c, out := appel("POST", base+"/dossier", nil); c != 200 || out["dossier"] != "Régie/Projets/2026 10 ans des Lilas" {
		t.Fatalf("dossier : %d %v", c, out)
	}
	if !f.estDossier("Régie/Projets/2026 10 ans des Lilas") {
		t.Fatal("dossier non créé sur Nextcloud")
	}

	// Documents : dépôt direct, gros fichier par morceaux, copie d'un document RG
	if c, out := appel("POST", base+"/fichiers", []byte("plan"), "X-Nom-Fichier", url.QueryEscape("Plan de feu.pdf")); c != 201 {
		t.Fatalf("dépôt : %d %v", c, out)
	}
	gros := bytes.Repeat([]byte("x"), ncSeuilMorceaux+1234)
	if c, out := appel("POST", base+"/fichiers", gros, "X-Nom-Fichier", "fiche.pdf"); c != 201 {
		t.Fatalf("dépôt par morceaux : %d %v", c, out)
	}
	if _, err := s.AjouterDocument("projets", id, "Conduite.pdf", strings.NewReader("conduite")); err != nil {
		t.Fatal(err)
	}
	if c, out := appel("POST", base+"/copier", Doc{"noms": []any{"Conduite.pdf"}}); c != 200 {
		t.Fatalf("copie : %d %v", c, out)
	}
	if c, out := appel("POST", base+"/fichiers", []byte("plan v2"), "X-Nom-Fichier", url.QueryEscape("Plan de feu.pdf")); c != 201 || out["nom"] != "Plan de feu 2.pdf" {
		t.Fatalf("nom libre : %d %v", c, out)
	}
	_, out := appel("GET", base, nil)
	fichiers, _ := out["fichiers"].([]any)
	if len(fichiers) != 4 || len(f.fichiers["Régie/Projets/2026 10 ans des Lilas/fiche.pdf"]) != len(gros) {
		t.Fatalf("fichiers : %v", out)
	}

	// Accès : e-mail envoyé par Nextcloud, droit, renvoi, refus des doublons et des fiches sans e-mail
	c, out := appel("POST", base+"/acces", Doc{"personneId": "per_a", "message": "Bonjour"})
	acces, _ := out["acces"].([]any)
	if c != 200 || len(acces) != 1 || len(f.mailsEnv) != 1 || f.mailsEnv[0] != "anne@exemple.fr" {
		t.Fatalf("accès : %d %v %v", c, out, f.mailsEnv)
	}
	a1 := acces[0].(map[string]any)
	if a1["sansMail"] != false || len(a1["motDePasse"].(string)) != 14 || a1["ecriture"] != false {
		t.Fatalf("accès mal enregistré : %v", a1)
	}
	if c, _ := appel("POST", base+"/acces", Doc{"personneId": "per_a"}); c != 400 {
		t.Fatal("double accès accepté")
	}
	if c, _ := appel("POST", base+"/acces", Doc{"personneId": "per_b"}); c != 400 {
		t.Fatal("accès sans e-mail accepté")
	}
	aid := a1["id"].(string)
	if c, out := appel("PUT", base+"/acces/"+aid, Doc{"ecriture": true}); c != 200 || f.partages[a1["shareId"].(string)].Get("permissions") != "15" {
		t.Fatalf("droit : %d %v", c, out)
	}
	if c, out := appel("POST", base+"/acces/"+aid+"/renvoyer", nil); c != 200 || out["envoye"] != true || len(f.mailsEnv) != 2 {
		t.Fatalf("renvoi : %d %v", c, out)
	}

	// Serveur sans « Share by mail » : lien personnel à envoyer soi-même
	f.sansMail = true
	_, out = appel("POST", base+"/acces", Doc{"personneId": "per_c", "ecriture": true})
	acces, _ = out["acces"].([]any)
	a2 := acces[1].(map[string]any)
	if a2["sansMail"] != true || !strings.Contains(a2["lien"].(string), "/index.php/s/tok") || f.partages[a2["shareId"].(string)].Get("label") != "Cléo Martin" {
		t.Fatalf("lien personnel : %v", a2)
	}

	// Retrait, suppression d'un fichier
	if c, out := appel("DELETE", base+"/acces/"+aid, nil); c != 200 || len(out["acces"].([]any)) != 1 || f.partages[a1["shareId"].(string)] != nil {
		t.Fatalf("retrait : %d %v", c, out)
	}
	if c, _ := appel("DELETE", base+"/fichiers?nom="+url.QueryEscape("Plan de feu 2.pdf"), nil); c != 200 {
		t.Fatal("suppression refusée")
	}
	if _, ok := f.fichiers["Régie/Projets/2026 10 ans des Lilas/Plan de feu 2.pdf"]; ok {
		t.Fatal("fichier non supprimé")
	}

	// La duplication du projet ne reprend pas le partage
	dup, err := s.DuplicateProject(id, "Copie")
	if err != nil {
		t.Fatal(err)
	}
	if p, _ := s.Read(defaultPartage, "projets", dup["id"].(string), "partage.json"); p["dossier"] != "" {
		t.Fatal("partage recopié à la duplication")
	}

	// Dossier supprimé sur le serveur : message clair
	delete(f.fichiers, "Régie/Projets/2026 10 ans des Lilas")
	if _, out := appel("GET", base, nil); !strings.Contains(fmt.Sprint(out["erreur"]), "n'existe plus") {
		t.Fatalf("dossier disparu : %v", out)
	}

	// Déconnexion
	if _, out := appel("POST", "/api/nextcloud/deconnexion", nil); out["connecte"] != false {
		t.Fatalf("déconnexion : %v", out)
	}
	if c, _ := appel("POST", base+"/dossier", nil); c != 200 {
		// dossier déjà enregistré : renvoyé tel quel
		t.Fatalf("dossier après déconnexion : %d", c)
	}
}

func TestMotDePasseLisible(t *testing.T) {
	for i := 0; i < 50; i++ {
		m := motDePasseLisible()
		if len(m) != 14 || strings.ContainsAny(m, "0O1lI") {
			t.Fatalf("mot de passe : %q", m)
		}
	}
}

// Faux Nextcloud pour essayer l'interface : NC_DEMO=1 go test -run TestNCDemo -timeout 0
// (serveur sur http://127.0.0.1:8790 ; NC_DEMO_SANS_MAIL=1 : pas d'e-mail de partage).
func TestNCDemo(t *testing.T) {
	if os.Getenv("NC_DEMO") == "" {
		t.Skip("démonstration seulement")
	}
	f := &ncFactice{fichiers: map[string][]byte{"": nil}, versions: map[string]int{}, partages: map[string]url.Values{},
		morceaux: map[string]map[string][]byte{}, sondages: 2, sansMail: os.Getenv("NC_DEMO_SANS_MAIL") != ""}
	f.srv = httptest.NewUnstartedServer(f)
	l, err := net.Listen("tcp", "127.0.0.1:8790")
	if err != nil {
		t.Fatal(err)
	}
	f.srv.Listener = l
	f.srv.Start()
	t.Log("faux Nextcloud sur", f.srv.URL)
	select {}
}
