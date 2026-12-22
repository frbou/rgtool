<script setup>
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import { api } from '../api.js'
import { state, chargerProjets, toast, marquerEcriture, STATUT_CLASSES, formatPeriode } from '../state.js'
import { taches, toutes, chargerTaches, ajouterTache } from '../taches.js'
import { phasesDe, phaseDe } from '../phases.js'
import BilanProjet from '../components/BilanProjet.vue'
import { profilsDe, trouverProfil, tachesAAjouter, lieuConvient, pasUnErp } from '../profils.js'
import ListeTaches from '../components/ListeTaches.vue'
import EquipeProjet from '../components/EquipeProjet.vue'
import PlanningProjet from '../components/PlanningProjet.vue'
import LogistiqueProjet from '../components/LogistiqueProjet.vue'
import FeuillesDeRoute from '../components/FeuillesDeRoute.vue'
import ProgrammationProjet from '../components/ProgrammationProjet.vue'
import PointageProjet from '../components/PointageProjet.vue'
import Documents from '../components/Documents.vue'
import NotesListe from '../components/NotesListe.vue'
import JournalProjet from '../components/JournalProjet.vue'
import VhssProjet from '../components/VhssProjet.vue'
import PshProjet from '../components/PshProjet.vue'
import AffectationsProjet from '../components/AffectationsProjet.vue'
import EnregistrerModeleProjet from '../components/EnregistrerModeleProjet.vue'
import PartageProjet from '../components/PartageProjet.vue'
import AvancementProjet from '../components/AvancementProjet.vue'
import MaterielProjet from '../components/MaterielProjet.vue'
import PrestationsProjet from '../components/PrestationsProjet.vue'
import { planningDe } from '../planning.js'
import { listeConventions, conventionDuProjet } from '../conventions.js'
import { lieux, structures, nomStructure, tousSpectacles, trouverSpectacle, fmtDuree } from '../annuaire.js'

const props = defineProps({ id: String, onglet: String })
const router = useRouter()
const route = useRoute()

// Onglets rangés dans l'ordre du travail : préparer, diffuser, exploiter, suivre
// Onglets regroupés selon les 4 phases du projet (noms réglables : Paramètres → Phases des projets).
// « To-do » de chaque phase = les tâches de cette phase ; Planification = toutes, en liste ou en Gantt.
const ONGLETS = [
  { id: 'infos', label: 'Infos', groupe: 'etude' },
  { id: 'programmation', label: 'Programmation', groupe: 'etude' },
  { id: 'notes', label: 'Notes', groupe: 'etude' },
  { id: 'todo-etude', label: 'To-do', groupe: 'etude', phaseTaches: 'etude' },
  { id: 'equipe', label: 'Équipe', groupe: 'preparation' },
  { id: 'planning', label: 'Planning', titre: 'Planning détaillé des journées', groupe: 'preparation' },
  { id: 'affectations', label: 'Affectations', groupe: 'preparation' },
  { id: 'materiel', label: 'Matériel', titre: 'Matériel : besoins, ce qui est sur place, locations', groupe: 'preparation' },
  { id: 'logistique', label: 'VHR', titre: 'Voyages, hébergement, restauration', groupe: 'preparation' },
  { id: 'prestations', label: 'Prestations', titre: 'Prestataires : devis, commandes, exécution, factures, budget', groupe: 'preparation' },
  { id: 'feuilles', label: 'Feuilles de route', groupe: 'preparation' },
  { id: 'partage', label: 'Partage', titre: 'Documents partagés avec les régisseurs (Nextcloud, Google Drive, OneDrive…)', groupe: 'preparation' },
  { id: 'todo-preparation', label: 'To-do', groupe: 'preparation', phaseTaches: 'preparation' },
  { id: 'journal', label: 'Main courante', groupe: 'exploitation' },
  { id: 'psh', label: 'PSH', titre: 'Accueil des personnes en situation de handicap : besoins, consignes, évacuation', groupe: 'exploitation' },
  { id: 'vhss', label: 'VHSS', titre: 'Violences et harcèlement sexistes et sexuels : procédure et signalements confidentiels', groupe: 'exploitation' },
  { id: 'pointage', label: 'Pointage', groupe: 'exploitation' },
  { id: 'todo-exploitation', label: 'To-do', groupe: 'exploitation', phaseTaches: 'exploitation' },
  { id: 'bilan', label: 'Bilan', groupe: 'bilan' },
  { id: 'todo-bilan', label: 'To-do', groupe: 'bilan', phaseTaches: 'bilan' },
  // Gantt : toutes les tâches du projet, au même niveau que les phases (URL /taches gardée)
  { id: 'taches', label: 'Gantt', titre: 'Toutes les tâches du projet sur une frise', groupe: 'gantt' },
]
const GROUPES = computed(() =>
  phasesDe(state.config)
    .filter((p) => ONGLETS.some((o) => o.groupe === p.id))
    .map((p) => ({ id: p.id, nom: p.nom, onglets: ONGLETS.filter((o) => o.groupe === p.id) })),
)
// Menu « ⋯ » des actions rares (dupliquer, modèle, archiver)
const menuPlus = ref(null)
const fermerMenu = () => menuPlus.value?.removeAttribute('open')
const clicAilleurs = (e) => { if (menuPlus.value && !menuPlus.value.contains(e.target)) fermerMenu() }
onMounted(() => document.addEventListener('click', clicAilleurs))
onUnmounted(() => document.removeEventListener('click', clicAilleurs))
const ongletActif = computed(() => ONGLETS.find((o) => o.id === props.onglet) || ONGLETS[0])
// Une seule ligne : le groupe de l'onglet actif est déplié, les autres sont repliés sur leur nom
// (clic → dernier onglet ouvert de ce groupe, localStorage rg-onglets-groupes)
const derniers = ref({})
try { derniers.value = JSON.parse(localStorage.getItem('rg-onglets-groupes') || '{}') } catch {}
watch(ongletActif, (o) => {
  derniers.value = { ...derniers.value, [o.groupe]: o.id }
  try { localStorage.setItem('rg-onglets-groupes', JSON.stringify(derniers.value)) } catch {}
}, { immediate: true })
const lienOnglet = (oid) => `/projets/${props.id}/${oid === 'infos' ? '' : oid}`
const lienGroupe = (g) => lienOnglet(g.onglets.some((o) => o.id === derniers.value[g.id]) ? derniers.value[g.id] : g.onglets[0].id)

