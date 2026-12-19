package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

// Partage par dossier synchronisé : RG écrit les documents d'un projet dans un
// dossier que l'application Google Drive, OneDrive, Dropbox ou iCloud du
// poste envoie en ligne. Le partage avec les régisseurs se fait dans le
// service lui-même (par e-mail) : aucune connexion de RG à ces services.
//
// Réglages (data/partage-dossier.json, côté serveur) :
//   mode    : "nextcloud" (défaut) ou "dossier"
//   chemins : {nom de l'ordinateur: dossier synchronisé choisi} — la clé passe
//             d'un Mac à un PC, chaque poste a son propre chemin
//   racine  : sous-dossier créé dedans (« RG »)
// Par projet, dans projets/<id>/partage.json, clé "sync" :
//   {dossier: nom du dossier du projet, copies: {nom: date du document RG copié}, invites: [...]}

const fichierReglagesSync = "partage-dossier.json"

type CandidatSync struct {
	Nom     string `json:"nom"`
	Chemin  string `json:"chemin"`
	Service string `json:"service"`
}

type FichierSync struct {
	Nom     string `json:"nom"`
	Taille  int64  `json:"taille"`
	ModifLe string `json:"modifLe"`
	Dossier bool   `json:"dossier"`
	DeRG    bool   `json:"deRG"`   // copié depuis les documents RG
	AJour   bool   `json:"aJour"`  // la copie correspond au document RG actuel
	Depose  bool   `json:"depose"` // ajouté par quelqu'un d'autre (ou à la main)
	DansRG  bool   `json:"dansRG"` // un document du même nom existe dans RG
}

func nomOrdinateur() string {
	h, err := os.Hostname()
	if err != nil || h == "" {
		return "ordinateur"
	}
	return strings.TrimSuffix(h, ".local")
}

