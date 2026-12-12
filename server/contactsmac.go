package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os/exec"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Ajout de contacts dans l'app Contacts du Mac, rangés dans une liste
// (groupe) au nom de l'événement. Le fichier .vcf ne suffit pas : Contacts
// ignore les listes à l'import. RG pilote donc Contacts par AppleScript
// (osascript). Au premier usage, macOS demande d'autoriser le Terminal
// (qui fait tourner RG) à contrôler Contacts.

type contactMac struct {
	Prenom string `json:"prenom"`
	Nom    string `json:"nom"`
	Org    string `json:"org"`
	Titre  string `json:"titre"`
	Tel    string `json:"tel"`
	Email  string `json:"email"`
	Ville  string `json:"ville"`
	// Listes supplémentaires où ranger la fiche (ex. « RG – Technique »)
	Listes []string `json:"listes"`
}

// Chaîne AppleScript : guillemets et barres obliques inverses échappés, retours à la ligne retirés.
func chaineAS(s string) string {
	s = strings.NewReplacer("\r", " ", "\n", " ").Replace(s)
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `"`, `\"`)
	return `"` + s + `"`
}

// scriptContacts écrit le script : liste créée si besoin ; pour chaque contact,
// fiche existante (même prénom et nom) réutilisée et complétée, sinon créée ;
// puis ajout à la liste. Les ajouts aux listes se font après un premier
// enregistrement, par identifiant, avec une seconde tentative ; le script
// vérifie ensuite qui est réellement dans la liste. Contacts refuse de ranger
// une fiche d'un autre compte (Google, Exchange, « Sur mon Mac » / iCloud) dans
// une liste du compte par défaut : ces fiches sont renvoyées pour prévenir.
// Retour, une valeur par ligne : créés, existants, non rangés, leurs noms, dernière erreur.
func scriptContacts(liste string, contacts []contactMac) string {
	var b strings.Builder
	w := func(format string, a ...any) { fmt.Fprintf(&b, format+"\n", a...) }
	// Chiffres d'un numéro, indicatif français ramené à 0 (même règle que chiffresTel en Go)
	w(`on chiffresTel(s)`)
	w(`set r to ""`)
	w(`repeat with c in characters of (s as text)`)
	w(`if "0123456789" contains (contents of c) then set r to r & (contents of c)`)
	w(`end repeat`)
	w(`if r starts with "0033" and (length of r) > 4 then set r to text 5 thru -1 of r`)
	w(`if r starts with "330" and (length of r) = 12 then set r to text 3 thru -1 of r`)
	w(`if r starts with "33" and (length of r) = 11 then set r to text 3 thru -1 of r`)
	w(`if (length of r) = 9 then set r to "0" & r`)
	w(`return r`)
	w(`end chiffresTel`)
	w(`tell application "Contacts"`)
	w(`set nomListe to %s`, chaineAS(liste))
	w(`if (count of (groups whose name is nomListe)) > 0 then`)
	w(`set g to first group whose name is nomListe`)
	w(`else`)
	w(`set g to make new group with properties {name:nomListe}`)
	w(`save`)
	w(`end if`)
	// Listes supplémentaires, créées une fois en tête du script
	varListe := map[string]string{}
	for _, c := range contacts {
		for _, l := range c.Listes {
			if l = strings.TrimSpace(l); l == "" || l == liste || varListe[l] != "" {
				continue
			}
			v := fmt.Sprintf("g%d", len(varListe)+1)
			varListe[l] = v
			w(`if (count of (groups whose name is %s)) > 0 then`, chaineAS(l))
			w(`set %s to first group whose name is %s`, v, chaineAS(l))
			w(`else`)
			w(`set %s to make new group with properties {name:%s}`, v, chaineAS(l))
			w(`save`)
			w(`end if`)
		}
	}
	w(`set crees to 0`)
	w(`set existants to 0`)
	w(`set pids to {}`)
	w(`set noms to {}`)
	w(`set dernierErr to ""`)
	w(`set doublons to 0`)
	groupes := []string{"g"}
	for _, v := range varListe {
		groupes = append(groupes, v)
	}
	sort.Strings(groupes[1:])
	for _, v := range groupes {
		w(`set ids_%s to {}`, v)
	}
	for _, c := range contacts {
		if strings.TrimSpace(c.Prenom+c.Nom) == "" {
			continue
		}
		switch {
		case c.Prenom == "":
			w(`set lp to (people whose last name is %s and first name is missing value)`, chaineAS(c.Nom))
		case c.Nom == "":
			w(`set lp to (people whose first name is %s and last name is missing value)`, chaineAS(c.Prenom))
		default:
			w(`set lp to (people whose first name is %s and last name is %s)`, chaineAS(c.Prenom), chaineAS(c.Nom))
		}
		w(`if (count of lp) > 0 then`)
		w(`set p to item 1 of lp`)
		w(`set existants to existants + 1`)
		w(`else`)
		switch {
		case c.Prenom == "":
			w(`set p to make new person with properties {last name:%s}`, chaineAS(c.Nom))
		case c.Nom == "":
			w(`set p to make new person with properties {first name:%s}`, chaineAS(c.Prenom))
		default:
			w(`set p to make new person with properties {first name:%s, last name:%s}`, chaineAS(c.Prenom), chaineAS(c.Nom))
		}
		w(`set crees to crees + 1`)
		w(`end if`)
		if c.Org != "" {
			w(`if organization of p is missing value then set organization of p to %s`, chaineAS(c.Org))
		}
		if c.Titre != "" {
			w(`if job title of p is missing value then set job title of p to %s`, chaineAS(c.Titre))
		}
		if n := chiffresTel(c.Tel); n != "" {
			// Numéro comparé sur ses seuls chiffres (Contacts peut le reformater) ;
			// les doublons laissés par d'anciennes synchronisations sont supprimés.
			w(`set nTel to 0`)
			w(`repeat with i from 1 to count of phones of p`)
			w(`if my chiffresTel(value of phone i of p) is %s then set nTel to nTel + 1`, chaineAS(n))
			w(`end repeat`)
			w(`if nTel = 0 then`)
			w(`make new phone at end of phones of p with properties {label:"mobile", value:%s}`, chaineAS(c.Tel))
			w(`else if nTel > 1 then`)
			w(`set vus to 0`)
			w(`repeat with i from (count of phones of p) to 1 by -1`)
			w(`if my chiffresTel(value of phone i of p) is %s then`, chaineAS(n))
			w(`set vus to vus + 1`)
			w(`if vus < nTel then delete phone i of p`)
			w(`end if`)
			w(`end repeat`)
			w(`set doublons to doublons + nTel - 1`)
			w(`end if`)
		}
		if c.Email != "" {
			w(`if (count of (emails of p whose value is %s)) = 0 then make new email at end of emails of p with properties {label:"work", value:%s}`, chaineAS(c.Email), chaineAS(c.Email))
		}
		if c.Ville != "" {
			w(`if (count of addresses of p) = 0 then make new address at end of addresses of p with properties {label:"work", city:%s}`, chaineAS(c.Ville))
		}
		w(`set pid to id of p`)
		w(`set end of pids to pid`)
		w(`set end of noms to %s`, chaineAS(strings.TrimSpace(c.Prenom+" "+c.Nom)))
		w(`set end of ids_g to pid`)
		for _, l := range c.Listes {
			if v := varListe[strings.TrimSpace(l)]; v != "" {
				w(`set end of ids_%s to pid`, v)
			}
		}
	}
	w(`save`)
	// Rangement dans les listes (deux passes : la seconde reprend les absents)
	for passe := 0; passe < 2; passe++ {
		for _, v := range groupes {
			w(`set dejaLa to id of people of %s`, v)
			w(`repeat with x in ids_%s`, v)
			w(`if dejaLa does not contain (contents of x) then`)
			w(`try`)
			w(`add (person id (contents of x)) to %s`, v)
			w(`on error e`)
			w(`set dernierErr to e`)
			w(`end try`)
			w(`end if`)
			w(`end repeat`)
		}
		w(`save`)
	}
	w(`set dansListe to id of people of g`)
	w(`set manquants to {}`)
	w(`repeat with i from 1 to count of pids`)
	w(`if dansListe does not contain (item i of pids) then set end of manquants to item i of noms`)
	w(`end repeat`)
	w(`set AppleScript's text item delimiters to ", "`)
	w(`set nomsManquants to manquants as text`)
	w(`set AppleScript's text item delimiters to ""`)
	w(`return (crees as text) & linefeed & (existants as text) & linefeed & ((count of manquants) as text) & linefeed & nomsManquants & linefeed & (doublons as text) & linefeed & dernierErr`)
	w(`end tell`)
	return b.String()
}