const projet = ref(null) // version enregistrée
const f = ref(null) // version en cours d'édition
const erreur = ref('')
const enregistrement = ref(false)

const modifie = computed(() => f.value && projet.value && JSON.stringify(f.value) !== JSON.stringify(projet.value))

async function charger() {
  erreur.value = ''
  try {
    const p = await api.projet(props.id)
    p.contacts ||= []
    projet.value = p
    f.value = JSON.parse(JSON.stringify(p))
    await ajouterDepuisFiche()
  } catch (e) {
    erreur.value = e.status === 404 ? "Ce projet n'existe pas (ou plus)." : e.message
  }
}
watch(() => props.id, charger)
onMounted(charger)

// Retour d'une fiche lieu / compagnie créée depuis l'onglet Infos (?ajouterLieu= / ?ajouterStructure=) : ajoutée et enregistrée
async function ajouterDepuisFiche() {
  const { ajouterLieu: lid, ajouterStructure: sid } = route.query
  if (!lid && !sid) return
  router.replace({ path: route.path, query: {} })
  let ajout = ''
  if (typeof lid === 'string' && !(f.value.lieux || []).includes(lid)) {
    if (!lieux.etat.charge) await lieux.charger()
    if (lieux.trouver(lid)) {
      f.value.lieux = [...(f.value.lieux || []), lid]
      ajout = lieux.trouver(lid).nom
    }
  }
  if (typeof sid === 'string' && !(f.value.structures || []).includes(sid)) {
    if (!structures.etat.charge) await structures.charger()
    if (structures.trouver(sid)) {
      f.value.structures = [...(f.value.structures || []), sid]
      ajout = structures.trouver(sid).nom
    }
  }
  if (ajout) {
    await enregistrer()
    toast(`« ${ajout} » ajouté au projet`)
  }
}
// Créer une fiche depuis l'onglet Infos : le projet est enregistré d'abord s'il a des modifications
async function creerFiche(chemin) {
  if (modifie.value) await enregistrer()
  if (modifie.value) return // enregistrement refusé : on reste
  router.push({ path: chemin, query: { projet: props.id } })
}

// To-do du projet : chargée à l'ouverture de l'onglet (ou si le projet vient d'être créé)
const tachesProjet = computed(() => toutes.value.filter((x) => x.s.cle === props.id))
// Postes à pourvoir (compteur de l'onglet Affectations)
const planningProjet = computed(() => planningDe(props.id))
watch(() => props.id, () => planningProjet.value.etat.charge || planningProjet.value.charger(), { immediate: true })
const nbPostesLibres = computed(() => planningProjet.value.etat.doc.items.reduce((n, e) => n + (e.postes || []).filter((p) => !p.personneId).length, 0))
const nbTachesOuvertes = computed(() => tachesProjet.value.filter((x) => x.t.statut !== 'fait').length)
const nbOuvertesPhase = (ph) => tachesProjet.value.filter((x) => x.t.statut !== 'fait' && phaseDe(x.t, state.config) === ph).length
watch(
  () => [props.id, props.onglet],
  () => {
    if (!taches.charge || !taches.sources[props.id]) chargerTaches()
  },
  { immediate: true },
)

