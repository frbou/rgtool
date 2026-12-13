package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestInvitationLocale(t *testing.T) {
	d := t.TempDir()
	f := filepath.Join(d, "invitation.txt")
	if lireInvitationLocale(f) != "" {
		t.Fatal("sans fichier : lien inventé")
	}
	for contenu, attendu := range map[string]string{
		"https://exemple.fr/rg/?i=abc123\n": "https://exemple.fr/rg/?i=abc123",
		"n'importe quoi":                    "",
		"https://exemple.fr/rg/":            "",
	} {
		if err := os.WriteFile(f, []byte(contenu), 0o644); err != nil {
			t.Fatal(err)
		}
		if l := lireInvitationLocale(f); l != attendu {
			t.Fatalf("%q → %q, attendu %q", contenu, l, attendu)
		}
	}
}
