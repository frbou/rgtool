package main

import (
	"fmt"
	"testing"
)

func TestRenommageInclusif(t *testing.T) {
	s := NewStore(t.TempDir())
	s.Write(Doc{"rev": 0, "listes": map[string]any{
		"metiers":  []any{"Directeur technique", "Régie général", "Régie plateau", "Hôtesse"},
		"services": []any{map[string]any{"nom": "Direction technique", "metiers": []any{"Directeur technique", "Régisseur général"}}},
	}}, "config.json")
	s.Write(Doc{"rev": 0, "items": []any{map[string]any{
		"id": "per_a", "statut": "Intermittent", "metiers": []any{"Régisseur lumière", "Technicien lumière", "Régie lumière"},
		"niveaux": map[string]any{"Régisseur général": "occasionnel"},
	}}}, "personnes.json")
	s.Write(Doc{"rev": 0, "nom": "P"}, "projets", "p1", "projet.json")
	s.Write(Doc{"rev": 0, "items": []any{map[string]any{"id": "e1", "statut": "a_faire",
		"postes": []any{map[string]any{"id": "pst", "fonction": "Régisseur son"}}}}}, "projets", "p1", "planning.json")
	s.Write(Doc{"rev": 0, "items": []any{map[string]any{"id": "a1", "fonction": "Chargé de production"}}}, "projets", "p1", "equipe.json")

	migrerDonnees(s)
	migrerDonnees(s) // une seule fois

	cfg, _ := s.Read(nil, "config.json")
	l := cfg["listes"].(map[string]any)
	if got := fmt.Sprint(l["metiers"]); got != "[Direction technique Régie générale Régie plateau Hôte·sse d'accueil]" {
		t.Errorf("métiers : %s", got)
	}
	if got := fmt.Sprint(l["services"]); got != "[map[metiers:[Direction technique Régie générale] nom:Direction technique]]" {
		t.Errorf("services : %s", got)
	}
	if got := fmt.Sprint(cfg["migrations"]); got != "["+migInclusif+" "+migInclusifPersonnes+"]" {
		t.Errorf("migrations : %s", got)
	}
	p, _ := s.Read(nil, "personnes.json")
	got := fmt.Sprint(p["items"])
	want := "[map[id:per_a metiers:[Régie lumière Tech. lumière] niveaux:map[Régie générale:occasionnel] statut:Intermittent·e]]"
	if got != want {
		t.Errorf("personnes : %s", got)
	}
	pl, _ := s.Read(nil, "projets", "p1", "planning.json")
	if got := fmt.Sprint(pl["items"]); got != "[map[id:e1 postes:[map[fonction:Régie son id:pst]] statut:a_faire]]" {
		t.Errorf("planning : %s", got)
	}
	eq, _ := s.Read(nil, "projets", "p1", "equipe.json")
	if got := fmt.Sprint(eq["items"]); got != "[map[fonction:Chargé·e de production id:a1]]" {
		t.Errorf("équipe : %s", got)
	}
}