async function enregistrer() {
  if (f.value.debut && f.value.fin && f.value.fin < f.value.debut) {
    toast('La date de fin est avant la date de début.', 'erreur')
    return
  }
  enregistrement.value = true
  try {
    // Type de manifestation : tâches à prévoir et demandes GN 6, une seule fois par projet
    const nouvelles = tachesAAjouter(f.value, trouverProfil(state.config, f.value.profil), (f.value.lieux || []).map((id) => lieux.trouver(id)).filter(Boolean))
    if (nouvelles.length) f.value.tachesAuto = [...(f.value.tachesAuto || []), ...nouvelles.map((x) => x.cle)]
    const p = await api.saveProjet(f.value)
    if (nouvelles.length) {
      if (!taches.sources[p.id]) await chargerTaches()
      for (const x of nouvelles) await ajouterTache(p.id, { titre: x.titre, notes: x.notes, echeance: x.echeance, priorite: x.priorite })
    }
    p.contacts ||= []
    projet.value = p
    f.value = JSON.parse(JSON.stringify(p))
    marquerEcriture()
    await chargerProjets()
    toast(nouvelles.length ? `Projet enregistré · ${nouvelles.length} tâche(s) ajoutée(s) à la to-do : ${nouvelles.map((x) => x.titre).join(' ; ')}` : 'Projet enregistré')
  } catch (e) {
    if (e.status === 409) {
      toast('Le projet a été modifié ailleurs (autre onglet ?). Rechargez avant de réenregistrer.', 'erreur')
    } else toast(e.message, 'erreur')
  } finally {
    enregistrement.value = false
  }
}

// Projet enregistré par un onglet (ex. textes des feuilles de route)
function majProjet(p) {
  const avaitModifs = modifie.value
  p.contacts ||= []
  projet.value = p
  if (!avaitModifs) f.value = JSON.parse(JSON.stringify(p))
  else f.value.rev = p.rev
  chargerProjets()
}

function annuler() {
  f.value = JSON.parse(JSON.stringify(projet.value))
}

const enregistrerModele = ref(false)

async function dupliquer() {
  const nom = prompt('Nom du nouveau projet :', `${projet.value.nom} (copie)`)
  if (!nom) return
  try {
    const p = await api.dupliquerProjet(props.id, nom)
    marquerEcriture()
    await chargerProjets()
    await chargerTaches()
    toast('Projet dupliqué')
    router.push(`/projets/${p.id}`)
  } catch (e) {
    toast(e.message, 'erreur')
  }
}

// Suppression définitive (sauvegarde automatique faite par le serveur juste avant, sans les documents joints)
const suppression = ref(null) // { saisie, envoi }
const nomConfirme = computed(() => suppression.value && suppression.value.saisie.trim() === projet.value.nom.trim())
async function supprimerDefinitivement() {
  if (!nomConfirme.value) return
  suppression.value.envoi = true
  try {
    const r = await api.supprimerProjet(props.id)
    f.value = JSON.parse(JSON.stringify(projet.value)) // plus de modification en attente : quitter sans question
    const nom = projet.value.nom
    suppression.value = null
    marquerEcriture()
    await chargerProjets()
    await chargerTaches()
    toast(`« ${nom} » supprimé définitivement${r.sauvegarde ? ` (sauvegarde ${r.sauvegarde} faite juste avant)` : ''}`)
    router.push('/')
  } catch (e) {
    suppression.value.envoi = false
    toast(e.message, 'erreur')
  }
}

async function archiver(val) {
  f.value.statut = val ? 'Archivé' : 'Terminé'
  await enregistrer()
}

// Lieux du projet (références vers le répertoire)
if (!lieux.etat.charge) lieux.charger()
const lieuAAjouter = ref('')
// Convention reprise du lieu quand le projet n'en indique pas
const conventionLieu = computed(() => {
  const r = f.value && conventionDuProjet({ lieux: f.value.lieux })
  return r?.convention ? r : null
})

// Lieux sans jauge (ni jauge, ni effectif ERP dans leur fiche) : jauge attendue demandée dans le projet (`projet.jauges` {lieuId: n})
const lieuxSansJauge = computed(() => (f.value?.lieux || []).map((id) => lieux.trouver(id)).filter((l) => l && !(Number(l.jauge) > 0) && !(Number(l.erp?.effectif) > 0)))
function poserJauge(id, v) {
  f.value.jauges ||= {}
  const n = Number(v)
  if (v === '' || !(n >= 0)) delete f.value.jauges[id]
  else f.value.jauges[id] = n
}
// Démarches pas encore dans la to-do (ajoutées à l'enregistrement, ou tout de suite par le bouton)
const demarchesAAjouter = computed(() => (f.value ? tachesAAjouter(f.value, profilChoisi.value, (f.value.lieux || []).map((id) => lieux.trouver(id)).filter(Boolean)) : []))
const jaugeTotale = computed(() => lieuxSansJauge.value.reduce((s, l) => s + (Number(f.value.jauges?.[l.id]) || 0), 0))

