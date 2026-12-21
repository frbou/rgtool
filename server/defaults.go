package main

// Valeurs par défaut créées au premier lancement. Tout se modifie ensuite
// dans l'écran Paramètres (ou directement dans data/config.json).

func defaultConfig() Doc {
	return Doc{
		"identite": map[string]any{
			"nom":       "", // demandé au premier lancement (tableau de bord)
			"fonction":  "Régie générale",
			"telephone": "",
			"email":     "",
			"initiales": "",
			"logo":      "", // image en data URL, facultative
		},
		"listes": map[string]any{
			"typesEvenement": []string{
				"Montage", "Répétition", "Raccord", "Représentation", "Repas",
				"Démontage", "Transport", "Réunion", "Repérage",
			},
			"typesHorsTravail": []string{"Repas"},
			"typesAgenda":      typesAgendaParDefaut(),
			"metiers": []string{
				"Direction technique", "Régie générale", "Régie plateau",
				"Régie lumière", "Tech. lumière", "Régie son",
				"Tech. son", "Régie vidéo", "Machiniste", "Électro",
				"Cintrier·ère", "Habillage", "Maquillage", "Artiste interprète",
				"Chargé·e de production", "Chauffeur·euse",
			},
			"habilitations": []string{
				"Habilitation électrique", "CACES R486 (nacelles)",
				"CACES R489 (chariots)", "SST", "SSIAP 1", "Travail en hauteur",
				"Accroche et levage",
			},
			"statutsProjet": []string{"Option", "Confirmé", "En cours", "Terminé", "Archivé"},
			"services":      servicesParDefaut(),
		},
		"regles": map[string]any{
			"convention":               "Entreprises du secteur privé du spectacle vivant (IDCC 3090)",
			"reposQuotidienHeures":     11,
			"dureeMaxJourHeures":       10,
			"reposReduitHeures":        0,
			"typesReposReduit":         typesReposReduitParDefaut(),
			"dureeMaxDerogationHeures": 0,
			"typesDureeDerogation":     []any{"Montage", "Démontage"},
			"dureeMaxSemaineHeures":    48,
			"moyenneSemaineHeures":     44,
			"moyenneSemaineNb":         12,
			"pauseApresHeures":         6,
			"pauseMinutes":             20,
			"alerteHabilitationJours":  60,
			"alerteAdministratifJours": 7,
			"alertePostesJours":        14,
		},
		"bureau":     bureauParDefaut(),
		"migrations": migrationsFaites(),
		"sauvegardes": map[string]any{
			"intervalleMinutes": 30,
			"nombreConserve":    20,
		},
	}
}

// Types de rendez-vous de l'agenda personnel
func typesAgendaParDefaut() []any {
	return []any{"Réunion", "Rendez-vous client", "Visite technique", "Déplacement", "Administratif", "Personnel", "Congés"}
}

func defaultCollection() Doc { return Doc{"items": []any{}} }

// Fichiers autorisés au niveau global et par projet (liste blanche : l'API
// ne peut rien lire ni écrire d'autre).
var globalFiles = map[string]func() Doc{
	"personnes":    defaultCollection,
	"lieux":        defaultCollection,
	"structures":   defaultCollection, // compagnies, groupes, artistes
	"taches":       defaultCollection,
	"notes":        defaultCollection, // prises de notes générales
	"agenda":       defaultCollection, // agenda personnel (rendez-vous hors projets)
	"modeles":      defaultCollection, // modèles de journée et de projet
	"opportunites": defaultCollection, // bureau : prospection, booking, avant-projets
	"frais":        defaultCollection, // bureau : notes de frais
	"revenus": func() Doc { // bureau : revenus d'auto-entreprise et réglages de la page Revenus
		return Doc{"items": []any{}, "reglages": map[string]any{}}
	},
	"echeances":      defaultCollection,           // bureau : échéances administratives
	"disponibilites": defaultCollection,           // demandes de disponibilité aux intermittent·es (liens, réponses)
	"liensmc":        defaultCollection,           // liens de saisie de la main courante (invité·es : sécurité, bénévoles…)
	"relais":         func() Doc { return Doc{} }, // synchronisation en ligne avec l'iPhone (adresse, clé secrète)
	"materiel": func() Doc { // catalogue des références de matériel (pré-rempli par l'interface au premier chargement)
		return Doc{"items": []any{}}
	},
	"parc": func() Doc { // mon parc : articles étiquetés (QR) prêtés ou loués
		return Doc{"items": []any{}, "prefixe": "M", "suivant": 1}
	},
	"prets": defaultCollection, // prêts et locations de mon parc (sorties, retours, caution)
	"compteurs": func() Doc { // numéros des bons de commande par année (prestations)
		return Doc{"bc": map[string]any{}}
	},
	"intermittence": func() Doc { // bureau : mes heures d'intermittent (contrats, formations…) et réglages
		return Doc{"items": []any{}, "reglages": map[string]any{}}
	},
}

var projectFiles = map[string]func() Doc{
	"planning":      defaultCollection,
	"equipe":        defaultCollection,
	"taches":        defaultCollection,
	"programmation": defaultCollection,                                                          // spectacles achetés et leurs contrats
	"pointage":      defaultCollection,                                                          // heures réellement travaillées (embauchés)
	"notes":         defaultCollection,                                                          // prises de notes, comptes rendus de réunion
	"journal":       defaultCollection,                                                          // journal de bord (messages horodatés pendant le déroulement)
	"partage":       defaultPartage,                                                             // partage Nextcloud : dossier et accès des régisseurs (écrit par le serveur)
	"materiel":      func() Doc { return Doc{"items": []any{}, "decisions": map[string]any{}} }, // besoins en matériel, sources, locations
	"logistique":    func() Doc { return Doc{"transports": []any{}, "hebergements": []any{}, "repas": []any{}} },
	"vhss":          func() Doc { return Doc{"items": []any{}, "reglages": map[string]any{}} }, // signalements VHSS (confidentiels) et réglages de la procédure
	"prestations": func() Doc { // prestataires : devis, commandes, exécution, factures, budget par poste
		return Doc{"items": []any{}, "budget": []any{}, "reglages": map[string]any{"budgetEn": "ht"}}
	},
}

// Une configuration neuve contient déjà le résultat de toutes les migrations.
func migrationsFaites() []any {
	out := []any{}
	for _, m := range migrations {
		out = append(out, m.id)
	}
	return out
}

// Bureau (gestion hors projets) : barème kilométrique et catégories de frais
func bureauParDefaut() map[string]any {
	return map[string]any{
		"tauxKm": 0.636, // €/km, barème fiscal 5 CV, à ajuster dans Paramètres
		"categoriesFrais": []any{
			"Transport (train, avion)", "Indemnités kilométriques", "Carburant", "Péage et parking",
			"Taxi, VTC", "Repas", "Hébergement", "Matériel, fournitures", "Téléphone, internet",
			"Formation", "Cotisations, adhésions", "Autre",
		},
	}
}
