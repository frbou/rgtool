package main

import (
	"strings"
	"testing"
)

func TestScriptContacts(t *testing.T) {
	s := scriptContacts(`Ouverture "saison" \ 2026`, []contactMac{
		{Prenom: "Camille", Nom: "Roche", Org: "Cie", Titre: "Régisseuse", Tel: "06 12", Email: "c@x.fr"},
		{Prenom: "", Nom: "Olivier", Tel: "04 72"},
		{Prenom: "", Nom: ""}, // ignoré
	})
	for _, attendu := range []string{
		`set nomListe to "Ouverture \"saison\" \\ 2026"`,
		`make new group with properties {name:nomListe}`,
		`set lp to (people whose first name is "Camille" and last name is "Roche")`,
		`make new phone at end of phones of p with properties {label:"mobile", value:"06 12"}`,
		`if my chiffresTel(value of phone i of p) is "0612" then set nTel to nTel + 1`,
		`if vus < nTel then delete phone i of p`,
		`on chiffresTel(s)`,
		`make new email at end of emails of p with properties {label:"work", value:"c@x.fr"}`,
		`set lp to (people whose last name is "Olivier" and first name is missing value)`,
		`set end of ids_g to pid`,
		`add (person id (contents of x)) to g`,
		`if dansListe does not contain (item i of pids) then set end of manquants to item i of noms`,
	} {
		if !strings.Contains(s, attendu) {
			t.Fatalf("script sans %q :\n%s", attendu, s)
		}
	}
	if strings.Count(s, "set end of ids_g to pid") != 2 {
		t.Fatalf("le contact vide doit être ignoré :\n%s", s)
	}
	if strings.Count(s, "tell application") != 1 || strings.Count(s, "end tell") != 1 {
		t.Fatal("script mal formé")
	}
}

func TestScriptContactsListesSupplementaires(t *testing.T) {
	s := scriptContacts("RG – Annuaire", []contactMac{
		{Prenom: "Camille", Nom: "Roche", Ville: "Lyon", Listes: []string{"RG – Technique"}},
		{Prenom: "Nina", Nom: "Lefèvre", Listes: []string{"RG – Technique", "RG – Annuaire"}},
		{Prenom: "Paul", Nom: "Durand", Listes: []string{"RG – Production"}},
	})
	for _, attendu := range []string{
		`set g1 to make new group with properties {name:"RG – Technique"}`,
		`set g2 to make new group with properties {name:"RG – Production"}`,
		`city:"Lyon"`,
		`set end of ids_g1 to pid`,
		`set end of ids_g2 to pid`,
		`add (person id (contents of x)) to g2`,
	} {
		if !strings.Contains(s, attendu) {
			t.Fatalf("script sans %q :\n%s", attendu, s)
		}
	}
	if strings.Count(s, "set end of ids_g1 to pid") != 2 || strings.Count(s, "make new group") != 3 {
		t.Fatalf("listes mal réparties :\n%s", s)
	}
}

func TestLireResultat(t *testing.T) {
	r := lireResultat("3\n2\n1\nCamille Roche\n4\nContacts got an error: Can’t add\nsuite")
	if r.Crees != 3 || r.Existants != 2 || r.NonRanges != 1 || r.NomsNonRang != "Camille Roche" || r.Doublons != 4 || r.Erreur != "Contacts got an error: Can’t add suite" {
		t.Fatalf("%+v", r)
	}
	if r := lireResultat("0\n5\n0\n\n0\n"); r.Existants != 5 || r.NonRanges != 0 || r.Erreur != "" {
		t.Fatalf("%+v", r)
	}
}

func TestChiffresTel(t *testing.T) {
	for entree, attendu := range map[string]string{
		"06 98 76 54 32":       "0698765432",
		"06.98.76.54.32":       "0698765432",
		"+33 6 98 76 54 32":    "0698765432",
		"+33 (0)6 98 76 54 32": "0698765432",
		"0033698765432":        "0698765432",
		"04 72 00 00 11":       "0472000011",
		"+41 22 123 45 67":     "41221234567",
		"":                     "",
	} {
		if r := chiffresTel(entree); r != attendu {
			t.Errorf("chiffresTel(%q) = %q, attendu %q", entree, r, attendu)
		}
	}
}