// Type de manifestation : lieux dont le type d'ERP ne convient pas (→ GN 6)
const profilChoisi = computed(() => trouverProfil(state.config, f.value?.profil))
const lieuxGN6 = computed(() => (f.value?.lieux || []).map((id) => lieux.trouver(id)).filter((l) => l && lieuConvient(profilChoisi.value, l) === false))
const lieuxPublics = computed(() => (f.value?.lieux || []).map((id) => lieux.trouver(id)).filter((l) => l?.pleinAir && l.domainePublic))

// Compagnies / groupes du projet (références vers le répertoire)
if (!structures.etat.charge) structures.charger()
const structureAAjouter = ref('')
const structuresDispo = computed(() =>
  structures.etat.doc.items.filter((x) => !(f.value?.structures || []).includes(x.id)).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
)
function ajouterStructure() {
  if (!structureAAjouter.value) return
  f.value.structures ||= []
  f.value.structures.push(structureAAjouter.value)
  structureAAjouter.value = ''
}
// Spectacles programmés : ajouter un spectacle ajoute aussi sa compagnie
const spectacleAAjouter = ref('')
const spectaclesDispo = computed(() => {
  const deja = new Set(f.value?.spectacles || [])
  return tousSpectacles.value.filter((x) => !deja.has(x.sp.id) && x.sp.statut !== 'Archivé')
})
const compagniesAvecSpectacles = computed(() => {
  const m = new Map()
  for (const x of spectaclesDispo.value) {
    if (!m.has(x.st.id)) m.set(x.st.id, { st: x.st, sps: [] })
    m.get(x.st.id).sps.push(x.sp)
  }
  return [...m.values()].sort((a, b) => a.st.nom.localeCompare(b.st.nom, 'fr'))
})
function ajouterSpectacle() {
  const x = trouverSpectacle(spectacleAAjouter.value)
  spectacleAAjouter.value = ''
  if (!x) return
  f.value.spectacles ||= []
  f.value.spectacles.push(x.sp.id)
  f.value.structures ||= []
  if (!f.value.structures.includes(x.st.id)) f.value.structures.push(x.st.id)
}

const nomsCompagnies = computed(() => (projet.value?.structures || []).map(nomStructure).join(', '))
const nomLieu = (id) => lieux.trouver(id)?.nom || 'Lieu supprimé'
const lieuxDispo = computed(() =>
  lieux.etat.doc.items.filter((l) => !(f.value?.lieux || []).includes(l.id)).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
)
function ajouterLieu() {
  if (!lieuAAjouter.value) return
  f.value.lieux ||= []
  f.value.lieux.push(lieuAAjouter.value)
  lieuAAjouter.value = ''
}

function ajouterContact() {
  f.value.contacts.push({ nom: '', fonction: '', telephone: '', email: '' })
}

// Protection contre la perte de modifications non enregistrées
onBeforeRouteLeave(() => !modifie.value || confirm('Des modifications ne sont pas enregistrées. Quitter quand même ?'))
function avantFermeture(e) {
  if (modifie.value) {
    e.preventDefault()
    e.returnValue = ''
  }
}
function raccourci(e) {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault()
    if (modifie.value) enregistrer()
  }
}
onMounted(() => {
  window.addEventListener('beforeunload', avantFermeture)
  window.addEventListener('keydown', raccourci)
})
onUnmounted(() => {
  window.removeEventListener('beforeunload', avantFermeture)
  window.removeEventListener('keydown', raccourci)
})
</script>

