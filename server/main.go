// RG — application de gestion de régie générale, portable sur clé USB.
//
// L'exécutable démarre un serveur local (127.0.0.1 uniquement), ouvre le
// navigateur et lit/écrit les données dans le dossier data/ situé à côté de
// lui. Aucune connexion internet n'est nécessaire.
package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"syscall"
	"time"
)

var version = "1.4.1-dev"

//go:embed all:web
var webFS embed.FS

func defaultDataDir() string {
	exe, err := programmeOrigine()
	if err != nil {
		return "data"
	}
	return filepath.Join(filepath.Dir(exe), "data")
}

func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", url)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	if err := cmd.Start(); err != nil {
		log.Printf("ouvrez votre navigateur sur %s", url)
	}
}

func listen(port int) (net.Listener, error) {
	for p := port; p < port+20; p++ {
		if l, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", p)); err == nil {
			return l, nil
		}
	}
	return net.Listen("tcp", "127.0.0.1:0")
}

func main() {
	lancerDepuisCopieLocale()
	dataDir := flag.String("data", defaultDataDir(), "dossier des données")
	port := flag.Int("port", 8765, "port local préféré")
	noBrowser := flag.Bool("no-browser", false, "ne pas ouvrir le navigateur")
	demo := flag.Bool("demo", false, "remplir un dossier de données neuf avec le jeu de démonstration")
	flag.Parse()

	root, err := filepath.Abs(*dataDir)
	if err != nil {
		log.Fatal(err)
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		log.Fatalf("impossible de créer %s : %v", root, err)
	}

	if url, ok := existingInstance(root); ok {
		fmt.Println("RG est déjà ouvert :", url)
		if !*noBrowser {
			openBrowser(url)
		}
		return
	}

	store := NewStore(root)
	store.InitChiffrement()

	// Premier lancement : on écrit la configuration par défaut.
	if _, err := os.Stat(store.path("config.json")); errors.Is(err, os.ErrNotExist) {
		d := defaultConfig()
		if *demo {
			d["identite"] = map[string]any{"nom": "Alex Martin", "fonction": "Régie générale", "telephone": "06 00 00 00 00", "email": "alex.martin@exemple.fr", "initiales": "AM", "logo": ""}
		}
		d["rev"] = 0
		if _, err := store.Write(d, "config.json"); err != nil {
			log.Fatalf("écriture de config.json impossible : %v", err)
		}
	}

	if *demo {
		if err := seedDemo(store, time.Now()); err != nil {
			log.Printf("jeu de démonstration impossible : %v", err)
		}
	}

	cfg, _ := store.Read(defaultConfig, "config.json")
	interval, keep := 30, 20
	if sv, ok := cfg["sauvegardes"].(map[string]any); ok {
		if v, ok := sv["intervalleMinutes"].(float64); ok && v >= 1 {
			interval = int(v)
		}
		if v, ok := sv["nombreConserve"].(float64); ok && v >= 1 {
			keep = int(v)
		}
	}
	backup := func() (string, error) { return store.Backup(keep) }

	if name, err := backup(); err != nil {
		log.Printf("sauvegarde de démarrage impossible : %v", err)
	} else {
		log.Printf("sauvegarde de démarrage : %s", name)
	}
	if err := migrerConfig(store); err != nil {
		log.Printf("migration de la configuration impossible : %v", err)
	}
	migrerDonnees(store)
	store.CreerDossiersProjets()
	store.TakeDirty()

	static, _ := fs.Sub(webFS, "web")
	api := &API{store: store, version: version, quit: make(chan struct{}, 1), redemarrer: make(chan string, 1), backupFn: backup}

	ln, err := listen(*port)
	if err != nil {
		log.Fatal(err)
	}
	addr := ln.Addr().(*net.TCPAddr)
	url := fmt.Sprintf("http://127.0.0.1:%d", addr.Port)
	if err := writeLock(root, addr.Port); err != nil {
		log.Printf("verrou non écrit : %v", err)
	}
	defer removeLock(root)

	handler := api.routes(static)
	servir := func(ln net.Listener) *http.Server {
		srv := &http.Server{Handler: handler, ReadHeaderTimeout: 10 * time.Second}
		go func() {
			if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
				log.Fatal(err)
			}
		}()
		return srv
	}
	srv := servir(ln)

	synchro.Demarrer(store)
	store.DemarrerMiroir()

	fmt.Printf("\n  RGtool %s\n  Données : %s\n  Adresse : %s\n\n  Pour quitter : bouton « Quitter » dans l'appli, ou fermez cette fenêtre.\n\n", version, root, url)
	if !*noBrowser {
		openBrowser(url)
	}

	ticker := time.NewTicker(time.Duration(interval) * time.Minute)
	defer ticker.Stop()
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)

loop:
	for {
		select {
		case <-ticker.C:
			if store.TakeDirty() {
				if name, err := backup(); err != nil {
					log.Printf("sauvegarde impossible : %v", err)
				} else {
					log.Printf("sauvegarde : %s", name)
				}
			}
		case <-api.quit:
			break loop
		case <-sig:
			break loop
		case nouvelle := <-api.redemarrer:
			// Mise à jour installée : on libère le port et les données, la nouvelle version démarre
			if store.TakeDirty() {
				backup()
			}
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			srv.Shutdown(ctx)
			cancel()
			removeLock(root)
			args := []string{"-data", root, "-port", fmt.Sprint(addr.Port), "-no-browser"}
			if *demo {
				args = append(args, "-demo")
			}
			synchro.suspendu.Store(true)
			fini, err := relancer(args, addr.Port, nouvelle)
			if err == nil {
				fmt.Printf("\n  RG mis à jour (%s) et relancé.\n\n", nouvelle)
				<-fini // la nouvelle version tourne : cette fenêtre reste la sienne
				return
			}
			// Échec : anciens fichiers remis en place, on reprend avec cette version
			log.Printf("mise à jour annulée : %v", err)
			synchro.suspendu.Store(false)
			api.maj.mu.Lock()
			restaurer(api.maj.remplace)
			api.maj.EnCours, api.maj.Erreur, api.maj.remplace = false, "Mise à jour annulée, version précédente conservée : "+err.Error(), nil
			api.maj.mu.Unlock()
			ln2, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", addr.Port))
			if err != nil {
				log.Fatalf("reprise impossible sur le port %d : %v", addr.Port, err)
			}
			writeLock(root, addr.Port)
			srv = servir(ln2)
		}
	}

	if store.TakeDirty() {
		if name, err := backup(); err == nil {
			log.Printf("sauvegarde finale : %s", name)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	srv.Shutdown(ctx)
	fmt.Println("RGtool fermé. Vous pouvez retirer la clé.")
}
