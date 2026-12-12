package main

import (
	"sort"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata" // fuseaux horaires embarqués (Windows n'en fournit pas)
)

// Lecture d'un calendrier iCalendar (.ics), tel que publié par iCloud,
// Google Agenda ou Outlook, et dépliage des rendez-vous répétitifs sur une
// fenêtre de dates. Les heures sont rendues en heure locale de l'ordinateur,
// au format de l'appli : « AAAA-MM-JJTHH:MM ».

type rdvExterne struct {
	ID      string `json:"id"`
	Titre   string `json:"titre"`
	Debut   string `json:"debut"`
	Fin     string `json:"fin"`
	Journee bool   `json:"journee"`
	Lieu    string `json:"lieu"`
	Notes   string `json:"notes"`
}

type propICS struct {
	params map[string]string
	valeur string
}

type vevent struct {
	props map[string][]propICS
}

func (v vevent) premier(nom string) (propICS, bool) {
	l := v.props[nom]
	if len(l) == 0 {
		return propICS{}, false
	}
	return l[0], true
}
func (v vevent) texte(nom string) string {
	p, _ := v.premier(nom)
	return decoderTexte(p.valeur)
}

// lireICS découpe le fichier en événements (VEVENT), propriétés dépliées.
func lireICS(contenu string) []vevent {
	contenu = strings.ReplaceAll(contenu, "\r\n", "\n")
	// Lignes repliées : une ligne commençant par une espace ou une tabulation prolonge la précédente
	var lignes []string
	for _, l := range strings.Split(contenu, "\n") {
		if (strings.HasPrefix(l, " ") || strings.HasPrefix(l, "\t")) && len(lignes) > 0 {
			lignes[len(lignes)-1] += l[1:]
			continue
		}
		lignes = append(lignes, strings.TrimRight(l, "\r"))
	}
	var out []vevent
	var cur *vevent
	profondeur := 0 // composants imbriqués (VALARM) ignorés
	for _, l := range lignes {
		switch {
		case l == "BEGIN:VEVENT":
			cur = &vevent{props: map[string][]propICS{}}
			profondeur = 0
			continue
		case l == "END:VEVENT":
			if cur != nil {
				out = append(out, *cur)
			}
			cur = nil
			continue
		case cur != nil && strings.HasPrefix(l, "BEGIN:"):
			profondeur++
			continue
		case cur != nil && strings.HasPrefix(l, "END:"):
			profondeur--
			continue
		}
		if cur == nil || profondeur > 0 {
			continue
		}
		i := strings.Index(l, ":")
		if i < 0 {
			continue
		}
		tete, valeur := l[:i], l[i+1:]
		morceaux := strings.Split(tete, ";")
		p := propICS{params: map[string]string{}, valeur: valeur}
		for _, m := range morceaux[1:] {
			if kv := strings.SplitN(m, "=", 2); len(kv) == 2 {
				p.params[strings.ToUpper(kv[0])] = strings.Trim(kv[1], `"`)
			}
		}
		nom := strings.ToUpper(morceaux[0])
		cur.props[nom] = append(cur.props[nom], p)
	}
	return out
}

