package main

import (
	"errors"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// Invitation glissée dans le zip téléchargé (RG/invitation.txt, ajouté par index.php) :
// au premier lancement, RG la propose toute seule (lien d'invitation pré-rempli),
// puis la retire une fois acceptée.
func (a *API) fichierInvitationLocale() string {
	return filepath.Join(filepath.Dir(a.store.Root), "invitation.txt")
}

func lireInvitationLocale(f string) string {
	b, err := os.ReadFile(f)
	if err != nil {
		return ""
	}
	l := strings.TrimSpace(string(b))
	if len(l) > 500 || !strings.HasPrefix(l, "https://") && !strings.HasPrefix(l, "http://") || !strings.Contains(l, "?i=") {
		return ""
	}
	return l
}

func (a *API) routesInvitationLocale(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/invitation-locale", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"lien": lireInvitationLocale(a.fichierInvitationLocale())})
	})
	mux.HandleFunc("DELETE /api/invitation-locale", func(w http.ResponseWriter, r *http.Request) {
		if err := os.Remove(a.fichierInvitationLocale()); err != nil && !errors.Is(err, fs.ErrNotExist) {
			writeErr(w, err)
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true})
	})
}
