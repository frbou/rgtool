package main

import (
	"bufio"
	"encoding/base64"
	"io"
	"mime/quotedprintable"
	"net"
	"strings"
	"sync"
	"testing"
)

// Faux serveur SMTP (127.0.0.1, sans TLS) : enregistre les messages reçus.
type fauxSMTP struct {
	mu    sync.Mutex
	recus []string
	auth  string
}

func (f *fauxSMTP) servir(t *testing.T) int {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go f.session(c)
		}
	}()
	return l.Addr().(*net.TCPAddr).Port
}

func (f *fauxSMTP) session(c net.Conn) {
	defer c.Close()
	r := bufio.NewReader(c)
	dire := func(s string) { io.WriteString(c, s+"\r\n") }
	dire("220 faux")
	for {
		l, err := r.ReadString('\n')
		if err != nil {
			return
		}
		l = strings.TrimRight(l, "\r\n")
		switch {
		case strings.HasPrefix(l, "EHLO"):
			dire("250-faux\r\n250 AUTH PLAIN")
		case strings.HasPrefix(l, "AUTH PLAIN"):
			b, _ := base64.StdEncoding.DecodeString(strings.TrimPrefix(l, "AUTH PLAIN "))
			f.mu.Lock()
			f.auth = string(b)
			f.mu.Unlock()
			dire("235 ok")
		case strings.HasPrefix(l, "RCPT TO:<refuse@"):
			dire("550 inconnu")
		case strings.HasPrefix(l, "DATA"):
			dire("354 go")
			var m strings.Builder
			for {
				x, err := r.ReadString('\n')
				if err != nil || x == ".\r\n" {
					break
				}
				m.WriteString(x)
			}
			f.mu.Lock()
			f.recus = append(f.recus, m.String())
			f.mu.Unlock()
			dire("250 reçu")
		case strings.HasPrefix(l, "QUIT"):
			dire("221 bye")
			return
		default:
			dire("250 ok")
		}
	}
}

func TestEnvoyerEmails(t *testing.T) {
	f := &fauxSMTP{}
	port := f.servir(t)
	r := smtpReglages{Hote: "127.0.0.1", Port: port, Securite: "aucune", Utilisateur: "alex@exemple.fr", MotDePasse: "secret", Expediteur: "alex@exemple.fr", Nom: "Alex Martin"}
	res, err := envoyerEmails(r, []emailSortant{
		{A: "lea@exemple.fr", Sujet: "Disponibilités du 2 au 5 mars — Alex", Corps: "Bonjour Léa,\nLien : https://x/?d=1#k=2"},
		{A: "pas une adresse", Sujet: "x", Corps: "x"},
		{A: "refuse@exemple.fr", Sujet: "x", Corps: "x"},
		{A: "tom@exemple.fr", Sujet: "x", Corps: "y"},
	})
	if err != nil {
		t.Fatal(err)
	}
	etats := []bool{res[0].Ok, res[1].Ok, res[2].Ok, res[3].Ok}
	if len(res) != 4 || !etats[0] || etats[1] || etats[2] || !etats[3] {
		t.Fatalf("résultats : %+v", res)
	}
	if f.auth != "\x00alex@exemple.fr\x00secret" {
		t.Errorf("auth %q", f.auth)
	}
	if len(f.recus) != 2 {
		t.Fatalf("%d messages reçus", len(f.recus))
	}
	m := f.recus[0]
	for _, attendu := range []string{"To: lea@exemple.fr", "From: \"Alex Martin\" <alex@exemple.fr>", "Subject: =?utf-8?q?", "charset=utf-8"} {
		if !strings.Contains(m, attendu) {
			t.Errorf("en-tête manquant %q dans\n%s", attendu, m)
		}
	}
	corps, _ := io.ReadAll(quotedprintable.NewReader(strings.NewReader(m[strings.Index(m, "\r\n\r\n")+4:])))
	if !strings.Contains(string(corps), "Bonjour Léa,\r\nLien : https://x/?d=1#k=2") {
		t.Errorf("corps %q", corps)
	}
}

func TestSMTPNonChiffreRefuse(t *testing.T) {
	_, err := connecterSMTP(smtpReglages{Hote: "smtp.exemple.fr", Port: 25, Securite: "aucune"})
	if err == nil || !strings.Contains(err.Error(), "non chiffrée") {
		t.Fatal(err)
	}
}

func TestAdresseValide(t *testing.T) {
	for a, ok := range map[string]bool{"alex@exemple.fr": true, "a@b": false, "x y@z.fr": false, "@z.fr": false, "a@z.fr, b@z.fr": false, "": false, "Alex <a@z.fr>": false} {
		if adresseValide(a) != ok {
			t.Errorf("adresseValide(%q) != %v", a, ok)
		}
	}
}

func TestLienMailto(t *testing.T) {
	u := lienMailto(emailSortant{A: "lea@exemple.fr", Sujet: "Dispos & co", Corps: "Bonjour Léa,\nLien : https://x/?d=1#k=2+3"})
	attendu := "mailto:lea@exemple.fr?subject=Dispos%20%26%20co&body=Bonjour%20L%C3%A9a%2C%0D%0ALien%20%3A%20https%3A%2F%2Fx%2F%3Fd%3D1%23k%3D2%2B3"
	if u != attendu {
		t.Errorf("\n%s\n%s", u, attendu)
	}
}
