package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Calendriers en ligne (iCloud, Google…) en lecture seule : RG télécharge le
// lien de publication (.ics) et en garde une copie dans data/agenda-externe.json,
// affichée hors connexion. C'est la seule fonction de RG qui utilise internet,
// et seulement si un calendrier est configuré (Paramètres).
//
// config.json : "calendriersExternes": [{ "id", "nom", "url", "couleur" }]
// agenda-externe.json : { calendriers: [{ id, nom, couleur, misAJour, nb }], items: [{ calId, ...rdvExterne }] }

type rdvCalendrier struct {
	CalID string `json:"calId"`
	rdvExterne
}

type etatCalendrier struct {
	Verifie time.Time `json:"verifie"` // dernière tentative
	Erreur  string    `json:"erreur"`
}

type synchroCalendriers struct {
	enCours sync.Mutex // une synchronisation à la fois
	mu      sync.Mutex
	etats   map[string]etatCalendrier
	client  *http.Client
	// suspendu : vrai pendant qu'une nouvelle version (mise à jour) a pris le relais
	suspendu atomic.Bool
}

var synchro = &synchroCalendriers{etats: map[string]etatCalendrier{}, client: &http.Client{Timeout: 25 * time.Second}}

func defaultAgendaExterne() Doc { return Doc{"calendriers": []any{}, "items": []any{}} }

type calendrierConfig struct {
	ID      string `json:"id"`
	Nom     string `json:"nom"`
	URL     string `json:"url"`
	Couleur string `json:"couleur"`
}

func calendriersConfigures(s *Store) []calendrierConfig {
	cfg, err := s.Read(defaultConfig, "config.json")
	if err != nil {
		return nil
	}
	b, _ := json.Marshal(cfg["calendriersExternes"])
	var l []calendrierConfig
	json.Unmarshal(b, &l)
	out := l[:0]
	for _, c := range l {
		if c.ID != "" && strings.TrimSpace(c.URL) != "" {
			out = append(out, c)
		}
	}
	return out
}

// Lien de publication : webcal:// → https://
func urlCalendrier(brut string) (string, error) {
	brut = strings.TrimSpace(brut)
	if strings.HasPrefix(strings.ToLower(brut), "webcal://") {
		brut = "https://" + brut[len("webcal://"):]
	}
	u, err := url.Parse(brut)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
		return "", errors.New("lien de calendrier invalide (attendu : webcal://… ou https://…)")
	}
	return u.String(), nil
}

