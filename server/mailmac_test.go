package main

import "testing"

func TestAdresseValide(t *testing.T) {
	for a, ok := range map[string]bool{"alex@exemple.fr": true, "a@b": false, "x y@z.fr": false, "@z.fr": false, "a@z.fr, b@z.fr": false, "": false} {
		if adresseValide(a) != ok {
			t.Errorf("adresseValide(%q) != %v", a, ok)
		}
	}
}
