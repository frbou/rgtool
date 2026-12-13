package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func signerPourTest(t *testing.T, priv *ecdsa.PrivateKey, charge string) string {
	t.Helper()
	b := []byte(charge)
	e := sha256.Sum256(b)
	sig, err := ecdsa.SignASN1(rand.Reader, priv, e[:])
	if err != nil {
		t.Fatal(err)
	}
	return "RGS1." + base64.RawURLEncoding.EncodeToString(b) + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func nouvelleCle(t *testing.T) *ecdsa.PrivateKey {
	t.Helper()
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func TestCleSoutien(t *testing.T) {
	priv := nouvelleCle(t)
	der, err := x509.MarshalPKIXPublicKey(&priv.PublicKey)
	if err != nil {
		t.Fatal(err)
	}
	ancienne := clePubliqueSoutien
	clePubliqueSoutien = base64.StdEncoding.EncodeToString(der)
	defer func() { clePubliqueSoutien = ancienne }()
	jour := time.Date(2027, 6, 1, 12, 0, 0, 0, time.Local)

	cle := signerPourTest(t, priv, `{"nom":"Camille","fin":"2027-12-31"}`)
	if e := etatSoutien(Doc{"cle": cle}, jour); e["actif"] != true || e["nom"] != "Camille" {
		t.Fatalf("clé valide refusée : %v", e)
	}
	if e := etatSoutien(Doc{"cle": cle}, jour.AddDate(1, 0, 0)); e["actif"] != false || e["expiree"] != true {
		t.Fatalf("clé expirée acceptée : %v", e)
	}
	if e := etatSoutien(Doc{"cle": signerPourTest(t, priv, `{"nom":"À vie"}`)}, jour.AddDate(30, 0, 0)); e["actif"] != true {
		t.Fatalf("clé sans fin refusée : %v", e)
	}
	// Charge utile modifiée après signature
	parties := strings.Split(cle, ".")
	falsifiee := "RGS1." + base64.RawURLEncoding.EncodeToString([]byte(`{"nom":"Camille","fin":"2099-12-31"}`)) + "." + parties[2]
	for _, c := range []string{falsifiee, "", "RGS1.abc", "n'importe quoi"} {
		if _, err := verifierCleSoutien(c); err == nil {
			t.Fatalf("clé non valide acceptée : %q", c)
		}
	}
	// Signée par une autre clé
	if _, err := verifierCleSoutien(signerPourTest(t, nouvelleCle(t), `{"nom":"X"}`)); err == nil {
		t.Fatal("clé d'une autre signature acceptée")
	}
}

func TestFabriquerCleSoutien(t *testing.T) {
	priv := nouvelleCle(t)
	der, err := x509.MarshalPKIXPublicKey(&priv.PublicKey)
	if err != nil {
		t.Fatal(err)
	}
	ancienne, ancienFichier := clePubliqueSoutien, fichierClePrivee
	defer func() { clePubliqueSoutien, fichierClePrivee = ancienne, ancienFichier }()
	clePubliqueSoutien = base64.StdEncoding.EncodeToString(der)
	f := filepath.Join(t.TempDir(), "cle.pem")
	fichierClePrivee = func() string { return f }
	if peutFabriquerSoutien() {
		t.Fatal("sans fichier : ne doit pas pouvoir fabriquer")
	}
	if _, err := fabriquerCleSoutien("X", ""); err == nil {
		t.Fatal("sans fichier : clé fabriquée")
	}
	p8, err := x509.MarshalPKCS8PrivateKey(priv)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(f, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: p8}), 0o600); err != nil {
		t.Fatal(err)
	}
	cle, err := fabriquerCleSoutien("Camille Testeuse", "")
	if err != nil || !peutFabriquerSoutien() {
		t.Fatal(err)
	}
	if e := etatSoutien(Doc{"cle": cle}, time.Now().AddDate(40, 0, 0)); e["actif"] != true || e["nom"] != "Camille Testeuse" || e["fin"] != "" {
		t.Fatalf("licence perpétuelle refusée : %v", e)
	}
	// Clé privée qui ne correspond pas à la clé publique de RG : refusée
	clePubliqueSoutien = ancienne
	if _, err := fabriquerCleSoutien("X", ""); err == nil {
		t.Fatal("clé privée étrangère acceptée")
	}
}