func (sc *synchroCalendriers) telecharger(lien string) (string, error) {
	u, err := urlCalendrier(lien)
	if err != nil {
		return "", err
	}
	req, _ := http.NewRequest("GET", u, nil)
	req.Header.Set("User-Agent", "RG-regie-generale")
	rep, err := sc.client.Do(req)
	if err != nil {
		return "", errors.New("hors connexion ou serveur injoignable")
	}
	defer rep.Body.Close()
	if rep.StatusCode != 200 {
		return "", fmt.Errorf("le serveur du calendrier répond %d (lien expiré ou calendrier non public ?)", rep.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(rep.Body, 20<<20))
	if err != nil {
		return "", errors.New("téléchargement interrompu")
	}
	if !strings.Contains(string(b[:min(len(b), 2000)]), "BEGIN:VCALENDAR") {
		return "", errors.New("ce lien ne renvoie pas un calendrier (.ics)")
	}
	return string(b), nil
}

// Synchroniser télécharge chaque calendrier configuré. En cas d'échec, la
// copie précédente de ce calendrier est conservée. Le fichier n'est réécrit
// que si son contenu change (pas de sauvegarde inutile toutes les 30 min).
func (sc *synchroCalendriers) Synchroniser(s *Store) {
	sc.enCours.Lock()
	defer sc.enCours.Unlock()
	cals := calendriersConfigures(s)
	ancien, err := s.Read(defaultAgendaExterne, "agenda-externe.json")
	if err != nil {
		log.Printf("calendriers en ligne : %v", err)
		return
	}
	var anc struct {
		Calendriers []map[string]any `json:"calendriers"`
		Items       []rdvCalendrier  `json:"items"`
	}
	b, _ := json.Marshal(ancien)
	json.Unmarshal(b, &anc)

	maintenant := time.Now()
	du, au := maintenant.AddDate(0, 0, -90), maintenant.AddDate(0, 0, 400)
	calendriers := []any{}
	items := []rdvCalendrier{}
	for _, c := range cals {
		contenu, err := sc.telecharger(c.URL)
		sc.mu.Lock()
		etat := etatCalendrier{Verifie: maintenant}
		if err != nil {
			etat.Erreur = err.Error()
		}
		sc.etats[c.ID] = etat
		sc.mu.Unlock()

		meta := map[string]any{"id": c.ID, "nom": c.Nom, "couleur": c.Couleur, "misAJour": "", "nb": 0}
		if err != nil {
			// on garde la dernière copie
			for _, m := range anc.Calendriers {
				if m["id"] == c.ID {
					meta["misAJour"], meta["nb"] = m["misAJour"], m["nb"]
				}
			}
			for _, x := range anc.Items {
				if x.CalID == c.ID {
					items = append(items, x)
				}
			}
			log.Printf("calendrier « %s » : %v", c.Nom, err)
		} else {
			rdvs := rendezVousICS(contenu, du, au)
			for _, r := range rdvs {
				items = append(items, rdvCalendrier{CalID: c.ID, rdvExterne: r})
			}
			meta["misAJour"] = maintenant.Format(time.RFC3339)
			meta["nb"] = len(rdvs)
			// Même contenu qu'avant : on garde la date de mise à jour précédente pour ne pas réécrire
			for _, m := range anc.Calendriers {
				if m["id"] == c.ID && m["nb"] == float64(len(rdvs)) && memesItems(anc.Items, items, c.ID) {
					meta["misAJour"] = m["misAJour"]
				}
			}
		}
		calendriers = append(calendriers, meta)
	}
	nouveau := Doc{"calendriers": calendriers, "items": items}
	avant, _ := json.Marshal(map[string]any{"c": ancien["calendriers"], "i": ancien["items"]})
	apres, _ := json.Marshal(map[string]any{"c": nouveau["calendriers"], "i": nouveau["items"]})
	// même ordre de champs des deux côtés (structures Go d'un côté, JSON relu de l'autre)
	var norm any
	json.Unmarshal(apres, &norm)
	apres, _ = json.Marshal(norm)
	if string(avant) == string(apres) {
		return
	}
	nouveau["rev"] = ancien["rev"]
	if _, err := s.Write(nouveau, "agenda-externe.json"); err != nil {
		log.Printf("calendriers en ligne : écriture impossible : %v", err)
	}
}

func memesItems(anciens, nouveaux []rdvCalendrier, calID string) bool {
	filtre := func(l []rdvCalendrier) []rdvCalendrier {
		out := []rdvCalendrier{}
		for _, x := range l {
			if x.CalID == calID {
				out = append(out, x)
			}
		}
		return out
	}
	a, _ := json.Marshal(filtre(anciens))
	b, _ := json.Marshal(filtre(nouveaux))
	return string(a) == string(b)
}

func (sc *synchroCalendriers) etatsCopie() map[string]etatCalendrier {
	sc.mu.Lock()
	defer sc.mu.Unlock()
	out := map[string]etatCalendrier{}
	for k, v := range sc.etats {
		out[k] = v
	}
	return out
}

// Synchronisation au lancement puis toutes les 30 minutes, si un calendrier est configuré.
func (sc *synchroCalendriers) Demarrer(s *Store) {
	go func() {
		for {
			if !sc.suspendu.Load() && len(calendriersConfigures(s)) > 0 {
				sc.Synchroniser(s)
			}
			time.Sleep(30 * time.Minute)
		}
	}()
}

func (a *API) routesCalendriers(mux *http.ServeMux) {
	lire := func(w http.ResponseWriter) {
		d, err := a.store.Read(defaultAgendaExterne, "agenda-externe.json")
		if err != nil {
			writeErr(w, err)
			return
		}
		d["etats"] = synchro.etatsCopie()
		writeJSON(w, 200, d)
	}
	mux.HandleFunc("GET /api/agenda-externe", func(w http.ResponseWriter, r *http.Request) { lire(w) })
	mux.HandleFunc("POST /api/agenda-externe/synchroniser", func(w http.ResponseWriter, r *http.Request) {
		synchro.Synchroniser(a.store)
		lire(w)
	})
}
