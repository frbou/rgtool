<script setup>
import { computed, onMounted, ref } from 'vue'
import { api } from '../api.js'
import { state, toast, marquerEcriture, isoLocal, ajouterJours } from '../state.js'
import { personnes, agrege, chargerEquipesAgregees } from '../annuaire.js'
import { agregePlanning, chargerPlanningsAgreges } from '../planning.js'
import { csvAnnuaire, csvCachets, csvHeures, telecharger } from '../exports.js'
import { modeles, resumeModele } from '../modeles.js'
import RelaisParametres from '../components/RelaisParametres.vue'
import EmailsParametres from '../components/EmailsParametres.vue'
import InvitationsParametres from '../components/InvitationsParametres.vue'
import SoutienParametres from '../components/SoutienParametres.vue'
import ConventionsParametres from '../components/ConventionsParametres.vue'
import ProfilsParametres from '../components/ProfilsParametres.vue'
import PhasesParametres from '../components/PhasesParametres.vue'

const f = ref(JSON.parse(JSON.stringify(state.config)))
f.value.calendriersExternes ||= []
f.value.bureau ||= { tauxKm: 0.636, categoriesFrais: [] }
const sauvegardes = ref([])
const texteCategoriesFrais = ref((f.value.bureau.categoriesFrais || []).join('\n'))

const LISTES = [
  { cle: 'typesEvenement', label: "Types d'événements" },
  { cle: 'typesAgenda', label: 'Types de rendez-vous (agenda)' },
  { cle: 'metiers', label: 'Métiers' },
  { cle: 'habilitations', label: "Types d'habilitations" },
]
// --- Services : regroupement des métiers (planning journée par service) ---
f.value.listes.services ||= []
const metierLibre = computed(() => {
  const pris = new Set(f.value.listes.services.flatMap((s) => s.metiers || []))
  return construire().listes.metiers.filter((m) => !pris.has(m))
})
// Conventions proposées ; choisir la CCNEAC active le repos réduit à 9 h.
const CONVENTIONS = [
  { nom: 'Entreprises du secteur privé du spectacle vivant (IDCC 3090)', reposReduit: 0, dureeDerog: 0 },
  { nom: 'Entreprises artistiques et culturelles – CCNEAC (IDCC 1285)', reposReduit: 9, dureeDerog: 12 },
]
const autreConvention = ref(false)
const choixConvention = computed(() => (autreConvention.value ? '' : CONVENTIONS.find((c) => c.nom === f.value.regles.convention)?.nom ?? ''))
function choisirConvention(nom) {
  const c = CONVENTIONS.find((x) => x.nom === nom)
  autreConvention.value = !c
  if (!c) {
    if (CONVENTIONS.some((x) => x.nom === f.value.regles.convention)) f.value.regles.convention = ''
    return
  }
  f.value.regles.convention = c.nom
  f.value.regles.reposReduitHeures = c.reposReduit
  if (c.reposReduit && !(f.value.regles.typesReposReduit || []).length) f.value.regles.typesReposReduit = ['Montage', 'Démontage', 'Répétition']
  f.value.regles.dureeMaxDerogationHeures = c.dureeDerog
  if (c.dureeDerog && !(f.value.regles.typesDureeDerogation || []).length) f.value.regles.typesDureeDerogation = ['Montage', 'Démontage']
}
function basculerTypeDerog(t) {
  const l = f.value.regles.typesDureeDerogation || []
  f.value.regles.typesDureeDerogation = l.includes(t) ? l.filter((x) => x !== t) : [...l, t]
}
function basculerTypeReduit(t) {
  const l = f.value.regles.typesReposReduit || []
  f.value.regles.typesReposReduit = l.includes(t) ? l.filter((x) => x !== t) : [...l, t]
}
function basculerMetierService(sv, m) {
  const i = sv.metiers.indexOf(m)
  if (i >= 0) return sv.metiers.splice(i, 1)
  for (const autre of f.value.listes.services) {
    const j = autre.metiers.indexOf(m)
    if (j >= 0) autre.metiers.splice(j, 1) // un métier n'appartient qu'à un service
  }
  sv.metiers.push(m)
}
function deplacerService(i, sens) {
  const l = f.value.listes.services
  const j = i + sens
  if (j < 0 || j >= l.length) return
  ;[l[i], l[j]] = [l[j], l[i]]
}

// Les listes sont éditées sous forme de texte, une valeur par ligne.
const textes = ref(Object.fromEntries(LISTES.map((l) => [l.cle, (f.value.listes[l.cle] || []).join('\n')])))

const modifie = computed(() => {
  const courant = construire()
  return JSON.stringify(courant) !== JSON.stringify(state.config)
})