<template>
  <div v-if="erreur" class="panneau vide">
    <p>{{ erreur }}</p>
    <router-link to="/" class="btn">Retour au tableau de bord</router-link>
  </div>

  <template v-else-if="f">
    <div class="entete no-print">
      <div class="titre">
        <span class="pastille" :style="{ background: projet.couleur }"></span>
        <div>
          <h1>{{ projet.nom }}</h1>
          <div class="muted">
            {{ nomsCompagnies || projet.structure || 'Structure non renseignée' }} · {{ formatPeriode(projet.debut, projet.fin) }}
            <span class="statut" :class="STATUT_CLASSES[projet.statut]">{{ projet.statut }}</span>
          </div>
        </div>
      </div>
      <details ref="menuPlus" class="menu-plus">
        <summary class="btn" title="Autres actions" aria-label="Autres actions">⋯</summary>
        <div class="menu panneau" @click="fermerMenu">
          <button class="item" @click="dupliquer">Dupliquer le projet…</button>
          <button class="item" title="Réutiliser ce projet comme modèle pour de futurs projets" @click="enregistrerModele = true">Enregistrer comme modèle…</button>
          <button v-if="projet.statut !== 'Archivé'" class="item" @click="archiver(true)">Archiver</button>
          <button v-else class="item" @click="archiver(false)">Désarchiver</button>
          <button class="item danger" @click="suppression = { saisie: '', envoi: false }">Supprimer définitivement…</button>
        </div>
      </details>
    </div>

    <AvancementProjet v-if="projet.statut !== 'Archivé' && projet.statut !== 'Terminé'" :projet="projet" />

    <nav class="phases-projet no-print" aria-label="Phases du projet">
      <router-link
        v-for="(g, i) in GROUPES"
        :key="g.id"
        :to="lienGroupe(g)"
        class="phase-projet"
        :class="{ actif: g.id === ongletActif.groupe }"
        :title="g.onglets.map((o) => o.label).join(', ')"
      >
        <span class="num">{{ i + 1 }}</span>
        <span class="nom">{{ g.nom }}</span>
        <span v-if="nbOuvertesPhase(g.id)" class="compte" title="Tâches à faire dans cette phase">{{ nbOuvertesPhase(g.id) }}</span>
        <span v-if="g.onglets.some((o) => o.id === 'affectations') && nbPostesLibres" class="compte attention" title="Postes à pourvoir">{{ nbPostesLibres }}</span>
      </router-link>
      <router-link :to="lienOnglet('taches')" class="gantt-lien" :class="{ actif: ongletActif.id === 'taches' }" title="Toutes les tâches du projet sur une frise">
        <span class="ico">▤</span> Gantt<span v-if="nbTachesOuvertes" class="compte">{{ nbTachesOuvertes }}</span>
      </router-link>
    </nav>
    <nav v-if="ongletActif.groupe !== 'gantt'" class="onglets no-print" aria-label="Onglets de la phase">
      <router-link
        v-for="o in GROUPES.find((g) => g.id === ongletActif.groupe)?.onglets || []"
        :key="o.id"
        :to="lienOnglet(o.id)"
        class="onglet"
        :title="o.titre"
        :class="{ actif: ongletActif.id === o.id, todo: o.phaseTaches }"
      >{{ o.label }}<span v-if="o.phaseTaches && nbOuvertesPhase(o.phaseTaches)" class="compte">{{ nbOuvertesPhase(o.phaseTaches) }}</span><span v-if="o.id === 'affectations' && nbPostesLibres" class="compte attention" title="Postes à pourvoir">{{ nbPostesLibres }}</span></router-link>
    </nav>

    <form v-if="ongletActif.id === 'infos'" @submit.prevent="enregistrer">
      <section class="panneau">
        <h2>Informations générales</h2>
        <div class="grille">
          <label class="champ large"><span>Nom du projet</span><input v-model="f.nom" required /></label>
          <label class="champ large"><span>Structure porteuse / producteur</span><input v-model="f.structure" placeholder="Qui vous emploie sur ce projet" /></label>
          <label class="champ"><span>Début</span><input type="date" v-model="f.debut" /></label>
          <label class="champ"><span>Fin</span><input type="date" v-model="f.fin" :min="f.debut || undefined" /></label>
          <label class="champ">
            <span>Statut</span>
            <select v-model="f.statut">
              <option v-for="s in state.config.listes.statutsProjet" :key="s">{{ s }}</option>
            </select>
          </label>
          <label class="champ"><span>Couleur</span><input type="color" v-model="f.couleur" /></label>
          <label class="champ large" title="Ajoute à la to-do les démarches propres à ce type de manifestation, et une demande GN 6 si le type d'ERP d'un lieu ne convient pas (Paramètres → Types de manifestation)">
            <span>Type de manifestation</span>
            <select :value="f.profil || ''" @change="f.profil = $event.target.value">
              <option value="">— Non précisé —</option>
              <option v-for="pr in profilsDe(state.config)" :key="pr.id" :value="pr.id">{{ pr.nom }}</option>
            </select>
          </label>
          <div v-if="demarchesAAjouter.length" class="large demarches">
            <b>{{ demarchesAAjouter.length }} démarche(s) à ajouter à la to-do :</b>
            <ul><li v-for="d in demarchesAAjouter" :key="d.cle">{{ d.titre }}<span v-if="d.echeance" class="muted"> · avant le {{ new Date(d.echeance + 'T12:00').toLocaleDateString('fr-FR') }}</span></li></ul>
            <button type="button" class="btn primaire" :disabled="enregistrement" @click="enregistrer">Ajouter à la to-do</button>
            <span v-if="!f.debut" class="small muted"> Sans date de début, les tâches n'ont pas d'échéance.</span>
          </div>
          <p v-for="l in lieuxGN6" :key="l.id" class="large alerte small">⚠ {{ l.nom }} : {{ pasUnErp(l) ? 'pas un ERP' : `type d'ERP ${l.erp.type} différent de « ${profilChoisi.nom} »` }} → demande d'utilisation exceptionnelle des locaux (GN 6) au maire, au moins 2 mois avant. {{ (f.tachesAuto || []).some((c) => c === `gn6:${l.id}` || c === `gn6:${profilChoisi?.id}:${l.id}`) ? 'Déjà dans la to-do.' : 'Ajoutée à la to-do à l\'enregistrement.' }}</p>
          <p v-if="lieuxPublics.length" class="large muted small">{{ lieuxPublics.map((l) => l.nom).join(', ') }} : plein air sur le domaine public → demande d'occupation de l'espace public dans la to-do.</p>
          <label class="champ large" title="Seuils de durée, repos, amplitude et pauses pour les contrôles de ce projet. Juridiquement : la convention de l'employeur.">
            <span>Convention collective</span>
            <select :value="f.convention || ''" @change="f.convention = $event.target.value">
              <option value="">{{ conventionLieu ? `D'après le lieu : ${conventionLieu.convention.nom}` : '— Règles générales (Paramètres) —' }}</option>
              <option v-for="c in listeConventions()" :key="c.id" :value="c.id">{{ c.nom }}</option>
            </select>
          </label>
          <label class="champ large"><span>Notes</span><textarea v-model="f.notes" rows="4" placeholder="Contexte, spécificités, historique…"></textarea></label>
        </div>
      </section>

      <section class="panneau">
        <div class="titre-bloc">
          <h2>Compagnies et groupes</h2>
          <button type="button" class="btn" @click="creerFiche('/compagnies/nouveau')">Nouvelle compagnie / groupe</button>
        </div>
        <div class="lieux">
          <span v-for="(sid, i) in f.structures || []" :key="sid" class="lieu">
            <router-link :to="`/compagnies/${sid}`">{{ nomStructure(sid) }}</router-link>
            <button type="button" class="x" aria-label="Retirer" @click="f.structures.splice(i, 1)">✕</button>
          </span>
          <select v-model="structureAAjouter" aria-label="Ajouter une compagnie" class="choix-lieu" @change="ajouterStructure">
            <option value="">{{ structures.etat.doc.items.length ? '+ Ajouter une compagnie ou un groupe…' : 'Aucune compagnie : créez-en une' }}</option>
            <option v-for="x in structuresDispo" :key="x.id" :value="x.id">{{ x.nom }} — {{ x.type }}</option>
          </select>
        </div>
      </section>

      <p class="small muted rappel">Les spectacles achetés et leurs contrats (cession, coréalisation…) se gèrent dans l'onglet <router-link :to="`/projets/${id}/programmation`">Programmation</router-link>.</p>

      <section class="panneau">
        <div class="titre-bloc">
          <h2>Lieux</h2>
          <button type="button" class="btn" @click="creerFiche('/lieux/nouveau')">Nouveau lieu</button>
        </div>
        <div class="lieux">
          <span v-for="(id, i) in f.lieux || []" :key="id" class="lieu">
            <router-link :to="`/lieux/${id}`">{{ nomLieu(id) }}</router-link>
            <button type="button" class="x" aria-label="Retirer ce lieu" @click="f.lieux.splice(i, 1)">✕</button>
          </span>
          <select v-model="lieuAAjouter" aria-label="Ajouter un lieu" class="choix-lieu" @change="ajouterLieu">
            <option value="">{{ lieux.etat.doc.items.length ? '+ Ajouter un lieu du répertoire…' : 'Répertoire vide : créez un lieu' }}</option>
            <option v-for="l in lieuxDispo" :key="l.id" :value="l.id">{{ l.nom }}{{ l.ville ? ' — ' + l.ville : '' }}</option>
          </select>
        </div>
        <div v-if="lieuxSansJauge.length" class="jauges">
          <label v-for="l in lieuxSansJauge" :key="l.id" class="champ">
            <span>Jauge attendue — {{ l.nom }}</span>
            <input type="number" min="0" :value="f.jauges?.[l.id] ?? ''" placeholder="Nombre de personnes" @input="poserJauge(l.id, $event.target.value)" />
          </label>
          <p class="small muted">Ces lieux n'ont pas de jauge dans leur fiche : indiquez le public attendu pour ce projet.<template v-if="jaugeTotale > 1500"> Plus de 1 500 personnes : la déclaration de la manifestation (au maire au moins 1 mois avant, ou en préfecture pour un rassemblement festif) est ajoutée à la to-do à l'enregistrement.</template></p>
        </div>
      </section>

      <section class="panneau">
        <div class="titre-bloc">
          <h2>Contacts production</h2>
          <button type="button" class="btn" @click="ajouterContact">+ Ajouter</button>
        </div>
        <p v-if="!f.contacts.length" class="muted small">Chargé(e) de production, administration, direction… Les membres de l'équipe seront gérés dans l'onglet Équipe.</p>
        <table v-else class="liste">
          <thead><tr><th>Nom</th><th>Fonction</th><th>Téléphone</th><th>E-mail</th><th></th></tr></thead>
          <tbody>
            <tr v-for="(c, i) in f.contacts" :key="i">
              <td><input v-model="c.nom" aria-label="Nom" /></td>
              <td><input v-model="c.fonction" aria-label="Fonction" /></td>
              <td><input v-model="c.telephone" type="tel" aria-label="Téléphone" /></td>
              <td><input v-model="c.email" type="email" aria-label="E-mail" /></td>
              <td><button type="button" class="btn discret danger" @click="f.contacts.splice(i, 1)" aria-label="Supprimer">✕</button></td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="panneau">
        <h2>Documents</h2>
        <Documents portee="projets" :id="id" />
      </section>

      <div class="barre" :class="{ visible: modifie }">
        <span>Modifications non enregistrées</span>
        <button type="button" class="btn" @click="annuler">Annuler</button>
        <button class="btn primaire" :disabled="enregistrement">Enregistrer <span class="touche">⌘S</span></button>
      </div>
    </form>

    <EquipeProjet v-else-if="ongletActif.id === 'equipe'" :projet="projet" />

    <ProgrammationProjet v-else-if="ongletActif.id === 'programmation'" :projet="projet" @maj="majProjet" />

    <PlanningProjet v-else-if="ongletActif.id === 'planning'" :projet="projet" />

    <PointageProjet v-else-if="ongletActif.id === 'pointage'" :projet="projet" />

    <MaterielProjet v-else-if="ongletActif.id === 'materiel'" :key="'mat-' + id" :projet="projet" />
    <PrestationsProjet v-else-if="ongletActif.id === 'prestations'" :key="'pre-' + id" :projet="projet" />

    <LogistiqueProjet v-else-if="ongletActif.id === 'logistique'" :projet="projet" />

    <FeuillesDeRoute v-else-if="ongletActif.id === 'feuilles'" :projet="projet" @maj="majProjet" />

    <AffectationsProjet v-else-if="ongletActif.id === 'affectations'" :key="'aff-' + id" :projet="projet" />

    <JournalProjet v-else-if="ongletActif.id === 'journal'" :key="'journal-' + id" :projet="projet" />

    <PshProjet v-else-if="ongletActif.id === 'psh'" :key="'psh-' + id" :projet="projet" />

    <VhssProjet v-else-if="ongletActif.id === 'vhss'" :key="'vhss-' + id" :projet="projet" />

    <PartageProjet v-else-if="ongletActif.id === 'partage'" :key="'partage-' + id" :projet="projet" />

    <NotesListe
      v-else-if="ongletActif.id === 'notes'"
      :key="'notes-' + id"
      :sources="[{ cle: id, nom: projet.nom, couleur: projet.couleur }]"
      :cle-par-defaut="id"
      :ouvrir="route.query.note"
    />

    <template v-else-if="ongletActif.id === 'taches'">
      <ListeTaches v-if="taches.sources[id]" :key="'gantt-' + id" :liste="tachesProjet" :cle-saisie="id" :gantt="{ id, nom: projet.nom, debut: projet.debut, fin: projet.fin, reunions: planningProjet.etat.doc.items }" choix-phase />
    </template>
    <template v-else-if="ongletActif.phaseTaches">
      <ListeTaches v-if="taches.sources[id]" :key="ongletActif.id + id" :liste="tachesProjet" :cle-saisie="id" :phase="ongletActif.phaseTaches" />
    </template>
    <BilanProjet v-else-if="ongletActif.id === 'bilan'" :key="'bilan-' + id" :projet="projet" :taches="tachesProjet" />

    <div v-else class="panneau vide">
      <h2>{{ ongletActif.label }}</h2>
      <p>Ce module arrive en phase {{ ongletActif.phase }}.</p>
    </div>

    <div v-if="suppression" class="voile" @mousedown.self="suppression = null" @keydown.esc="suppression = null">
      <form class="modale" @submit.prevent="supprimerDefinitivement">
        <h2>Supprimer définitivement « {{ projet.nom }} » ?</h2>
        <p>Tout le projet est effacé : planning, équipe, to-do, notes, main courante, pointage, VHR, matériel, feuilles de route <b>et les documents joints</b> (son dossier Projets/… sur la clé ; une copie dans Google Drive ou un autre dossier synchronisé est gardée). Cela ne s'annule pas.</p>
        <p class="small muted">Une sauvegarde automatique est faite juste avant (Paramètres → Sauvegardes) ; elle ne contient pas les documents joints. Pour seulement retirer le projet des listes, utilisez plutôt <b>Archiver</b>.</p>
        <label class="champ"><span>Pour confirmer, tapez le nom du projet</span><input v-model="suppression.saisie" :placeholder="projet.nom" autofocus /></label>
        <div class="actions-suppr">
          <button type="button" class="btn" @click="suppression = null">Annuler</button>
          <button class="btn primaire danger-plein" :disabled="!nomConfirme || suppression.envoi">Supprimer définitivement</button>
        </div>
      </form>
    </div>
    <EnregistrerModeleProjet v-if="enregistrerModele" :projet="projet" @fermer="enregistrerModele = false" />
  </template>