func decoderTexte(s string) string {
	r := strings.NewReplacer(`\n`, "\n", `\N`, "\n", `\,`, ",", `\;`, ";", `\\`, `\`)
	return strings.TrimSpace(r.Replace(s))
}

// lireDate renvoie l'instant, et vrai s'il s'agit d'une date seule (journée entière).
func lireDate(p propICS) (time.Time, bool, bool) {
	v := strings.TrimSpace(p.valeur)
	if p.params["VALUE"] == "DATE" || len(v) == 8 {
		t, err := time.ParseInLocation("20060102", v[:min(8, len(v))], time.Local)
		return t, true, err == nil
	}
	if strings.HasSuffix(v, "Z") {
		t, err := time.Parse("20060102T150405Z", v)
		return t.In(time.Local), false, err == nil
	}
	loc := time.Local
	if tz := p.params["TZID"]; tz != "" {
		if l, err := time.LoadLocation(tz); err == nil {
			loc = l
		}
	}
	t, err := time.ParseInLocation("20060102T150405", v, loc)
	return t, false, err == nil
}

// Durée ISO 8601 (P1D, PT1H30M, P1W…)
func lireDuree(s string) time.Duration {
	s = strings.TrimPrefix(strings.ToUpper(strings.TrimSpace(s)), "+")
	signe := time.Duration(1)
	if strings.HasPrefix(s, "-") {
		signe, s = -1, s[1:]
	}
	s = strings.TrimPrefix(s, "P")
	var d time.Duration
	nombre := ""
	enHeure := false
	for _, c := range s {
		switch {
		case c >= '0' && c <= '9':
			nombre += string(c)
		case c == 'T':
			enHeure = true
		default:
			n, _ := strconv.Atoi(nombre)
			nombre = ""
			switch {
			case c == 'W':
				d += time.Duration(n) * 7 * 24 * time.Hour
			case c == 'D':
				d += time.Duration(n) * 24 * time.Hour
			case c == 'H' && enHeure:
				d += time.Duration(n) * time.Hour
			case c == 'M' && enHeure:
				d += time.Duration(n) * time.Minute
			case c == 'S' && enHeure:
				d += time.Duration(n) * time.Second
			}
		}
	}
	return signe * d
}

var joursICS = map[string]time.Weekday{"SU": time.Sunday, "MO": time.Monday, "TU": time.Tuesday, "WE": time.Wednesday, "TH": time.Thursday, "FR": time.Friday, "SA": time.Saturday}

type regle struct {
	freq       string
	intervalle int
	count      int
	until      time.Time
	byday      []struct {
		n int
		j time.Weekday
	}
	bymonthday []int
}

func lireRegle(s string) regle {
	r := regle{intervalle: 1}
	for _, morceau := range strings.Split(s, ";") {
		kv := strings.SplitN(morceau, "=", 2)
		if len(kv) != 2 {
			continue
		}
		v := kv[1]
		switch strings.ToUpper(kv[0]) {
		case "FREQ":
			r.freq = strings.ToUpper(v)
		case "INTERVAL":
			if n, err := strconv.Atoi(v); err == nil && n > 0 {
				r.intervalle = n
			}
		case "COUNT":
			r.count, _ = strconv.Atoi(v)
		case "UNTIL":
			t, _, ok := lireDate(propICS{params: map[string]string{}, valeur: v})
			if ok {
				if len(v) == 8 {
					t = t.Add(24*time.Hour - time.Second) // jusqu'à la fin de ce jour
				}
				r.until = t
			}
		case "BYDAY":
			for _, d := range strings.Split(v, ",") {
				d = strings.ToUpper(strings.TrimSpace(d))
				if len(d) < 2 {
					continue
				}
				j, ok := joursICS[d[len(d)-2:]]
				if !ok {
					continue
				}
				n, _ := strconv.Atoi(d[:len(d)-2])
				r.byday = append(r.byday, struct {
					n int
					j time.Weekday
				}{n, j})
			}
		case "BYMONTHDAY":
			for _, d := range strings.Split(v, ",") {
				if n, err := strconv.Atoi(strings.TrimSpace(d)); err == nil {
					r.bymonthday = append(r.bymonthday, n)
				}
			}
		}
	}
	return r
}

// avecHeure place la date d sur l'heure de référence (même fuseau)
func avecHeure(d time.Time, ref time.Time) time.Time {
	return time.Date(d.Year(), d.Month(), d.Day(), ref.Hour(), ref.Minute(), ref.Second(), 0, ref.Location())
}

// nieme jour de semaine j du mois (n>0 depuis le début, n<0 depuis la fin)
func niemeJour(annee int, mois time.Month, n int, j time.Weekday, loc *time.Location) (time.Time, bool) {
	if n > 0 {
		d := time.Date(annee, mois, 1, 12, 0, 0, 0, loc)
		d = d.AddDate(0, 0, (int(j)-int(d.Weekday())+7)%7+7*(n-1))
		return d, d.Month() == mois
	}
	d := time.Date(annee, mois+1, 0, 12, 0, 0, 0, loc)
	d = d.AddDate(0, 0, -((int(d.Weekday())-int(j)+7)%7)+7*(n+1))
	return d, d.Month() == mois
}

// occurrences déplie une règle de répétition à partir de dtstart (inclus),
// jusqu'à « jusqua ». Le compte (COUNT) part de dtstart.
func occurrences(dtstart time.Time, r regle, jusqua time.Time) []time.Time {
	var out []time.Time
	n := 0
	ajouter := func(t time.Time) bool {
		if t.Before(dtstart) {
			return true
		}
		if (!r.until.IsZero() && t.After(r.until)) || t.After(jusqua) || (r.count > 0 && n >= r.count) {
			return false
		}
		out = append(out, t)
		n++
		return true
	}
	loc := dtstart.Location()
	for i := 0; i < 5000; i++ {
		var candidats []time.Time
		switch r.freq {
		case "DAILY":
			candidats = []time.Time{dtstart.AddDate(0, 0, i*r.intervalle)}
		case "WEEKLY":
			lundi := dtstart.AddDate(0, 0, -((int(dtstart.Weekday())+6)%7)+7*i*r.intervalle)
			jours := r.byday
			if len(jours) == 0 {
				jours = append(jours, struct {
					n int
					j time.Weekday
				}{0, dtstart.Weekday()})
			}
			for _, j := range jours {
				candidats = append(candidats, avecHeure(lundi.AddDate(0, 0, (int(j.j)+6)%7), dtstart))
			}
		case "MONTHLY":
			base := time.Date(dtstart.Year(), dtstart.Month()+time.Month(i*r.intervalle), 1, 12, 0, 0, 0, loc)
			switch {
			case len(r.byday) > 0:
				for _, j := range r.byday {
					if j.n == 0 { // tous les <jour> du mois
						for k := 1; k <= 5; k++ {
							if d, ok := niemeJour(base.Year(), base.Month(), k, j.j, loc); ok {
								candidats = append(candidats, avecHeure(d, dtstart))
							}
						}
					} else if d, ok := niemeJour(base.Year(), base.Month(), j.n, j.j, loc); ok {
						candidats = append(candidats, avecHeure(d, dtstart))
					}
				}
			case len(r.bymonthday) > 0:
				for _, md := range r.bymonthday {
					d := time.Date(base.Year(), base.Month(), md, 12, 0, 0, 0, loc)
					if md < 0 {
						d = time.Date(base.Year(), base.Month()+1, md+1, 12, 0, 0, 0, loc)
					}
					if d.Month() == base.Month() {
						candidats = append(candidats, avecHeure(d, dtstart))
					}
				}
			default:
				d := time.Date(base.Year(), base.Month(), dtstart.Day(), 12, 0, 0, 0, loc)
				if d.Month() == base.Month() {
					candidats = append(candidats, avecHeure(d, dtstart))
				}
			}
		case "YEARLY":
			d := time.Date(dtstart.Year()+i*r.intervalle, dtstart.Month(), dtstart.Day(), 12, 0, 0, 0, loc)
			if d.Day() == dtstart.Day() {
				candidats = []time.Time{avecHeure(d, dtstart)}
			}
		default:
			return []time.Time{dtstart}
		}
		sort.Slice(candidats, func(a, b int) bool { return candidats[a].Before(candidats[b]) })
		for _, c := range candidats {
			if !ajouter(c) {
				return out
			}
		}
		// Au-delà de la fenêtre : inutile de continuer
		if len(candidats) > 0 && candidats[0].After(jusqua) {
			return out
		}
	}
	return out
}

const formatRG = "2006-01-02T15:04"

// rendezVousICS convertit un calendrier en rendez-vous, répétitions dépliées
// entre du et au.
func rendezVousICS(contenu string, du, au time.Time) []rdvExterne {
	evts := lireICS(contenu)
	// Occurrences modifiées (RECURRENCE-ID) : elles remplacent l'occurrence d'origine
	remplacees := map[string]bool{}
	for _, v := range evts {
		if p, ok := v.premier("RECURRENCE-ID"); ok {
			if t, _, ok := lireDate(p); ok {
				remplacees[v.texte("UID")+"|"+t.In(time.Local).Format(formatRG)] = true
			}
		}
	}
	var out []rdvExterne
	for _, v := range evts {
		if strings.EqualFold(v.texte("STATUS"), "CANCELLED") {
			continue
		}
		pd, ok := v.premier("DTSTART")
		if !ok {
			continue
		}
		debut, journee, ok := lireDate(pd)
		if !ok {
			continue
		}
		var duree time.Duration
		if pf, ok := v.premier("DTEND"); ok {
			if fin, _, ok := lireDate(pf); ok {
				duree = fin.Sub(debut)
			}
		} else if pd, ok := v.premier("DURATION"); ok {
			duree = lireDuree(pd.valeur)
		} else if journee {
			duree = 24 * time.Hour
		}
		if duree <= 0 {
			if journee {
				duree = 24 * time.Hour
			} else {
				duree = time.Hour
			}
		}
		uid := v.texte("UID")
		starts := []time.Time{debut}
		_, estException := v.premier("RECURRENCE-ID")
		if pr, ok := v.premier("RRULE"); ok && !estException {
			starts = occurrences(debut, lireRegle(pr.valeur), au)
		}
		exclues := map[string]bool{}
		for _, ex := range v.props["EXDATE"] {
			for _, val := range strings.Split(ex.valeur, ",") {
				if t, _, ok := lireDate(propICS{params: ex.params, valeur: val}); ok {
					exclues[t.In(time.Local).Format(formatRG)] = true
					exclues[t.In(time.Local).Format("2006-01-02")] = true
				}
			}
		}
		for _, s := range starts {
			fin := s.Add(duree)
			if journee {
				fin = s.AddDate(0, 0, int((duree+12*time.Hour)/(24*time.Hour)))
			}
			if fin.Before(du) || s.After(au) {
				continue
			}
			cle := s.In(time.Local).Format(formatRG)
			if exclues[cle] || (journee && exclues[s.Format("2006-01-02")]) {
				continue
			}
			if !estException && remplacees[uid+"|"+cle] {
				continue
			}
			r := rdvExterne{
				ID:      uid + "|" + cle,
				Titre:   v.texte("SUMMARY"),
				Journee: journee,
				Lieu:    v.texte("LOCATION"),
				Notes:   v.texte("DESCRIPTION"),
			}
			if journee {
				r.Debut = s.Format("2006-01-02") + "T00:00"
				r.Fin = fin.Format("2006-01-02") + "T00:00"
			} else {
				r.Debut = s.In(time.Local).Format(formatRG)
				r.Fin = fin.In(time.Local).Format(formatRG)
			}
			if r.Titre == "" {
				r.Titre = "(sans titre)"
			}
			out = append(out, r)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Debut < out[j].Debut })
	return out
}
