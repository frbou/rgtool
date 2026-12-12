# Contribuer à RGtool

Merci de votre intérêt ! Signalements et propositions : ouvrez une *issue* en décrivant ce que vous faisiez, ce que vous attendiez et ce qui s'est passé (système, navigateur, version de RG en haut du menu). N'y mettez jamais de données personnelles réelles.

## Règles de développement
- **Autonome** : rien à installer sur le poste de l'utilisateur ; le programme Go embarque l'interface (go:embed). Pas de nouvelle bibliothèque (Go, npm) sans discussion préalable.
- **Multi-OS** (macOS, Windows, Linux) : `filepath.Join` pour les chemins ; code propre à un système derrière `runtime.GOOS`.
- **Données RH** : seul `personnes.json` est chiffré (AES-256-GCM) ; ne jamais l'écrire en clair, ni journaliser une donnée personnelle.
- **Go** : `gofmt` ; erreurs traitées (une erreur ignorée exprès porte un commentaire) ; fonctions courtes.
- **Interface Vue 3** : `<script setup>` ; calculs métier (heures, repos, pauses, contrôles) en fonctions pures dans `web/src/*.js`, testées par Vitest (`*.test.js`).
- **App mobile** (`mobile/`) : JavaScript sans dépendance ni étape de build.
- **PHP** (`web/src/relais-serveur.php`) : entrées validées, sorties échappées.
- **Validation** : `./build.sh` (Vitest, build Vite, go vet, go test, programmes) doit passer.

## Compiler
```sh
cd web && npm install && cd ..
VERSION=1.0.0 ./build.sh
```
Développement : `cd server && go run . -data /tmp/rg-data -demo`, puis `cd web && npm run dev`.

Les contributions sont publiées sous licence GNU GPL v3.
