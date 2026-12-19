package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"path"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Partage des documents d'un projet avec les régisseurs, via Nextcloud
// (repris de l'application « Régie Partage », Nextcloud uniquement).
//
// Fichiers par WebDAV, partages par l'API OCS. Connexion « Login Flow v2 » :
// on autorise RG dans le navigateur, Nextcloud remet un mot de passe
// d'application révocable, conservé dans data/nextcloud.json (jamais renvoyé
// à l'interface). Chaque régisseur reçoit un partage personnel protégé par
// mot de passe : par e-mail (Nextcloud envoie le lien, application « Share by
// mail ») ou lien personnel nommé à transmettre soi-même.
//
// Par projet, projets/<id>/partage.json : { dossier, acces: [...] }.
// Fonction qui utilise internet (comme les calendriers en ligne).

const (
	ncAgent         = "RG Regie generale"
	ncFichier       = "nextcloud.json"
	ncSeuilMorceaux = 10 << 20
	ncTailleMorceau = 10 << 20
	ncDroitLecture  = 1
	ncDroitEcriture = 15 // lecture, modification, ajout, suppression
	ncPartageLien   = 3
	ncPartageEmail  = 4
)

var (
	ErrNCNonConnecte = errors.New("Nextcloud : non connecté (Paramètres → Nextcloud)")
	ErrNCIntrouvable = errors.New("Nextcloud : élément introuvable")
)

type ErreurNextcloud struct {
	Statut  int
	Message string
}

func (e *ErreurNextcloud) Error() string {
	if e.Message == "" {
		return fmt.Sprintf("Nextcloud : erreur HTTP %d", e.Statut)
	}
	return "Nextcloud : " + e.Message
}

// Réglages et identité (data/nextcloud.json)
type ncReglages struct {
	URL         string `json:"url"`
	Racine      string `json:"racine"`
	EnvoiManuel bool   `json:"envoiManuel"`
	Login       string `json:"login"`
	MotDePasse  string `json:"motDePasse"`
	UserID      string `json:"userId"`
	Nom         string `json:"nom"`
	Email       string `json:"email"`
}

func (r ncReglages) connecte() bool { return r.Login != "" && r.MotDePasse != "" && r.UserID != "" }

func (r ncReglages) racine() string {
	if s := strings.Trim(r.Racine, "/ "); s != "" {
		return s
	}
	return "RG"
}

type Nextcloud struct {
	store  *Store
	client *http.Client

	mu        sync.Mutex // connexion en cours
	connexion *ncConnexion
	ecriture  sync.Mutex // fichiers partage.json et nextcloud.json
}

type ncConnexion struct {
	erreur string
	fini   bool
}

func NouveauNextcloud(s *Store) *Nextcloud {
	return &Nextcloud{store: s, client: &http.Client{Timeout: 10 * time.Minute}}
}

func (n *Nextcloud) reglages() ncReglages {
	var r ncReglages
	b, err := os.ReadFile(n.store.path(ncFichier))
	if err == nil {
		_ = json.Unmarshal(b, &r)
	}
	return r
}

func (n *Nextcloud) enregistrerReglages(r ncReglages) error {
	b, err := json.MarshalIndent(r, "", "  ")
	if err != nil {
		return err
	}
	return writeAtomic(n.store.path(ncFichier), append(b, '\n'))
}

func normaliserURL(u string) string {
	u = strings.TrimRight(strings.TrimSpace(u), "/")
	u = strings.TrimSuffix(u, "/index.php")
	if u != "" && !strings.HasPrefix(u, "http://") && !strings.HasPrefix(u, "https://") {
		u = "https://" + u
	}
	return u
}

// --- Connexion (Login Flow v2) ---

func (n *Nextcloud) DemarrerConnexion(ctx context.Context, adresse string) (string, error) {
	base := normaliserURL(adresse)
	if base == "" {
		return "", errors.New("indiquer l'adresse du serveur Nextcloud")
	}
	req, _ := http.NewRequestWithContext(ctx, "POST", base+"/index.php/login/v2", nil)
	req.Header.Set("User-Agent", ncAgent)
	resp, err := n.client.Do(req)
	if err != nil {
		return "", fmt.Errorf("serveur Nextcloud injoignable (adresse, connexion internet ?) : %w", err)
	}
	defer resp.Body.Close()
	var r struct {
		Poll  struct{ Token, Endpoint string }
		Login string
	}
	if resp.StatusCode != 200 || json.NewDecoder(resp.Body).Decode(&r) != nil || r.Login == "" {
		return "", fmt.Errorf("ce serveur ne répond pas comme un Nextcloud (HTTP %d) : vérifier l'adresse", resp.StatusCode)
	}
	en := &ncConnexion{}
	n.mu.Lock()
	n.connexion = en
	n.mu.Unlock()
	go n.attendreConnexion(en, base, r.Poll.Endpoint, r.Poll.Token)
	return r.Login, nil
}

