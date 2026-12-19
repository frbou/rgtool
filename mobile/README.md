# RGtool Jour J

App iPhone (web app hors connexion) compagnon de **RGtool**, l'application de régie générale.

- Journée du jour : heure, en cours, prochain, déroulé.
- Main courante : messages horodatés par service et sévérité, saisis hors connexion.
- Heures : pointage des heures réelles de l'équipe (arrivée, départ, pauses) comparées au prévu.
- Contacts : présents, lieux, production, compagnies, urgences.
- Photos jointes aux messages de la main courante.
- Mes heures (pointées pour moi, tout employeur) et AEM à réclamer.
- Dispos : mes occupations des 13 prochains mois et mon bilan d'intermittent ; poser une option pendant un appel (conflits signalés), renvoyée au Mac par Sync.

Synchronisation en ligne facultative (activée depuis RG) : boîte d'échange PHP sur l'hébergement de l'utilisateur, contenus chiffrés de bout en bout (AES-256-GCM, clé connue seulement du Mac et de l'iPhone).

**Aucune donnée dans ce dépôt.** Les journées arrivent du Mac par AirDrop (fichier préparé dans RG → Jour J → « Préparer l'iPhone », ou Bureau → « Mes dispos → iPhone ») et restent dans l'iPhone ; la main courante et les heures repartent vers le Mac par AirDrop (menu ⋯ → Sync).

## Licence

Copyright (C) 2026 Frédéric Bourset. Logiciel libre sous licence GNU GPL v3 (fichier `LICENSE`), partie de RGtool (https://github.com/frbou/rgtool). Inclut jsQR (Apache 2.0, fichier `LICENSE-jsQR.txt`).

Installation : ouvrir https://frbou.github.io/rg-jourj/ dans Safari → Partager → Sur l'écran d'accueil.
