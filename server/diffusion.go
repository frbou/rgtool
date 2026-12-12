package main

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
)

// Diffusion de RG aux régisseur·euses invité·es : RG fabrique le zip d'un
// système (Mac ou Windows) à partir de ses propres fichiers (programmes,
// lanceurs, guide) — jamais le dossier data — que l'interface envoie ensuite
// sur le serveur d'échange (index.php).

var fichiersDiffusion = map[string][]string{
	"mac":     {"app/RG-mac-arm64", "app/RG-mac-intel", "Lancer RG.command", "Lancer RG (démo).command", "Guide d'utilisation.html", "LISEZMOI.txt"},
	"windows": {"app/RG-windows.exe", "Lancer RG (Windows).bat", "Lancer RG démo (Windows).bat", "Guide d'utilisation.html", "LISEZMOI.txt"},
}

// dossierInstallation : dossier qui contient app/ (le programme est dans app/).
func dossierInstallation() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	if r, err := filepath.EvalSymlinks(exe); err == nil {
		exe = r
	}
	return filepath.Dir(filepath.Dir(exe)), nil
}

func zipDiffusion(racine, systeme string, w io.Writer) error {
	liste, ok := fichiersDiffusion[systeme]
	if !ok {
		return errors.Join(errBadRequest, errors.New("système inconnu"))
	}
	z := zip.NewWriter(w)
	for _, rel := range liste {
		src := filepath.Join(racine, filepath.FromSlash(rel))
		st, err := os.Stat(src)
		if err != nil {
			return fmt.Errorf("fichier manquant pour le zip %s : %s", systeme, rel)
		}
		hd, _ := zip.FileInfoHeader(st)
		hd.Name = "RG/" + rel
		hd.Method = zip.Deflate
		mode := os.FileMode(0o644)
		if filepath.Ext(rel) == ".command" || filepath.Dir(rel) == "app" {
			mode = 0o755
		}
		hd.SetMode(mode)
		out, err := z.CreateHeader(hd)
		if err != nil {
			return err
		}
		f, err := os.Open(src)
		if err != nil {
			return err
		}
		_, err = io.Copy(out, f)
		f.Close()
		if err != nil {
			return err
		}
	}
	return z.Close()
}

func (a *API) routesDiffusion(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/diffusion/paquet", func(w http.ResponseWriter, r *http.Request) {
		racine, err := dossierInstallation()
		if err != nil {
			writeErr(w, err)
			return
		}
		systeme := r.URL.Query().Get("os")
		var buf bytes.Buffer
		if err := zipDiffusion(racine, systeme, &buf); err != nil {
			writeErr(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="RG-%s-%s.zip"`, a.version, systeme))
		w.Write(buf.Bytes())
	})
}