func (n *Nextcloud) attendreConnexion(en *ncConnexion, base, endpoint, token string) {
	fin := func(msg string) {
		n.mu.Lock()
		en.fini, en.erreur = true, msg
		n.mu.Unlock()
	}
	limite := time.Now().Add(20 * time.Minute)
	for time.Now().Before(limite) {
		time.Sleep(pauseSondage)
		n.mu.Lock()
		abandon := n.connexion != en
		n.mu.Unlock()
		if abandon {
			return
		}
		resp, err := n.client.PostForm(endpoint, url.Values{"token": {token}})
		if err != nil {
			continue
		}
		if resp.StatusCode != 200 {
			resp.Body.Close()
			continue
		}
		var r struct{ LoginName, AppPassword string }
		err = json.NewDecoder(resp.Body).Decode(&r)
		resp.Body.Close()
		if err != nil || r.AppPassword == "" {
			fin("réponse de connexion Nextcloud illisible")
			return
		}
		n.ecriture.Lock()
		reg := n.reglages()
		reg.URL, reg.Login, reg.MotDePasse = base, r.LoginName, r.AppPassword
		ctx, annule := context.WithTimeout(context.Background(), time.Minute)
		var u struct {
			ID          string `json:"id"`
			DisplayName string `json:"displayname"`
			Email       string `json:"email"`
		}
		err = n.ocsAvec(ctx, reg, "GET", "/ocs/v2.php/cloud/user", nil, &u)
		annule()
		if err == nil {
			reg.UserID, reg.Nom, reg.Email = u.ID, u.DisplayName, u.Email
			if reg.Nom == "" {
				reg.Nom = u.ID
			}
			err = n.enregistrerReglages(reg)
		}
		n.ecriture.Unlock()
		if err != nil {
			fin(err.Error())
			return
		}
		fin("")
		return
	}
	fin("connexion Nextcloud expirée, recommencer")
}

var pauseSondage = 2 * time.Second

// EtatConnexion : "" (rien en cours), "attente", "ok" ou un message d'erreur.
func (n *Nextcloud) EtatConnexion() string {
	n.mu.Lock()
	defer n.mu.Unlock()
	switch {
	case n.connexion == nil:
		return ""
	case !n.connexion.fini:
		return "attente"
	case n.connexion.erreur == "":
		return "ok"
	}
	return n.connexion.erreur
}

// Deconnecter révoque le mot de passe d'application (au mieux) et l'oublie.
func (n *Nextcloud) Deconnecter(ctx context.Context) error {
	n.ecriture.Lock()
	defer n.ecriture.Unlock()
	reg := n.reglages()
	if reg.connecte() {
		_ = n.ocsAvec(ctx, reg, "DELETE", "/ocs/v2.php/core/apppassword", nil, nil)
	}
	reg.Login, reg.MotDePasse, reg.UserID, reg.Nom, reg.Email = "", "", "", "", ""
	n.mu.Lock()
	n.connexion = nil
	n.mu.Unlock()
	return n.enregistrerReglages(reg)
}

// --- Requêtes ---

func (n *Nextcloud) requete(ctx context.Context, reg ncReglages, methode, u string, entete http.Header, corps io.Reader) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, methode, u, corps)
	if err != nil {
		return nil, err
	}
	req.SetBasicAuth(reg.Login, reg.MotDePasse)
	req.Header.Set("User-Agent", ncAgent)
	req.Header.Set("OCS-APIRequest", "true")
	for k, v := range entete {
		req.Header[k] = v
	}
	if l, ok := corps.(interface{ Len() int }); ok {
		req.ContentLength = int64(l.Len())
	}
	resp, err := n.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("serveur Nextcloud injoignable (connexion internet ?) : %w", err)
	}
	if resp.StatusCode >= 300 {
		defer resp.Body.Close()
		return nil, erreurNextcloud(resp)
	}
	return resp, nil
}

