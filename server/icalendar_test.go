package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const icsTest = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Apple Inc.//iCloud//FR\r\n" +
	"BEGIN:VTIMEZONE\r\nTZID:Europe/Paris\r\nBEGIN:DAYLIGHT\r\nDTSTART:19810329T020000\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE\r\n" +
	// Réunion hebdomadaire le lundi 9 h, 4 fois, sauf le 12 octobre ; le 19 octobre déplacée à 14 h
	"BEGIN:VEVENT\r\nUID:hebdo@icloud\r\nDTSTART;TZID=Europe/Paris:20261005T090000\r\nDTEND;TZID=Europe/Paris:20261005T100000\r\n" +
	"RRULE:FREQ=WEEKLY;COUNT=4\r\nEXDATE;TZID=Europe/Paris:20261012T090000\r\nSUMMARY:Point hebdo\\, équipe\r\n" +
	"DESCRIPTION:Ordre du jour :\\nplanning\r\nBEGIN:VALARM\r\nTRIGGER:-PT15M\r\nDESCRIPTION:Rappel\r\nEND:VALARM\r\nEND:VEVENT\r\n" +
	"BEGIN:VEVENT\r\nUID:hebdo@icloud\r\nRECURRENCE-ID;TZID=Europe/Paris:20261019T090000\r\nDTSTART;TZID=Europe/Paris:20261019T140000\r\nDTEND;TZID=Europe/Paris:20261019T150000\r\nSUMMARY:Point hebdo (déplacé)\r\nEND:VEVENT\r\n" +
	// Journée entière sur deux jours, lieu replié sur deux lignes
	"BEGIN:VEVENT\r\nUID:conges@icloud\r\nDTSTART;VALUE=DATE:20261024\r\nDTEND;VALUE=DATE:20261026\r\nSUMMARY:Week-end\r\nLOCATION:Maison de campagne\\, \r\n Ardèche\r\nEND:VEVENT\r\n" +
	// Heure UTC (10 h UTC = 12 h à Paris en été)
	"BEGIN:VEVENT\r\nUID:utc@icloud\r\nDTSTART:20261002T100000Z\r\nDURATION:PT1H30M\r\nSUMMARY:Déjeuner client\r\nEND:VEVENT\r\n" +
	// Annulé : ignoré
	"BEGIN:VEVENT\r\nUID:annule@icloud\r\nDTSTART:20261003T100000Z\r\nSTATUS:CANCELLED\r\nSUMMARY:Annulé\r\nEND:VEVENT\r\n" +
	// Mensuel : premier mardi du mois
	"BEGIN:VEVENT\r\nUID:mensuel@icloud\r\nDTSTART;TZID=Europe/Paris:20261006T180000\r\nDTEND;TZID=Europe/Paris:20261006T190000\r\nRRULE:FREQ=MONTHLY;BYDAY=1TU;UNTIL=20261231T235959Z\r\nSUMMARY:CA de l'association\r\nEND:VEVENT\r\n" +
	"END:VCALENDAR\r\n"

func paris(t *testing.T) {
	loc, err := time.LoadLocation("Europe/Paris")
	if err != nil {
		t.Fatal(err)
	}
	old := time.Local
	time.Local = loc
	t.Cleanup(func() { time.Local = old })
}

func TestRendezVousICS(t *testing.T) {
	paris(t)
	du := time.Date(2026, 9, 1, 0, 0, 0, 0, time.Local)
	au := time.Date(2027, 3, 1, 0, 0, 0, 0, time.Local)
	l := rendezVousICS(icsTest, du, au)
	var got []string
	for _, r := range l {
		got = append(got, r.Debut+" "+r.Fin+" "+r.Titre)
	}
	want := []string{
		"2026-10-02T12:00 2026-10-02T13:30 Déjeuner client",
		"2026-10-05T09:00 2026-10-05T10:00 Point hebdo, équipe",
		"2026-10-06T18:00 2026-10-06T19:00 CA de l'association",
		"2026-10-19T14:00 2026-10-19T15:00 Point hebdo (déplacé)",
		"2026-10-24T00:00 2026-10-26T00:00 Week-end",
		"2026-10-26T09:00 2026-10-26T10:00 Point hebdo, équipe",
		"2026-11-03T18:00 2026-11-03T19:00 CA de l'association",
		"2026-12-01T18:00 2026-12-01T19:00 CA de l'association",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("obtenu :\n%s\nattendu :\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	for _, r := range l {
		if r.Titre == "Week-end" && (!r.Journee || r.Lieu != "Maison de campagne, Ardèche") {
			t.Fatalf("journée entière / ligne repliée mal lues : %+v", r)
		}
		if r.Titre == "Point hebdo, équipe" && r.Notes != "Ordre du jour :\nplanning" {
			t.Fatalf("description mal lue (alarme mélangée ?) : %q", r.Notes)
		}
	}
}

func TestSynchroCalendriers(t *testing.T) {
	paris(t)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/calendar")
		w.Write([]byte(strings.ReplaceAll(icsTest, "2026", time.Now().Format("2006"))))
	}))
	s := NewStore(t.TempDir())
	cfg := defaultConfig()
	cfg["rev"] = 0
	cfg["calendriersExternes"] = []any{map[string]any{"id": "cal1", "nom": "iCloud perso", "url": strings.Replace(srv.URL, "http://", "http://", 1), "couleur": "#1f5fa8"}}
	if _, err := s.Write(cfg, "config.json"); err != nil {
		t.Fatal(err)
	}
	sc := &synchroCalendriers{etats: map[string]etatCalendrier{}, client: srv.Client()}
	sc.Synchroniser(s)
	d, _ := s.Read(defaultAgendaExterne, "agenda-externe.json")
	n := len(d["items"].([]any))
	if n == 0 || sc.etats["cal1"].Erreur != "" {
		t.Fatalf("synchro : %d rendez-vous, erreur %q", n, sc.etats["cal1"].Erreur)
	}
	rev := d.Rev()
	// Même contenu : fichier non réécrit
	sc.Synchroniser(s)
	if d2, _ := s.Read(defaultAgendaExterne, "agenda-externe.json"); d2.Rev() != rev {
		t.Fatalf("réécrit sans changement (rev %d → %d)", rev, d2.Rev())
	}
	// Hors connexion : la copie est conservée, l'erreur est signalée
	srv.Close()
	sc.Synchroniser(s)
	d3, _ := s.Read(defaultAgendaExterne, "agenda-externe.json")
	if len(d3["items"].([]any)) != n || sc.etats["cal1"].Erreur == "" {
		t.Fatalf("hors connexion : %d rendez-vous (attendu %d), erreur %q", len(d3["items"].([]any)), n, sc.etats["cal1"].Erreur)
	}
	if _, err := urlCalendrier("webcal://p01-caldav.icloud.com/published/2/abc"); err != nil {
		t.Fatal(err)
	}
	if _, err := urlCalendrier("file:///etc/passwd"); err == nil {
		t.Fatal("lien non http accepté")
	}
}
