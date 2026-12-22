<script setup>
import { state } from '../state.js'

const sections = [
  { id: 'demarrer', titre: 'Démarrer et quitter' },
  { id: 'projets', titre: 'Projets' },
  { id: 'annuaire', titre: 'Répertoire et lieux' },
  { id: 'compagnies', titre: 'Compagnies et groupes' },
  { id: 'equipe', titre: 'Équipe et cachets' },
  { id: 'planning', titre: 'Planning et contrôles' },
  { id: 'pointage', titre: 'Pointage des heures réelles' },
  { id: 'heures', titre: 'Heures de l\'équipe et plannings individuels' },
  { id: 'logistique', titre: 'VHR (voyages, hébergement, restauration)' },
  { id: 'feuilles', titre: 'Feuilles de route' },
  { id: 'partage', titre: 'Partage avec les régisseurs' },
  { id: 'todo', titre: 'Agenda, to-do et notes' },
  { id: 'outils', titre: 'Outils : sûreté, SSIAP, DPS, dégagements' },
  { id: 'materiel', titre: 'Matériel' },
  { id: 'parc', titre: 'Mon parc · prêts' },
  { id: 'prestations', titre: 'Prestations' },
  { id: 'exports', titre: 'Exports' },
  { id: 'securite', titre: 'Sécurité et sauvegardes' },
  { id: 'maj', titre: 'Mettre à jour, dépanner' },
]
</script>

