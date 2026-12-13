package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os/exec"
	"runtime"
	"strings"
	"time"
)

// Envoi d'e-mails par l'app Mail du Mac (osascript) : demandes de disponibilité.
// Le message part du compte Mail par défaut de la personne, comme si elle l'avait écrit.
// Destinataire, sujet et texte passent en arguments du script (jamais insérés dans le code).

type mailMac struct {
	A     string `json:"a"`
	Sujet string `json:"sujet"`
	Corps string `json:"corps"`
}

const scriptMail = `on run argv
	set dest to item 1 of argv
	set sujet to item 2 of argv
	set corps to item 3 of argv
	set envoyer to (item 4 of argv) is "1"
	tell application "Mail"
		set m to make new outgoing message with properties {subject:sujet, content:corps, visible:(not envoyer)}
		tell m to make new to recipient at end of to recipients with properties {address:dest}
		if envoyer then
			send m
		else
			activate
		end if
	end tell
	return "ok"
end run
`

// Envoie (ou prépare, envoyer = false) un message ; erreur lisible si macOS refuse l'accès à Mail.
func envoyerMailMac(m mailMac, envoyer bool) error {
	if runtime.GOOS != "darwin" {
		return errPasMac
	}
	ctx, annuler := context.WithTimeout(context.Background(), 2*time.Minute)
	defer annuler()
	drapeau := "0"
	if envoyer {
		drapeau = "1"
	}
	cmd := exec.CommandContext(ctx, "osascript", "-", m.A, m.Sujet, m.Corps, drapeau)
	cmd.Stdin = strings.NewReader(scriptMail)
	sortie, err := cmd.CombinedOutput()
	if err != nil {
		texte := strings.TrimSpace(string(sortie))
		if strings.Contains(texte, "-1743") || strings.Contains(strings.ToLower(texte), "not authorized") || strings.Contains(texte, "autoris") {
			return errors.New("macOS a refusé l'accès à Mail : Réglages Système → Confidentialité et sécurité → Automatisation → Terminal → cochez Mail, puis réessayez")
		}
		return fmt.Errorf("Mail : %s", texte)
	}
	return nil
}

func adresseValide(a string) bool {
	a = strings.TrimSpace(a)
	i := strings.Index(a, "@")
	return i > 0 && i < len(a)-3 && !strings.ContainsAny(a, " \t\r\n,;<>\"") && strings.Contains(a[i:], ".")
}

func (a *API) routesMailMac(mux *http.ServeMux) {
	// POST /api/mail-mac {messages: [{a, sujet, corps}], envoyer} → {resultats: [{a, ok, erreur}]}
	mux.HandleFunc("POST /api/mail-mac", func(w http.ResponseWriter, r *http.Request) {
		d, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		envoyer, _ := d["envoyer"].(bool)
		brut, _ := d["messages"].([]any)
		if len(brut) == 0 || len(brut) > 200 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"erreur": "Aucun message, ou plus de 200"})
			return
		}
		type resultat struct {
			A      string `json:"a"`
			Ok     bool   `json:"ok"`
			Erreur string `json:"erreur,omitempty"`
		}
		var res []resultat
		for _, x := range brut {
			m, _ := x.(map[string]any)
			s := func(k string) string { v, _ := m[k].(string); return v }
			msg := mailMac{A: strings.TrimSpace(s("a")), Sujet: s("sujet"), Corps: s("corps")}
			if !adresseValide(msg.A) {
				res = append(res, resultat{A: msg.A, Erreur: "adresse e-mail invalide"})
				continue
			}
			if err := envoyerMailMac(msg, envoyer); err != nil {
				res = append(res, resultat{A: msg.A, Erreur: err.Error()})
				if errors.Is(err, errPasMac) || strings.Contains(err.Error(), "refusé l'accès") {
					break // inutile d'essayer les suivants
				}
				continue
			}
			res = append(res, resultat{A: msg.A, Ok: true})
		}
		writeJSON(w, http.StatusOK, map[string]any{"resultats": res})
	})
}
