package main

import (
	"context"
	"errors"
	"log"
	"os"
	"sync"
	"time"
)

// Miroir du sous-dossier Partage/ de chaque projet vers son dossier Nextcloud
// (partage.json "dossier", créé au premier document partagé : <racine>/<nom du
// dossier de la clé>), quand le mode de partage est Nextcloud et que RG est
// connecté. Copies suivies dans partage.json "ncCopies" {nom: {date: date du
// document sur la clé, distant: date du fichier sur Nextcloud après envoi}} :
// rien n'est envoyé (ni demandé au réseau) tant qu'aucun document partagé n'a
// changé ; un fichier déposé sur Nextcloud par quelqu'un d'autre n'est jamais
// remplacé ; « ne plus partager » met la copie de RG à la corbeille Nextcloud
// si personne ne l'a modifiée.

func (s *Store) nextcloud() *Nextcloud {
	s.ncUne.Do(func() { s.nc = NouveauNextcloud(s) })
	return s.nc
}

var (
	erreursNCMu sync.Mutex
	erreursNC   = map[string]string{} // dernière erreur par projet : journalisée une fois
)

func noterErreurNC(id string, err error) {
	erreursNCMu.Lock()
	defer erreursNCMu.Unlock()
	msg := ""
	if err != nil {
		msg = err.Error()
	}
	if msg != "" && erreursNC[id] != msg {
		log.Printf("copie du projet %s vers Nextcloud : %s", id, msg)
	}
	erreursNC[id] = msg
}

func (s *Store) miroirNCTous() {
	if !s.nextcloud().reglages().connecte() {
		return
	}
	entries, err := os.ReadDir(s.projectsDir())
	if err != nil {
		return
	}
	for _, e := range entries {
		if e.IsDir() && s.projectExists(e.Name()) {
			noterErreurNC(e.Name(), s.miroirNC(e.Name()))
		}
	}
}

func copiesNC(p Doc) map[string]any {
	m, _ := p["ncCopies"].(map[string]any)
	if m == nil {
		m = map[string]any{}
	}
	return m
}

func dateCopieNC(m map[string]any, nom string) (date, distant string, ok bool) {
	c, ok := m[nom].(map[string]any)
	date, _ = c["date"].(string)
	distant, _ = c["distant"].(string)
	return date, distant, ok
}

func (s *Store) miroirNC(id string) error {
	verrouMiroir.Lock()
	defer verrouMiroir.Unlock()
	if _, err := s.dossierProjet(id); err != nil {
		return err
	}
	docs, err := s.ListDocuments("projets", id)
	if err != nil {
		return err
	}
	p, err := s.Read(defaultPartage, "projets", id, "partage.json")
	if err != nil {
		return err
	}
	copies := copiesNC(p)
	aEnvoyer, suivis := []DocInfo{}, []DocInfo{}
	for _, d := range docs {
		date, _, deRG := dateCopieNC(copies, d.Nom)
		switch {
		case !d.Partage:
		case date != d.Date:
			aEnvoyer = append(aEnvoyer, d)
		case deRG:
			suivis = append(suivis, d) // déjà envoyé : vérifier qu'il est encore en ligne
		}
	}
	if len(aEnvoyer) == 0 && len(suivis) == 0 {
		return nil // rien de partagé : aucun appel réseau
	}
	nc := s.nextcloud()
	ctx, annule := context.WithTimeout(context.Background(), 10*time.Minute)
	defer annule()
	dossier, _ := p["dossier"].(string)
	if dossier == "" {
		e, err := nc.CreerDossier(ctx, s.racinePartage(), s.nomDossierEnregistre(id))
		if err != nil {
			return err
		}
		dossier = e.Chemin
		if err := s.majPartageNC(id, func(p Doc) {
			if d, _ := p["dossier"].(string); d == "" {
				p["dossier"] = dossier
			}
		}); err != nil {
			return err
		}
	}
	distants := map[string]bool{}
	enfants, err := nc.Enfants(ctx, dossier)
	if err != nil {
		return err
	}
	for _, e := range enfants {
		distants[e.Nom] = true
	}
	// Copie supprimée sur Nextcloud : retiré du partage → privé sur la clé
	retires := []string{}
	for _, d := range suivis {
		if !distants[d.Nom] {
			// Vérifié par son chemin (nom accentué listé autrement par le serveur)
			if _, err := nc.Element(ctx, dossier+"/"+d.Nom); err == nil {
				continue
			} else if !errors.Is(err, ErrNCIntrouvable) {
				return err
			}
			if err := s.rendrePrive(id, d.Nom); err != nil {
				return err
			}
			retires = append(retires, d.Nom)
		}
	}
	nouvelles := map[string]any{}
	var erreur error
	for _, d := range aEnvoyer {
		if _, _, deRG := dateCopieNC(copies, d.Nom); distants[d.Nom] && !deRG {
			continue // déposé là-bas par quelqu'un d'autre : jamais remplacé
		}
		src, err := s.cheminDocument("projets", id, d.Nom)
		if err != nil {
			continue
		}
		e, err := envoyerFichierNC(ctx, nc, src, dossier+"/"+d.Nom)
		if err != nil {
			erreur = err
			break
		}
		nouvelles[d.Nom] = map[string]any{"date": d.Date, "distant": e.ModifLe.Format(time.RFC3339)}
	}
	if len(nouvelles) > 0 || len(retires) > 0 {
		if err := s.majPartageNC(id, func(p Doc) {
			m := copiesNC(p)
			for k, v := range nouvelles {
				m[k] = v
			}
			for _, k := range retires {
				delete(m, k)
			}
			p["ncCopies"] = m
		}); err != nil {
			return err
		}
	}
	return erreur
}