<template>
  <div class="aide">
    <h1>Notice</h1>
    <p class="muted">RG {{ state.version }} — application de régie générale, sur clé USB, sans connexion internet.</p>
    <p class="guide"><a href="/guide.html" target="_blank" class="btn primaire">Ouvrir le guide d'utilisation complet</a> <span class="small muted">Pas à pas, de la création d'un projet au suivi des heures. Imprimable en PDF. Aussi sur la clé : « Guide d'utilisation.html ».</span></p>

    <nav class="sommaire panneau">
      <a v-for="s in sections" :key="s.id" :href="'#' + s.id">{{ s.titre }}</a>
    </nav>

    <section id="demarrer" class="panneau">
      <h2>Démarrer et quitter</h2>
      <ul>
        <li>Double-cliquez sur <b>Lancer RG.command</b> à la racine de la clé. Une fenêtre Terminal s'ouvre (c'est le serveur local), puis le navigateur.</li>
        <li>Première fois : si macOS refuse d'ouvrir le fichier, faites clic droit → <b>Ouvrir</b> → <b>Ouvrir</b>.</li>
        <li>Pour quitter : bouton <b>⏻</b> en haut du menu, puis attendez « RG fermé » dans le Terminal avant de retirer la clé.</li>
        <li><b>Démonstration</b> : <b>Lancer RG (démo).command</b> ouvre RG sur un jeu de données fictif (journée d'ouverture de saison avec une pièce de théâtre et un concert), dans un dossier <code>data-demo</code> séparé : vos vraies données ne sont pas touchées. Pour repartir d'une démo neuve, RG fermé, supprimez le dossier <code>data-demo</code>.</li>
        <li>Si l'onglet est fermé par erreur, relancez simplement : l'appli déjà ouverte est retrouvée.</li>
        <li><b>⌘S</b> enregistre les fiches et formulaires. Les listes (to-do, équipe, planning, VHR, pointage) s'enregistrent toutes seules.</li>
      </ul>
    </section>

    <section id="projets" class="panneau">
      <h2>Projets</h2>
      <ul>
        <li><b>+ Nouveau projet</b> depuis le tableau de bord. Chaque projet a ses onglets : Infos, To-do, Équipe, Programmation, Planning, Pointage, VHR, Feuilles de route.</li>
        <li>Infos : structure, dates, statut, couleur, lieux (choisis dans le répertoire), contacts de production et documents joints (rangés dans le dossier du projet sur la clé, <code>Projets/année nom</code>, privés par défaut ; le sous-dossier <code>Partage</code> = ce qui peut être partagé avec les régisseurs, bouton « privé / partagé », envoyé automatiquement sur Nextcloud, ou recopié dans Google Drive, OneDrive… selon le partage réglé).</li>
        <li><b>Dupliquer</b> copie un projet (planning, équipe, tâches, VHR) : pratique pour une reprise ou une nouvelle date de tournée.</li>
        <li><b>Jauge attendue</b> : demandée dans l'onglet Infos pour les lieux du projet qui n'ont pas de jauge dans leur fiche. <b>Supprimer définitivement</b> un projet : menu ⋯ (sauvegarde automatique juste avant, sans les documents joints).</li>
        <li><b>Type de manifestation</b> (Nouveau projet ou Infos) : ses démarches (buvette) vont dans la to-do du projet ; au-delà de 1 500 personnes attendues, la déclaration de la manifestation aussi. Les lieux ajoutent une <b>demande GN 6</b> s'ils ne sont pas un ERP ou si leur type d'ERP ne convient pas, et la demande d'occupation de l'espace public s'ils sont en plein air sur le domaine public (fiche du lieu). Réglages : Paramètres → Types de manifestation.</li>
        <li><b>Modèles</b> : « Enregistrer comme modèle » (projet) puis « Nouveau projet → Partir d'un projet type » (dates recalées sur le début) ; « Journées types… » dans le Planning pour enregistrer une journée et l'appliquer à une autre date. Sans les personnes, chaque technicien devient un poste à pourvoir (onglet Affectations). Gestion dans Paramètres → Modèles.</li>
        <li><b>Archiver</b> retire un projet des listes et des contrôles sans rien effacer.</li>
      </ul>
    </section>

    <section id="annuaire" class="panneau">
      <h2>Répertoire et lieux</h2>
      <ul>
        <li>Le répertoire est commun à tous les projets : techniciens, artistes, production et personnel d'accueil des lieux (catégorie <b>Accueil</b>).</li>
        <li>Habilitations : renseignez la date d'expiration pour être alerté avant échéance (délai réglable dans Paramètres).</li>
        <li><b>⤓ Importer des contacts</b> (Répertoire) : fichier .vcf de Contacts, Google, Outlook ou Android ; doublons repérés (e-mail, téléphone, nom) et complétés sans rien effacer.</li>
        <li><b>👤 Synchroniser avec Contacts</b> (Répertoire, Mac) : copie les personnes affichées dans l'app Contacts, dans la liste « RG – Annuaire » et une liste par catégorie ; fiches existantes réutilisées et complétées, sans doublon ni effacement. Relancez après chaque mise à jour.</li>
        <li>Lieux : adresse, <b>classement ERP</b> (type principal et activités annexes, catégorie, effectif admissible ; RG indique la catégorie correspondant à l'effectif), accès, quai, contacts (fiches du répertoire, avec leur fonction dans le lieu) et documents (fiche technique, plans).</li>
        <li>Dans une liste de choix, <b>+ Nouvelle fiche…</b> crée une personne sans quitter la page.</li>
      </ul>
    </section>

    <section id="compagnies" class="panneau">
      <h2>Compagnies et groupes</h2>
      <ul>
        <li>Menu <b>Compagnies et groupes</b> : une fiche par compagnie, groupe ou artiste, avec type, discipline, membres (fiches du répertoire avec leur rôle et un contact principal), besoins d'accueil (loges, catering), résumé de fiche technique et documents (rider, plan de scène…).</li>
        <li><b>Spectacles</b> : chaque compagnie peut avoir plusieurs spectacles (durée, entracte, jauge, public, plateau, temps de montage, besoins techniques, distribution, documents). Bouton « + Spectacle » dans la fiche de la compagnie.</li>
        <li><b>Onglet Programmation</b> d'un projet : les spectacles achetés et leur contrat (cession, coréalisation, coproduction, engagement direct), avec statut (option → signé → facturé → payé), prix de cession HT, TVA (5,5 % par défaut), frais annexes (VHR : voyage, hébergement, restauration, à la charge de la compagnie, pris en charge ou défrayés), droits d'auteur (SACD, SACEM…), facturation et documents du contrat. Alerte si le contrat n'est pas signé 30 jours avant la représentation.</li>
        <li>Pour un spectacle acheté, la compagnie reste l'employeur de ses membres : ce sont des <b>personnes accueillies</b>. Elles se convoquent dans le planning, se logent dans l'onglet VHR et reçoivent les feuilles de route, mais n'ont ni contrat, ni DPAE, ni cachets de votre part, et ne sont pas soumises aux contrôles de durée et de repos (seuls les conflits d'horaires sont signalés).</li>
        <li>L'onglet <b>Équipe</b> ne contient que le personnel que vous salariez. En engagement direct, le bouton « Embaucher ces personnes » les y ajoute.</li>
        <li>Dans un événement, choisir le spectacle règle la compagnie, le titre et, pour une représentation, l'heure de fin selon la durée. Le bouton « Distribution de… » convoque son équipe.</li>
        <li>Onglet Équipe : « + Toute une compagnie / un groupe » ajoute tous ses membres d'un coup.</li>
        <li>Dans un événement, choisissez la compagnie concernée ; le bouton « Membres de… » les convoque.</li>
        <li>Feuilles de route <b>Par compagnie</b> : une feuille par compagnie, avec ses horaires, ses transports, son hébergement et ses besoins d'accueil.</li>
      </ul>
    </section>

    <section id="equipe" class="panneau">
      <h2>Équipe et cachets</h2>
      <ul>
        <li>Onglet Équipe : ajoutez des personnes du répertoire avec leur fonction et, si besoin, une période propre (sinon celle du projet).</li>
        <li>Suivez le <b>contrat</b> (à faire, envoyé, signé) et la <b>DPAE</b> : une alerte apparaît quand la première convocation approche.</li>
        <li>Cliquez sur la colonne Cachets pour les détailler : date, nombre, brut unitaire. Totaux par personne et par projet. Montants indicatifs, pas un calcul de paie.</li>
      </ul>
    </section>

    <section id="planning" class="panneau">
      <h2>Planning et contrôles</h2>
      <ul>
        <li><b>Convention collective</b> : sur la fiche d'un lieu (reprise par ses projets) ou dans le projet (Informations) ; les contrôles du projet suivent ses seuils (Paramètres → Conventions collectives), sinon les règles générales.</li>
        <li>Onglet Planning : cliquez-glissez dans le calendrier pour créer un événement, glissez-le pour le déplacer, tirez son bas pour changer sa durée.</li>
        <li>Une heure de fin avant l'heure de début = le lendemain (démontage de nuit).</li>
        <li><b>Concerne</b> (tous, technique, artistique) décide sur quelles feuilles de route l'événement apparaît ; les <b>convoqués</b> décident des feuilles nominatives et des contrôles.</li>
        <li>Le type <b>Repas</b> ne compte pas dans le temps de travail mais compte dans l'amplitude.</li>
        <li>Contrôles, sur tous les projets à la fois : conflit (deux convocations qui se chevauchent), durée quotidienne dépassée, repos quotidien impossible. Seuils dans Paramètres, à ajuster selon la convention.</li>
        <li><b>Journée par corps de métier</b> (onglet Planning) : une journée, une colonne par corps de métier (plateau, lumière, son…), avec les créneaux à l'heure et les noms convoqués. Imprimable en paysage ; <b>⇩ Excel</b> : classeur avec un onglet Événements et un onglet Planning. Les corps de métier regroupent les métiers et se règlent dans Paramètres → Corps de métier.</li>
        <li>En vue calendrier, le menu « Tous les corps de métier » filtre les événements d'un corps de métier.</li>
        <li>Planning général : frises des projets et des personnes, calendrier commun.</li>
        <li><b>Postes à pourvoir</b> : dans un événement, préparez des postes sans nom (« 2 × Régie lumière »). L'onglet <b>Affectations</b> propose ensuite les techniciens classés par compétence (métier exact puis même corps de métier ; niveau Confirmé avant Occasionnel, réglé sur la fiche du répertoire), disponibilité (tous projets) et habilitations ; « Affecter » convoque la personne et l'ajoute à l'équipe, éventuellement sur tous les postes identiques du projet. Tant qu'il reste des postes libres, « ✉︎ Demander les disponibilités » ouvre RH → Disponibilités sur les jours concernés. Rappel des postes libres sur le tableau de bord (délai dans Paramètres).</li>
      </ul>
    </section>

    <section id="pointage" class="panneau">
      <h2>Pointage des heures réelles</h2>
      <ul>
        <li>Onglet Pointage : choisissez un jour (le menu signale les jours passés restant à pointer), puis saisissez pour chaque personne embauchée les heures réellement faites, en une ou plusieurs plages, avec les pauses en minutes. Toute l'équipe est listée, y compris les personnes non convoquées ce jour-là (« + plage » pour les pointer).</li>
        <li><b>Reprendre le prévu</b> recopie le planning pour les personnes non encore pointées : il ne reste qu'à corriger les écarts. « = prévu » fait de même pour une seule personne.</li>
        <li>L'écart réel − prévu s'affiche par jour et dans le récapitulatif du projet (en orange : plus que prévu).</li>
        <li>Les contrôles de durée quotidienne et de repos s'appliquent aussi au réel, tous projets confondus.</li>
        <li>Export « Heures réelles (CSV) » : une ligne par personne et par jour, pour la paie. Le pointage n'est pas recopié quand on duplique un projet.</li>
      </ul>
    </section>

    <section id="heures" class="panneau">
      <h2>Heures de l'équipe et plannings individuels</h2>
      <ul>
        <li><b>Contrats &amp; DPAE</b> (menu RH) : toutes les personnes embauchées sur les projets non archivés, avec projet, fonction, période, état du contrat, DPAE et cachets. Filtre « À traiter » (contrat non signé ou DPAE à faire, période à venir), recherche ; contrat et DPAE modifiables sur place (même donnée que l'onglet Équipe du projet).</li>
        <li><b>Disponibilités</b> (menu RH) : pour une période, RG propose les intermittent·es dont un métier correspond aux postes à pourvoir ; un e-mail (envoyé par RG depuis votre adresse : Paramètres → Envoi des e-mails ; sinon votre messagerie, un par un) ou un SMS leur envoie un lien personnel où ils répondent date par date ; les réponses reviennent dans RG (synchronisation en ligne requise) et se mettent en face des postes : Affecter.</li>
        <li><b>Heures</b> (menu RH) : toutes les personnes embauchées, tous projets confondus, par semaine (une colonne par jour) ou par mois (une colonne par semaine). Chaque case montre le réel pointé, sinon le prévu du planning en gris. Totaux prévu / réel, écart sur les jours pointés, jours travaillés, cachets de la période, jours restant à pointer.</li>
        <li>En rouge : journée au-delà de la durée maximale par jour, ou semaine au-delà de la durée maximale par semaine (48 h par défaut, réglable dans Paramètres). Export CSV d'une ligne par personne et par jour ; <b>⇩ Excel</b> : onglet Récapitulatif (le tableau affiché) et onglet Détail par jour.</li>
        <li><b>Plannings individuels</b> (menu RH) : le planning de la semaine de chaque personne convoquée, tous projets confondus. <b>Envoyer</b> ouvre Mail avec le message et le planning déjà rédigés (il faut l'e-mail dans la fiche de la personne) ; <b>Copier</b> pour un SMS ou WhatsApp ; <b>.ics</b> pour un fichier agenda à joindre ; <b>Imprimer</b> (une page par personne, PDF via l'impression).</li>
        <li>Le message d'accompagnement se modifie en haut de la page (balises {prénom}, {semaine}, {planning}, {signature}) et reste enregistré. Les personnes accueillies (compagnies) peuvent être ajoutées avec la case à cocher.</li>
      </ul>
    </section>

    <section id="logistique" class="panneau">
      <h2>VHR (voyages, hébergement, restauration)</h2>
      <ul>
        <li>En haut de l'onglet : <b>Tout</b>, <b>Équipe</b> (personnel embauché) ou <b>un spectacle</b> de la programmation. Chaque voyage et hébergement est rattaché à l'équipe ou à un spectacle (champ « Pour ») ; pour un spectacle, seules ses personnes accueillies sont proposées et la prise en charge prévue au contrat (voyage, hébergement, restauration) est rappelée.</li>
        <li>La <b>feuille de route de la compagnie</b> reprend automatiquement ses voyages, hébergements, repas, la prise en charge VHR et son catering.</li>
        <li>Voyages : trajet, horaires, véhicule, conducteur, passagers.</li>
        <li>Hébergements : dates, réservation, chambres et occupants (bouton « une single par personne non logée »).</li>
        <li>Restauration : les repas (et le catering) se créent dans le planning avec le type Repas ; l'onglet VHR les liste avec le nombre de couverts et les régimes alimentaires.</li>
        <li>Le récapitulatif signale les personnes convoquées plusieurs jours sans hébergement.</li>
      </ul>
    </section>

    <section id="feuilles" class="panneau">
      <h2>Feuilles de route</h2>
      <ul>
        <li>Choisissez la variante (technique, artistique, nominatives) et la période. Les feuilles se construisent à partir du planning, de l'équipe, des lieux et du VHR.</li>
        <li>Textes libres : informations générales, infos techniques, infos artistiques.</li>
        <li><b>Nouvelle version</b> incrémente le numéro et date la feuille : chacun sait qui a la dernière.</li>
        <li><b>Imprimer / PDF</b>, puis dans la fenêtre d'impression : <b>PDF → Enregistrer au format PDF</b>. En nominatif, toutes les personnes cochées sont dans un seul PDF, une feuille chacune.</li>
      </ul>
    </section>

    <section id="partage" class="panneau">
      <h2>Partage avec les régisseurs</h2>
      <ul>
        <li>Paramètres → Partage avec les régisseurs : un seul service, mêmes réglages — Nextcloud (connexion au serveur) ou Google Drive / OneDrive / Dropbox / iCloud (dossier de l'ordinateur) ; dossier des projets (« RG »).</li>
        <li>Projet → onglet <b>Partage</b>, le même pour tous : le sous-dossier Partage du projet est copié automatiquement dans le dossier en ligne ; glisser des fichiers les y range ; « → RG » reprend un fichier déposé par un régisseur.</li>
        <li>Accès : avec <b>Nextcloud</b>, un lien personnel + <b>mot de passe</b> par régisseur (lecture seule ou lecture + dépôt ; lien par e-mail Nextcloud ou à envoyer soi-même, mot de passe par SMS ; « ••• » : revoir, renvoyer, retirer). Avec Drive et les autres : copier les adresses, partager dans le service, noter qui a accès.</li>
      </ul>
    </section>

    <section id="todo" class="panneau">
      <h2>Agenda, to-do et notes</h2>
      <ul>
        <li><b>Bureau</b> (menu) : gestion hors projets. Prospection &amp; booking (pistes par étape, glisser pour changer d'étape, échanges datés, relances, « Créer le projet » ; dates en option hachurées dans le Planning général et l'Agenda, avec alerte si la période est déjà prise), to-do et notes du bureau, notes de frais (barème km, justificatifs, statut de remboursement, CSV), administratif (échéances récurrentes, documents). « Déplacer dans le Bureau » reprend les tâches et notes d'un projet qui servait de bureau.</li>
        <li>Saisie rapide en haut de liste (Entrée pour ajouter). Cliquez sur une tâche pour la détailler ou la déplacer vers un autre projet. <b>☰ Liste</b> (par échéance) ou <b>▥ Colonnes</b> (kanban À faire / En cours / Fait : glisser une carte change son statut).</li>
        <li><b>Phases du projet</b> : onglets groupés en Étude, Préparation, Production / exploitation, Bilan (noms dans Paramètres → Phases des projets), avec une To-do par phase. Une tâche a une phase (sinon Préparation) et une durée en jours jusqu'à son échéance ; une étape cochée « Jalon » est un losange ◆. <b>▤ Gantt</b> à côté des phases : toutes les tâches sur une frise étirée sur la largeur, semaines et week-ends marqués (glisser une barre la déplace, tirer un bord change la durée), réunions du planning sur une ligne en tête ; <b>⇩ Excel</b> : classeur avec un onglet Tâches et un onglet Gantt. Onglet <b>Bilan</b> : heures prévues / pointées, incidents, matériel manquant ou abîmé, tâches en retard ou non faites, 📝 note de bilan.</li>
        <li>Le chiffre dans le menu compte les tâches en retard ou du jour.</li>
        <li><b>Main courante</b> (onglet Main courante du projet, et saisie directe dans la page Jour J) : messages horodatés automatiquement, avec le corps de métier concerné (icône), une sévérité (Info, À suivre, Incident, Urgent) et le texte. Entrée pour ajouter ; filtres, recherche, CSV et impression. <b>🔗 Liens de saisie</b> : un lien personnel (e-mail, SMS, WhatsApp) pour que la sécurité, les bénévoles… écrivent depuis leur téléphone, en écriture seule (synchronisation en ligne requise) ; 📣 consignes de la régie (bandeau bleu sur leur page, « vu » tracé dans RG ; aussi depuis l'app mobile) ; onglet 📅 Planning pour les équipes technique et artistique (déroulé des journées à venir, convocations de la personne en évidence) ; onglets ♿ PSH (besoins des personnes en situation de handicap, « à prendre en charge » dans la main courante) et 🛡 VHSS (procédure en arbre de décision, alerte, signalement confidentiel). <b>🖥 Écran PCO</b> : la main courante en grand et en lecture seule sur l'ordinateur qui la projette au PCO. Onglet VHSS du projet → <b>📢 page publique et affiche à QR code</b> : le public et les participant·es alertent l'équipe ou signalent, sans nom.</li>
        <li><b>PSH</b> (onglet du projet) : point d'accueil et espace d'attente sécurisé, bonnes pratiques, besoins reçus ou saisis (à prendre en charge / pris en charge, aide à l'évacuation), impression.</li>
        <li><b>VHSS</b> (onglet du projet, confidentiel) : réglages de la procédure (référent·e, lieu calme), procédure, signalements reçus ou saisis, suivi, impression.</li>
        <li><b>Jour J</b> (menu) : la journée en cours en grand (heure, en cours, prochain avec compte à rebours, déroulé), <b>timers</b> (horloge à la seconde, Show start / stop pour la durée du spectacle, comptes à rebours d'une durée ou jusqu'à une heure, chronomètres, avec libellé ; son et rouge à zéro ; journal horodaté de toutes les actions en bas de page ; aussi dans l'app mobile, Jour J ou Outils → ⏲ Timers), qui est convoqué avec téléphones, contacts utiles (lieux, production, compagnies, urgences), plein écran. <b>Ajouter à Contacts</b> (Mac) crée dans l'app Contacts une liste au nom de l'événement avec les fiches du jour (autoriser « Terminal » à contrôler Contacts la première fois) ; le fichier .vcf reste disponible pour un autre logiciel.</li>
        <li><b>App mobile « RGtool Jour J »</b> (iPhone ou Android ; Paramètres → Synchronisation en ligne → <b>📱 QR code</b> à scanner avec l'appareil photo, puis ajout à l'écran d'accueil ; ou https://frbou.github.io/rg-jourj/) : Jour J → <b>📱 Préparer le téléphone</b> envoie la journée par AirDrop (déroulé, présents, contacts) ; sur l'iPhone, main courante et pointage des heures réelles (Arrivée / Départ, = prévu, pauses) hors connexion, puis menu ⋯ → <b>Sync</b> (AirDrop) ; dans RG, Main courante ou Pointage → <b>📱 Importer depuis le téléphone</b> (messages et heures, sans doublon).</li>
        <li><b>Agenda</b> (menu) : vos rendez-vous personnels, avec ou sans projet (réunions clients, visites, déplacements, administratif, congés). Cliquer-glisser pour créer ; lieu du répertoire ou autre adresse ; avec qui (répertoire, structure, client en texte libre) ; projet lié facultatif ; compte rendu pour les réunions et rendez-vous. Les plannings des projets peuvent s'afficher en transparence. Export .ics. Votre calendrier iCloud (ou Google) peut s'y afficher en lecture seule : Paramètres → Calendriers en ligne (lien « Calendrier public » de l'app Calendrier) ; RG en garde une copie pour le hors-connexion. Les 7 prochains jours apparaissent sur le tableau de bord.</li>
        <li><b>Notes</b> : générales (menu Notes) ou par projet (onglet Notes). Enregistrement automatique, épinglage, recherche. Dans une rubrique « Actions », chaque ligne « - » peut être envoyée dans la to-do (bouton Actions → to-do).</li>
        <li><b>Réunions</b> : un événement de type Réunion a une section « Compte rendu » ; « Prendre des notes » crée une note pré-remplie (participants, ordre du jour, décisions, actions), modifiable depuis l'événement et depuis l'onglet Notes. 📝 dans le calendrier.</li>
      </ul>
    </section>

    <section id="outils" class="panneau">
      <h2>Outils : sûreté, SSIAP, DPS, dégagements</h2>
      <ul>
        <li><b>Sûreté</b> : nombre de files, effectif ou durée d'entrée selon le type de contrôle (sac, palpation, les deux) ; scénarios prudent / moyen / optimiste, temps de passage réglables.</li>
        <li><b>SSIAP</b> : service de sécurité incendie et de représentation (ERP type L, art. L 14) selon l'activité (spectacles, projection, autre), la jauge et la configuration.</li>
        <li><b>DPS</b> : dispositif prévisionnel de secours selon la grille RNMSC (RIS, nombre d'intervenants, composition).</li>
        <li><b>Dégagements</b> : nombre de dégagements et unités de passage (CO 38) par salle, par niveau et pour l'établissement, avec plusieurs salles.</li>
        <li><b>Structures</b> : ensembles démontables (arrêté du 25 juillet 2022 modifié) — catégorie OP1 à OP3 / OS1 à OS3 selon le type et la hauteur, capacité d'accueil, dégagements, contrôles à prévoir et par qui (fabricant, installateur, technicien compétent, organisme accrédité), exigences et pièces du dossier de sécurité.</li>
        <li>Aussi sur le téléphone : onglet 🧮 Outils de l'app RGtool Jour J, toujours disponible, mêmes calculs.</li>
        <li>« Reprendre la jauge d'un lieu » utilise l'effectif ERP de la fiche du lieu. Ce sont des aides : la décision revient à la commission de sécurité ou à l'autorité de police.</li>
      </ul>
    </section>

    <section id="materiel" class="panneau">
      <h2>Matériel</h2>
      <ul>
        <li><b>Catalogue</b> (Répertoire → Matériel) : références communes, pré-remplies ; même <b>groupe</b> = équivalents <b>proposés</b> au rapprochement, comptés seulement une fois acceptés dans le projet (accord entre régisseur·euses). <b>Importer…</b> : références d'un fichier CSV (catalogue de fabricant), une case à cocher par ligne, doublons décochés.</li>
        <li><b>Inventaire d'un lieu</b> (fiche du lieu) et <b>fiche technique matériel d'un spectacle</b> (fourni par le lieu ou amené par la compagnie) ; import d'une liste CSV.</li>
        <li><b>Onglet Matériel du projet</b> : besoins des spectacles programmés + ajouts, rapprochés de l'inventaire du lieu (sur place, équivalent, partiel, manquant) ; pour le manque : source, loueur, statut, prix ; demandes de devis par loueur.</li>
        <li>Loueurs : fiche de type « Loueur / prestataire » dans Compagnies et groupes.</li>
        <li><b>Locations</b> (volet de l'onglet Matériel) : écrans Livraison et Retour au loueur, une fiche par loueur (transport, dates, contact), bons à imprimer.</li>
        <li><b>Notre matériel</b> : véhicules et charge ; écrans Chargement (liste par véhicule et colis) et Retour au dépôt. Chaque ligne : ✓ Bon, Manquant ou Abîmé (nombre, remarque), ↺ pour annuler ; écarts envoyés dans la main courante. Aussi sur le téléphone (onglet 📦 Matériel de l'app, via Jour J → Préparer le téléphone).</li>
      </ul>
    </section>

    <section id="prestations" class="panneau">
      <h2>Prestations</h2>
      <ul>
        <li><b>Onglet Prestations du projet</b> (Préparation) : budget par poste (prévu, devis en attente, engagé, facturé, payé, reste ; HT ou TTC) et prestations de tous types (location, sécurité, traiteur, transport…).</li>
        <li>Chaque prestation suit 4 étapes : <b>devis</b> (demande par e-mail, PDF joint, relance après 7 jours), <b>commande</b> (numéro BC-année-001, bon de commande imprimable, envoi par e-mail), <b>exécution</b> (réalisée, réserves), <b>facture</b> (PDF, écart avec la commande, validée, payée).</li>
        <li>Les loueurs de l'onglet Matériel sont proposés : lignes et prix repris. Export Excel. <b>Bureau → Prestations</b> : à relancer, à valider, à payer, en retard, budgets de tous les projets.</li>
      </ul>
    </section>

    <section id="parc" class="panneau">
      <h2>Mon parc · prêts et locations</h2>
      <ul>
        <li><b>Mon parc</b> (Répertoire → Mon parc · prêts) : votre matériel, une pièce = un code (M0001…), un lot = un code et une quantité ; état, emplacement, où il est.</li>
        <li><b>Étiquettes</b> QR sur planches A4 (24, 40 ou 14 par page), à coller sur le matériel.</li>
        <li><b>Prêts et locations</b> : emprunteur·euse, dates, caution ; écrans Sortie et Retour au scan (douchette USB ou téléphone), Bon / Manquant / Abîmé, ↺ pour annuler, bons à signer, Clore.</li>
        <li>Téléphone : Mes dispos → téléphone envoie le parc ; onglet 🏷 Prêts de l'app, scan par la caméra.</li>
        <li>Aussi sur le téléphone : onglet 🗂 Projets de l'app (créer ou modifier un projet, to-do globale ou par projet, notes) ; revient dans RG à la synchronisation.</li>
      </ul>
    </section>

    <section id="exports" class="panneau">
      <h2>Exports</h2>
      <ul>
        <li><b>Agenda (.ics)</b> : dans une fiche personne (toutes ses convocations) ou l'onglet Planning d'un projet. À importer dans Calendrier, Google Agenda ou Outlook, ou à envoyer à l'équipe.</li>
        <li><b>CSV</b> (Paramètres → Exports) : répertoire, cachets de tous les projets, heures convoquées par jour. Cachets d'un projet : onglet Équipe.</li>
      </ul>
    </section>

    <section id="securite" class="panneau">
      <h2>Sécurité et sauvegardes</h2>
      <ul>
        <li>L'appli n'écoute que sur votre ordinateur (127.0.0.1). Elle n'utilise internet que pour lire les calendriers en ligne renseignés dans Paramètres, et n'y envoie rien.</li>
        <li><b>Chiffrement du répertoire</b> (Paramètres → Sécurité) : la phrase de passe est demandée à chaque lancement. Sans elle, les données RH sont <b>irrécupérables</b>.</li>
        <li>Sauvegardes automatiques (zip dans <code>data/_backups</code>) : au lancement, toutes les 30 minutes en cas de modification et à la fermeture.</li>
        <li>Les documents joints ne sont pas dans ces sauvegardes : copiez régulièrement les dossiers <code>data</code> et <code>Projets</code> entiers sur votre Mac ou un disque.</li>
        <li>Icône <b>Sauvegardes</b> en bas du menu : sauvegarder maintenant, ouvrir l'emplacement des sauvegardes, télécharger une sauvegarde (zip), <b>restaurer</b> une sauvegarde de la liste ou un zip téléchargé auparavant (l'état actuel est sauvegardé juste avant ; les documents joints ne sont pas touchés).</li>
      </ul>
    </section>

    <section id="soutien-aide" class="panneau">
      <h2>Logiciel libre, soutien</h2>
      <ul>
        <li>RGtool est un logiciel libre (GNU GPL v3) et gratuit — Copyright (C) 2026 Frédéric Bourset. Code source : github.com/frbou/rgtool ; licence et logiciels tiers inclus : fichiers LICENSE.txt et LICENCES-TIERCES.txt sur la clé. Un rappel « Soutenir RGtool » s'affiche au plus une fois par mois.</li>
        <li><b>Clé Soutien</b> (20 € par an) : Paramètres → Soutenir RGtool → coller la clé → Activer. Elle retire le rappel et la mention « Réalisé avec RGtool » des plannings et feuilles de route imprimés ; vérifiée sans connexion.</li>
      </ul>
    </section>

    <section id="maj" class="panneau">
      <h2>Mettre à jour, dépanner</h2>
      <ul>
        <li>Mise à jour : quittez RG, dézippez la nouvelle version par-dessus le dossier de la clé. Le dossier <code>data</code> n'est jamais touché.</li>
        <li>« Serveur injoignable » en bas du menu : la fenêtre Terminal a été fermée. Relancez <b>Lancer RG.command</b>.</li>
        <li>« Modifié ailleurs » : l'appli est ouverte dans deux onglets. Fermez-en un, la page se recharge avec les dernières données.</li>
        <li>Formatez la clé en <b>exFAT</b> pour l'utiliser sur Mac et Windows.</li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.aide { max-width: 860px; }
.aide > p { margin: 4px 0 16px; }
.guide { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.guide .btn { text-decoration: none; }
.sommaire { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-bottom: 16px; padding: 12px 16px; }
.sommaire a { font-size: 13px; text-decoration: none; color: var(--accent); }
section { scroll-margin-top: 20px; }
ul { margin: 0; padding-left: 18px; }
li { margin: 5px 0; }
code { font-size: 12.5px; background: var(--soft); padding: 1px 4px; border-radius: 3px; }
</style>
