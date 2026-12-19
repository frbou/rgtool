package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// Mise à jour depuis RG : le programme télécharge lui-même la version publiée
// sur le serveur d'échange (index.php, op=telecharger, jeton de la boîte),
// remplace ses fichiers (programmes, lanceurs, guide — jamais data), puis
// redémarre. L'ancienne version est gardée à côté (.maj-old) et remise en
// place si la nouvelle ne répond pas.

type etatMaj struct {
	mu       sync.Mutex
	EnCours  bool   `json:"enCours"`
	Erreur   string `json:"erreur"`
	Version  string `json:"version"`
	remplace []string
}

func systemeDiffusion() string {
	switch runtime.GOOS {
	case "darwin":
		return "mac"
	case "windows":
		return "windows"
	}
	return ""
}

// telechargerPaquet : zip du système depuis le serveur d'échange.
func telechargerPaquet(ctx context.Context, base, jeton, systeme string) ([]byte, error) {
	u, err := url.Parse(strings.TrimRight(base, "/") + "/index.php")
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") {
		return nil, errors.Join(errBadRequest, errors.New("adresse du serveur invalide"))
	}
	u.RawQuery = url.Values{"op": {"telecharger"}, "os": {systeme}}.Encode()
	req, _ := http.NewRequestWithContext(ctx, "GET", u.String(), nil)
	req.Header.Set("X-RG-Jeton", jeton)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("serveur injoignable : %v", err)
	}
	defer resp.Body.Close()
	b, err := io.ReadAll(io.LimitReader(resp.Body, 200<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != 200 {
		var e map[string]any
		json.Unmarshal(b, &e)
		if m, _ := e["erreur"].(string); m != "" {
			return nil, fmt.Errorf("serveur : %s", m)
		}
		return nil, fmt.Errorf("serveur : erreur %d (index.php à jour ?)", resp.StatusCode)
	}
	return b, nil
}

// installerPaquet remplace les fichiers de l'installation par ceux du zip.
// Renvoie les chemins remplacés (leur ancienne version est en .maj-old).
func installerPaquet(racine, systeme string, zipOctets []byte) ([]string, error) {
	z, err := zip.NewReader(bytes.NewReader(zipOctets), int64(len(zipOctets)))
	if err != nil {
		return nil, errors.New("zip illisible")
	}
	contenu := map[string]*zip.File{}
	for _, f := range z.File {
		contenu[f.Name] = f
	}
	// Fichiers à installer : tous ceux de la liste, sauf les facultatifs absents
	// du zip (paquet fabriqué par une version antérieure).
	var liste []string
	for _, rel := range fichiersDiffusion[systeme] {
		if contenu["RG/"+rel] == nil {
			if facultatifsDiffusion[rel] {
				continue
			}
			return nil, fmt.Errorf("zip incomplet : %s manquant", rel)
		}
		liste = append(liste, rel)
	}
	// 1. Tout écrire à côté (.maj-new) : rien n'est touché si un fichier échoue
	for _, rel := range liste {
		dst := filepath.Join(racine, filepath.FromSlash(rel))
		f, err := contenu["RG/"+rel].Open()
		if err != nil {
			return nil, err
		}
		b, err := io.ReadAll(f)
		f.Close()
		if err == nil {
			err = os.WriteFile(dst+".maj-new", b, 0o755)
		}
		if err != nil {
			nettoyer(racine, liste, ".maj-new")
			return nil, fmt.Errorf("écriture impossible (%s) : %v", rel, err)
		}
	}
	// 2. Échanger : actuel → .maj-old, nouveau → actuel (permis aussi pour un programme en cours sous Windows)
	faits := []string{}
	for _, rel := range liste {
		dst := filepath.Join(racine, filepath.FromSlash(rel))
		if err := os.Remove(dst + ".maj-old"); err != nil && !errors.Is(err, os.ErrNotExist) {
			// Windows : l'ancienne version tourne encore (mise à jour précédente de la même séance)
			os.Rename(dst+".maj-old", fmt.Sprintf("%s.maj-old-%d", dst, time.Now().Unix()))
		}
		existait := os.Rename(dst, dst+".maj-old") == nil
		if err := os.Rename(dst+".maj-new", dst); err != nil {
			if existait {
				os.Rename(dst+".maj-old", dst)
			}
			restaurer(faits)
			nettoyer(racine, liste, ".maj-new")
			return nil, fmt.Errorf("remplacement impossible (%s) : %v", rel, err)
		}
		os.Chmod(dst, 0o755)
		faits = append(faits, dst)
	}
	return faits, nil
}

func nettoyer(racine string, liste []string, suffixe string) {
	for _, rel := range liste {
		os.Remove(filepath.Join(racine, filepath.FromSlash(rel)) + suffixe)
	}
}

// restaurer remet les anciennes versions (.maj-old) en place.
func restaurer(chemins []string) {
	for _, p := range chemins {
		if _, err := os.Stat(p + ".maj-old"); err == nil {
			os.Remove(p)
			os.Rename(p+".maj-old", p)
		}
	}
}

func (a *API) routesMiseAJour(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/maj", func(w http.ResponseWriter, r *http.Request) {
		a.maj.mu.Lock()
		defer a.maj.mu.Unlock()
		writeJSON(w, 200, map[string]any{"enCours": a.maj.EnCours, "erreur": a.maj.Erreur, "version": a.maj.Version, "systeme": systemeDiffusion()})
	})
	mux.HandleFunc("POST /api/maj", func(w http.ResponseWriter, r *http.Request) {
		in, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		base, _ := in["url"].(string)
		jeton, _ := in["jeton"].(string)
		version, _ := in["version"].(string)
		systeme := systemeDiffusion()
		if systeme == "" || a.redemarrer == nil {
			writeErr(w, errors.Join(errBadRequest, errors.New("mise à jour automatique indisponible ici : téléchargez la nouvelle version")))
			return
		}
		a.maj.mu.Lock()
		if a.maj.EnCours {
			a.maj.mu.Unlock()
			writeErr(w, errors.Join(errBadRequest, errors.New("mise à jour déjà en cours")))
			return
		}
		a.maj.EnCours, a.maj.Erreur, a.maj.Version = true, "", version
		a.maj.mu.Unlock()
		echec := func(err error) {
			a.maj.mu.Lock()
			a.maj.EnCours, a.maj.Erreur = false, err.Error()
			a.maj.mu.Unlock()
			writeErr(w, err)
		}
		racine, err := dossierInstallation()
		if err == nil {
			if _, e := os.Stat(filepath.Join(racine, "app")); e != nil {
				err = errors.New("installation introuvable (dossier app)")
			}
		}
		if err != nil {
			echec(err)
			return
		}
		ctx, annule := context.WithTimeout(r.Context(), 10*time.Minute)
		defer annule()
		b, err := telechargerPaquet(ctx, base, jeton, systeme)
		if err != nil {
			echec(err)
			return
		}
		faits, err := installerPaquet(racine, systeme, b)
		if err != nil {
			echec(err)
			return
		}
		a.maj.mu.Lock()
		a.maj.remplace = faits
		a.maj.mu.Unlock()
		log.Printf("mise à jour vers %s installée, redémarrage", version)
		writeJSON(w, 200, map[string]any{"ok": true})
		go func() {
			time.Sleep(300 * time.Millisecond)
			a.redemarrer <- version
		}()
	})
}