// chiffresTel : chiffres du numéro, indicatif français (+33 / 0033) ramené à 0.
func chiffresTel(s string) string {
	var b strings.Builder
	for _, c := range s {
		if c >= '0' && c <= '9' {
			b.WriteRune(c)
		}
	}
	r := b.String()
	r = strings.TrimPrefix(r, "0033")
	if strings.HasPrefix(r, "330") && len(r) == 12 { // +33 (0)6…
		r = r[2:]
	}
	if strings.HasPrefix(r, "33") && len(r) == 11 {
		r = r[2:]
	}
	if len(r) == 9 {
		r = "0" + r
	}
	return r
}

var errPasMac = errors.New("disponible uniquement sur Mac : utilisez l'export .vcf")

type resultatContactsMac struct {
	Crees       int    `json:"crees"`
	Existants   int    `json:"existants"`
	NonRanges   int    `json:"nonRanges"`
	NomsNonRang string `json:"nomsNonRanges"`
	Doublons    int    `json:"doublonsSupprimes"`
	Erreur      string `json:"erreurContacts"`
	Liste       string `json:"liste"`
}

// lireResultat décode le retour du script (une valeur par ligne).
func lireResultat(texte string) resultatContactsMac {
	var r resultatContactsMac
	l := strings.Split(strings.ReplaceAll(texte, "\r", "\n"), "\n")
	at := func(i int) string {
		if i < len(l) {
			return strings.TrimSpace(l[i])
		}
		return ""
	}
	r.Crees, _ = strconv.Atoi(at(0))
	r.Existants, _ = strconv.Atoi(at(1))
	r.NonRanges, _ = strconv.Atoi(at(2))
	r.NomsNonRang = at(3)
	r.Doublons, _ = strconv.Atoi(at(4))
	if len(l) > 5 {
		r.Erreur = strings.TrimSpace(strings.Join(l[5:], " "))
	}
	return r
}

