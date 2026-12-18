package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestCopierProgramme(t *testing.T) {
	src := filepath.Join(t.TempDir(), "RG-mac")
	dossier := filepath.Join(t.TempDir(), "copies")
	if err := os.WriteFile(src, []byte("version 1"), 0o755); err != nil {
		t.Fatal(err)
	}
	c1, err := copierProgramme(src, dossier)
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(c1); string(b) != "version 1" {
		t.Fatalf("copie = %q", b)
	}
	if st, _ := os.Stat(c1); st.Mode().Perm()&0o100 == 0 {
		t.Fatal("copie non exécutable")
	}
	if c, _ := copierProgramme(src, dossier); c != c1 {
		t.Fatalf("même programme, autre copie : %s", c)
	}
	// Mise à jour : nouvelle copie, l'ancienne est retirée
	if err := os.WriteFile(src, []byte("version 2 plus longue"), 0o755); err != nil {
		t.Fatal(err)
	}
	os.Chtimes(src, time.Now(), time.Now().Add(time.Minute))
	c2, err := copierProgramme(src, dossier)
	if err != nil || c2 == c1 {
		t.Fatalf("pas de nouvelle copie : %s %v", c2, err)
	}
	if _, err := os.Stat(c1); !os.IsNotExist(err) {
		t.Fatal("ancienne copie gardée")
	}
	if l, _ := os.ReadDir(dossier); len(l) != 1 {
		t.Fatalf("%d fichiers dans le dossier des copies", len(l))
	}
}

func TestProgrammeOrigine(t *testing.T) {
	t.Setenv(envProgramme, "/Volumes/CLE/RG/app/RG-mac-intel")
	if p, _ := programmeOrigine(); p != "/Volumes/CLE/RG/app/RG-mac-intel" {
		t.Fatal(p)
	}
	if d, _ := dossierInstallation(); d != "/Volumes/CLE/RG" {
		t.Fatal(d)
	}
	env := sansVariable([]string{"A=1", envProgramme + "=x", "B=2"}, envProgramme)
	if len(env) != 2 {
		t.Fatal(env)
	}
}
