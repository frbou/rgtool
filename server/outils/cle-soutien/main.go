// Commande cle-soutien : fabrique une clé Soutien pour une personne qui soutient RGtool.
//
//	go run ./outils/cle-soutien -nom "Camille Dupont"            (1 an)
//	go run ./outils/cle-soutien -nom "Camille Dupont" -mois 24
//	go run ./outils/cle-soutien -nom "Camille Dupont" -mois 0    (sans limite)
//
// La clé privée reste sur l'ordinateur du mainteneur (par défaut ~/.rgtool/cle-soutien-privee.pem),
// jamais dans le dépôt : sans elle, personne ne peut fabriquer de clé valide.
package main

import (
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func main() {
	maison, _ := os.UserHomeDir() // vide si inconnu : -prive devient obligatoire
	nom := flag.String("nom", "", "nom de la personne (affiché dans RG)")
	mois := flag.Int("mois", 12, "durée en mois (0 = sans limite)")
	prive := flag.String("prive", filepath.Join(maison, ".rgtool", "cle-soutien-privee.pem"), "fichier de la clé privée (PEM PKCS#8, ECDSA P-256)")
	flag.Parse()
	if strings.TrimSpace(*nom) == "" {
		fmt.Fprintln(os.Stderr, "indiquez -nom")
		os.Exit(2)
	}
	b, err := os.ReadFile(*prive)
	if err != nil {
		fmt.Fprintln(os.Stderr, "clé privée illisible :", err)
		os.Exit(1)
	}
	bloc, _ := pem.Decode(b)
	if bloc == nil {
		fmt.Fprintln(os.Stderr, "clé privée non valide (PEM attendu)")
		os.Exit(1)
	}
	k, err := x509.ParsePKCS8PrivateKey(bloc.Bytes)
	priv, ok := k.(*ecdsa.PrivateKey)
	if err != nil || !ok {
		fmt.Fprintln(os.Stderr, "clé privée non valide (ECDSA P-256 attendue)")
		os.Exit(1)
	}
	fin := ""
	if *mois > 0 {
		fin = time.Now().AddDate(0, *mois, 0).Format("2006-01-02")
	}
	charge, err := json.Marshal(map[string]string{"nom": strings.TrimSpace(*nom), "fin": fin})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	empreinte := sha256.Sum256(charge)
	sig, err := ecdsa.SignASN1(rand.Reader, priv, empreinte[:])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	fmt.Println("RGS1." + base64.RawURLEncoding.EncodeToString(charge) + "." + base64.RawURLEncoding.EncodeToString(sig))
}
