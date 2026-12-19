# RGtool — logiciel libre de régie générale (spectacle vivant)

RGtool (RG) est l'outil de travail d'un·e régisseur·euse général·e : projets, planning avec contrôles du temps de travail (durée, amplitude, repos, pauses, moyenne hebdomadaire), équipe, contrats et DPAE, feuilles de route, logistique (VHR), main courante, pointage des heures, Jour J sur téléphone, suivi de l'intermittence et bureau.

- **Sur clé USB, hors ligne** : un seul programme (Mac, Windows, Linux), rien à installer, données dans des fichiers JSON à côté du programme. Les données RH sont chiffrées.
- **App mobile « RGtool Jour J »** (iPhone et Android) : https://frbou.github.io/rg-jourj/, reliée à RG par un QR code.
- Guide d'utilisation complet : `web/public/guide.html` (livré sur la clé).

## Télécharger

Les versions prêtes à l'emploi sont dans les [Releases](../../releases) : dézipper, copier le dossier `RG` sur une clé, lancer « Lancer RG » (ou « Lancer RG (démo) » pour essayer avec des données fictives).

## Soutenir le projet

RGtool est libre et gratuit. S'il vous fait gagner du temps, un soutien de 20 € par an sur **[Ko-fi](https://ko-fi.com/frbou)** aide à le faire vivre ; vous recevez une **clé Soutien** qui retire le rappel mensuel et la mention « Réalisé avec RGtool » des impressions (RG → Paramètres → Soutenir RGtool).

## Compiler

Prérequis : Go ≥ 1.24, Node ≥ 18.

```sh
cd web && npm install && cd ..
VERSION=1.0.0 ./build.sh          # tests, interface, programmes pour les 3 systèmes → dist/
```

Développement : `cd server && go run . -data /tmp/rg-data -demo` puis `cd web && npm run dev`.

- `server/` : serveur Go (API sur 127.0.0.1, fichiers JSON, écriture atomique, sauvegardes, chiffrement AES-256-GCM des données RH). Aucune dépendance externe.
- `web/` : interface Vue 3 + Vite, compilée dans `server/web/` et embarquée dans le programme.
- `mobile/` : app mobile (JavaScript sans dépendance), publiée séparément.
- `launcher/` : lanceurs et LISEZMOI copiés sur la clé.

Les contributions sont bienvenues (signalements, propositions) : ouvrez une issue.

## Licence

Copyright (C) 2026 Frédéric Bourset.

GNU GPL v3 (voir `LICENSE`) : vous pouvez utiliser, étudier, modifier et redistribuer RGtool ; toute version modifiée diffusée doit rester sous la même licence, avec ses sources.

Les logiciels tiers inclus dans les programmes (Vue, Vue Router, FullCalendar, qrcode-generator, bibliothèque standard de Go…) sont sous licences MIT, BSD ou ISC ; leurs textes sont réunis dans `LICENCES-TIERCES.txt`, livré avec chaque version (généré par `web/mentions-tierces.mjs`).

Les contrôles du temps de travail sont une aide : vérifiez toujours la convention collective et les textes applicables.