// relancer : démarre la nouvelle version sur le même port et attend qu'elle
// réponde avec la version attendue. En cas d'échec, l'arrête et renvoie l'erreur.
func relancer(args []string, port int, version string) (chan error, error) {
	// Programme installé (et non la copie locale) : la nouvelle version se copie à son tour.
	exe, err := programmeOrigine()
	if err != nil {
		return nil, err
	}
	cmd := exec.Command(exe, args...)
	cmd.Env = sansVariable(os.Environ(), envProgramme)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	fini := make(chan error, 1)
	go func() { fini <- cmd.Wait() }()
	c := http.Client{Timeout: time.Second}
	limite := time.Now().Add(30 * time.Second)
	for time.Now().Before(limite) {
		select {
		case err := <-fini:
			return nil, fmt.Errorf("la nouvelle version s'est arrêtée au démarrage (%v)", err)
		case <-time.After(500 * time.Millisecond):
		}
		resp, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d/api/sante", port))
		if err != nil {
			continue
		}
		var s map[string]any
		json.NewDecoder(resp.Body).Decode(&s)
		resp.Body.Close()
		if v, _ := s["version"].(string); version == "" || v == version {
			return fini, nil
		}
		cmd.Process.Kill()
		<-fini
		return nil, fmt.Errorf("la nouvelle version répond %v au lieu de %s", s["version"], version)
	}
	cmd.Process.Kill()
	<-fini
	return nil, errors.New("la nouvelle version ne répond pas")
}
