package main

import (
	"errors"
	"log"
	"os"
)

// Écriture inclusive des valeurs de listes : métiers et fonctions nommés par
// la fonction (« Régie lumière ») ou au point médian (« Chargé·e de
// production ») ; statuts des personnes au point médian.
// Seules les valeurs exactes sont renommées ; tout le reste est laissé tel quel.
var renommageInclusif = map[string]string{
	// Métiers, fonctions d'équipe et de postes, services
	"Directeur technique":  "Direction technique",
	"Directrice technique": "Direction technique",
	"Régie général":        "Régie générale",
	"Régisseur général":    "Régie générale",
	"Régisseur plateau":    "Régie plateau",
	"Régisseur lumière":    "Régie lumière",
	"Régisseur son":        "Régie son",
	"Régisseur retour":     "Régie retour",
	"Régisseur vidéo":      "Régie vidéo",
	"Technicien lumière":   "Tech. lumière",
	"Technicien son":       "Tech. son",
	"Technicien vidéo":     "Tech. vidéo",
	"Technicien":           "Tech.",
	"Électricien":          "Électro",
	"Electricien":          "Électro",
	"Chef Electricien":     "Chef·fe électro",
	"Chef Électricien":     "Chef·fe électro",
	"Chef Electro":         "Chef·fe électro",
	"Chef électro":         "Chef·fe électro",
	"Cintrier":             "Cintrier·ère",
	"Habilleur":            "Habillage",
	"Habilleuse":           "Habillage",
	"Maquilleur":           "Maquillage",
	"Maquilleuse":          "Maquillage",
	"Metteur en scène":     "Mise en scène",
	"Directeur artistique": "Direction artistique",
	"Chargé de production": "Chargé·e de production",
	"Chauffeur":            "Chauffeur·euse",
	"Chauffeur PL":         "Chauffeur·euse PL",
	"Hôtesse":              "Hôte·sse d'accueil",
	// Statuts des personnes
	"Intermittent":      "Intermittent·e",
	"Salarié permanent": "Salarié·e permanent·e",
	// Rôles dans les compagnies
	"Danseur·se": "Danseur·euse",
}

func inclusif(s string) string {
	if n, ok := renommageInclusif[s]; ok {
		return n
	}
	return s
}

// renommerValeurs parcourt un document et renomme les valeurs des champs
// fonction, role, statut, des listes metiers et des clés de niveaux.
// Les listes renommées sont dédoublonnées. Renvoie true si quelque chose a changé.
func renommerValeurs(v any) bool {
	change := false
	switch x := v.(type) {
	case map[string]any:
		for k, val := range x {
			switch k {
			case "fonction", "role", "statut":
				if s, ok := val.(string); ok && inclusif(s) != s {
					x[k] = inclusif(s)
					change = true
					continue
				}
			case "metiers":
				if l, ok := val.([]any); ok {
					if n, c := renommerListe(l); c {
						x[k] = n
						change = true
					}
					continue
				}
			case "niveaux":
				if m, ok := val.(map[string]any); ok {
					for cle, niv := range m {
						if n := inclusif(cle); n != cle {
							delete(m, cle)
							m[n] = niv
							change = true
						}
					}
					continue
				}
			}
			if renommerValeurs(val) {
				change = true
			}
		}
	case []any:
		for _, it := range x {
			if renommerValeurs(it) {
				change = true
			}
		}
	}
	return change
}

func renommerListe(l []any) ([]any, bool) {
	out := []any{}
	vu := map[string]bool{}
	change := false
	for _, it := range l {
		s, ok := it.(string)
		if !ok {
			out = append(out, it)
			continue
		}
		n := inclusif(s)
		if n != s {
			change = true
		}
		if vu[n] {
			change = true
			continue
		}
		vu[n] = true
		out = append(out, n)
	}
	return out, change
}

// Migrations de données (hors config) notées dans config.json « migrations ».
const (
	migInclusif          = "2026-12-11-inclusif"
	migInclusifPersonnes = "2026-12-11-inclusif-personnes"
)

// migrerDonnees applique le renommage inclusif aux fichiers de données.
// L'annuaire chiffré et verrouillé est traité plus tard (après déverrouillage).
func migrerDonnees(s *Store) {
	cfg, err := s.Read(defaultConfig, "config.json")
	if err != nil {
		return
	}
	faites := map[string]bool{}
	liste, _ := cfg["migrations"].([]any)
	for _, m := range liste {
		if id, ok := m.(string); ok {
			faites[id] = true
		}
	}
	ajout := []any{}
	if !faites[migInclusif] {
		var fichiers [][]string
		for _, f := range []string{"lieux.json", "structures.json", "modeles.json"} {
			fichiers = append(fichiers, []string{f})
		}
		if entries, err := os.ReadDir(s.projectsDir()); err == nil {
			for _, e := range entries {
				if e.IsDir() && validID.MatchString(e.Name()) {
					for _, f := range []string{"equipe.json", "planning.json"} {
						fichiers = append(fichiers, []string{"projets", e.Name(), f})
					}
				}
			}
		}
		ok := true
		for _, rel := range fichiers {
			if err := renommerFichier(s, rel...); err != nil {
				log.Printf("renommage inclusif %v : %v", rel, err)
				ok = false
			}
		}
		if ok {
			ajout = append(ajout, migInclusif)
		}
	}
	if !faites[migInclusifPersonnes] {
		if err := renommerFichier(s, "personnes.json"); err == nil {
			ajout = append(ajout, migInclusifPersonnes)
		}
	}
	if len(ajout) == 0 {
		return
	}
	// Config relue : renommerFichier ne l'a pas touchée.
	cfg, err = s.Read(defaultConfig, "config.json")
	if err != nil {
		return
	}
	if l, ok := cfg["listes"].(map[string]any); ok && !faites[migInclusif] {
		renommerValeurs(l) // metiers et services[].metiers
	}
	liste, _ = cfg["migrations"].([]any)
	cfg["migrations"] = append(liste, ajout...)
	if _, err := s.Write(cfg, "config.json"); err != nil {
		log.Printf("renommage inclusif, config : %v", err)
		return
	}
	for _, a := range ajout {
		log.Printf("migration appliquée : %s", a)
	}
}

func renommerFichier(s *Store, rel ...string) error {
	d, err := s.Read(nil, rel...)
	if errors.Is(err, ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	if !renommerValeurs(map[string]any(d)) {
		return nil
	}
	_, err = s.Write(d, rel...)
	return err
}