</template>

<style scoped>
.entete { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 18px; flex-wrap: wrap; }
.titre { display: flex; gap: 12px; align-items: flex-start; }
.titre .pastille { width: 14px; height: 14px; border-radius: 50%; margin-top: 7px; flex: none; }
.titre .muted { margin-top: 4px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.menu-plus { position: relative; }
.menu-plus summary { list-style: none; font-size: 18px; line-height: 1; padding: 6px 14px; }
.menu-plus summary::-webkit-details-marker { display: none; }
.menu-plus .menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; padding: 6px; min-width: 240px; display: flex; flex-direction: column; }
.menu-plus .item { background: none; border: 0; text-align: left; padding: 8px 10px; border-radius: 6px; font: inherit; color: var(--ink); cursor: pointer; }
.menu-plus .item:hover { background: var(--soft); }
.menu-plus .item.danger { color: var(--err); border-top: 1px solid var(--line); border-radius: 0; margin-top: 4px; }
.demarches { border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: 8px; padding: 10px 14px; }
.demarches ul { margin: 6px 0 10px 18px; padding: 0; }
.jauges { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 8px 16px; margin-top: 14px; }
.jauges p { grid-column: 1 / -1; margin: 0; }
.actions-suppr { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.danger-plein { background: var(--err); border-color: var(--err); }
.phases-projet { display: flex; gap: 0; margin-bottom: 8px; }
.phase-projet { flex: 1; display: flex; align-items: center; gap: 8px; padding: 9px 14px 9px 22px; text-decoration: none; color: var(--muted); background: var(--soft); font-weight: 600; font-size: 14px; white-space: nowrap; min-width: 0;
  clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%, 12px 50%); margin-right: -6px; }