func erreurNextcloud(resp *http.Response) error {
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
	switch resp.StatusCode {
	case http.StatusUnauthorized:
		return ErrNCNonConnecte
	case http.StatusNotFound:
		return ErrNCIntrouvable
	}
	msg := ""
	var ocs struct {
		OCS struct {
			Meta struct{ Message string } `json:"meta"`
		} `json:"ocs"`
	}
	var dav struct {
		Message string `xml:"message"`
	}
	if json.Unmarshal(b, &ocs) == nil && ocs.OCS.Meta.Message != "" {
		msg = ocs.OCS.Meta.Message
	} else if xml.Unmarshal(b, &dav) == nil {
		msg = dav.Message
	}
	if resp.StatusCode == http.StatusInsufficientStorage {
		msg = "espace de stockage plein"
	}
	return &ErreurNextcloud{Statut: resp.StatusCode, Message: msg}
}

func (n *Nextcloud) ocs(ctx context.Context, methode, chemin string, form url.Values, sortie any) error {
	reg := n.reglages()
	if !reg.connecte() {
		return ErrNCNonConnecte
	}
	return n.ocsAvec(ctx, reg, methode, chemin, form, sortie)
}

func (n *Nextcloud) ocsAvec(ctx context.Context, reg ncReglages, methode, chemin string, form url.Values, sortie any) error {
	u := reg.URL + chemin
	if strings.Contains(u, "?") {
		u += "&format=json"
	} else {
		u += "?format=json"
	}
	var corps io.Reader
	h := http.Header{"Accept": {"application/json"}}
	if form != nil {
		corps = strings.NewReader(form.Encode())
		h.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	resp, err := n.requete(ctx, reg, methode, u, h, corps)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if sortie == nil {
		return nil
	}
	var r struct {
		OCS struct {
			Data json.RawMessage `json:"data"`
		} `json:"ocs"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&r); err != nil {
		return fmt.Errorf("réponse Nextcloud illisible : %w", err)
	}
	return json.Unmarshal(r.OCS.Data, sortie)
}

func cheminEncode(chemin string) string {
	var parts []string
	for _, p := range strings.Split(chemin, "/") {
		if p != "" {
			parts = append(parts, url.PathEscape(p))
		}
	}
	return strings.Join(parts, "/")
}

func (n *Nextcloud) davURL(reg ncReglages, chemin string) string {
	return reg.URL + "/remote.php/dav/files/" + url.PathEscape(reg.UserID) + "/" + cheminEncode(chemin)
}

func (n *Nextcloud) dav(ctx context.Context, methode, chemin string, entete http.Header, corps io.Reader) (*http.Response, error) {
	reg := n.reglages()
	if !reg.connecte() {
		return nil, ErrNCNonConnecte
	}
	return n.requete(ctx, reg, methode, n.davURL(reg, chemin), entete, corps)
}

// --- Fichiers (WebDAV) ---

type ElementNC struct {
	Chemin  string    `json:"chemin"`
	Nom     string    `json:"nom"`
	Taille  int64     `json:"taille"`
	ModifLe time.Time `json:"modifLe"`
	Dossier bool      `json:"dossier"`
	WebURL  string    `json:"webUrl"`
}

const ncPropfind = `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
 <d:prop><d:getlastmodified/><d:getcontentlength/><d:resourcetype/><oc:fileid/><oc:size/></d:prop>
</d:propfind>`

type ncMultistatus struct {
	Reponses []struct {
		Href  string `xml:"href"`
		Props []struct {
			Statut string `xml:"status"`
			Prop   struct {
				Modif   string `xml:"getlastmodified"`
				Taille  string `xml:"getcontentlength"`
				TailleD string `xml:"size"`
				FileID  string `xml:"fileid"`
				Type    struct {
					Collection *struct{} `xml:"collection"`
				} `xml:"resourcetype"`
			} `xml:"prop"`
		} `xml:"propstat"`
	} `xml:"response"`
}

// lister : l'élément (profondeur 0) ou l'élément puis ses enfants (1).
func (n *Nextcloud) lister(ctx context.Context, chemin string, profondeur int) ([]ElementNC, error) {
	reg := n.reglages()
	if !reg.connecte() {
		return nil, ErrNCNonConnecte
	}
	resp, err := n.requete(ctx, reg, "PROPFIND", n.davURL(reg, chemin),
		http.Header{"Depth": {strconv.Itoa(profondeur)}, "Content-Type": {"application/xml"}}, strings.NewReader(ncPropfind))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	var ms ncMultistatus
	if err := xml.NewDecoder(resp.Body).Decode(&ms); err != nil {
		return nil, fmt.Errorf("réponse WebDAV illisible : %w", err)
	}
	prefixe := "/remote.php/dav/files/" + reg.UserID + "/"
	var els []ElementNC
	for _, r := range ms.Reponses {
		href, err := url.PathUnescape(r.Href)
		if err != nil {
			continue
		}
		i := strings.Index(href, prefixe)
		if i < 0 {
			continue
		}
		rel := strings.Trim(href[i+len(prefixe):], "/")
		e := ElementNC{Chemin: rel, Nom: path.Base(rel)}
		for _, ps := range r.Props {
			if !strings.Contains(ps.Statut, " 200 ") {
				continue
			}
			p := ps.Prop
			if p.Modif != "" {
				e.ModifLe, _ = http.ParseTime(p.Modif)
			}
			if p.Type.Collection != nil {
				e.Dossier = true
				e.Taille, _ = strconv.ParseInt(p.TailleD, 10, 64)
				e.WebURL = reg.URL + "/index.php/apps/files/?dir=" + url.QueryEscape("/"+rel)
			} else {
				e.Taille, _ = strconv.ParseInt(p.Taille, 10, 64)
				if p.FileID != "" {
					e.WebURL = reg.URL + "/index.php/f/" + p.FileID
				}
			}
		}
		els = append(els, e)
	}
	if len(els) == 0 {
		return nil, ErrNCIntrouvable
	}
	return els, nil
}

func (n *Nextcloud) Element(ctx context.Context, chemin string) (*ElementNC, error) {
	els, err := n.lister(ctx, chemin, 0)
	if err != nil {
		return nil, err
	}
	return &els[0], nil
}

func (n *Nextcloud) Enfants(ctx context.Context, chemin string) ([]ElementNC, error) {
	els, err := n.lister(ctx, chemin, 1)
	if err != nil {
		return nil, err
	}
	var out []ElementNC
	for _, e := range els {
		if e.Chemin != strings.Trim(chemin, "/") {
			out = append(out, e)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Dossier != out[j].Dossier {
			return out[i].Dossier
		}
		return strings.ToLower(out[i].Nom) < strings.ToLower(out[j].Nom)
	})
	return out, nil
}

func (n *Nextcloud) existe(ctx context.Context, chemin string) (bool, error) {
	_, err := n.lister(ctx, chemin, 0)
	if errors.Is(err, ErrNCIntrouvable) {
		return false, nil
	}
	return err == nil, err
}

// nomLibreNC : nom, ou « nom 2 », « nom 3 »… s'il est déjà pris.
func (n *Nextcloud) nomLibreNC(ctx context.Context, parent, nom string) (string, error) {
	ext := path.Ext(nom)
	if ext == nom {
		ext = ""
	}
	base := strings.TrimSuffix(nom, ext)
	for i := 1; i < 100; i++ {
		essai := nom
		if i > 1 {
			essai = fmt.Sprintf("%s %d%s", base, i, ext)
		}
		pris, err := n.existe(ctx, parent+"/"+essai)
		if err != nil {
			return "", err
		}
		if !pris {
			return essai, nil
		}
	}
	return "", errors.New("trop de fichiers portant ce nom")
}

// AssurerDossier crée le chemin (et ses parents) s'il n'existe pas.
func (n *Nextcloud) AssurerDossier(ctx context.Context, chemin string) error {
	cumul := ""
	for _, seg := range strings.Split(strings.Trim(chemin, "/"), "/") {
		if seg == "" {
			continue
		}
		cumul = strings.TrimPrefix(cumul+"/"+seg, "/")
		ok, err := n.existe(ctx, cumul)
		if err != nil {
			return err
		}
		if !ok {
			resp, err := n.dav(ctx, "MKCOL", cumul, nil, nil)
			if err != nil {
				return err
			}
			resp.Body.Close()
		}
	}
	return nil
}

func (n *Nextcloud) CreerDossier(ctx context.Context, parent, nom string) (*ElementNC, error) {
	if err := n.AssurerDossier(ctx, parent); err != nil {
		return nil, err
	}
	libre, err := n.nomLibreNC(ctx, parent, nom)
	if err != nil {
		return nil, err
	}
	resp, err := n.dav(ctx, "MKCOL", parent+"/"+libre, nil, nil)
	if err != nil {
		return nil, err
	}
	resp.Body.Close()
	return n.Element(ctx, parent+"/"+libre)
}

func (n *Nextcloud) Supprimer(ctx context.Context, chemin string) error {
	resp, err := n.dav(ctx, "DELETE", chemin, nil, nil)
	if errors.Is(err, ErrNCIntrouvable) {
		return nil
	}
	if err == nil {
		resp.Body.Close()
	}
	return err
}

func (n *Nextcloud) Envoyer(ctx context.Context, parent, nom string, taille int64, contenu io.Reader) (*ElementNC, error) {
	libre, err := n.nomLibreNC(ctx, parent, nom)
	if err != nil {
		return nil, err
	}
	return n.EnvoyerVers(ctx, parent+"/"+libre, taille, contenu)
}

// EnvoyerVers écrit le fichier à ce chemin exact (remplace un fichier existant).
func (n *Nextcloud) EnvoyerVers(ctx context.Context, dest string, taille int64, contenu io.Reader) (*ElementNC, error) {
	reg := n.reglages()
	if taille > ncSeuilMorceaux {
		return n.envoyerParMorceaux(ctx, reg, dest, taille, contenu)
	}
	r, _ := http.NewRequestWithContext(ctx, "PUT", n.davURL(reg, dest), io.LimitReader(contenu, taille))
	r.ContentLength = taille
	r.SetBasicAuth(reg.Login, reg.MotDePasse)
	r.Header.Set("User-Agent", ncAgent)
	resp, err := n.client.Do(r)
	if err != nil {
		return nil, fmt.Errorf("envoi interrompu : %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return nil, erreurNextcloud(resp)
	}
	return n.Element(ctx, dest)
}

// envoyerParMorceaux : envoi « chunking » Nextcloud (dossier temporaire dans
// uploads/, morceaux numérotés, puis MOVE de .file vers la destination).
func (n *Nextcloud) envoyerParMorceaux(ctx context.Context, reg ncReglages, dest string, taille int64, contenu io.Reader) (*ElementNC, error) {
	alea := make([]byte, 8)
	_, _ = rand.Read(alea)
	dossier := fmt.Sprintf("%s/remote.php/dav/uploads/%s/rg-%x", reg.URL, url.PathEscape(reg.UserID), alea)
	resp, err := n.requete(ctx, reg, "MKCOL", dossier, nil, nil)
	if err != nil {
		return nil, err
	}
	resp.Body.Close()
	nettoyer := func() {
		if r, err := n.requete(context.Background(), reg, "DELETE", dossier, nil, nil); err == nil {
			r.Body.Close()
		}
	}
	tampon := make([]byte, ncTailleMorceau)
	var envoye int64
	for num := 1; envoye < taille; num++ {
		k, err := io.ReadFull(contenu, tampon)
		if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
			nettoyer()
			return nil, err
		}
		if k == 0 {
			nettoyer()
			return nil, errors.New("envoi interrompu : fichier incomplet")
		}
		resp, err := n.requete(ctx, reg, "PUT", fmt.Sprintf("%s/%05d", dossier, num), nil, bytes.NewReader(tampon[:k]))
		if err != nil {
			nettoyer()
			return nil, err
		}
		resp.Body.Close()
		envoye += int64(k)
	}
	resp, err = n.requete(ctx, reg, "MOVE", dossier+"/.file",
		http.Header{"Destination": {n.davURL(reg, dest)}, "OC-Total-Length": {strconv.FormatInt(taille, 10)}}, nil)
	if err != nil {
		nettoyer()
		return nil, err
	}
	resp.Body.Close()
	return n.Element(ctx, dest)
}

// --- Partages (OCS) ---

type ncPartage struct {
	ID    json.Number `json:"id"`
	URL   string      `json:"url"`
	Token string      `json:"token"`
}

// PartageNC : résultat d'un partage.
type PartageNC struct {
	ID         string
	Lien       string // lien personnel
	MotDePasse string // à communiquer séparément
	SansMail   bool   // Nextcloud n'a pas envoyé d'e-mail : à envoyer soi-même
}

func droitNC(ecriture bool) string {
	if ecriture {
		return strconv.Itoa(ncDroitEcriture)
	}
	return strconv.Itoa(ncDroitLecture)
}

func (n *Nextcloud) Partager(ctx context.Context, dossier, email, nom string, ecriture bool, message string) (*PartageNC, error) {
	reg := n.reglages()
	mdp := motDePasseLisible()
	form := url.Values{"path": {"/" + dossier}, "permissions": {droitNC(ecriture)}, "password": {mdp}, "note": {message}}
	var p ncPartage
	var errMail error
	if !reg.EnvoiManuel && email != "" {
		f := cloneValues(form)
		f.Set("shareType", strconv.Itoa(ncPartageEmail))
		f.Set("shareWith", email)
		f.Set("sendMail", "true")
		errMail = n.ocs(ctx, "POST", "/ocs/v2.php/apps/files_sharing/api/v1/shares", f, &p)
		if errMail == nil {
			return n.versPartage(reg, p, mdp, false), nil
		}
		if errors.Is(errMail, ErrNCNonConnecte) {
			return nil, errMail
		}
	}
	// Lien personnel nommé, à transmettre soi-même
	f := cloneValues(form)
	f.Set("shareType", strconv.Itoa(ncPartageLien))
	f.Set("label", nom)
	if err := n.ocs(ctx, "POST", "/ocs/v2.php/apps/files_sharing/api/v1/shares", f, &p); err != nil {
		if errMail != nil {
			return nil, fmt.Errorf("%w (partage par e-mail : %v)", err, errMail)
		}
		return nil, err
	}
	return n.versPartage(reg, p, mdp, true), nil
}

func (n *Nextcloud) versPartage(reg ncReglages, p ncPartage, mdp string, sansMail bool) *PartageNC {
	lien := p.URL
	if lien == "" && p.Token != "" {
		lien = reg.URL + "/index.php/s/" + p.Token
	}
	return &PartageNC{ID: p.ID.String(), Lien: lien, MotDePasse: mdp, SansMail: sansMail}
}

func (n *Nextcloud) ChangerDroit(ctx context.Context, shareID string, ecriture bool) error {
	return n.ocs(ctx, "PUT", "/ocs/v2.php/apps/files_sharing/api/v1/shares/"+url.PathEscape(shareID),
		url.Values{"permissions": {droitNC(ecriture)}}, nil)
}

// RenvoyerMail redemande l'envoi de l'e-mail à Nextcloud ; false si impossible.
func (n *Nextcloud) RenvoyerMail(ctx context.Context, shareID string) (bool, error) {
	err := n.ocs(ctx, "POST", "/ocs/v2.php/apps/files_sharing/api/v1/shares/"+url.PathEscape(shareID)+"/send-email", url.Values{}, nil)
	if errors.Is(err, ErrNCNonConnecte) {
		return false, err
	}
	return err == nil, nil
}

func (n *Nextcloud) Retirer(ctx context.Context, shareID string) error {
	err := n.ocs(ctx, "DELETE", "/ocs/v2.php/apps/files_sharing/api/v1/shares/"+url.PathEscape(shareID), nil, nil)
	if errors.Is(err, ErrNCIntrouvable) {
		return nil
	}
	return err
}

func cloneValues(v url.Values) url.Values {
	c := url.Values{}
	for k, x := range v {
		c[k] = append([]string(nil), x...)
	}
	return c
}

// motDePasseLisible : 3 groupes de 4 caractères sans ambiguïté (pas de 0/O,
// 1/l/I), avec majuscule, minuscule et chiffre, ex. « Kp7m-Qx3r-Tz9w ».
func motDePasseLisible() string {
	const (
		maj = "ABCDEFGHJKLMNPQRSTUVWXYZ"
		min = "abcdefghijkmnpqrstuvwxyz"
		chi = "23456789"
	)
	tire := func(s string) byte {
		i, _ := rand.Int(rand.Reader, big.NewInt(int64(len(s))))
		return s[i.Int64()]
	}
	var groupes []string
	for g := 0; g < 3; g++ {
		groupes = append(groupes, string([]byte{tire(maj), tire(min), tire(chi), tire(min)}))
	}
	return strings.Join(groupes, "-")
}
