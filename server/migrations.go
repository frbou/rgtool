package main

import (
	"log"
	"strings"
)

// Migrations de la configuration : appliquées une seule fois au lancement,
// après la sauvegarde de démarrage. Chaque migration est notée dans
// config.json (clé "migrations") pour ne pas être rejouée. Elles n'écrasent
// jamais un choix de l'utilisateur : elles ajoutent seulement ce qui manque.

type migration struct {
	id    string
	apply func(cfg Doc)
}

var migrations = []migration{
	{"2026-10-01-bureau", func(cfg Doc) {
		// Section Bureau : barème kilométrique et catégories de notes de frais.
		if _, ok := cfg["bureau"].(map[string]any); !ok {
			cfg["bureau"] = bureauParDefaut()
		}
	}},
	{"2026-09-28-profils", func(cfg Doc) {
		// Nouveaux profils de l'annuaire, insérés à côté des profils voisins.
		insererApres(cfg, "metiers", "Directeur technique", "")
		insererApres(cfg, "metiers", "Technicien lumière", "Régisseur lumière")
		insererApres(cfg, "metiers", "Technicien son", "Régisseur son")
	}},
	{"2026-09-28-repas", func(cfg Doc) {
		// Type d'événement « Repas » : dans l'amplitude, hors durée de travail.
		insererApres(cfg, "typesEvenement", "Repas", "Représentation")
		l := listes(cfg)
		if _, ok := l["typesHorsTravail"]; !ok {
			l["typesHorsTravail"] = []any{"Repas"}
		}
	}},
	{"2026-09-29-services", func(cfg Doc) {
		// Services (départements) : regroupement des métiers pour le planning par service.
		l := listes(cfg)
		if _, ok := l["services"]; !ok {
			l["services"] = servicesParDefaut()
		}
	}},
	{"2026-09-29-agenda", func(cfg Doc) {
		// Types de rendez-vous de l'agenda personnel.
		l := listes(cfg)
		if _, ok := l["typesAgenda"]; !ok {
			l["typesAgenda"] = typesAgendaParDefaut()
		}
	}},
	{"2026-09-29-postes", func(cfg Doc) {
		// Rappel des postes non nominatifs encore à pourvoir (jours avant l'événement).
		r, ok := cfg["regles"].(map[string]any)
		if !ok {
			r = map[string]any{}
			cfg["regles"] = r
		}
		if _, ok := r["alertePostesJours"]; !ok {
			r["alertePostesJours"] = 14
		}
	}},
	{"2026-09-29-duree-semaine", func(cfg Doc) {
		// Durée maximale hebdomadaire (suivi des heures), 48 h par défaut.
		r, ok := cfg["regles"].(map[string]any)
		if !ok {
			r = map[string]any{}
			cfg["regles"] = r
		}
		if _, ok := r["dureeMaxSemaineHeures"]; !ok {
			r["dureeMaxSemaineHeures"] = 48
		}
	}},
	{"2026-12-11-repos-reduit", func(cfg Doc) {
		// Repos quotidien réduit (CCNEAC) : désactivé (0) tant qu'il n'est pas
		// réglé ; types d'événements concernés proposés par défaut.
		r, ok := cfg["regles"].(map[string]any)
		if !ok {
			r = map[string]any{}
			cfg["regles"] = r
		}
		if _, ok := r["reposReduitHeures"]; !ok {
			r["reposReduitHeures"] = 0
		}
		if _, ok := r["typesReposReduit"]; !ok {
			r["typesReposReduit"] = typesReposReduitParDefaut()
		}
	}},
	{"2026-12-11-duree-derogation", func(cfg Doc) {
		// Durée quotidienne portée au-delà du maximum (CCNEAC : 12 h en
		// montage et démontage) : désactivée (0) tant qu'elle n'est pas réglée.
		r, ok := cfg["regles"].(map[string]any)
		if !ok {
			r = map[string]any{}
			cfg["regles"] = r
		}
		if _, ok := r["dureeMaxDerogationHeures"]; !ok {
			r["dureeMaxDerogationHeures"] = 0
			if c, _ := r["convention"].(string); strings.Contains(c, "CCNEAC") {
				r["dureeMaxDerogationHeures"] = 12
			}
		}
		if _, ok := r["typesDureeDerogation"]; !ok {
			r["typesDureeDerogation"] = []any{"Montage", "Démontage"}
		}
	}},
}

// typesReposReduitParDefaut : types d'événements ouvrant droit au repos
// quotidien réduit (CCNEAC : montages, démontages, répétitions).
func typesReposReduitParDefaut() []any {
	return []any{"Montage", "Démontage", "Répétition"}
}

// servicesParDefaut regroupe les métiers par service technique ou artistique.
func servicesParDefaut() []any {
	s := func(nom string, metiers ...string) map[string]any {
		m := []any{}
		for _, x := range metiers {
			m = append(m, x)
		}
		return map[string]any{"nom": nom, "metiers": m}
	}
	return []any{
		s("Direction technique", "Direction technique", "Régie générale"),
		s("Plateau", "Régie plateau", "Machiniste", "Cintrier·ère"),
		s("Lumière", "Régie lumière", "Tech. lumière", "Électro"),
		s("Son", "Régie son", "Tech. son"),
		s("Vidéo", "Régie vidéo"),
		s("Habillage / maquillage", "Habillage", "Maquillage"),
		s("Artistes", "Artiste interprète"),
		s("Production", "Chargé·e de production"),
		s("Transport", "Chauffeur·euse"),
	}
}

func listes(cfg Doc) map[string]any {
	l, ok := cfg["listes"].(map[string]any)
	if !ok {
		l = map[string]any{}
		cfg["listes"] = l
	}
	return l
}

// insererApres ajoute valeur à la liste nommée si elle n'y est pas, juste
// après `apres` (ou en tête si `apres` est vide, en fin si introuvable).
func insererApres(cfg Doc, nom, valeur, apres string) {
	l := listes(cfg)
	var items []any
	switch v := l[nom].(type) {
	case []any:
		items = v
	case []string:
		for _, s := range v {
			items = append(items, s)
		}
	}
	pos := len(items)
	for i, it := range items {
		if it == valeur {
			return
		}
		if apres != "" && it == apres {
			pos = i + 1
		}
	}
	if apres == "" {
		pos = 0
	}
	items = append(items[:pos], append([]any{valeur}, items[pos:]...)...)
	l[nom] = items
}

// migrerConfig applique les migrations manquantes et enregistre la config.
func migrerConfig(s *Store) error {
	cfg, err := s.Read(defaultConfig, "config.json")
	if err != nil {
		return err
	}
	faites := map[string]bool{}
	var liste []any
	if v, ok := cfg["migrations"].([]any); ok {
		liste = v
		for _, m := range v {
			if id, ok := m.(string); ok {
				faites[id] = true
			}
		}
	}
	changed := false
	for _, m := range migrations {
		if faites[m.id] {
			continue
		}
		m.apply(cfg)
		liste = append(liste, m.id)
		changed = true
		log.Printf("migration appliquée : %s", m.id)
	}
	if !changed {
		return nil
	}
	cfg["migrations"] = liste
	_, err = s.Write(cfg, "config.json")
	return err
}