.phase-projet:first-child { padding-left: 14px; border-radius: 8px 0 0 8px; clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%); }
.phase-projet:last-child { border-radius: 0 8px 8px 0; clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%, 12px 50%); margin-right: 0; }
.phase-projet .nom { overflow: hidden; text-overflow: ellipsis; }
.phase-projet .num { flex: none; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: 11.5px; background: var(--panel); color: var(--muted); }
.phase-projet:hover { color: var(--ink); background: color-mix(in srgb, var(--accent) 10%, var(--soft)); }
.phase-projet.actif { background: var(--accent); color: #fff; flex: 0 0 auto; }
.phase-projet.actif .num { background: #fff; color: var(--accent); }
.phase-projet.actif .compte { background: rgba(255, 255, 255, 0.25); color: #fff; }
.gantt-lien { flex: none; display: flex; align-items: center; gap: 6px; margin-left: 12px; padding: 9px 16px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel); color: var(--muted); font-weight: 600; font-size: 14px; text-decoration: none; white-space: nowrap; }
.gantt-lien:hover { color: var(--ink); border-color: var(--accent); }
.gantt-lien.actif { background: var(--ink); border-color: var(--ink); color: var(--panel); }
.gantt-lien.actif .compte { background: rgba(255, 255, 255, 0.2); color: inherit; }
.gantt-lien .ico { font-size: 15px; }
.onglets { display: flex; flex-wrap: wrap; align-items: stretch; gap: 0 2px; border-bottom: 1px solid var(--line); margin-bottom: 18px; }
.onglet { padding: 8px 9px; text-decoration: none; color: var(--muted); border-bottom: 2px solid transparent; margin-bottom: -1px; white-space: nowrap; }
.onglet:hover { color: var(--ink); }
.onglet.actif { color: var(--ink); border-bottom-color: var(--accent); font-weight: 600; }
.onglet.futur { opacity: 0.55; }
.lieux { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.lieu { display: inline-flex; align-items: center; gap: 6px; background: var(--soft); border-radius: 99px; padding: 4px 6px 4px 12px; }
.lieu a { text-decoration: none; font-weight: 500; }
.lieu .x { border: 0; background: none; color: var(--muted); cursor: pointer; font-size: 12px; }
.choix-lieu { width: auto; min-width: 240px; }
.rappel { margin: 12px 4px; }
.compte.attention { background: #fbf0dc; color: #7a5413; }
.compte { font-size: 11px; background: var(--soft); color: var(--muted); border-radius: 99px; padding: 0 7px; margin-left: 6px; font-weight: 600; }
.titre-bloc { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.titre-bloc h2 { margin: 0; }
table.liste td { padding: 4px 6px 4px 0; border: 0; }
table.liste th { padding: 4px 6px 4px 0; border: 0; }
form { padding-bottom: 8px; }
.barre { position: sticky; bottom: 0; margin-top: 16px; display: flex; gap: 8px; align-items: center; justify-content: flex-end; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 10px 14px; box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.06); opacity: 0; pointer-events: none; transform: translateY(8px); transition: 0.15s; }
.barre.visible { opacity: 1; pointer-events: auto; transform: none; }
.barre span:first-child { margin-right: auto; color: var(--muted); }
.touche { font-size: 11px; opacity: 0.75; margin-left: 4px; }
</style>