function construire() {
  const c = JSON.parse(JSON.stringify(f.value))
  for (const l of LISTES) {
    c.listes[l.cle] = textes.value[l.cle].split('\n').map((s) => s.trim()).filter(Boolean)
  }
  c.bureau.categoriesFrais = texteCategoriesFrais.value.split('\n').map((s) => s.trim()).filter(Boolean)
  c.bureau.tauxKm = Number(c.bureau.tauxKm) || 0
  return c
}

// --- Calendriers en ligne (lecture seule) ---
const COULEURS_CAL = ['#0a84ff', '#30a14e', '#bf5af2', '#ff9f0a', '#ff375f', '#64d2ff']
function ajouterCalendrier() {
  const n = f.value.calendriersExternes.length
  f.value.calendriersExternes.push({ id: 'cal_' + Date.now().toString(36), nom: n ? 'Calendrier ' + (n + 1) : 'iCloud', url: '', couleur: COULEURS_CAL[n % COULEURS_CAL.length] })
}
const etatsCal = ref({})
async function synchroniserCalendriers(silencieux) {
  try {
    const r = await api.synchroniserAgendaExterne()
    etatsCal.value = r.etats || {}
    const erreurs = Object.values(etatsCal.value).filter((e) => e.erreur)
    if (!silencieux || erreurs.length) toast(erreurs.length ? 'Calendrier : ' + erreurs[0].erreur : `Calendriers synchronisés : ${r.items.length} rendez-vous`, erreurs.length ? 'erreur' : 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}

async function enregistrer() {
  try {
    const avantCal = JSON.stringify(state.config.calendriersExternes || [])
    const c = await api.saveConfig(construire())
    state.config = c
    f.value = JSON.parse(JSON.stringify(c))
    f.value.calendriersExternes ||= []
    if (JSON.stringify(c.calendriersExternes || []) !== avantCal && c.calendriersExternes?.some((x) => x.url)) synchroniserCalendriers(false)
    marquerEcriture()
    toast('Paramètres enregistrés')
  } catch (e) {
    toast(e.status === 409 ? 'Paramètres modifiés ailleurs : rechargez la page.' : e.message, 'erreur')
  }
}

// Le logo est réduit à 400 px maximum puis stocké dans config.json.
function choisirLogo(ev) {
  const fichier = ev.target.files?.[0]
  if (!fichier) return
  const img = new Image()
  img.onload = () => {
    const r = Math.min(1, 400 / Math.max(img.width, img.height))
    const cv = document.createElement('canvas')
    cv.width = Math.round(img.width * r)
    cv.height = Math.round(img.height * r)
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height)
    f.value.identite.logo = cv.toDataURL('image/png')
    URL.revokeObjectURL(img.src)
  }
  img.src = URL.createObjectURL(fichier)
}

async function chargerSauvegardes() {
  sauvegardes.value = await api.sauvegardes()
}
async function sauvegarder() {
  try {
    await api.sauvegarder()
    await chargerSauvegardes()
    toast('Sauvegarde créée')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
// --- Nextcloud : partage des documents avec les régisseurs ---
const nc = ref(null)
const ncUrl = ref('')
const ncAttente = ref(false)
async function chargerNC() {
  try {
    nc.value = await api.nextcloud()
    if (!ncUrl.value) ncUrl.value = nc.value.url
  } catch {}
}
async function connecterNC() {
  try {
    const r = await api.nextcloudConnexion(ncUrl.value)
    window.open(r.login, '_blank')
    ncAttente.value = true
    for (let i = 0; i < 600 && ncAttente.value; i++) {
      await new Promise((ok) => setTimeout(ok, 2000))
      await chargerNC()
      if (nc.value.connexion !== 'attente') break
    }
    ncAttente.value = false
    if (nc.value.connecte) toast(`Connecté à Nextcloud : ${nc.value.nom}`)
    else if (nc.value.connexion && nc.value.connexion !== 'attente') toast(nc.value.connexion, 'erreur')
  } catch (e) {
    ncAttente.value = false
    toast(e.message, 'erreur')
  }
}
async function deconnecterNC() {
  if (!confirm("Déconnecter RG de Nextcloud ? Les dossiers et les accès déjà donnés restent sur le serveur.")) return
  try {
    nc.value = await api.nextcloudDeconnexion()
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function reglerNC(d) {
  try {
    nc.value = await api.nextcloudReglages(d)
    toast('Réglage Nextcloud enregistré')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}

// --- Partage : Nextcloud ou dossier synchronisé (Google Drive, OneDrive, Dropbox, iCloud) ---
const ds = ref(null)
const dsChemin = ref('')
async function chargerDS() {
  try {
    ds.value = await api.dossierSync()
    dsChemin.value = ds.value.chemin
  } catch {}
}
async function reglerDS(d, message = 'Réglage du partage enregistré') {
  try {
    ds.value = await api.dossierSyncReglages(d)
    dsChemin.value = ds.value.chemin
    toast(message)
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function choisirDS() {
  try {
    const r = await api.dossierSyncChoisir()
    if (r.chemin) await reglerDS({ chemin: r.chemin }, 'Dossier synchronisé choisi')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
onMounted(chargerDS)

// --- Modèles (journées types, projets types) ---
const listeModeles = computed(() => [...modeles.etat.doc.items].sort((a, b) => a.type.localeCompare(b.type) || a.nom.localeCompare(b.nom, 'fr')))
function supprimerModele(m) {
  modeles.supprimer(m.id, `Modèle « ${m.nom} » supprimé`)
}
onMounted(() => {
  chargerNC()
  modeles.charger()
  chargerSauvegardes()
  chargerSecurite()
})

// --- Sécurité : chiffrement des données RH ---
const securite = ref({ chiffre: false, deverrouille: true })
const ph = ref({ actuelle: '', nouvelle: '', confirmation: '' })
const occupe = ref(false)
async function chargerSecurite() {
  securite.value = await api.securite()
}
const phraseValide = computed(() => ph.value.nouvelle.length >= 8 && ph.value.nouvelle === ph.value.confirmation)
async function actionSecurite(action) {
  if (action === 'activer' && !confirm("Activer le chiffrement ?\n\n• Notez la phrase de passe en lieu sûr : sans elle, le répertoire est IRRÉCUPÉRABLE.\n• Les anciennes sauvegardes (qui contiennent le répertoire en clair) seront supprimées et remplacées par une sauvegarde chiffrée.")) return
  if (action === 'desactiver' && !confirm("Désactiver le chiffrement ? Le répertoire sera de nouveau lisible par quiconque accède à la clé.")) return
  occupe.value = true
  try {
    const corps = action === 'activer' ? { phrase: ph.value.nouvelle } : action === 'changer' ? { phrase: ph.value.actuelle, nouvelle: ph.value.nouvelle } : { phrase: ph.value.actuelle }
    securite.value = await api.actionSecurite(action, corps)
    ph.value = { actuelle: '', nouvelle: '', confirmation: '' }
    toast({ activer: 'Chiffrement activé', changer: 'Phrase de passe changée', desactiver: 'Chiffrement désactivé' }[action])
    marquerEcriture()
    chargerSauvegardes()
  } catch (e) {
    toast(e.status === 403 ? 'Phrase de passe actuelle incorrecte.' : e.message, 'erreur')
  } finally {
    occupe.value = false
  }
}

// --- Exports ---
const exDu = ref(ajouterJours(isoLocal(), -90))
const exAu = ref(isoLocal())
async function exporter(quoi) {
  const date = isoLocal()
  if (quoi === 'annuaire') {
    if (!personnes.etat.charge) await personnes.charger()
    telecharger(`annuaire-${date}.csv`, csvAnnuaire(personnes.etat.doc.items), 'text/csv')
  } else if (quoi === 'cachets') {
    await chargerEquipesAgregees()
    telecharger(`cachets-tous-projets-${date}.csv`, csvCachets(agrege.equipes, personnes.etat.doc.items), 'text/csv')
  } else if (quoi === 'heures') {
    await chargerPlanningsAgreges()
    telecharger(`heures-${exDu.value}-au-${exAu.value}.csv`, csvHeures(agregePlanning.sources, personnes.etat.doc.items, exDu.value, exAu.value), 'text/csv')
  }
}

const taille = (o) => (o > 1e6 ? (o / 1e6).toFixed(1) + ' Mo' : Math.max(1, Math.round(o / 1e3)) + ' ko')
const date = (d) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })
</script>

<template>
  <div class="entete">
    <h1>Paramètres</h1>
    <button class="btn primaire" :disabled="!modifie" @click="enregistrer">Enregistrer</button>
  </div>

  <section class="panneau">
    <h2>Identité</h2>
    <p class="muted small">Affichée en en-tête de toutes les feuilles de route.</p>
    <div class="identite">
      <div class="apercu">
        <img v-if="f.identite.logo" :src="f.identite.logo" alt="Logo" />
        <div v-else class="initiales">{{ f.identite.initiales || '?' }}</div>
        <label class="btn small">Choisir un logo<input type="file" accept="image/*" hidden @change="choisirLogo" /></label>
        <button v-if="f.identite.logo" class="btn discret small" @click="f.identite.logo = ''">Retirer</button>
      </div>
      <div class="grille">
        <label class="champ"><span>Nom</span><input v-model="f.identite.nom" /></label>
        <label class="champ"><span>Fonction</span><input v-model="f.identite.fonction" /></label>
        <label class="champ"><span>Téléphone</span><input v-model="f.identite.telephone" type="tel" /></label>
        <label class="champ"><span>E-mail</span><input v-model="f.identite.email" type="email" /></label>
        <label class="champ"><span>Initiales (sans logo)</span><input v-model="f.identite.initiales" maxlength="3" /></label>
      </div>
    </div>
  </section>

  <section class="panneau">
    <h2>Listes</h2>
    <p class="muted small">Une valeur par ligne. Elles alimentent les menus de l'application.</p>
    <div class="grille">
      <label v-for="l in LISTES" :key="l.cle" class="champ">
        <span>{{ l.label }}</span>
        <textarea v-model="textes[l.cle]" rows="10"></textarea>
      </label>
    </div>
  </section>

  <section class="panneau">
    <div class="titre-bloc">
      <h2>Corps de métier</h2>
      <button class="btn" @click="f.listes.services.push({ nom: 'Nouveau corps de métier', metiers: [] })">+ Corps de métier</button>
    </div>
    <p class="muted small">Regroupements des métiers (plateau, lumière, son…) : colonnes du planning « journée par corps de métier », filtre du calendrier et rubriques de la main courante. Cliquez un métier pour l'attribuer au corps de métier (un métier n'appartient qu'à un seul). Les métiers non attribués vont dans « Autres ».</p>
    <div v-for="(sv, i) in f.listes.services" :key="i" class="service">
      <div class="service-haut">
        <input v-model="sv.nom" aria-label="Nom du corps de métier" class="nom-service" />
        <button class="btn discret mini" :disabled="i === 0" aria-label="Monter" @click="deplacerService(i, -1)">↑</button>
        <button class="btn discret mini" :disabled="i === f.listes.services.length - 1" aria-label="Descendre" @click="deplacerService(i, 1)">↓</button>
        <button class="btn discret danger mini" @click="f.listes.services.splice(i, 1)">Supprimer</button>
      </div>
      <div class="puces">
        <button v-for="m in sv.metiers" :key="m" class="puce choisie" @click="basculerMetierService(sv, m)">{{ m }}</button>
        <button v-for="m in metierLibre" :key="'l' + m" class="puce libre" @click="basculerMetierService(sv, m)">+ {{ m }}</button>
      </div>
    </div>
  </section>

  <section class="panneau">
    <h2>Règles générales de temps de travail</h2>
    <div class="grille">
      <label class="champ large"><span>Convention de référence</span>
        <select :value="choixConvention" @change="choisirConvention($event.target.value)">
          <option v-for="c in CONVENTIONS" :key="c.nom" :value="c.nom">{{ c.nom }}</option>
          <option value="">Autre…</option>
        </select>
      </label>
      <label v-if="!choixConvention" class="champ large"><span>Nom de la convention</span><input v-model="f.regles.convention" placeholder="Intitulé et IDCC" /></label>
      <label class="champ"><span>Repos quotidien minimum (h)</span><input type="number" min="0" step="0.5" v-model.number="f.regles.reposQuotidienHeures" /></label>
      <label class="champ"><span>Repos réduit autorisé (h, 0 = non)</span><input type="number" min="0" step="0.5" v-model.number="f.regles.reposReduitHeures" placeholder="0" /></label>
      <label class="champ"><span>Durée maximale par jour (h)</span><input type="number" min="0" step="0.5" v-model.number="f.regles.dureeMaxJourHeures" /></label>
      <label class="champ"><span>Durée portée à (h, 0 = non)</span><input type="number" min="0" step="0.5" v-model.number="f.regles.dureeMaxDerogationHeures" placeholder="0" /></label>
      <label class="champ"><span>Durée maximale par semaine (h)</span><input type="number" min="0" step="0.5" v-model.number="f.regles.dureeMaxSemaineHeures" placeholder="48" /></label>
      <label class="champ"><span>Moyenne maximale par semaine (h, 0 = non)</span><input type="number" min="0" step="0.5" v-model.number="f.regles.moyenneSemaineHeures" placeholder="44" /></label>
      <label class="champ"><span>… sur combien de semaines consécutives</span><input type="number" min="2" step="1" v-model.number="f.regles.moyenneSemaineNb" placeholder="12" /></label>
      <label class="champ"><span>Pause obligatoire après (h de travail d'affilée, 0 = non)</span><input type="number" min="0" step="0.5" v-model.number="f.regles.pauseApresHeures" placeholder="6" /></label>
      <label class="champ"><span>Durée minimale de la pause (min)</span><input type="number" min="0" step="5" v-model.number="f.regles.pauseMinutes" placeholder="20" /></label>
      <label class="champ"><span>Alerte habilitation (jours avant)</span><input type="number" min="0" v-model.number="f.regles.alerteHabilitationJours" /></label>
      <label class="champ"><span>Rappel postes à pourvoir (jours avant)</span><input type="number" min="0" v-model.number="f.regles.alertePostesJours" placeholder="14" /></label>
      <label class="champ"><span>Alerte DPAE / contrat (jours avant)</span><input type="number" min="0" v-model.number="f.regles.alerteAdministratifJours" /></label>
    </div>
    <div v-if="f.regles.reposReduitHeures > 0" class="repos-reduit">
      <p class="small">Repos réduit à {{ f.regles.reposReduitHeures }} h (CCNEAC : personnel technique en montage, démontage, répétitions) pour les journées qui comprennent :</p>
      <div class="puces">
        <button v-for="t in f.listes.typesEvenement || []" :key="t" class="puce" :class="{ choisie: (f.regles.typesReposReduit || []).includes(t) }" @click="basculerTypeReduit(t)">{{ t }}</button>
      </div>
      <p class="muted small">Ces journées ne sont plus en alerte jusqu'à {{ 24 - f.regles.reposReduitHeures }} h d'amplitude ; les heures de repos à récupérer sont indiquées dans les contrôles.</p>
    </div>
    <div v-if="f.regles.dureeMaxDerogationHeures > 0" class="repos-reduit">
      <p class="small">Durée quotidienne portée à {{ f.regles.dureeMaxDerogationHeures }} h (CCNEAC art. VI-6.1 : montage et démontage) pour les journées qui comprennent :</p>
      <div class="puces">
        <button v-for="t in f.listes.typesEvenement || []" :key="t" class="puce" :class="{ choisie: (f.regles.typesDureeDerogation || []).includes(t) }" @click="basculerTypeDerog(t)">{{ t }}</button>
      </div>
    </div>
    <p class="muted small">Valeurs par défaut à vérifier et ajuster selon la convention et les accords applicables. Elles s'appliquent aux projets sans convention (ni sur le projet, ni sur son lieu) ; voir Conventions collectives ci-dessous.</p>
  </section>

  <ConventionsParametres :f="f" />
  <PhasesParametres :f="f" />
  <ProfilsParametres :f="f" />

  <section class="panneau">
    <h2>Bureau : notes de frais</h2>
    <div class="grille">
      <label class="champ"><span>Indemnités kilométriques (€/km)</span><input type="number" min="0" step="0.001" v-model.number="f.bureau.tauxKm" /></label>
      <label class="champ large"><span>Catégories de frais (une par ligne ; garder « Indemnités kilométriques » pour le calcul au km)</span><textarea v-model="texteCategoriesFrais" rows="6"></textarea></label>
    </div>
    <p class="muted small">Barème kilométrique fiscal : selon la puissance du véhicule et la distance annuelle (0,636 €/km pour 5 CV jusqu'à 5 000 km). À vérifier chaque année.</p>
  </section>

  <RelaisParametres />
  <EmailsParametres />

  <InvitationsParametres />

  <section id="partage" class="panneau">
    <h2>Partage avec les régisseurs</h2>
    <p class="muted small">Chaque projet a son dossier sur la clé (Projets/…) ; son sous-dossier <b>Partage</b> est copié automatiquement dans un dossier en ligne, un par projet, que vous partagez avec les régisseurs (onglet « Partage » du projet). Un seul service à la fois.</p>

    <h3>1. Service</h3>
    <div class="modes-partage">
      <label class="case-nc"><input type="radio" name="mode-partage" :checked="ds?.mode !== 'dossier'" @change="reglerDS({ mode: 'nextcloud' })" /> <span><b>Nextcloud</b> — en plus : un accès personnel par régisseur·euse, protégé par un <b>mot de passe</b>, sans compte à créer.</span></label>
      <label class="case-nc"><input type="radio" name="mode-partage" :checked="ds?.mode === 'dossier'" @change="reglerDS({ mode: 'dossier' })" /> <span><b>Google Drive, OneDrive, Dropbox ou iCloud</b> — par l'application du service installée sur l'ordinateur ; vous partagez le dossier par e-mail dans le service.</span></label>
    </div>

    <h3 id="nextcloud">2. {{ ds?.mode === 'dossier' ? `Dossier synchronisé de cet ordinateur (${ds.ordinateur})` : 'Connexion à Nextcloud' }}</h3>
    <template v-if="ds?.mode === 'dossier'">
      <p v-if="ds.existe">✅ <b>{{ ds.nomService }}</b> : {{ ds.chemin }}</p>
      <p v-else-if="ds.chemin" class="erreur-ds">⚠ {{ ds.chemin }} est introuvable (application {{ ds.nomService }} arrêtée ou déconnectée ?).</p>
      <div v-if="ds.candidats?.length" class="candidats">
        <span class="small muted">Trouvés sur cet ordinateur :</span>
        <button v-for="c in ds.candidats" :key="c.chemin" class="btn" :class="{ primaire: c.chemin === ds.chemin }" :title="c.chemin" @click="reglerDS({ chemin: c.chemin }, 'Dossier synchronisé choisi')">{{ c.nom }}</button>
      </div>
      <p v-else class="small muted">Aucune application Google Drive, OneDrive, Dropbox ou iCloud Drive trouvée : installez-la (« Google Drive pour ordinateur », OneDrive…), connectez-vous, puis revenez ici.</p>
      <div class="ligne-nc">
        <label class="champ"><span>Autre dossier (chemin complet)</span><input v-model="dsChemin" :placeholder="ds.systeme === 'windows' ? 'G:\\Mon Drive' : '/Users/…/Mon Drive'" @change="reglerDS({ chemin: dsChemin }, 'Dossier synchronisé choisi')" /></label>
        <button v-if="ds.systeme === 'darwin' || ds.systeme === 'windows'" class="btn" @click="choisirDS">Choisir…</button>
      </div>
      <p class="muted small">Chaque ordinateur garde son propre chemin : sur un PC, choisissez-le une fois (Google Drive y est souvent le lecteur G:). Les documents partent en ligne grâce à l'application du service, qui doit être ouverte.</p>
    </template>
    <template v-else-if="nc?.connecte">
      <p>✅ Connecté à <b>{{ nc.url }}</b> : {{ nc.nom }}<template v-if="nc.email"> ({{ nc.email }})</template> <button class="btn discret" @click="deconnecterNC">Se déconnecter</button></p>
    </template>
    <template v-else>
      <div class="ligne-nc">
        <label class="champ"><span>Adresse du serveur Nextcloud</span><input v-model="ncUrl" placeholder="https://cloud.exemple.fr" /></label>
        <button class="btn primaire" :disabled="!ncUrl.trim() || ncAttente" @click="connecterNC">{{ ncAttente ? 'En attente de l\'autorisation…' : 'Se connecter' }}</button>
        <button v-if="ncAttente" class="btn discret" @click="ncAttente = false">Annuler</button>
      </div>
      <p class="muted small">Une page Nextcloud s'ouvre : connectez-vous et cliquez sur « Autoriser l'accès ». RG reçoit un mot de passe d'application, révocable à tout moment dans Nextcloud (Paramètres personnels → Sécurité). Il est conservé dans le dossier data de la clé. Utilise internet.</p>
    </template>

    <h3>3. Dossiers des projets</h3>
    <label class="champ court"><span>Dossier des projets {{ ds?.mode === 'dossier' ? `dans ${ds.nomService || 'le dossier synchronisé'}` : 'sur Nextcloud' }}</span><input :value="ds?.racine" @change="reglerDS({ racine: $event.target.value })" /></label>
    <p class="muted small">Un dossier par projet : {{ ds?.racine || 'RG' }}/2027 Nom du projet (même nom que sur la clé), créé au premier document partagé ou par le bouton de l'onglet Partage. Les dossiers déjà créés gardent leur emplacement.</p>
    <label v-if="ds?.mode !== 'dossier' && nc?.connecte" class="case-nc"><input type="checkbox" :checked="nc.envoiManuel" @change="reglerNC({ envoiManuel: $event.target.checked })" /> Nextcloud : j'envoie les liens d'accès moi-même (ne pas demander à Nextcloud d'envoyer l'e-mail)</label>
  </section>

  <section class="panneau">
    <h2>Modèles</h2>
    <p class="muted small">Journées types (Planning d'un projet → « Journées types… ») et projets types (bouton « Enregistrer comme modèle » d'un projet, puis « Nouveau projet »). Modifications enregistrées aussitôt.</p>
    <p v-if="modeles.etat.charge && !listeModeles.length" class="muted small">Aucun modèle pour l'instant.</p>
    <table v-else class="liste modeles">
      <thead><tr><th>Type</th><th>Nom</th><th>Description</th><th>Contenu</th><th></th></tr></thead>
      <tbody>
        <tr v-for="m in listeModeles" :key="m.id">
          <td class="small nowrap">{{ m.type === 'journee' ? 'Journée type' : 'Projet type' }}</td>
          <td><input :value="m.nom" aria-label="Nom du modèle" @change="$event.target.value.trim() && modeles.modifier(m.id, { nom: $event.target.value.trim() })" /></td>
          <td><input :value="m.description" aria-label="Description" placeholder="—" @change="modeles.modifier(m.id, { description: $event.target.value })" /></td>
          <td class="small muted">{{ resumeModele(m) }}<template v-if="m.avecPersonnes"> · avec personnes</template></td>
          <td><button class="btn discret danger" aria-label="Supprimer le modèle" @click="supprimerModele(m)">✕</button></td>
        </tr>
      </tbody>
    </table>
  </section>

  <section class="panneau">
    <h2>Exports</h2>
    <p class="muted small">Fichiers CSV (séparateur « ; ») qui s'ouvrent dans Excel ou Numbers. Les agendas .ics se trouvent dans chaque fiche personne et dans l'onglet Planning des projets.</p>
    <div class="exports">
      <button class="btn" @click="exporter('annuaire')">Répertoire</button>
      <button class="btn" @click="exporter('cachets')">Cachets, tous projets</button>
      <span class="heures">
        <button class="btn" @click="exporter('heures')">Heures convoquées</button>
        du <input v-model="exDu" type="date" aria-label="Du" /> au <input v-model="exAu" type="date" :min="exDu" aria-label="Au" />
      </span>
    </div>
  </section>

  <section class="panneau">
    <h2>Sécurité des données RH</h2>
    <template v-if="!securite.chiffre">
      <p class="small">Le répertoire (coordonnées, habilitations, contacts d'urgence, tarifs) est actuellement <b>en clair</b> sur la clé. En le chiffrant, une phrase de passe sera demandée à chaque lancement.</p>
      <div class="grille">
        <label class="champ"><span>Phrase de passe (8 caractères minimum)</span><input v-model="ph.nouvelle" type="password" autocomplete="new-password" /></label>
        <label class="champ"><span>Confirmation</span><input v-model="ph.confirmation" type="password" autocomplete="new-password" /></label>
      </div>
      <p v-if="ph.confirmation && ph.nouvelle !== ph.confirmation" class="small erreur">Les deux saisies sont différentes.</p>
      <div class="actions gauche"><button class="btn primaire" :disabled="!phraseValide || occupe" @click="actionSecurite('activer')">{{ occupe ? 'Chiffrement…' : "Chiffrer le répertoire" }}</button></div>
    </template>
    <template v-else>
      <p class="small"><b class="ok">Répertoire chiffré</b> (AES-256). Sans la phrase de passe, les données sont irrécupérables : gardez-la en lieu sûr.</p>
      <div class="grille">
        <label class="champ"><span>Phrase actuelle</span><input v-model="ph.actuelle" type="password" autocomplete="current-password" /></label>
        <label class="champ"><span>Nouvelle phrase</span><input v-model="ph.nouvelle" type="password" autocomplete="new-password" /></label>
        <label class="champ"><span>Confirmation</span><input v-model="ph.confirmation" type="password" autocomplete="new-password" /></label>
      </div>
      <div class="actions gauche">
        <button class="btn primaire" :disabled="!ph.actuelle || !phraseValide || occupe" @click="actionSecurite('changer')">Changer la phrase</button>
        <button class="btn danger" :disabled="!ph.actuelle || occupe" @click="actionSecurite('desactiver')">Désactiver le chiffrement</button>
      </div>
    </template>
  </section>

  <section class="panneau">
    <div class="titre-bloc">
      <h2>Calendriers en ligne (iCloud, Google…)</h2>
      <span>
        <button v-if="f.calendriersExternes.some((c) => c.url)" type="button" class="btn" @click="synchroniserCalendriers(false)">Synchroniser</button>
        <button type="button" class="btn" @click="ajouterCalendrier">+ Calendrier</button>
      </span>
    </div>
    <p class="muted small">
      Vos rendez-vous iCloud s'affichent dans l'Agenda de RG, en lecture seule (ils se modifient dans l'app Calendrier). RG en garde une copie : hors connexion, la dernière copie reste affichée.
      C'est la seule fonction de RG qui utilise internet, uniquement si un calendrier est renseigné ici.
    </p>
    <details class="small mode-emploi">
      <summary>Obtenir le lien d'un calendrier iCloud</summary>
      <ol>
        <li>Sur le Mac, app <b>Calendrier</b> : clic droit sur le calendrier (colonne de gauche) → <b>Partager le calendrier…</b> ; cochez <b>Calendrier public</b>. Sur iPhone : Calendrier → Calendriers → ⓘ à côté du calendrier → <b>Calendrier public</b>.</li>
        <li>Copiez le lien affiché (il commence par <code>webcal://</code>) et collez-le ci-dessous, puis Enregistrer.</li>
        <li>Toute personne qui a ce lien peut lire ce calendrier : ne le diffusez pas. Pour le changer, décochez puis recochez « Calendrier public » et collez le nouveau lien.</li>
      </ol>
      <p>Google Agenda : Paramètres du calendrier → « Adresse secrète au format iCal ». Outlook : Calendrier → Partager → Publier.</p>
    </details>
    <table v-if="f.calendriersExternes.length" class="liste calendriers">
      <thead><tr><th>Nom</th><th>Lien de publication</th><th>Couleur</th><th></th></tr></thead>
      <tbody>
        <tr v-for="(c, i) in f.calendriersExternes" :key="c.id">
          <td><input v-model="c.nom" aria-label="Nom du calendrier" /></td>
          <td>
            <input v-model="c.url" placeholder="webcal://p…-caldav.icloud.com/published/2/…" aria-label="Lien" />
            <div v-if="etatsCal[c.id]?.erreur" class="small erreur-cal">⚠ {{ etatsCal[c.id].erreur }}</div>
          </td>
          <td><input v-model="c.couleur" type="color" aria-label="Couleur" class="couleur" /></td>
          <td><button type="button" class="btn discret danger" aria-label="Retirer" @click="f.calendriersExternes.splice(i, 1)">✕</button></td>
        </tr>
      </tbody>
    </table>
  </section>

  <section class="panneau">
    <div class="titre-bloc">
      <h2>Sauvegardes</h2>
      <button class="btn" @click="sauvegarder">Sauvegarder maintenant</button>
    </div>
    <p class="muted small">
      Copie automatique au lancement, toutes les {{ f.sauvegardes.intervalleMinutes }} min en cas de modification, et à la fermeture.
      Les {{ f.sauvegardes.nombreConserve }} plus récentes sont conservées dans <code>data/_backups/</code>. Pour restaurer, télécharger ou ouvrir le dossier : icône Sauvegardes en bas du menu. Les pièces jointes (dossiers <code>documents/</code>) ne sont pas incluses : copiez régulièrement le dossier <code>data/</code> entier sur un autre support.
    </p>
    <div class="grille">
      <label class="champ"><span>Intervalle (minutes)</span><input type="number" min="1" v-model.number="f.sauvegardes.intervalleMinutes" /></label>
      <label class="champ"><span>Nombre conservé</span><input type="number" min="1" v-model.number="f.sauvegardes.nombreConserve" /></label>
    </div>
    <table v-if="sauvegardes.length" class="liste">
      <thead><tr><th>Archive</th><th>Date</th><th>Taille</th></tr></thead>
      <tbody>
        <tr v-for="s in sauvegardes" :key="s.nom"><td><code>{{ s.nom }}</code></td><td>{{ date(s.date) }}</td><td>{{ taille(s.taille) }}</td></tr>
      </tbody>
    </table>
    <p class="muted small">L'intervalle et le nombre conservé s'appliquent au prochain lancement.</p>
  </section>

  <SoutienParametres />
</template>

<style scoped>
.mode-emploi { margin: 8px 0 12px; }
.mode-emploi summary { cursor: pointer; font-weight: 600; }
.mode-emploi ol { padding-left: 20px; }
.calendriers td { vertical-align: top; }
.calendriers td:nth-child(2) { width: 60%; }
.couleur { width: 48px; padding: 2px; height: 34px; }
.erreur-cal { color: var(--err); margin-top: 3px; }
.entete { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; position: sticky; top: -28px; background: var(--bg); padding: 8px 0; z-index: 2; }
.identite { display: grid; grid-template-columns: 160px 1fr; gap: 24px; align-items: start; }
.apercu { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.apercu img { max-width: 140px; max-height: 90px; object-fit: contain; }
.initiales { width: 64px; height: 64px; border-radius: 10px; background: var(--ink); color: var(--bg); display: grid; place-items: center; font-weight: 700; font-size: 20px; }
.btn.small { font-size: 12.5px; padding: 5px 10px; }
.titre-bloc { display: flex; justify-content: space-between; align-items: center; }
.titre-bloc h2 { margin: 0; }
table.liste { margin-top: 14px; }
code { font-size: 12.5px; }
.service { border-top: 1px solid var(--line); padding: 10px 0; }
.service-haut { display: flex; gap: 6px; align-items: center; margin-bottom: 6px; }
.nom-service { width: 240px; font-weight: 600; }
.mini { font-size: 12px; padding: 3px 8px; }
.puces { display: flex; flex-wrap: wrap; gap: 5px; }
.puce { border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 99px; padding: 3px 10px; font: inherit; font-size: 12.5px; cursor: pointer; }
.repos-reduit { margin-top: 10px; }
.puce.choisie { background: var(--accent); border-color: var(--accent); color: #fff; }
.puce.libre { color: var(--muted); border-style: dashed; }
.exports { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.heures { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: 13px; }
.heures input { width: 150px; }
.actions.gauche { justify-content: flex-start; margin-top: 12px; }
.erreur { color: var(--err); }
.ok { color: var(--ok); }
@media (max-width: 700px) { .identite { grid-template-columns: 1fr; } }
.modeles input { padding: 5px 8px; }
.modeles td { vertical-align: middle; }
.nowrap { white-space: nowrap; }
.ligne-nc { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; }
.ligne-nc .champ { flex: 1; min-width: 280px; }
.case-nc { display: flex; gap: 8px; align-items: center; font-size: 13.5px; }
.case-nc input { width: auto; }
.modes-partage { display: flex; flex-direction: column; gap: 8px; margin: 8px 0 12px; }
.modes-partage .case-nc { align-items: flex-start; }
.modes-partage .case-nc input { margin-top: 3px; }
.candidats { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.erreur-ds { color: var(--err); font-weight: 600; }
.champ.court { max-width: 260px; margin-top: 8px; }
</style>