func ajouterContactsMac(liste string, contacts []contactMac) (r resultatContactsMac, err error) {
	if runtime.GOOS != "darwin" {
		return r, errPasMac
	}
	ctx, annuler := context.WithTimeout(context.Background(), 10*time.Minute)
	defer annuler()
	cmd := exec.CommandContext(ctx, "osascript", "-")
	cmd.Stdin = strings.NewReader(scriptContacts(liste, contacts))
	sortie, err := cmd.CombinedOutput()
	texte := strings.TrimSpace(string(sortie))
	if err != nil {
		if strings.Contains(texte, "-1743") || strings.Contains(strings.ToLower(texte), "not authorized") || strings.Contains(texte, "autoris") {
			return r, errors.New("macOS a refusé l'accès à Contacts : Réglages Système → Confidentialité et sécurité → Automatisation → Terminal → cochez Contacts, puis réessayez")
		}
		return r, fmt.Errorf("Contacts n'a pas pu être mis à jour : %s", texte)
	}
	r = lireResultat(texte)
	r.Liste = liste
	return r, nil
}

func (a *API) routesContactsMac(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/contacts-mac", func(w http.ResponseWriter, r *http.Request) {
		d, err := readBody(r)
		if err != nil {
			writeErr(w, err)
			return
		}
		liste, _ := d["liste"].(string)
		liste = strings.TrimSpace(liste)
		if liste == "" {
			writeErr(w, errors.Join(errBadRequest, errors.New("nom de liste manquant")))
			return
		}
		var contacts []contactMac
		brut, _ := d["contacts"].([]any)
		for _, x := range brut {
			m, _ := x.(map[string]any)
			s := func(k string) string { v, _ := m[k].(string); return strings.TrimSpace(v) }
			var listes []string
			if l, ok := m["listes"].([]any); ok {
				for _, x := range l {
					if v, ok := x.(string); ok {
						listes = append(listes, v)
					}
				}
			}
			contacts = append(contacts, contactMac{Prenom: s("prenom"), Nom: s("nom"), Org: s("org"), Titre: s("titre"), Tel: s("tel"), Email: s("email"), Ville: s("ville"), Listes: listes})
		}
		res, err := ajouterContactsMac(liste, contacts)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"erreur": err.Error()})
			return
		}
		writeJSON(w, 200, res)
	})
}