func estDossier(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

// serviceDe : service en ligne d'après le chemin du dossier synchronisé.
func serviceDe(p string) string {
	l := strings.ToLower(p)
	switch {
	case strings.Contains(l, "googledrive") || strings.Contains(l, "google drive") || strings.Contains(l, "my drive") || strings.Contains(l, "mon drive") || strings.Contains(l, "drive partag") || strings.Contains(l, "shared drives"):
		return "google"
	case strings.Contains(l, "onedrive"):
		return "onedrive"
	case strings.Contains(l, "dropbox"):
		return "dropbox"
	case strings.Contains(l, "clouddocs") || strings.Contains(l, "iclouddrive"):
		return "icloud"
	case strings.Contains(l, "box"):
		return "box"
	}
	return "autre"
}

var nomsServices = map[string]string{"google": "Google Drive", "onedrive": "OneDrive", "dropbox": "Dropbox", "icloud": "iCloud Drive", "box": "Box", "autre": "Dossier"}

// detecterDossiersSync : dossiers synchronisés présents sur ce poste.
func detecterDossiersSync() []CandidatSync {
	out := []CandidatSync{}
	vus := map[string]bool{}
	ajout := func(nom, chemin string) {
		if chemin == "" || !estDossier(chemin) {
			return
		}
		cle := filepath.Clean(chemin)
		if reel, err := filepath.EvalSymlinks(cle); err == nil {
			cle = reel // ~/Google Drive, ~/OneDrive : liens vers CloudStorage
		}
		cle = strings.ToLower(cle)
		if vus[cle] {
			return
		}
		vus[cle] = true
		out = append(out, CandidatSync{nom, filepath.Clean(chemin), serviceDe(chemin)})
	}
	// Google Drive : « Mon Drive » et les Drive partagés
	google := func(base, compte string) {
		suffixe := ""
		if compte != "" {
			suffixe = " (" + compte + ")"
		}
		for _, m := range []string{"Mon Drive", "My Drive"} {
			ajout("Google Drive — Mon Drive"+suffixe, filepath.Join(base, m))
		}
		for _, m := range []string{"Drive partagés", "Shared drives"} {
			l, _ := os.ReadDir(filepath.Join(base, m))
			for _, e := range l {
				if e.IsDir() && !strings.HasPrefix(e.Name(), ".") {
					ajout("Google Drive — "+e.Name()+suffixe, filepath.Join(base, m, e.Name()))
				}
			}
		}
	}
	home, _ := os.UserHomeDir()
	switch runtime.GOOS {
	case "windows":
		for _, v := range []string{"OneDriveCommercial", "OneDriveConsumer", "OneDrive"} {
			if p := os.Getenv(v); p != "" {
				ajout("OneDrive — "+filepath.Base(p), p)
			}
		}
		if home != "" {
			ajout("Dropbox", filepath.Join(home, "Dropbox"))
			ajout("iCloud Drive", filepath.Join(home, "iCloudDrive"))
			ajout("Google Drive", filepath.Join(home, "Google Drive"))
		}
		// Google Drive pour ordinateur : lecteur virtuel (G: le plus souvent)
		for l := 'D'; l <= 'Z'; l++ {
			google(string(l)+`:\`, string(l)+":")
		}
	default:
		if home == "" {
			break
		}
		cs := filepath.Join(home, "Library", "CloudStorage")
		l, _ := os.ReadDir(cs)
		for _, e := range l {
			n := e.Name()
			p := filepath.Join(cs, n)
			switch {
			case strings.HasPrefix(n, "GoogleDrive-"):
				google(p, strings.TrimPrefix(n, "GoogleDrive-"))
			case strings.HasPrefix(n, "OneDrive"):
				nom := strings.TrimPrefix(strings.TrimPrefix(n, "OneDrive"), "-")
				if nom == "" || nom == "Personal" {
					nom = "personnel"
				}
				ajout("OneDrive — "+nom, p)
			case strings.HasPrefix(n, "Dropbox"):
				ajout("Dropbox", p)
			case strings.HasPrefix(n, "Box"):
				ajout("Box", p)
			}
		}
		ajout("iCloud Drive", filepath.Join(home, "Library", "Mobile Documents", "com~apple~CloudDocs"))
		ajout("Dropbox", filepath.Join(home, "Dropbox"))
		ajout("OneDrive", filepath.Join(home, "OneDrive"))
		google(filepath.Join(home, "Google Drive"), "")
	}
	return out
}

// choisirDossierNatif : fenêtre de choix de dossier du système (Mac, Windows).
func choisirDossierNatif(ctx context.Context) (string, error) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.CommandContext(ctx, "osascript", "-e", "activate", "-e",
			`POSIX path of (choose folder with prompt "Dossier synchronisé (Google Drive, OneDrive, Dropbox…) où RG dépose les documents partagés")`)
	case "windows":
		cmd = exec.CommandContext(ctx, "powershell", "-NoProfile", "-STA", "-Command",
			`[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; `+
				`$f=New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description='Dossier synchronisé (Google Drive, OneDrive, Dropbox…) pour le partage RG'; `+
				`$w=New-Object System.Windows.Forms.Form -Property @{TopMost=$true}; if($f.ShowDialog($w) -eq 'OK'){ $f.SelectedPath }`)
	default:
		return "", errors.Join(errBadRequest, errors.New("choix de dossier indisponible sur ce système : saisissez le chemin"))
	}
	b, err := cmd.Output()
	if err != nil {
		// Annulation (osascript : -128) → chaîne vide
		var ee *exec.ExitError
		if errors.As(err, &ee) {
			return "", nil
		}
		return "", err
	}
	return strings.TrimRight(strings.TrimSpace(string(b)), `/\`), nil
}

func ouvrirDansExplorateur(p string) error {
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", p).Start()
	case "windows":
		return exec.Command("explorer", p).Start()
	}
	return exec.Command("xdg-open", p).Start()
}

// lienWebService : page du service en ligne où partager le dossier.
func lienWebService(service, dossier string) string {
	switch service {
	case "google":
		return "https://drive.google.com/drive/my-drive"
	case "onedrive":
		return "https://onedrive.live.com/"
	case "dropbox":
		// Chemin à partir de la racine Dropbox
		rel := filepath.ToSlash(dossier)
		if i := strings.Index(strings.ToLower(rel), "dropbox"); i >= 0 {
			if j := strings.Index(rel[i:], "/"); j >= 0 {
				rel = rel[i+j:]
			} else {
				rel = ""
			}
		}
		parts := strings.Split(strings.Trim(rel, "/"), "/")
		for i, p := range parts {
			parts[i] = url.PathEscape(p)
		}
		return "https://www.dropbox.com/home/" + strings.Join(parts, "/")
	case "icloud":
		return "https://www.icloud.com/iclouddrive/"
	case "box":
		return "https://app.box.com/folder/0"
	}
	return ""
}

// verrouSync protège les écritures de partage-dossier.json et de la clé
// "sync" des partage.json (routes ci-dessous et miroir de dossierprojet.go).
var verrouSync sync.Mutex

// reglagesSync : réglages du partage, communs à Nextcloud et aux dossiers
// synchronisés (mode, racine) ; racine reprise de l'ancien réglage Nextcloud
// si elle n'a jamais été réglée ici.
func (s *Store) reglagesSync() Doc {
	d, err := s.Read(func() Doc { return Doc{} }, fichierReglagesSync)
	if err != nil {
		d = Doc{}
	}
	if r, _ := d["racine"].(string); strings.TrimSpace(r) == "" {
		if r := nettoyerRacine(s.nextcloud().reglages().Racine); r != "" {
			d["racine"] = r
		}
	}
	return d
}

// racinePartage : dossier des projets sur Nextcloud (« RG » par défaut).
func (s *Store) racinePartage() string {
	r, _ := s.reglagesSync()["racine"].(string)
	if r = nettoyerRacine(r); r != "" {
		return r
	}
	return "RG"
}

// cheminSyncPoste : dossier synchronisé choisi sur cet ordinateur ("" sinon).
func cheminSyncPoste(d Doc) string {
	m, _ := d["chemins"].(map[string]any)
	s, _ := m[nomOrdinateur()].(string)
	return s
}

// racineSync : sous-dossier de RG dans le dossier synchronisé.
func racineSync(d Doc) string {
	s, _ := d["racine"].(string)
	if s = nettoyerRacine(s); s == "" {
		return "RG"
	}
	return filepath.FromSlash(s)
}

// nettoyerRacine : « Régie/Projets » gardé sur deux niveaux, chaque niveau
// utilisable comme nom de dossier ; "" si vide.
func nettoyerRacine(v string) string {
	parts := []string{}
	for _, seg := range strings.FieldsFunc(v, func(r rune) bool { return r == '/' || r == '\\' }) {
		if strings.Trim(seg, ". ") != "" {
			parts = append(parts, nomDossierNC(seg))
		}
	}
	return strings.Join(parts, "/")
}

func (a *API) routesDossierSync(mux *http.ServeMux) {
	verrou := &verrouSync
	reglages := a.store.reglagesSync
	cheminPoste := cheminSyncPoste
	racineDe := racineSync
	etat := func(w http.ResponseWriter) {
		d := reglages()
		mode, _ := d["mode"].(string)
		if mode == "" {
			mode = "nextcloud"
		}
		ch := cheminPoste(d)
		writeJSON(w, 200, map[string]any{
			"mode": mode, "chemin": ch, "existe": ch != "" && estDossier(ch), "service": serviceDe(ch),
			"nomService": nomsServices[serviceDe(ch)], "racine": racineDe(d), "ordinateur": nomOrdinateur(),
			"systeme": runtime.GOOS, "candidats": detecterDossiersSync(),
		})
	}
	mux.HandleFunc("GET /api/dossier-sync", func(w http.ResponseWriter, r *http.Request) { etat(w) })
	mux.HandleFunc("PUT /api/dossier-sync", func(w http.ResponseWriter, r *http.Request) {
		in, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		verrou.Lock()
		defer verrou.Unlock()
		d := reglages()
		if v, ok := in["mode"].(string); ok && (v == "nextcloud" || v == "dossier") {
			d["mode"] = v
		}
		if v, ok := in["racine"].(string); ok {
			d["racine"] = nettoyerRacine(v) // commun à Nextcloud et aux dossiers synchronisés
		}
		if v, ok := in["chemin"].(string); ok {
			v = strings.TrimSpace(v)
			if v != "" {
				v = filepath.Clean(v)
				if !filepath.IsAbs(v) || !estDossier(v) {
					writeErr(w, errors.Join(errBadRequest, fmt.Errorf("dossier introuvable sur cet ordinateur : %s", v)))
					return
				}
			}
			m, _ := d["chemins"].(map[string]any)
			if m == nil {
				m = map[string]any{}
			}
			m[nomOrdinateur()] = v
			d["chemins"] = m
		}
		if _, err := a.store.Write(d, fichierReglagesSync); err != nil {
			writeErr(w, err)
			return
		}
		signalerMiroir() // dossiers des projets recopiés tout de suite
		etat(w)
	})
	mux.HandleFunc("POST /api/dossier-sync/choisir", func(w http.ResponseWriter, r *http.Request) {
		ctx, annule := context.WithTimeout(r.Context(), 10*time.Minute)
		defer annule()
		p, err := choisirDossierNatif(ctx)
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]string{"chemin": p})
	})

	// --- Par projet ---
	type ctxProjet struct {
		id      string
		partage Doc
		sync    map[string]any
		dossier string // chemin complet du dossier du projet ("" si pas encore créé)
		base    string // <dossier synchronisé>/<racine>
		reg     Doc
	}
	charger := func(w http.ResponseWriter, r *http.Request) (*ctxProjet, bool) {
		id := r.PathValue("id")
		if !a.store.projectExists(id) {
			writeErr(w, ErrNotFound)
			return nil, false
		}
		p, err := a.store.Read(defaultPartage, "projets", id, "partage.json")
		if err != nil {
			writeErr(w, err)
			return nil, false
		}
		reg := reglages()
		c := &ctxProjet{id: id, partage: p, reg: reg}
		c.sync, _ = p["sync"].(map[string]any)
		if c.sync == nil {
			c.sync = map[string]any{}
		}
		if ch := cheminPoste(reg); ch != "" {
			c.base = filepath.Join(ch, racineDe(reg))
			if nom, _ := c.sync["dossier"].(string); nom != "" {
				c.dossier = filepath.Join(c.base, nom)
			}
		}
		return c, true
	}
	ecrire := func(id string, modif func(s map[string]any)) (Doc, error) {
		verrou.Lock()
		defer verrou.Unlock()
		p, err := a.store.Read(defaultPartage, "projets", id, "partage.json")
		if err != nil {
			return nil, err
		}
		s, _ := p["sync"].(map[string]any)
		if s == nil {
			s = map[string]any{}
		}
		modif(s)
		p["sync"] = s
		return a.store.Write(p, "projets", id, "partage.json")
	}
	exiger := func(w http.ResponseWriter, c *ctxProjet) bool {
		if c.dossier == "" || !estDossier(c.dossier) {
			writeErr(w, errors.Join(errBadRequest, errors.New("dossier partagé introuvable sur cet ordinateur (Paramètres → Partage)")))
			return false
		}
		return true
	}
	fichierDans := func(w http.ResponseWriter, c *ctxProjet, nom string) (string, bool) {
		nom, err := nomDocument(nom)
		if err != nil {
			writeErr(w, err)
			return "", false
		}
		return filepath.Join(c.dossier, nom), true
	}

	mux.HandleFunc("GET /api/dossier-sync/projets/{id}", func(w http.ResponseWriter, r *http.Request) {
		c, ok := charger(w, r)
		if !ok {
			return
		}
		nom, _ := c.sync["dossier"].(string)
		out := map[string]any{"dossier": nom, "chemin": c.dossier, "fichiers": nil, "erreur": "", "invites": c.sync["invites"], "web": ""}
		if out["invites"] == nil {
			out["invites"] = []any{}
		}
		if c.dossier != "" {
			out["web"] = lienWebService(serviceDe(c.dossier), c.dossier)
			l, err := os.ReadDir(c.dossier)
			if err != nil {
				out["erreur"] = "Dossier introuvable sur cet ordinateur : " + c.dossier
			} else {
				copies, _ := c.sync["copies"].(map[string]any)
				rg := map[string]string{}
				if docs, err := a.store.ListDocuments("projets", c.id); err == nil {
					for _, d := range docs {
						rg[d.Nom] = d.Date
					}
				}
				fichiers := []FichierSync{}
				for _, e := range l {
					n := e.Name()
					if strings.HasPrefix(n, ".") || strings.HasPrefix(n, "~$") || strings.EqualFold(n, "desktop.ini") || strings.EqualFold(n, "Icon\r") {
						continue
					}
					info, err := e.Info()
					if err != nil {
						continue
					}
					f := FichierSync{Nom: n, Taille: info.Size(), ModifLe: info.ModTime().Format(time.RFC3339), Dossier: e.IsDir()}
					src, copie := copies[n].(string)
					f.DeRG = copie
					date, dansRG := rg[n]
					f.DansRG = dansRG
					f.AJour = copie && dansRG && src == date
					f.Depose = !copie && !e.IsDir()
					fichiers = append(fichiers, f)
				}
				sort.Slice(fichiers, func(i, j int) bool {
					if fichiers[i].Dossier != fichiers[j].Dossier {
						return fichiers[i].Dossier
					}
					return strings.ToLower(fichiers[i].Nom) < strings.ToLower(fichiers[j].Nom)
				})
				out["fichiers"] = fichiers
			}
		}
		writeJSON(w, 200, out)
	})

	mux.HandleFunc("POST /api/dossier-sync/projets/{id}/dossier", func(w http.ResponseWriter, r *http.Request) {
		c, ok := charger(w, r)
		if !ok {
			return
		}
		if c.base == "" || !estDossier(filepath.Dir(c.base)) {
			writeErr(w, errors.Join(errBadRequest, errors.New("choisissez d'abord le dossier synchronisé de cet ordinateur (Paramètres → Partage)")))
			return
		}
		nom, _ := c.sync["dossier"].(string)
		if nom == "" {
			if _, err := a.store.dossierProjet(c.id); err != nil {
				writeErr(w, err)
				return
			}
			nom = a.store.nomDossierEnregistre(c.id) // même nom que sur la clé
		}
		if err := os.MkdirAll(filepath.Join(c.base, nom), 0o755); err != nil {
			writeErr(w, err)
			return
		}
		if _, err := ecrire(c.id, func(s map[string]any) { s["dossier"] = nom }); err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]string{"dossier": nom})
	})

	// Dépôt d'un fichier (corps brut, nom dans X-Nom-Fichier) : remplace un fichier du même nom
	mux.HandleFunc("POST /api/dossier-sync/projets/{id}/fichiers", func(w http.ResponseWriter, r *http.Request) {
		c, ok := charger(w, r)
		if !ok || !exiger(w, c) {
			return
		}
		nom, _ := url.QueryUnescape(r.Header.Get("X-Nom-Fichier"))
		cible, ok := fichierDans(w, c, nom)
		if !ok {
			return
		}
		if err := ecrireFichier(cible, http.MaxBytesReader(w, r.Body, 2<<30)); err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 201, map[string]string{"nom": filepath.Base(cible)})
	})

	// Copie (ou mise à jour) de documents joints au projet dans RG
	mux.HandleFunc("POST /api/dossier-sync/projets/{id}/copier", func(w http.ResponseWriter, r *http.Request) {
		c, ok := charger(w, r)
		if !ok || !exiger(w, c) {
			return
		}
		in, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		noms, _ := in["noms"].([]any)
		docs, _ := a.store.ListDocuments("projets", c.id)
		dates := map[string]string{}
		for _, d := range docs {
			dates[d.Nom] = d.Date
		}
		copies := map[string]string{}
		for _, x := range noms {
			nom, _ := x.(string)
			src, err := a.store.cheminDocument("projets", c.id, nom)
			if err != nil {
				writeErr(w, err)
				return
			}
			f, err := os.Open(src)
			if err != nil {
				writeErr(w, err)
				return
			}
			err = ecrireFichier(filepath.Join(c.dossier, nom), f)
			f.Close()
			if err != nil {
				writeErr(w, err)
				return
			}
			copies[nom] = dates[nom]
		}
		if _, err := ecrire(c.id, func(s map[string]any) {
			m, _ := s["copies"].(map[string]any)
			if m == nil {
				m = map[string]any{}
			}
			for k, v := range copies {
				m[k] = v
			}
			s["copies"] = m
		}); err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]int{"copies": len(copies)})
	})

	// Fichier du dossier partagé, pour l'ouvrir dans le navigateur
	mux.HandleFunc("GET /api/dossier-sync/projets/{id}/fichier", func(w http.ResponseWriter, r *http.Request) {
		c, ok := charger(w, r)
		if !ok || !exiger(w, c) {
			return
		}
		p, ok := fichierDans(w, c, r.URL.Query().Get("nom"))
		if !ok {
			return
		}
		if !fichierExiste(p) {
			writeErr(w, ErrNotFound)
			return
		}
		w.Header().Set("Content-Disposition", "inline; filename*=UTF-8''"+url.PathEscape(filepath.Base(p)))
		http.ServeFile(w, r, p)
	})

	// Fichier déposé par un·e régisseur·euse → documents du projet dans RG
	mux.HandleFunc("POST /api/dossier-sync/projets/{id}/importer", func(w http.ResponseWriter, r *http.Request) {
		c, ok := charger(w, r)
		if !ok || !exiger(w, c) {
			return
		}
		in, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		nom, _ := in["nom"].(string)
		p, ok := fichierDans(w, c, nom)
		if !ok {
			return
		}
		f, err := os.Open(p)
		if err != nil {
			writeErr(w, ErrNotFound)
			return
		}
		defer f.Close()
		d, err := a.store.ajouterDocument("projets", c.id, filepath.Base(p), f, true) // vient du partage : reste partagé
		if err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, d)
	})

	mux.HandleFunc("DELETE /api/dossier-sync/projets/{id}/fichiers", func(w http.ResponseWriter, r *http.Request) {
		c, ok := charger(w, r)
		if !ok || !exiger(w, c) {
			return
		}
		p, ok := fichierDans(w, c, r.URL.Query().Get("nom"))
		if !ok {
			return
		}
		if err := os.Remove(p); err != nil {
			writeErr(w, ErrNotFound)
			return
		}
		ecrire(c.id, func(s map[string]any) {
			if m, _ := s["copies"].(map[string]any); m != nil {
				delete(m, filepath.Base(p))
			}
		})
		writeJSON(w, 200, map[string]bool{"ok": true})
	})

	mux.HandleFunc("POST /api/dossier-sync/projets/{id}/ouvrir", func(w http.ResponseWriter, r *http.Request) {
		c, ok := charger(w, r)
		if !ok || !exiger(w, c) {
			return
		}
		if err := ouvrirDansExplorateur(c.dossier); err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]bool{"ok": true})
	})

	// Personnes avec qui le dossier est partagé (aide-mémoire : le partage se fait dans le service)
	mux.HandleFunc("PUT /api/dossier-sync/projets/{id}/invites", func(w http.ResponseWriter, r *http.Request) {
		c, ok := charger(w, r)
		if !ok {
			return
		}
		in, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		l, _ := in["invites"].([]any)
		if l == nil {
			l = []any{}
		}
		if _, err := ecrire(c.id, func(s map[string]any) { s["invites"] = l }); err != nil {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]any{"invites": l})
	})
}

func fichierExiste(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

// ecrireFichier : écriture par fichier temporaire puis renommage, pour que
// l'application de synchronisation n'envoie jamais un fichier à moitié écrit.
func ecrireFichier(cible string, contenu io.Reader) error {
	tmp, err := os.CreateTemp(filepath.Dir(cible), ".rg-envoi-*")
	if err != nil {
		return err
	}
	_, err = io.Copy(tmp, contenu)
	if err == nil {
		err = tmp.Close()
	} else {
		tmp.Close()
	}
	if err != nil {
		os.Remove(tmp.Name())
		return err
	}
	if runtime.GOOS == "windows" {
		os.Remove(cible) // Rename n'écrase pas toujours sous Windows
	}
	if err := os.Rename(tmp.Name(), cible); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return nil
}
