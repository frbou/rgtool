package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// Chiffrement des données RH (personnes.json).
//
// Le fichier chiffré est une enveloppe JSON lisible (on voit qu'il est
// chiffré), dont le contenu est protégé par AES-256-GCM. La clé est dérivée
// de la phrase de passe par PBKDF2-SHA256. La clé n'existe qu'en mémoire,
// après déverrouillage ; elle disparaît à la fermeture de l'application.
// Sans la phrase de passe, les données sont irrécupérables.

const (
	fichierChiffre   = "personnes.json"
	iterationsPBKDF2 = 600000
	longueurPhrase   = 8
)

var (
	ErrVerrouille   = errors.New("données RH verrouillées : saisissez la phrase de passe")
	ErrPhrase       = errors.New("phrase de passe incorrecte")
	ErrPhraseCourte = fmt.Errorf("phrase de passe trop courte (%d caractères minimum)", longueurPhrase)
	ErrDejaChiffre  = errors.New("les données RH sont déjà chiffrées")
	ErrPasChiffre   = errors.New("les données RH ne sont pas chiffrées")
)

type enveloppe struct {
	Chiffre    bool   `json:"chiffre"`
	Version    int    `json:"version"`
	KDF        string `json:"kdf"`
	Iterations int    `json:"iterations"`
	Sel        []byte `json:"sel"`
	Nonce      []byte `json:"nonce"`
	Donnees    []byte `json:"donnees"`
}

func deriverCle(phrase string, sel []byte, iter int) ([]byte, error) {
	return pbkdf2.Key(sha256.New, phrase, sel, iter, 32)
}

func aleatoire(n int) []byte {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return b
}

func sceller(cle, sel []byte, iter int, clair []byte) ([]byte, error) {
	bloc, err := aes.NewCipher(cle)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(bloc)
	if err != nil {
		return nil, err
	}
	nonce := aleatoire(gcm.NonceSize())
	env := enveloppe{true, 1, "pbkdf2-sha256", iter, sel, nonce, gcm.Seal(nil, nonce, clair, []byte("rg-personnes-v1"))}
	return json.MarshalIndent(env, "", "  ")
}

func ouvrir(cle []byte, env *enveloppe) ([]byte, error) {
	bloc, err := aes.NewCipher(cle)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(bloc)
	if err != nil {
		return nil, err
	}
	clair, err := gcm.Open(nil, env.Nonce, env.Donnees, []byte("rg-personnes-v1"))
	if err != nil {
		return nil, ErrPhrase
	}
	return clair, nil
}

// lireEnveloppe renvoie l'enveloppe si le contenu est chiffré, nil sinon.
func lireEnveloppe(b []byte) *enveloppe {
	if !strings.Contains(string(b[:min(len(b), 200)]), `"chiffre"`) {
		return nil
	}
	var env enveloppe
	if json.Unmarshal(b, &env) != nil || !env.Chiffre {
		return nil
	}
	return &env
}

func estChiffrable(rel []string) bool { return filepath.Join(rel...) == fichierChiffre }

// --- État du coffre dans le Store ---

type coffre struct {
	actif bool   // le fichier sur disque est chiffré
	sel   []byte // sel de la dérivation
	iter  int
	cle   []byte // nil tant que non déverrouillé
}

// InitChiffrement lit l'état du fichier RH au démarrage.
func (s *Store) InitChiffrement() {
	s.mu.Lock()
	defer s.mu.Unlock()
	b, err := os.ReadFile(s.path(fichierChiffre))
	if err != nil {
		return
	}
	if env := lireEnveloppe(b); env != nil {
		s.coffre = coffre{actif: true, sel: env.Sel, iter: env.Iterations}
	}
}

type EtatSecurite struct {
	Chiffre      bool `json:"chiffre"`
	Deverrouille bool `json:"deverrouille"`
}

func (s *Store) Securite() EtatSecurite {
	s.mu.Lock()
	defer s.mu.Unlock()
	return EtatSecurite{s.coffre.actif, !s.coffre.actif || s.coffre.cle != nil}
}

