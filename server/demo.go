package main

import (
	"errors"
	"fmt"
	"os"
	"sort"
	"time"
)

// Jeu de données de démonstration (option -demo, lanceur « Lancer RG (démo) ») :
// écrit seulement dans un dossier de données neuf, jamais dans data/.
// Les dates sont calées sur le jour de création : prémontage il y a 3 jours
// (pointé), montage aujourd'hui, journée d'ouverture demain.

type M = map[string]any
type L = []any

func seedDemo(s *Store, auj time.Time) error {
	if _, err := os.Stat(s.path("personnes.json")); err == nil {
		return nil // déjà des données : on ne touche à rien
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	jour := func(off int) string { return auj.AddDate(0, 0, off).Format("2006-01-02") }
	dt := func(off int, hm string) string { return jour(off) + "T" + hm }
	const P, J0, J = -3, 0, 1 // prémontage, montage, journée d'ouverture

	ecrire := func(d Doc, rel ...string) error {
		d["rev"] = 0
		_, err := s.Write(d, rel...)
		return err
	}
	pers := func(id, prenom, nom, cat, statut string, metiers L, tel, ville string, extra M) M {
		p := M{
			"id": id, "prenom": prenom, "nom": nom, "categorie": cat, "statut": statut, "metiers": metiers,
			"telephone": tel, "email": "", "ville": ville, "habilitations": L{}, "regimeAlimentaire": "",
			"urgence": M{"nom": "", "telephone": ""}, "tarif": M{"cachetBrut": nil, "journalierHT": nil}, "notes": "",
		}
		for k, v := range extra {
			p[k] = v
		}
		return p
	}
	hab := func(typ, detail string, expOff int) M {
		return M{"type": typ, "detail": detail, "obtention": jour(expOff - 5*365), "expiration": jour(expOff)}
	}

	// --- Annuaire ---
	personnes := L{
		// Personnel embauché (technique)
		pers("per_camille", "Camille", "Roche", "Technique", "Intermittent·e", L{"Régie lumière"}, "06 12 34 56 01", "Lyon", M{
			"email": "camille.roche@exemple.fr", "habilitations": L{hab("Habilitation électrique", "B1V-BR-BC / H0V", 40)},
			"urgence": M{"nom": "Paul Roche", "telephone": "06 98 76 54 01"}, "tarif": M{"cachetBrut": 230, "journalierHT": nil}}),
		pers("per_julien", "Julien", "Morel", "Technique", "Intermittent·e", L{"Régie son"}, "06 12 34 56 02", "Grenoble", M{
			"email": "julien.morel@exemple.fr", "tarif": M{"cachetBrut": 230, "journalierHT": nil}}),
		pers("per_sofiane", "Sofiane", "Haddad", "Technique", "Intermittent·e", L{"Régie plateau", "Machiniste"}, "06 12 34 56 03", "Villeurbanne", M{
			"habilitations": L{hab("CACES R486 (nacelles)", "Catégorie A et B", -20), hab("Travail en hauteur", "", 400)},
			"niveaux":       M{"Machiniste": "occasionnel"},
			"tarif":         M{"cachetBrut": 210, "journalierHT": nil}}),
		pers("per_nina", "Nina", "Lefèvre", "Technique", "Intermittent·e", L{"Tech. lumière"}, "06 12 34 56 04", "Saint-Étienne", M{
			"regimeAlimentaire": "Végétarien", "tarif": M{"cachetBrut": 190, "journalierHT": nil}}),
		pers("per_thomas", "Thomas", "Garnier", "Technique", "Intermittent·e", L{"Machiniste", "Chauffeur·euse"}, "06 12 34 56 05", "Lyon", M{
			"habilitations": L{hab("CACES R489 (chariots)", "Catégorie 3", 900)}, "tarif": M{"cachetBrut": 190, "journalierHT": nil}}),
		pers("per_remi", "Rémi", "Chevalier", "Technique", "Intermittent·e", L{"Machiniste", "Cintrier·ère"}, "06 12 34 56 07", "Villeurbanne", M{
			"habilitations": L{hab("Travail en hauteur", "", 500)}, "tarif": M{"cachetBrut": 190, "journalierHT": nil}}),
		pers("per_lucie", "Lucie", "Bernard", "Technique", "Intermittent·e", L{"Tech. lumière"}, "06 12 34 56 08", "Lyon", nil),
		pers("per_elodie", "Élodie", "Vasseur", "Technique", "Intermittent·e", L{"Habillage"}, "06 12 34 56 06", "Lyon", M{
			"regimeAlimentaire": "Sans gluten", "tarif": M{"cachetBrut": 180, "journalierHT": nil}}),
		// Compagnie du Fil tendu (théâtre)
		pers("per_helene", "Hélène", "Carré", "Artistique", "Intermittent·e", L{"Artiste interprète"}, "06 22 00 11 01", "Montreuil", M{"email": "helene@filtendu.fr"}),
		pers("per_bastien", "Bastien", "Roy", "Artistique", "Intermittent·e", L{"Artiste interprète"}, "06 22 00 11 02", "Paris", nil),
		pers("per_ines", "Inès", "Faure", "Artistique", "Intermittent·e", L{"Artiste interprète"}, "06 22 00 11 03", "Paris", M{"regimeAlimentaire": "Végétalien"}),
		pers("per_marc", "Marc", "Olivier", "Technique", "Intermittent·e", L{"Régie générale"}, "06 22 00 11 04", "Montreuil", nil),
		// Les Nuits Fauves (concert)
		pers("per_lea", "Léa", "Dumas", "Artistique", "Intermittent·e", L{"Artiste interprète"}, "06 33 00 22 01", "Grenoble", M{"email": "contact@nuitsfauves.fr"}),
		pers("per_karim", "Karim", "Benali", "Artistique", "Intermittent·e", L{"Artiste interprète"}, "06 33 00 22 02", "Grenoble", M{"regimeAlimentaire": "Halal"}),
		pers("per_zoe", "Zoé", "Martin", "Artistique", "Intermittent·e", L{"Artiste interprète"}, "06 33 00 22 03", "Grenoble", nil),
		pers("per_hugo", "Hugo", "Petit", "Technique", "Intermittent·e", L{"Régie son"}, "06 33 00 22 04", "Grenoble", nil),
		// Équipe du lieu
		pers("per_anne", "Anne", "Lambert", "Accueil", "Salarié·e permanent·e", L{"Direction technique"}, "04 72 00 00 10", "Villeurbanne", M{"email": "technique@lestilleuls.fr"}),
		pers("per_olivier", "Olivier", "Brun", "Production", "Salarié·e permanent·e", L{"Chargé·e de production"}, "04 72 00 00 11", "Villeurbanne", M{"email": "production@lestilleuls.fr"}),
	}
	if err := ecrire(Doc{"items": personnes}, "personnes.json"); err != nil {
		return err
	}

	// --- Lieux ---
	lieux := L{
		M{"id": "lieu_salle", "nom": "Espace culturel Les Tilleuls — grande salle", "adresse": "12 rue des Tilleuls", "codePostal": "69100", "ville": "Villeurbanne",
			"gps": "45.7667, 4.8800", "jauge": 420, "acces": "Entrée artistes rue Bonnet, parking 4 places réservées (badge à l'accueil).",
			"quai":     "Quai à niveau, porte 2,50 × 3 m, accès direct plateau. Semi-remorque impossible : 20 m³ maximum.",
			"erp":      M{"type": "L", "typesAnnexes": L{"N"}, "categorie": "3", "effectif": 480},
			"contacts": L{M{"personneId": "per_anne", "fonction": "Direction technique"}, M{"personneId": "per_olivier", "fonction": "Chargé·e de production"}},
			"notes":    "Plateau 12 × 9 m, hauteur sous grill 8 m. Pendrillonnage à l'allemande.",
			"materiel": materielDemo(M{"pc1k": 24, "dec-613": 12, "dec-614": 6, "par64": 12, "cycliode": 6, "console-lum": 1, "gradateur": 4, "pied-proj": 6,
				"console-son-num": 1, "facade": 1, "sub": 2, "retour": 4, "sm58": 8, "sm57": 6, "pied-micro-grand": 10, "di": 4, "intercom-ceinture": 4,
				"tapis-danse": 8, "pendrillon": 8, "frise": 4, "fond-noir": 1, "praticable": 6, "pieds-prat": 6, "chaise": 20,
				"vp": 1, "ecran": 1, "palan-500": 4, "pont-tri": 6, "distrib": 2})},
		M{"id": "lieu_parc", "nom": "Parc des Tilleuls — scène extérieure", "adresse": "Allée du Parc", "codePostal": "69100", "ville": "Villeurbanne",
			"gps": "45.7672, 4.8815", "jauge": 1500, "acces": "Accès véhicules par le portail nord (clé à l'accueil de l'Espace culturel).",
			"quai": "Pas de quai : déchargement au pied de la scène. Alimentation 63 A tétra.",
			"erp":  M{"type": "PA", "typesAnnexes": L{}, "categorie": "2", "effectif": 1500}, "pleinAir": true, "domainePublic": true,
			"contacts": L{M{"personneId": "per_anne", "fonction": "Direction technique"}},
			"notes":    "Scène couverte 10 × 8 m. Repli en grande salle si orage (décision à 16 h)."},
	}
	if err := ecrire(Doc{"items": lieux}, "lieux.json"); err != nil {
		return err
	}

	// --- Compagnies, groupes et spectacles ---
	structures := L{
		M{"id": "str_filtendu", "nom": "Compagnie du Fil tendu", "type": "Compagnie", "discipline": "Théâtre", "ville": "Montreuil",
			"siteWeb": "filtendu.fr", "licence": "PLATESV-R-2021-000123",
			"membres": L{
				M{"personneId": "per_helene", "role": "Mise en scène", "contact": true},
				M{"personneId": "per_bastien", "role": "Comédien·ne", "contact": false},
				M{"personneId": "per_ines", "role": "Comédien·ne", "contact": false},
				M{"personneId": "per_marc", "role": "Régie générale", "contact": false},
			},
			"accueil":        M{"loges": "2 loges avec douche, miroirs éclairés, 1 portant.", "catering": "Eau plate, thé, fruits secs à l'arrivée. Repas chaud après la représentation.", "besoins": "Fer et table à repasser."},
			"ficheTechnique": "Plan de feu adaptable, 24 circuits, 2 découpes au sol.",
			"notes":          "",
			"spectacles": L{M{
				"id": "spc_precieuses", "titre": "Les Précieuses ridicules", "genre": "Théâtre (Molière)", "statut": "En tournée", "creation": "2025",
				"duree": 85, "entracte": nil, "jauge": 400, "publicCible": "Tout public", "ageMin": 10,
				"distribution": L{
					M{"personneId": "per_helene", "role": "Comédien·ne"},
					M{"personneId": "per_bastien", "role": "Comédien·ne"},
					M{"personneId": "per_ines", "role": "Comédien·ne"},
					M{"personneId": "per_marc", "role": "Régie générale"},
				},
				"plateau":     M{"ouverture": 10, "profondeur": 8, "hauteur": 6},
				"montage":     M{"heures": 4, "demontage": 2, "services": "1 service de montage + raccord"},
				"besoinsTech": "1 régisseur lumière, 1 régisseur plateau, 1 habilleuse. Tapis de danse noir.",
				"notes":       "",
				"materiel": append(materielDemo(M{"pc1k": 18, "dec-614": 10, "par64": 6, "brouillard": 1, "hf-serre-tete": 3, "tapis-danse": 8, "pendrillon": 8, "intercom-ceinture": 2}),
					M{"refId": "mat_table", "qte": 1, "fournit": "cie", "note": "Table Louis XIII du décor"},
					M{"refId": "mat_chaise", "qte": 4, "fournit": "cie", "note": "Chaises de décor"}),
			}},
		},
		M{"id": "str_nuits", "nom": "Les Nuits Fauves", "type": "Groupe", "discipline": "Musique", "ville": "Grenoble",
			"siteWeb": "nuitsfauves.fr", "licence": "",
			"membres": L{
				M{"personneId": "per_lea", "role": "Musicien·ne", "contact": true},
				M{"personneId": "per_karim", "role": "Musicien·ne", "contact": false},
				M{"personneId": "per_zoe", "role": "Musicien·ne", "contact": false},
				M{"personneId": "per_hugo", "role": "Régie son", "contact": false},
			},
			"accueil":        M{"loges": "1 loge pour 4, serviettes.", "catering": "Eau, bières locales, houmous et crudités avant les balances. Dîner chaud à 18 h.", "besoins": "Parking minibus au plus près de la scène."},
			"ficheTechnique": "Console façade fournie par le lieu (48 voies), retours : 4 wedges + 1 side.",
			"notes":          "",
			"spectacles": L{M{
				"id": "spc_lumen", "titre": "Lumen — concert", "genre": "Pop électro", "statut": "En tournée", "creation": "2026",
				"duree": 90, "entracte": nil, "jauge": 1500, "publicCible": "Tout public", "ageMin": nil,
				"distribution": L{
					M{"personneId": "per_lea", "role": "Musicien·ne"},
					M{"personneId": "per_karim", "role": "Musicien·ne"},
					M{"personneId": "per_zoe", "role": "Musicien·ne"},
					M{"personneId": "per_hugo", "role": "Régie son"},
				},
				"plateau":     M{"ouverture": 8, "profondeur": 6, "hauteur": 5},
				"montage":     M{"heures": 3, "demontage": 1, "services": "Balances 3 h"},
				"besoinsTech": "Console 48 voies, 4 retours, praticable batterie 2 × 2 m hauteur 40 cm.",
				"notes":       "",
				"materiel": append(materielDemo(M{"console-son-num": 1, "retour": 4, "side": 1, "sm58": 4, "sm57": 6, "kit-batterie": 1, "di": 6, "pied-micro-grand": 10,
					"praticable": 2, "asservi-spot": 8, "par-led": 12, "brouillard": 1}),
					M{"refId": "mat_ears", "qte": 4, "fournit": "cie", "note": ""},
					M{"refId": "mat_lecteur", "qte": 1, "fournit": "cie", "note": "Ordinateur de séquences"}),
			}},
		},
	}
	structures = append(structures, M{"id": "str_loueur", "nom": "Scène & Lumière Location", "type": "Loueur / prestataire", "discipline": "Autre", "ville": "Vénissieux",
		"siteWeb": "", "licence": "", "membres": L{}, "accueil": M{"loges": "", "catering": "", "besoins": ""}, "ficheTechnique": "", "notes": "Livraison possible la veille, retour le lendemain."})
	// Prestataires de la démo (onglet Prestations)
	for _, x := range []M{
		{"id": "str_secu", "nom": "Vigilance Événements", "ville": "Lyon", "notes": "Agents de sécurité et SSIAP."},
		{"id": "str_traiteur", "nom": "Les Toques du Rhône", "ville": "Villeurbanne", "notes": "Traiteur, repas des équipes."},
	} {
		x["type"], x["discipline"], x["siteWeb"], x["licence"], x["membres"], x["ficheTechnique"] = "Loueur / prestataire", "Autre", "", "", L{}, ""
		x["accueil"] = M{"loges": "", "catering": "", "besoins": ""}
		structures = append(structures, x)
	}
	if err := ecrire(Doc{"items": structures}, "structures.json"); err != nil {
		return err
	}

	// To-do générale
	tache := func(id, titre, statut string, priorite, echeanceOff int, notes string) M {
		t := M{"id": id, "titre": titre, "notes": notes, "statut": statut, "priorite": priorite, "echeance": "", "responsable": "",
			"cree": auj.AddDate(0, 0, -10).Format(time.RFC3339), "faitLe": ""}
		if echeanceOff != 999 {
			t["echeance"] = jour(echeanceOff)
		}
		if statut == "fait" {
			t["faitLe"] = auj.AddDate(0, 0, -2).Format(time.RFC3339)
		}
		return t
	}
	if err := ecrire(Doc{"items": L{
		tache("tch_g1", "Renouveler le CACES nacelle de Sofiane Haddad", "a_faire", 1, 7, "Expiré : prévoir la formation avant la prochaine date."),
		tache("tch_g2", "Sauvegarder la clé USB sur l'ordinateur", "a_faire", 2, 2, ""),
		tache("tch_g3", "Mettre à jour la grille des cachets 2027", "a_faire", 3, 999, ""),
	}}, "taches.json"); err != nil {
		return err
	}

	// --- Projet ---
	id := "demo-ouverture-de-saison"
	if err := os.MkdirAll(s.path("projets", id), 0o755); err != nil {
		return err
	}
	if err := ecrire(Doc{
		"nom": "Ouverture de saison — Les Tilleuls (démo)", "structure": "Association Les Tilleuls", "statut": "En cours",
		"debut": jour(P), "fin": jour(J), "couleur": "#1f5fa8", "lieux": L{"lieu_salle", "lieu_parc"},
		"structures": L{"str_filtendu", "str_nuits"},
		"contacts": L{
			M{"nom": "Olivier Brun", "fonction": "Chargé·e de production", "telephone": "04 72 00 00 11", "email": "production@lestilleuls.fr"},
			M{"nom": "Sabine Morin", "fonction": "Directrice", "telephone": "04 72 00 00 01", "email": "direction@lestilleuls.fr"},
		},
		"notes": "Journée d'ouverture de saison : théâtre en grande salle à 19 h, concert sur la scène extérieure à 21 h. Jeu de données de démonstration.",
		"feuilleRoute": M{
			"infosTechniques":  "Accès technique par le quai rue Bonnet. Talkies canal 3 (régie) et 5 (plateau).",
			"infosArtistiques": "Loges au 1er étage. Merci d'être en loge 1 h avant la représentation.",
			"notes":            "Repli du concert en grande salle en cas d'orage : décision à 16 h.",
		},
		"cree": auj.AddDate(0, 0, -30).Format(time.RFC3339),
	}, "projets", id, "projet.json"); err != nil {
		return err
	}

	// Équipe embauchée
	nCachet := 0
	cachet := func(off int, montant float64, note string) M {
		nCachet++
		return M{"id": fmt.Sprintf("cac_demo%d", nCachet), "date": jour(off), "nombre": 1, "montantBrut": montant, "note": note}
	}
	aff := func(id, pid, fonction, contrat string, dpae bool, cachets L, notes string) M {
		a := M{"id": id, "personneId": pid, "fonction": fonction, "debut": "", "fin": "", "contrat": contrat, "dpae": dpae, "dpaeDate": "", "cachets": cachets, "notes": notes}
		if dpae {
			a["dpaeDate"] = jour(-7)
		}
		return a
	}
	if err := ecrire(Doc{"items": L{
		aff("aff_camille", "per_camille", "Régie lumière", "signe", true, L{cachet(P, 230, "Prémontage"), cachet(J0, 230, "Montage"), cachet(J, 230, "Représentation")}, ""),
		aff("aff_julien", "per_julien", "Régie son", "signe", true, L{cachet(J0, 230, "Montage"), cachet(J, 230, "Concert")}, "Logé à l'hôtel (vient de Grenoble)."),
		aff("aff_sofiane", "per_sofiane", "Régie plateau", "envoye", true, L{cachet(J0, 210, "Montage"), cachet(J, 210, "Représentation")}, ""),
		aff("aff_nina", "per_nina", "Tech. lumière", "a_faire", false, L{cachet(P, 190, "Prémontage"), cachet(J0, 190, "Montage")}, ""),
		aff("aff_thomas", "per_thomas", "Machiniste", "signe", true, L{cachet(J0, 190, "Montage")}, "Conduit le camion de location."),
		aff("aff_elodie", "per_elodie", "Habillage", "a_faire", false, L{}, ""),
	}}, "projets", id, "equipe.json"); err != nil {
		return err
	}

	// Programmation : les deux spectacles achetés
	frais := func(t, h, r string, montantT float64) M {
		return M{"transport": M{"charge": t, "montant": montantT}, "hebergement": M{"charge": h, "montant": nil}, "repas": M{"charge": r, "montant": nil}}
	}
	if err := ecrire(Doc{"items": L{
		M{"id": "prg_precieuses", "spectacleId": "spc_precieuses", "structureId": "str_filtendu", "typeContrat": "Cession", "statut": "Signé",
			"reference": "CES-2026-014", "dateSignature": jour(-20), "interlocuteurId": "per_helene", "representations": 1,
			"montantHT": 4500, "tauxTVA": 5.5, "coRealisation": M{"partCompagnie": nil, "minimumGaranti": nil}, "apport": nil,
			"frais":      frais("Compagnie", "Organisateur (pris en charge)", "Organisateur (pris en charge)", 0),
			"droits":     M{"societe": "SACD", "charge": "Organisateur", "taux": 12, "montant": 540},
			"facture":    M{"recue": false, "date": "", "payee": false, "datePaiement": ""},
			"accueillis": L{"per_helene", "per_bastien", "per_ines", "per_marc"}, "supplementaires": 0, "notes": ""},
		M{"id": "prg_lumen", "spectacleId": "spc_lumen", "structureId": "str_nuits", "typeContrat": "Cession", "statut": "Contrat envoyé",
			"reference": "CES-2026-015", "dateSignature": "", "interlocuteurId": "per_lea", "representations": 1,
			"montantHT": 3800, "tauxTVA": 5.5, "coRealisation": M{"partCompagnie": nil, "minimumGaranti": nil}, "apport": nil,
			"frais":      frais("Organisateur (défraiement)", "Organisateur (pris en charge)", "Organisateur (pris en charge)", 350),
			"droits":     M{"societe": "SACEM", "charge": "Organisateur", "taux": nil, "montant": 420},
			"facture":    M{"recue": false, "date": "", "payee": false, "datePaiement": ""},
			"accueillis": L{"per_lea", "per_karim", "per_zoe", "per_hugo"}, "supplementaires": 0, "notes": "Contrat renvoyé signé attendu."},
	}}, "projets", id, "programmation.json"); err != nil {
		return err
	}

	// Planning
	th := L{"per_helene", "per_bastien", "per_ines", "per_marc"}
	nf := L{"per_lea", "per_karim", "per_zoe", "per_hugo"}
	join := func(ls ...L) L {
		out := L{}
		for _, l := range ls {
			out = append(out, l...)
		}
		return out
	}
	techs := L{"per_camille", "per_julien", "per_sofiane", "per_nina", "per_thomas"}
	evt := func(id, typ, titre string, off int, deb string, offFin int, fin, lieu, public string, convoques L, spectacle, structure, notes string) M {
		return M{"id": id, "type": typ, "titre": titre, "debut": dt(off, deb), "fin": dt(offFin, fin), "lieuId": lieu, "public": public,
			"convoques": convoques, "spectacleId": spectacle, "structureId": structure, "notes": notes}
	}
	poste := func(id, fonction, pid string) M { return M{"id": id, "fonction": fonction, "personneId": pid} }
	evts := L{
		evt("evt_reu", "Réunion", "Réunion de production", P-2, "10:00", P-2, "11:30", "lieu_salle", "technique", L{"per_camille", "per_julien", "per_sofiane"}, "", "", "Avec la direction technique du lieu."),
		evt("evt_pre", "Montage", "Prémontage lumière", P, "09:00", P, "17:00", "lieu_salle", "technique", L{"per_camille", "per_nina"}, "", "", "Accroche et focus de la face."),
		evt("evt_m1", "Montage", "Montage scène extérieure", J0, "08:00", J0, "12:00", "lieu_parc", "technique", L{"per_sofiane", "per_thomas", "per_julien"}, "", "", "Camion de location à récupérer à 7 h."),
		evt("evt_m2", "Montage", "Montage lumière grande salle", J0, "09:00", J0, "12:00", "lieu_salle", "technique", L{"per_camille", "per_nina"}, "", "", ""),
		evt("evt_r1", "Repas", "Déjeuner équipe", J0, "12:00", J0, "13:00", "lieu_salle", "technique", techs, "", "", "Cantine de l'Espace culturel."),
		evt("evt_m3", "Montage", "Son et patch scène extérieure", J0, "13:00", J0, "18:00", "lieu_parc", "technique", L{"per_julien", "per_sofiane", "per_thomas"}, "", "", ""),
		evt("evt_m4", "Montage", "Réglages lumière grande salle", J0, "13:00", J0, "19:00", "lieu_salle", "technique", L{"per_camille", "per_nina"}, "", "", ""),
		evt("evt_j1", "Montage", "Déchargement et montage décor", J, "09:00", J, "13:00", "lieu_salle", "technique", L{"per_sofiane", "per_thomas", "per_camille", "per_marc"}, "spc_precieuses", "str_filtendu", "Arrivée du 20 m³ de la compagnie vers 9 h."),
		evt("evt_j2", "Repas", "Déjeuner", J, "13:00", J, "14:00", "lieu_salle", "tous", join(L{"per_sofiane", "per_thomas", "per_camille", "per_julien", "per_elodie"}, th), "", "", ""),
		evt("evt_j3", "Raccord", "Raccord son théâtre", J, "14:00", J, "15:00", "lieu_salle", "technique", L{"per_julien", "per_marc"}, "spc_precieuses", "str_filtendu", "À déplacer : Julien est aussi aux balances (conflit volontaire pour la démo)."),
		evt("evt_j4", "Raccord", "Balances Lumen", J, "14:00", J, "17:00", "lieu_parc", "tous", join(L{"per_julien", "per_thomas"}, nf), "spc_lumen", "str_nuits", ""),
		evt("evt_j5", "Raccord", "Raccord Les Précieuses ridicules", J, "15:30", J, "17:30", "lieu_salle", "tous", join(L{"per_camille", "per_elodie"}, th), "spc_precieuses", "str_filtendu", "Filage technique puis raccord comédiens."),
		evt("evt_j6", "Repas", "Dîner", J, "18:00", J, "19:00", "lieu_salle", "tous", join(techs, L{"per_elodie"}, th, nf), "", "", "Catering en loges pour Les Nuits Fauves."),
		evt("evt_j7", "Représentation", "Les Précieuses ridicules", J, "19:00", J, "20:25", "lieu_salle", "tous", join(L{"per_camille", "per_nina", "per_sofiane", "per_elodie"}, th), "spc_precieuses", "str_filtendu", "Ouverture des portes 18 h 30."),
		evt("evt_j8", "Représentation", "Lumen — concert", J, "21:00", J, "22:30", "lieu_parc", "tous", join(L{"per_julien", "per_thomas"}, nf), "spc_lumen", "str_nuits", ""),
		evt("evt_j9", "Démontage", "Démontage général", J, "22:30", J+1, "01:30", "lieu_parc", "technique", join(techs, L{"per_marc", "per_hugo"}), "", "", "Chargement du 20 m³ de la compagnie en priorité."),
	}
	// Postes non nominatifs : représentation (poste lumière pourvu), démontage (2 machinistes à pourvoir)
	for _, x := range evts {
		e := x.(M)
		switch e["id"] {
		case "evt_j7":
			e["postes"] = L{poste("pst_1", "Régie lumière", "per_camille"), poste("pst_2", "Tech. lumière", "per_nina")}
		case "evt_j9":
			e["postes"] = L{poste("pst_3", "Machiniste", "per_thomas"), poste("pst_4", "Machiniste", ""), poste("pst_5", "Machiniste", "")}
		case "evt_j1":
			e["postes"] = L{poste("pst_6", "Machiniste", "")}
		}
	}
	if err := ecrire(Doc{"items": evts}, "projets", id, "planning.json"); err != nil {
		return err
	}

	// VHR : voyages et hébergements, par équipe ou par spectacle
	if err := ecrire(Doc{
		"transports": L{
			M{"id": "trp_camion", "progId": "", "date": jour(J0), "heureDepart": "07:00", "depart": "Loueur Villeurbanne", "arrivee": "Parc des Tilleuls", "heureArrivee": "07:30",
				"mode": "Camion", "vehicule": "20 m³ de location", "reference": "LOC-88213", "conducteurId": "per_thomas", "passagers": L{"per_sofiane"}, "notes": "Retour du camion le lendemain 10 h."},
			M{"id": "trp_decor", "progId": "prg_precieuses", "date": jour(J), "heureDepart": "04:30", "depart": "Montreuil (dépôt de la compagnie)", "arrivee": "Espace culturel Les Tilleuls", "heureArrivee": "09:00",
				"mode": "Utilitaire", "vehicule": "20 m³ décor", "reference": "", "conducteurId": "per_marc", "passagers": L{}, "notes": ""},
			M{"id": "trp_train", "progId": "prg_precieuses", "date": jour(J), "heureDepart": "09:04", "depart": "Paris Gare de Lyon", "arrivee": "Lyon Part-Dieu", "heureArrivee": "11:00",
				"mode": "Train", "vehicule": "TGV 6611", "reference": "Dossier QXKZ7P", "conducteurId": "", "passagers": L{"per_helene", "per_bastien", "per_ines"}, "notes": "Navette depuis la gare : Olivier Brun."},
			M{"id": "trp_minibus", "progId": "prg_lumen", "date": jour(J), "heureDepart": "10:30", "depart": "Grenoble", "arrivee": "Parc des Tilleuls", "heureArrivee": "12:30",
				"mode": "Minibus", "vehicule": "9 places + remorque", "reference": "", "conducteurId": "per_hugo", "passagers": L{"per_lea", "per_karim", "per_zoe"}, "notes": "Défraiement 350 € (voir contrat)."},
		},
		"hebergements": L{
			M{"id": "heb_julien", "progId": "", "nom": "Hôtel du Parc", "adresse": "3 avenue du Parc, 69100 Villeurbanne", "telephone": "04 72 11 22 33",
				"arrivee": jour(J0), "depart": jour(J + 1), "reference": "HP-5521", "petitDejeuner": "Petit-déjeuner 6 h 30 – 10 h", "notes": "",
				"chambres": L{M{"id": "ch_j1", "type": "Single", "occupants": L{"per_julien"}}, M{"id": "ch_j2", "type": "Single", "occupants": L{"per_nina"}}}},
			M{"id": "heb_filtendu", "progId": "prg_precieuses", "nom": "Hôtel du Parc", "adresse": "3 avenue du Parc, 69100 Villeurbanne", "telephone": "04 72 11 22 33",
				"arrivee": jour(J), "depart": jour(J + 1), "reference": "HP-5522", "petitDejeuner": "Petit-déjeuner 6 h 30 – 10 h", "notes": "",
				"chambres": L{
					M{"id": "ch_f1", "type": "Single", "occupants": L{"per_helene"}}, M{"id": "ch_f2", "type": "Single", "occupants": L{"per_bastien"}},
					M{"id": "ch_f3", "type": "Single", "occupants": L{"per_ines"}}, M{"id": "ch_f4", "type": "Single", "occupants": L{"per_marc"}}}},
			M{"id": "heb_nuits", "progId": "prg_lumen", "nom": "Appart'hôtel Les Canuts", "adresse": "18 rue des Canuts, 69100 Villeurbanne", "telephone": "04 72 44 55 66",
				"arrivee": jour(J), "depart": jour(J + 1), "reference": "CAN-301", "petitDejeuner": "Code d'entrée envoyé la veille", "notes": "",
				"chambres": L{
					M{"id": "ch_n1", "type": "Twin", "occupants": L{"per_lea", "per_zoe"}}, M{"id": "ch_n2", "type": "Twin", "occupants": L{"per_karim", "per_hugo"}}}},
		},
		"repas": L{},
	}, "projets", id, "logistique.json"); err != nil {
		return err
	}

	// Matériel du projet : sources du manque déjà choisies pour une partie
	loc := func(loueur, statut string, prix any) M {
		return M{"source": "location", "loueurId": loueur, "statut": statut, "prix": prix, "note": ""}
	}
	if err := ecrire(Doc{"lieuId": "lieu_salle", "items": L{M{"refId": "mat_hf-main", "qte": 2, "note": "Présentation de saison"}}, "decisions": M{
		"mat_asservi-spot":  loc("str_loueur", "demande", 480),
		"mat_par-led":       loc("str_loueur", "demande", 180),
		"mat_brouillard":    loc("str_loueur", "a_traiter", 60),
		"mat_hf-serre-tete": M{"source": "production", "loueurId": "", "statut": "confirme", "prix": nil, "note": ""},
	},
		// Locations : fiche du loueur, réception pointée avec un écart ; notre matériel : camion, valise HF chargée
		"locations": M{"str_loueur": M{"mode": "livre", "reception": jour(0), "retour": jour(2), "note": "Livraison au quai entre 8 h et 9 h"}},
		"vehicules": L{M{"id": "veh_camion", "nom": "Camion 20 m³", "charge": 3000}},
		"transport": M{
			"prod:mat_hf-serre-tete": M{"vehiculeId": "veh_camion", "colis": "Valise HF"},
		},
		"pointages": M{
			"loc:mat_par-led":        M{"reception": M{"qte": 10, "statut": "manquant", "nb": 2, "le": jour(0) + "T09:10", "note": "2 à venir avec le retour du loueur"}},
			"loc:mat_brouillard":     M{"reception": M{"qte": 2, "statut": "abime", "nb": 1, "le": jour(0) + "T09:10", "note": "Réservoir fissuré"}},
			"prod:mat_hf-serre-tete": M{"depart": M{"qte": 3, "statut": "bon", "nb": 0, "le": jour(-1) + "T17:30", "note": ""}},
		},
	}, "projets", id, "materiel.json"); err != nil {
		return err
	}

	// Prestations : budget par poste, sécurité commandée, traiteur en attente de devis
	// (la location du loueur est proposée depuis l'onglet Matériel)
	ligne := func(id, des string, qte, pu, taux float64) M {
		return M{"id": id, "designation": des, "qte": qte, "pu": pu, "taux": taux}
	}
	numBC := "BC-" + jour(-20)[:4] + "-001"
	if err := ecrire(Doc{"reglages": M{"budgetEn": "ht"},
		"budget": L{
			M{"id": "bud_lum", "poste": "Lumière", "prevu": 1500},
			M{"id": "bud_secu", "poste": "Sécurité", "prevu": 2400},
			M{"id": "bud_trait", "poste": "Restauration / traiteur", "prevu": 900},
		},
		"items": L{
			M{"id": "pre_secu", "prestataireId": "str_secu", "poste": "Sécurité", "objet": "Agents de sécurité et SSIAP, deux soirs",
				"du": jour(0), "au": jour(1), "note": "Contrôle des accès, rondes, évacuation ; présence SSIAP pendant l'accueil du public.", "annulee": false,
				"devis": M{"demandeLe": jour(-30), "recuLe": jour(-25), "numero": "D-118", "ht": 1400, "taux": 20},
				"commande": M{"numero": numBC, "date": jour(-20), "envoyeeLe": jour(-20), "conditions": "Arrivée des agents à 18 h ; paiement à 30 jours fin de mois.",
					"lignes": L{ligne("lg_1", "Agent de sécurité (heures)", 32, 28, 20), ligne("lg_2", "SSIAP 1 (heures)", 12, 32, 20), ligne("lg_3", "Frais de dossier", 1, 80, 20)}},
				"execution": M{"statut": "a_venir"}, "facture": M{}},
			M{"id": "pre_trait", "prestataireId": "str_traiteur", "poste": "Restauration / traiteur", "objet": "Repas des équipes (midi et soir)",
				"du": jour(0), "au": jour(1), "note": "Environ 25 couverts par repas, 3 végétariens.", "annulee": false,
				"devis": M{"demandeLe": jour(-12)}, "commande": M{"lignes": L{M{"id": "lg_4", "designation": "Repas équipe", "qte": 100, "pu": nil, "taux": 10}}}, "execution": M{"statut": "a_venir"}, "facture": M{}},
		},
	}, "projets", id, "prestations.json"); err != nil {
		return err
	}
	if err := ecrire(Doc{"bc": M{jour(-20)[:4]: 1}}, "compteurs.json"); err != nil {
		return err
	}

	// Mon parc : matériel propre étiqueté (pièces et lots) et un prêt en cours à la compagnie
	art := func(n int, ref, nom string, lot bool, qte int, etat, empl string) M {
		return M{"id": fmt.Sprintf("art_%04d", n), "code": fmt.Sprintf("M%04d", n), "refId": "mat_" + ref, "nom": nom, "lot": lot, "qte": qte, "serie": "", "etat": etat, "emplacement": empl, "note": ""}
	}
	articles := L{
		art(1, "pc1k", "", false, 1, "ok", "Dépôt, étagère A"), art(2, "pc1k", "", false, 1, "ok", "Dépôt, étagère A"),
		art(3, "pc1k", "", false, 1, "ok", "Dépôt, étagère A"), art(4, "pc1k", "", false, 1, "reparer", "Atelier"),
		art(5, "par-led", "", false, 1, "ok", "Dépôt, flight PAR"), art(6, "par-led", "", false, 1, "ok", "Dépôt, flight PAR"),
		art(7, "sm58", "", false, 1, "ok", "Valise micros"), art(8, "sm58", "", false, 1, "ok", "Valise micros"),
		art(9, "pied-micro-grand", "", false, 1, "ok", "Dépôt"), art(10, "console-lum", "", false, 1, "ok", "Régie"),
		art(11, "p17", "Prolongateurs P17 10 m", true, 6, "ok", "Dépôt, bac câbles"),
		art(12, "pied-micro-petit", "", false, 1, "hs", "Dépôt"),
	}
	if err := ecrire(Doc{"items": articles, "prefixe": "M", "suivant": 13}, "parc.json"); err != nil {
		return err
	}
	if err := ecrire(Doc{"items": L{
		M{"id": "pret_demo1", "type": "pret", "emprunteur": M{"structureId": "str_filtendu", "nom": "Compagnie du Fil tendu", "contact": "Régie : 06 00 00 00 00"},
			"du": jour(-3), "au": jour(4), "cree": jour(-4) + "T10:00", "clos": "",
			"caution":  M{"statut": "recue", "montant": 500, "note": "chèque"},
			"articles": L{M{"articleId": "art_0001", "qte": 1}, M{"articleId": "art_0002", "qte": 1}, M{"articleId": "art_0005", "qte": 1}, M{"articleId": "art_0011", "qte": 4}},
			"sorties":  M{"art_0001": M{"qte": 1, "le": jour(-3) + "T09:30"}, "art_0002": M{"qte": 1, "le": jour(-3) + "T09:30"}, "art_0005": M{"qte": 1, "le": jour(-3) + "T09:31"}, "art_0011": M{"qte": 4, "le": jour(-3) + "T09:32"}},
			"retours":  M{}, "annules": M{}, "note": "Pour leurs répétitions"},
		M{"id": "pret_demo2", "type": "location", "emprunteur": M{"structureId": "", "nom": "Association Les Tréteaux", "contact": "Camille, 06 00 00 00 01"},
			"du": jour(-20), "au": jour(-15), "cree": jour(-22) + "T14:00", "clos": jour(-14) + "T18:00",
			"caution":  M{"statut": "rendue", "montant": 300, "note": ""},
			"articles": L{M{"articleId": "art_0007", "qte": 1}, M{"articleId": "art_0008", "qte": 1}, M{"articleId": "art_0009", "qte": 1}},
			"sorties":  M{"art_0007": M{"qte": 1, "le": jour(-20) + "T10:00"}, "art_0008": M{"qte": 1, "le": jour(-20) + "T10:00"}, "art_0009": M{"qte": 1, "le": jour(-20) + "T10:01"}},
			"retours":  M{"art_0007": M{"qte": 1, "statut": "bon", "nb": 0, "note": "", "le": jour(-14) + "T17:50"}, "art_0008": M{"qte": 1, "statut": "bon", "nb": 0, "note": "", "le": jour(-14) + "T17:50"}, "art_0009": M{"qte": 1, "statut": "bon", "nb": 0, "note": "", "le": jour(-14) + "T17:51"}},
			"annules":  M{}, "note": ""},
	}}, "prets.json"); err != nil {
		return err
	}

	// Pointage : prémontage pointé (écarts), montage d'aujourd'hui en partie
	ptg := func(id, pid string, off int, deb, fin string, pause int, evtID, note string) M {
		return M{"id": id, "personneId": pid, "debut": dt(off, deb), "fin": dt(off, fin), "pauseMin": pause, "evenementId": evtID, "note": note}
	}
	if err := ecrire(Doc{"items": L{
		ptg("ptg_1", "per_camille", P, "09:00", "18:30", 45, "evt_pre", "Focus prolongé (pont de face)."),
		ptg("ptg_2", "per_nina", P, "09:00", "17:00", 60, "evt_pre", ""),
		ptg("ptg_3", "per_thomas", J0, "08:00", "12:00", 0, "evt_m1", ""),
		ptg("ptg_4", "per_thomas", J0, "13:00", "19:30", 0, "evt_m3", "Retour du matériel son au dépôt."),
	}}, "projets", id, "pointage.json"); err != nil {
		return err
	}

	// Journal de bord : prémontage et montage
	msg := func(id string, off int, hm, service, sev, texte string) M {
		return M{"id": id, "quand": dt(off, hm), "service": service, "severite": sev, "texte": texte, "cree": auj.Format(time.RFC3339)}
	}
	if err := ecrire(Doc{"items": L{
		msg("jrn_1", P, "09:05", "Lumière", "info", "Arrivée Camille et Nina, accès plateau OK."),
		msg("jrn_2", P, "11:40", "Lumière", "incident", "2 découpes 614 HS sur le pont de face : remplacées par le stock du lieu."),
		msg("jrn_3", P, "17:20", "Général", "suivre", "Focus face à reprendre demain matin (pont trop bas de 20 cm)."),
		msg("jrn_4", J0, "07:40", "Transport", "incident", "Camion de location livré avec 40 min de retard."),
		msg("jrn_5", J0, "10:15", "Son", "info", "Patch scène extérieure terminé, tests des retours à 14 h."),
		msg("jrn_6", J0, "12:30", "Sécurité", "urgent", "Issue de secours côté cour encombrée par les flight-cases : dégagée, rappel fait à l'équipe."),
	}}, "projets", id, "journal.json"); err != nil {
		return err
	}

	// Notes : compte rendu de la réunion de production, notes du projet et générales
	note := func(id, titre string, off int, contenu, evtID string, epingle bool) M {
		t := auj.AddDate(0, 0, off).Format(time.RFC3339)
		return M{"id": id, "titre": titre, "date": jour(off), "contenu": contenu, "epingle": epingle, "evenementId": evtID, "cree": t, "modifie": t}
	}
	if err := ecrire(Doc{"items": L{
		note("note_reu", "Réunion de production", P-2, "Réunion de production — 10 h\nLieu : Espace culturel Les Tilleuls — grande salle\nParticipants : Camille Roche, Julien Morel, Sofiane Haddad, Anne Lambert (lieu)\n\nOrdre du jour\n- Planning de montage\n- Scène extérieure : alimentation et repli pluie\n- Accueil des compagnies\n\nÉchanges et décisions\n- Montage de la scène extérieure la veille, dès 8 h\n- Repli en grande salle si orage, décision à 16 h avec la direction\n- Catering des deux compagnies en loges, dîner commun à 18 h\n\nActions (qui, quoi, pour quand)\n- ✓ Réserver le camion 20 m³ (Thomas)\n- Vérifier l'alimentation 63 A de la scène extérieure (Sofiane, avant le montage)\n- Envoyer le plan de feu adapté à la compagnie (Camille)\n- Confirmer le nombre de couverts au traiteur (Alex, J-2)", "evt_reu", false),
		note("note_lieu", "Points à voir avec le lieu", -1, "- Badges parking pour le minibus des Nuits Fauves\n- Clé du portail nord du parc\n- Contact du gardien le soir du démontage", "", true),
	}}, "projets", id, "notes.json"); err != nil {
		return err
	}

	// Agenda personnel : rendez-vous hors projet et liés au projet
	rdv := func(id, typ, titre string, off int, deb, fin string, journee bool, lieuID, lieuLibre string, pers L, structure, avec, projet, notes string) M {
		r := M{"id": id, "type": typ, "titre": titre, "debut": dt(off, deb), "fin": dt(off, fin), "journee": journee, "lieuId": lieuID, "lieuLibre": lieuLibre,
			"personnes": pers, "structureId": structure, "avec": avec, "projetId": projet, "notes": notes}
		if journee {
			r["debut"], r["fin"] = dt(off, "00:00"), dt(off+1, "00:00")
		}
		return r
	}
	if err := ecrire(Doc{"items": L{
		rdv("rdv_ville", "Rendez-vous client", "Festival d'été 2027 : premier rendez-vous", 2, "10:00", "11:30", false, "", "Mairie de Saint-Aubin, bureau du service culturel", L{}, "", "Ville de Saint-Aubin, service culturel", "", "Présenter les références et une première estimation technique."),
		rdv("rdv_visite", "Visite technique", "Visite technique du parc", -4, "14:00", "16:00", false, "lieu_parc", "", L{"per_anne"}, "", "", id, "Mesurer la scène, repérer les alimentations."),
		rdv("rdv_compta", "Administratif", "Comptable : bilan intermittence", 3, "09:30", "10:30", false, "", "Visio", L{}, "", "Cabinet Martel", "", ""),
		rdv("rdv_cie", "Réunion", "Nuits Fauves : fiche technique 2027", 5, "11:00", "12:00", false, "", "Visio", L{"per_lea", "per_hugo"}, "str_nuits", "", "", ""),
		rdv("rdv_conges", "Congés", "Congés", 9, "", "", true, "", "", L{}, "", "", "", ""),
	}}, "agenda.json"); err != nil {
		return err
	}
	if err := ecrire(Doc{"items": L{
		note("note_mat", "Matériel à racheter", -10, "- 2 gaffers noirs mats\n- Piles AA pour les HF\n- Rallonges DMX 5 points (x4)", "", true),
		M{"id": "note_visite", "titre": "Visite technique du parc", "date": jour(-4), "epingle": false, "evenementId": "", "agendaId": "rdv_visite",
			"cree": auj.AddDate(0, 0, -4).Format(time.RFC3339), "modifie": auj.AddDate(0, 0, -4).Format(time.RFC3339),
			"contenu": "Visite technique du parc — 14 h\nLieu : Parc des Tilleuls — scène extérieure\nParticipants : Anne Lambert\n\nÉchanges et décisions\n- Scène 10 × 8 m couverte, alimentation 63 A côté cour\n- Pas de quai : prévoir un transpalette\n\nActions (qui, quoi, pour quand)\n- Demander le plan d'implantation à Anne"},
	}}, "notes.json"); err != nil {
		return err
	}

	// Bureau : pistes (prospection, booking, avant-projets), frais, échéances
	maj := auj.Format(time.RFC3339)
	piste := func(pid, titre, typ, etape, organisme, contact, dates, montant, action string, relance int, echanges L, notes string) M {
		r := M{"id": pid, "titre": titre, "type": typ, "etape": etape, "organisme": organisme, "contactId": contact, "lieuId": "",
			"dates": dates, "montant": montant, "prochaineAction": action, "relance": "", "echanges": echanges, "notes": notes,
			"projetId": "", "cree": maj, "maj": maj, "datesOption": L{}}
		if relance != 999 {
			r["relance"] = jour(relance)
		}
		return r
	}
	echange := func(eid string, off int, texte string) M { return M{"id": eid, "date": jour(off), "texte": texte} }
	option := func(oid string, debut, fin int, libelle string) M {
		return M{"id": oid, "debut": jour(debut), "fin": jour(fin), "libelle": libelle}
	}
	pVille := piste("opp_ville", "Festival d'été 2027 — Ville de Saint-Aubin", "Prospection", "contacte", "Ville de Saint-Aubin, service culturel", "", "juillet 2027, 3 soirs", "6000",
		"Préparer une estimation technique pour le rendez-vous", 2, L{echange("ech_v1", -6, "Appel : ils cherchent une régie générale pour 3 soirées en plein air.")}, "")
	pVille["datesOption"] = L{option("opt_v1", 40, 42, "3 soirées en plein air")}
	pNuits := piste("opp_nuits", "Les Nuits Fauves — tournée 2027", "Booking", "proposition", "Les Nuits Fauves", "per_lea", "printemps 2027, 12 dates", "8400",
		"Relancer pour le devis de régie de tournée", -1, L{echange("ech_n1", -12, "Devis envoyé : régie de tournée, 12 dates."), echange("ech_n2", -20, "Rencontre après le concert : intéressés.")}, "")
	pNuits["datesOption"] = L{option("opt_n1", 21, 23, "Première série (Lyon)"), option("opt_n2", 35, 36, "Grenoble")}
	if err := ecrire(Doc{"items": L{
		pVille, pNuits,
		piste("opp_cirque", "Création cirque — avant-projet technique", "Avant-projet", "a_contacter", "Collectif Hors Piste", "", "automne 2027", "",
			"Premier appel pour comprendre le projet", 6, L{}, "Recommandé par Anne Lambert."),
		piste("opp_salon", "Salon pro — régie de plateau", "Prospection", "perdu", "Agence Événements & Co", "", "", "1500", "", 999, L{echange("ech_s1", -30, "Ont choisi un prestataire local.")}, ""),
	}}, "opportunites.json"); err != nil {
		return err
	}
	fraisDemo := func(fid string, off int, cat, libelle, montant, km, statut string) M {
		return M{"id": fid, "date": jour(off), "categorie": cat, "libelle": libelle, "montant": montant, "tva": "", "km": km,
			"paiement": "Carte personnelle", "projetId": "", "justificatif": "", "statut": statut, "notes": ""}
	}
	if err := ecrire(Doc{"items": L{
		fraisDemo("frs_1", -4, "Indemnités kilométriques", "Lyon → Villeurbanne A/R (visite technique)", "15.26", "24", "a_rembourser"),
		fraisDemo("frs_2", -4, "Repas", "Déjeuner visite technique", "18.90", "", "a_rembourser"),
		fraisDemo("frs_3", -15, "Transport (train, avion)", "TGV Lyon – Paris (rendez-vous compagnie)", "92.00", "", "rembourse"),
		fraisDemo("frs_4", -9, "Téléphone, internet", "Forfait mobile", "19.99", "", "demande"),
	}}, "frais.json"); err != nil {
		return err
	}
	echeance := func(eid, titre, cat string, off int, rec, notes string) M {
		return M{"id": eid, "titre": titre, "categorie": cat, "date": jour(off), "recurrence": rec, "notes": notes, "faite": false, "historique": L{}}
	}
	if err := ecrire(Doc{"items": L{
		echeance("ech_urssaf", "Déclaration sociale (DSN)", "Social (URSSAF, Audiens, AFDAS…)", 4, "mensuelle", "Avant le 5 du mois"),
		echeance("ech_tva", "Déclaration de TVA", "Fiscal (TVA, impôts)", 12, "trimestrielle", ""),
		echeance("ech_rc", "Renouvellement assurance RC pro", "Assurance", 40, "annuelle", "Contrat n° 123 456"),
		echeance("ech_licence", "Licence d'entrepreneur de spectacles", "Licence, agréments", 200, "", "Renouvellement tous les 5 ans"),
	}}, "echeances.json"); err != nil {
		return err
	}

	// Bureau : mes heures d'intermittent (date anniversaire dans 4 mois)
	contrat := func(cid, employeur, fonction string, deb, fin int, h float64, brut string, aem, declare bool) M {
		return M{"id": cid, "type": "contrat", "employeur": employeur, "fonction": fonction, "projetId": "",
			"debut": jour(deb), "fin": jour(fin), "heures": h, "brut": brut, "aem": aem, "declare": declare, "notes": ""}
	}
	if err := ecrire(Doc{"items": L{
		contrat("int_1", "Théâtre de la Croix-Rousse", "Régie générale", -230, -200, 120, "2640", true, true),
		contrat("int_2", "Les Nuits Fauves", "Régie générale", -170, -150, 84, "1890", true, true),
		contrat("int_3", "Festival Les Arts Mêlés", "Régie générale", -110, -95, 96, "2160", true, true),
		M{"id": "int_4", "type": "formation", "employeur": "AFDAS — Habilitation électrique", "fonction": "", "projetId": "",
			"debut": jour(-80), "fin": jour(-78), "heures": 21, "brut": "", "aem": true, "declare": true, "notes": ""},
		contrat("int_5", "Ville de Saint-Aubin", "Régie générale", -40, -36, 48, "1150", false, true),
		contrat("int_6", "Les Nuits Fauves", "Régie de tournée", 21, 36, 110, "2500", false, false),
	}, "reglages": M{"dateAnniversaire": jour(120)}}, "intermittence.json"); err != nil {
		return err
	}

	// To-do du projet, avec phase (étude, préparation, exploitation, bilan) et durée en jours pour le Gantt
	ph := func(t M, phase string, duree, faitOff int) M {
		t["phase"] = phase
		if duree > 0 {
			t["duree"] = duree
		}
		if t["statut"] == "fait" {
			t["faitLe"] = jour(faitOff) + "T10:00:00Z"
		}
		return t
	}
	jalon := func(t M) M {
		t["jalon"] = true
		return t
	}
	return ecrire(Doc{"items": L{
		ph(tache("tch_p8", "Visite technique des lieux", "fait", 2, -40, ""), "etude", 1, -40),
		ph(tache("tch_p9", "Valider le budget technique avec la production", "fait", 1, -30, ""), "etude", 6, -29),
		jalon(ph(tache("tch_p12", "Validation de la fiche technique par les compagnies", "fait", 1, -12, ""), "preparation", 0, -12)),
		ph(tache("tch_p1", "Relancer Les Nuits Fauves pour le contrat signé", "a_faire", 1, -2, "Contrat envoyé, pas de retour."), "preparation", 0, 0),
		ph(tache("tch_p2", "Faire la DPAE de Nina Lefèvre et d'Élodie Vasseur", "a_faire", 1, 0, ""), "preparation", 2, 0),
		ph(tache("tch_p3", "Envoyer les feuilles de route aux compagnies", "en_cours", 2, 0, ""), "preparation", 4, 0),
		ph(tache("tch_p4", "Réserver l'hôtel des compagnies", "fait", 2, -5, ""), "preparation", 3, -6),
		ph(tache("tch_p5", "Commander le catering des loges", "a_faire", 2, 1, "Voir besoins d'accueil des deux compagnies."), "preparation", 2, 0),
		ph(tache("tch_p6", "Vérifier l'alimentation 63 A de la scène extérieure", "a_faire", 1, 0, ""), "exploitation", 0, 0),
		ph(tache("tch_p7", "Préparer le plan de repli en cas d'orage", "a_faire", 3, 999, ""), "exploitation", 0, 0),
		ph(tache("tch_p10", "Faire le point des heures avec la production", "a_faire", 2, 5, ""), "bilan", 0, 0),
		ph(tache("tch_p11", "Envoyer le bilan aux compagnies et au lieu", "a_faire", 2, 10, ""), "bilan", 3, 0),
	}}, "projets", id, "taches.json")
}

// Lignes de matériel de la démo (références du catalogue pré-rempli, voir web/src/materiel.js), triées pour un résultat stable
func materielDemo(q M) L {
	ids := make([]string, 0, len(q))
	for id := range q {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	out := L{}
	for _, id := range ids {
		out = append(out, M{"refId": "mat_" + id, "qte": q[id], "fournit": "accueil", "note": ""})
	}
	return out
}
