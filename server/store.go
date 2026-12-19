package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// SchemaVersion est la version courante du format des fichiers de données.
const SchemaVersion = 1

var (
	ErrNotFound = errors.New("introuvable")
	ErrConflict = errors.New("conflit de version")
)

// Store gère la lecture et l'écriture des fichiers JSON du dossier data/.
// Toutes les écritures passent par writeAtomic : un fichier n'est jamais
// laissé à moitié écrit, même si la clé est arrachée.
type Store struct {
	Root    string
	mu      sync.Mutex
	dirty   bool
	lastMod time.Time
	coffre  coffre // chiffrement des données RH (voir crypto.go)
	ncUne   sync.Once
	nc      *Nextcloud // client Nextcloud partagé (miroirnc.go)
}

func NewStore(root string) *Store { return &Store{Root: root} }

func (s *Store) path(rel ...string) string {
	return filepath.Join(append([]string{s.Root}, rel...)...)
}

// writeAtomic écrit dans un fichier temporaire du même dossier, force
// l'écriture sur le support, puis renomme par-dessus la cible.
func writeAtomic(path string, data []byte) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".tmp-"+filepath.Base(path)+"-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	cleanup := func() { tmp.Close(); os.Remove(tmpName) }
	if _, err := tmp.Write(data); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Sync(); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Close(); err != nil {
		os.Remove(tmpName)
		return err
	}
	if err := os.Rename(tmpName, path); err != nil {
		os.Remove(tmpName)
		return err
	}
	if d, err := os.Open(dir); err == nil {
		d.Sync() // best effort : tous les systèmes de fichiers ne le supportent pas
		d.Close()
	}
	return nil
}

// Doc est un document JSON générique. Les champs "schema" et "rev" sont gérés
// par le serveur ; le reste appartient à l'interface.
type Doc map[string]any

func (d Doc) Rev() int {
	switch v := d["rev"].(type) {
	case float64:
		return int(v)
	case int:
		return v
	}
	return 0
}

func (s *Store) readDoc(rel ...string) (Doc, error) {
	b, err := os.ReadFile(s.path(rel...))
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if b, err = s.decoder(rel, b); err != nil {
		return nil, err
	}
	var d Doc
	if err := json.Unmarshal(b, &d); err != nil {
		return nil, fmt.Errorf("%s illisible : %w", filepath.Join(rel...), err)
	}
	return d, nil
}

// Read renvoie un document ; si le fichier n'existe pas et qu'un défaut est
// fourni, le défaut est renvoyé (rev 0) sans être écrit.
func (s *Store) Read(def func() Doc, rel ...string) (Doc, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	d, err := s.readDoc(rel...)
	if errors.Is(err, ErrNotFound) && def != nil {
		d = def()
		d["schema"] = SchemaVersion
		d["rev"] = 0
		return d, nil
	}
	return d, err
}

// Write enregistre un document si sa révision correspond à celle du disque
// (verrouillage optimiste). Renvoie le document enregistré avec rev+1.
func (s *Store) Write(d Doc, rel ...string) (Doc, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cur := 0
	if old, err := s.readDoc(rel...); err == nil {
		cur = old.Rev()
	} else if !errors.Is(err, ErrNotFound) {
		return nil, err
	}
	if d.Rev() != cur {
		return nil, fmt.Errorf("%w : le fichier est en révision %d, reçu %d", ErrConflict, cur, d.Rev())
	}
	d["schema"] = SchemaVersion
	d["rev"] = cur + 1
	d["modifie"] = time.Now().Format(time.RFC3339)
	b, err := json.MarshalIndent(d, "", "  ")
	if err != nil {
		return nil, err
	}
	if b, err = s.encoder(rel, append(b, '\n')); err != nil {
		return nil, err
	}
	if err := writeAtomic(s.path(rel...), b); err != nil {
		return nil, err
	}
	s.dirty = true
	s.lastMod = time.Now()
	return d, nil
}

// TakeDirty indique si des écritures ont eu lieu depuis le dernier appel.
func (s *Store) TakeDirty() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	d := s.dirty
	s.dirty = false
	return d
}
