package main

import (
	"archive/zip"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const backupDirName = "_backups"

// Backup crée une archive zip horodatée de tout le dossier data/ (hors
// sauvegardes) et ne conserve que les `keep` plus récentes.
func (s *Store) Backup(keep int) (string, error) {
	dir := s.path(backupDirName)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	name := time.Now().Format("2006-01-02_15-04-05") + ".zip"
	final := filepath.Join(dir, name)
	tmp := final + ".part"
	f, err := os.Create(tmp)
	if err != nil {
		return "", err
	}
	zw := zip.NewWriter(f)
	walkErr := filepath.Walk(s.Root, func(p string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(s.Root, p)
		if info.IsDir() {
			// Les pièces jointes (documents/) ne sont pas sauvegardées
			// automatiquement : trop volumineuses pour des copies fréquentes.
			if rel == backupDirName || info.Name() == "documents" {
				return filepath.SkipDir
			}
			return nil
		}
		base := filepath.Base(p)
		if strings.HasPrefix(base, ".tmp-") || base == lockFileName || strings.HasPrefix(base, "._") || base == ".DS_Store" {
			return nil
		}
		hdr, err := zip.FileInfoHeader(info)
		if err != nil {
			return err
		}
		hdr.Name = filepath.ToSlash(rel)
		hdr.Method = zip.Deflate
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			return err
		}
		src, err := os.Open(p)
		if err != nil {
			return err
		}
		defer src.Close()
		_, err = io.Copy(w, src)
		return err
	})
	if err := zw.Close(); err != nil && walkErr == nil {
		walkErr = err
	}
	if err := f.Sync(); err != nil && walkErr == nil {
		walkErr = err
	}
	f.Close()
	if walkErr != nil {
		os.Remove(tmp)
		return "", walkErr
	}
	if err := os.Rename(tmp, final); err != nil {
		return "", err
	}
	s.pruneBackups(keep)
	return name, nil
}

type BackupInfo struct {
	Nom    string `json:"nom"`
	Taille int64  `json:"taille"`
	Date   string `json:"date"`
}

func (s *Store) ListBackups() []BackupInfo {
	entries, _ := os.ReadDir(s.path(backupDirName))
	out := []BackupInfo{}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".zip") {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		out = append(out, BackupInfo{e.Name(), info.Size(), info.ModTime().Format(time.RFC3339)})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Nom > out[j].Nom })
	return out
}

func (s *Store) pruneBackups(keep int) {
	if keep < 1 {
		keep = 1
	}
	list := s.ListBackups()
	for i := keep; i < len(list); i++ {
		os.Remove(filepath.Join(s.path(backupDirName), list[i].Nom))
	}
}

// PurgerSauvegardesSauf ne garde que les n sauvegardes les plus récentes.
func (s *Store) PurgerSauvegardesSauf(n int) { s.pruneBackups(n) }
