package main

// Copie locale du programme (Mac, Linux).
//
// Lancé depuis la clé (exFAT), le système relit au fil de l'eau les pages de
// code du programme dans son fichier : si la clé devient indisponible (veille
// profonde, clé retirée) ou si le fichier est réécrit pendant que RG tourne,
// le processus se fige à 100 % du processeur (KERN_MEMORY_ERROR) et ne
// répond plus qu'à kill -9. Au démarrage, RG se copie donc dans le dossier
// temporaire de l'ordinateur et s'y relance (même processus, syscall.Exec).
// RG_PROGRAMME garde le chemin d'origine : dossier des données par défaut,
// fichiers de diffusion, mises à jour et redémarrage s'en servent.
// Windows n'est pas concerné ici (pas d'exec ; le fichier en cours est verrouillé).

import (
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
)

const envProgramme = "RG_PROGRAMME"

// programmeOrigine : chemin du programme tel qu'il est installé (sur la clé),
// même quand RG tourne depuis sa copie locale.
func programmeOrigine() (string, error) {
	if p := os.Getenv(envProgramme); p != "" {
		return p, nil
	}
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	if r, err := filepath.EvalSymlinks(exe); err == nil {
		exe = r
	}
	return exe, nil
}

// nomCopie : change dès que le programme d'origine change (mise à jour).
func nomCopie(st os.FileInfo) string {
	return fmt.Sprintf("RG-%d-%d", st.Size(), st.ModTime().UnixNano())
}

// copierProgramme copie src dans dossier/<nomCopie>/<même nom que src>
// (fichier temporaire puis renommage : une copie en cours d'exécution n'est
// jamais réécrite) et retire les copies plus anciennes (sans effet sur celles
// qui tournent encore). Le nom du processus reste celui du programme.
func copierProgramme(src, dossier string) (string, error) {
	st, err := os.Stat(src)
	if err != nil {
		return "", err
	}
	nom := nomCopie(st)
	sous := filepath.Join(dossier, nom)
	if err := os.MkdirAll(sous, 0o700); err != nil {
		return "", err
	}
	dst := filepath.Join(sous, filepath.Base(src))
	if d, err := os.Stat(dst); err != nil || d.Size() != st.Size() {
		in, err := os.Open(src)
		if err != nil {
			return "", err
		}
		defer in.Close()
		tmp, err := os.CreateTemp(sous, ".copie-*")
		if err != nil {
			return "", err
		}
		_, err = io.Copy(tmp, in)
		if e := tmp.Close(); err == nil {
			err = e
		}
		if err == nil {
			err = os.Chmod(tmp.Name(), 0o755)
		}
		if err == nil {
			err = os.Rename(tmp.Name(), dst)
		}
		if err != nil {
			os.Remove(tmp.Name()) // nettoyage au mieux
			return "", err
		}
	}
	if anciens, err := os.ReadDir(dossier); err == nil {
		for _, e := range anciens {
			if e.Name() != nom && strings.HasPrefix(e.Name(), "RG-") {
				os.RemoveAll(filepath.Join(dossier, e.Name())) // ménage au mieux
			}
		}
	}
	return dst, nil
}

// lancerDepuisCopieLocale ne revient que si la copie est impossible ou déjà
// faite : RG continue alors depuis l'emplacement actuel.
func lancerDepuisCopieLocale() {
	if runtime.GOOS == "windows" || os.Getenv(envProgramme) != "" {
		return
	}
	src, err := programmeOrigine()
	if err != nil {
		return
	}
	dossier := filepath.Join(os.TempDir(), fmt.Sprintf("rgtool-%d", os.Getuid()))
	if strings.HasPrefix(src, dossier+string(filepath.Separator)) {
		return
	}
	dst, err := copierProgramme(src, dossier)
	if err != nil {
		log.Printf("copie locale impossible, RG tourne depuis la clé : %v", err)
		return
	}
	env := append(os.Environ(), envProgramme+"="+src)
	if err := syscall.Exec(dst, append([]string{src}, os.Args[1:]...), env); err != nil {
		log.Printf("copie locale non lancée, RG tourne depuis la clé : %v", err)
	}
}

// sansVariable : environnement sans la variable nom.
func sansVariable(env []string, nom string) []string {
	var r []string
	for _, v := range env {
		if !strings.HasPrefix(v, nom+"=") {
			r = append(r, v)
		}
	}
	return r
}