// decoder transforme le contenu brut d'un fichier en JSON clair.
func (s *Store) decoder(rel []string, b []byte) ([]byte, error) {
	if !estChiffrable(rel) {
		return b, nil
	}
	env := lireEnveloppe(b)
	if env == nil {
		return b, nil
	}
	if s.coffre.cle == nil {
		return nil, ErrVerrouille
	}
	return ouvrir(s.coffre.cle, env)
}

// encoder chiffre le contenu si le coffre est actif pour ce fichier.
func (s *Store) encoder(rel []string, clair []byte) ([]byte, error) {
	if !estChiffrable(rel) || !s.coffre.actif {
		return clair, nil
	}
	if s.coffre.cle == nil {
		return nil, ErrVerrouille
	}
	return sceller(s.coffre.cle, s.coffre.sel, s.coffre.iter, clair)
}

func (s *Store) lireClairRH() ([]byte, error) {
	b, err := os.ReadFile(s.path(fichierChiffre))
	if errors.Is(err, os.ErrNotExist) {
		return []byte(`{"schema":1,"rev":0,"items":[]}`), nil
	}
	if err != nil {
		return nil, err
	}
	return s.decoder([]string{fichierChiffre}, b)
}

func (s *Store) Deverrouiller(phrase string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.coffre.actif {
		return nil
	}
	b, err := os.ReadFile(s.path(fichierChiffre))
	if err != nil {
		return err
	}
	env := lireEnveloppe(b)
	if env == nil {
		return ErrPasChiffre
	}
	cle, err := deriverCle(phrase, env.Sel, env.Iterations)
	if err != nil {
		return err
	}
	if _, err := ouvrir(cle, env); err != nil {
		return err
	}
	s.coffre.cle = cle
	return nil
}

// ActiverChiffrement chiffre personnes.json avec une nouvelle phrase de passe.
func (s *Store) ActiverChiffrement(phrase string) error {
	if len([]rune(phrase)) < longueurPhrase {
		return ErrPhraseCourte
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.coffre.actif {
		return ErrDejaChiffre
	}
	clair, err := s.lireClairRH()
	if err != nil {
		return err
	}
	sel := aleatoire(16)
	cle, err := deriverCle(phrase, sel, iterationsPBKDF2)
	if err != nil {
		return err
	}
	scelle, err := sceller(cle, sel, iterationsPBKDF2, clair)
	if err != nil {
		return err
	}
	if err := writeAtomic(s.path(fichierChiffre), scelle); err != nil {
		return err
	}
	s.coffre = coffre{actif: true, sel: sel, iter: iterationsPBKDF2, cle: cle}
	s.dirty = true
	return nil
}

func (s *Store) ChangerPhrase(ancienne, nouvelle string) error {
	if len([]rune(nouvelle)) < longueurPhrase {
		return ErrPhraseCourte
	}
	if err := s.Deverrouiller(ancienne); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.coffre.actif {
		return ErrPasChiffre
	}
	clair, err := s.lireClairRH()
	if err != nil {
		return err
	}
	sel := aleatoire(16)
	cle, err := deriverCle(nouvelle, sel, iterationsPBKDF2)
	if err != nil {
		return err
	}
	scelle, err := sceller(cle, sel, iterationsPBKDF2, clair)
	if err != nil {
		return err
	}
	if err := writeAtomic(s.path(fichierChiffre), scelle); err != nil {
		return err
	}
	s.coffre = coffre{actif: true, sel: sel, iter: iterationsPBKDF2, cle: cle}
	s.dirty = true
	return nil
}

func (s *Store) DesactiverChiffrement(phrase string) error {
	if err := s.Deverrouiller(phrase); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.coffre.actif {
		return ErrPasChiffre
	}
	clair, err := s.lireClairRH()
	if err != nil {
		return err
	}
	var d Doc
	if err := json.Unmarshal(clair, &d); err != nil {
		return err
	}
	joli, _ := json.MarshalIndent(d, "", "  ")
	if err := writeAtomic(s.path(fichierChiffre), append(joli, '\n')); err != nil {
		return err
	}
	s.coffre = coffre{}
	s.dirty = true
	return nil
}