func envoyerFichierNC(ctx context.Context, nc *Nextcloud, src, dest string) (*ElementNC, error) {
	f, err := os.Open(src)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil, err
	}
	return nc.EnvoyerVers(ctx, dest, st.Size(), f)
}

func (s *Store) majPartageNC(id string, modif func(p Doc)) error {
	nc := s.nextcloud()
	nc.ecriture.Lock()
	defer nc.ecriture.Unlock()
	p, err := s.Read(defaultPartage, "projets", id, "partage.json")
	if err != nil {
		return err
	}
	modif(p)
	_, err = s.Write(p, "projets", id, "partage.json")
	return err
}

// retirerCopieNC : document remis en privé → sa copie de RG à la corbeille
// Nextcloud, si elle n'a pas changé là-bas depuis l'envoi ; au mieux.
func (s *Store) retirerCopieNC(id, nom string) {
	p, err := s.Read(defaultPartage, "projets", id, "partage.json")
	if err != nil {
		return
	}
	_, distant, deRG := dateCopieNC(copiesNC(p), nom)
	dossier, _ := p["dossier"].(string)
	nc := s.nextcloud()
	if !deRG || dossier == "" || !nc.reglages().connecte() {
		return
	}
	ctx, annule := context.WithTimeout(context.Background(), 30*time.Second)
	defer annule()
	e, err := nc.Element(ctx, dossier+"/"+nom)
	switch {
	case errors.Is(err, ErrNCIntrouvable):
	case err != nil:
		log.Printf("copie Nextcloud non retirée (projet %s) : %s", id, messageNC(err))
		return // gardée dans ncCopies : RG sait toujours que c'est sa copie
	case e.ModifLe.Format(time.RFC3339) == distant:
		if err := nc.Supprimer(ctx, dossier+"/"+nom); err != nil {
			log.Printf("copie Nextcloud non retirée (projet %s) : %s", id, messageNC(err))
			return
		}
	}
	if err := s.majPartageNC(id, func(p Doc) {
		m := copiesNC(p)
		delete(m, nom)
		p["ncCopies"] = m
	}); err != nil {
		log.Printf("partage du projet %s non mis à jour : %v", id, err)
	}
}

// cheminMiroirNC : dossier Nextcloud du projet ("" si RG n'est pas connecté).
func (s *Store) cheminMiroirNC(id string) string {
	reg := s.nextcloud().reglages()
	if !reg.connecte() {
		return ""
	}
	if p, err := s.Read(defaultPartage, "projets", id, "partage.json"); err == nil {
		if d, _ := p["dossier"].(string); d != "" {
			return d
		}
	}
	return s.racinePartage() + "/" + s.nomDossierEnregistre(id)
}

// FichierNC : fichier du dossier Nextcloud, marqué comme FichierSync.
type FichierNC struct {
	ElementNC
	DeRG   bool `json:"deRG"`   // envoyé par RG depuis le sous-dossier Partage
	AJour  bool `json:"aJour"`  // la copie correspond au document actuel
	Depose bool `json:"depose"` // ajouté par quelqu'un d'autre (ou à la main)
	DansRG bool `json:"dansRG"` // un document du même nom existe dans RG
}

func (s *Store) fichiersNC(id string, p Doc, els []ElementNC) []FichierNC {
	copies := copiesNC(p)
	rg := map[string]string{}
	if docs, err := s.ListDocuments("projets", id); err == nil {
		for _, d := range docs {
			rg[d.Nom] = d.Date
		}
	}
	out := []FichierNC{}
	for _, e := range els {
		date, _, deRG := dateCopieNC(copies, e.Nom)
		actuelle, dansRG := rg[e.Nom]
		out = append(out, FichierNC{ElementNC: e, DeRG: deRG, AJour: deRG && date == actuelle, Depose: !deRG && !e.Dossier, DansRG: dansRG})
	}
	return out
}
