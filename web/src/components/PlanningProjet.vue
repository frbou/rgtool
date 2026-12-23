<script setup>
import { soutien } from '../soutien.js'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FullCalendar from '@fullcalendar/vue3'
import timeGridPlugin from '@fullcalendar/timegrid'
import dayGridPlugin from '@fullcalendar/daygrid'
import listPlugin from '@fullcalendar/list'
import interactionPlugin from '@fullcalendar/interaction'
import frLocale from '@fullcalendar/core/locales/fr'
import { state, isoLocal, toast } from '../state.js'
import { personnes, equipeDe, nomComplet, lieux, CATEGORIES, structures, trouverSpectacle, agrege, chargerEquipesAgregees } from '../annuaire.js'
import { programmationDe, convocables, spectaclesProgrammes } from '../programmation.js'
import { nouvelId } from '../collection.js'
import {
  planningDe, agregePlanning, chargerPlanningsAgreges, synchroniserAgrege, calculerControles, deplacerEvenement, estCopie,
  couleurType, isoMinute, publicParDefaut, fmtH, niveauDuree, fmtHeureCourt, serviceDe, nomsServices, ensembleEmbauches, nomLieuEvenement,
} from '../planning.js'
import PlanningServices from './PlanningServices.vue'
import { notesDe } from '../notes.js'
import EvenementEditeur from './EvenementEditeur.vue'
import ModelesJournee from './ModelesJournee.vue'
import { fonctionsEquipe } from '../modeles.js'
import { ics, telecharger, nomFichier } from '../exports.js'
import { nouveauPoste } from '../postes.js'
import { lotLieu, lotAffecter, lotRemplacer, lotConvoquer } from '../lot.js'
import { imprimerCalendrier } from '../impression.js'

const props = defineProps({ projet: Object })
const route = useRoute()
const router = useRouter()
const planning = computed(() => planningDe(props.projet.id))
const equipe = computed(() => equipeDe(props.projet.id))
const prog = computed(() => programmationDe(props.projet.id))
const calendrier = ref(null)
const edition = ref(null) // événement en cours d'édition
const toutesAlertes = ref(false)
// Panneau des contrôles replié par défaut (le calendrier reste en haut) ; choix mémorisé
const controlesOuverts = ref(localStorage.getItem('rg-controles-ouverts') === '1')
function basculerControles() {
  controlesOuverts.value = !controlesOuverts.value
  localStorage.setItem('rg-controles-ouverts', controlesOuverts.value ? '1' : '0')
}

// Affichage : calendrier ou grille par service ; filtre sur un service
const affichage = computed({
  get: () => (route.query.vue === 'services' ? 'services' : 'calendrier'),
  set: (v) => router.replace({ query: { ...route.query, vue: v === 'services' ? 'services' : undefined } }),
})
const service = ref('')

watch(
  () => props.projet.id,
  async () => {
    await Promise.all([
      planning.value.charger(),
      equipe.value.charger(),
      prog.value.charger(),
      personnes.etat.charge ? null : personnes.charger(),
      lieux.etat.charge ? null : lieux.charger(),
      structures.etat.charge ? null : structures.charger(),
      chargerPlanningsAgreges(),
      chargerEquipesAgregees(),
      notesDe(props.projet.id).charger(),
    ])
    // Ouverture directe d'un événement (?evt=…) depuis le planning général
    const id = route.query.evt
    const e = id && planning.value.trouver(id)
    if (e) {
      calendrier.value?.getApi().gotoDate(e.debut.slice(0, 10))
      ouvrir(e)
    }
  },
  { immediate: true },
)

// Personnes convocables : équipe embauchée + personnes accueillies (spectacles programmés)
const lignesEquipe = computed(() => convocables(equipe.value.etat.doc.items, prog.value.etat.doc.items))
const spectaclesDuProjet = computed(() => spectaclesProgrammes(prog.value.etat.doc.items).filter((x) => x.sp))

// Contrôles sur tous les projets, avec la version locale de ce planning
const controles = computed(() => {
  const sources = agregePlanning.sources.map((s) =>
    s.cle === props.projet.id ? { ...s, statut: props.projet.statut, doc: planning.value.etat.doc } : s,
  )
  if (!sources.some((s) => s.cle === props.projet.id)) sources.push({ cle: props.projet.id, nom: props.projet.nom, statut: props.projet.statut, doc: planning.value.etat.doc })
  return calculerControles(sources, { embauches: ensembleEmbauches(agrege.equipes, equipe.value.etat.doc.items) })
})
const problemes = (e) => controles.value.parEvenement.get(props.projet.id + '/' + e.id) || []

// Alertes qui concernent ce projet
const alertesProjet = computed(() => {
  const c = controles.value
  const ici = (x) => x.s.cle === props.projet.id
  const nom = (pid) => nomComplet(personnes.trouver(pid))
  const jour = (d) => d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
  const out = []
  for (const k of c.conflits.filter((k) => ici(k.a) || ici(k.b))) {
    const autre = ici(k.a) ? k.b : k.a
    const moi = ici(k.a) ? k.a : k.b
    out.push({ niveau: 'rouge', texte: `${nom(k.pid)} : « ${moi.e.titre} » chevauche « ${autre.e.titre} »${autre.s.cle !== props.projet.id ? ' (' + autre.s.nom + ')' : ''}`, date: moi.e.debut, evt: moi.e })
  }
  for (const d of c.duree.filter((d) => d.items.some(ici))) {
    out.push({ niveau: niveauDuree(d.heures, d.seuil), texte: `${nom(d.pid)} : ${fmtH(d.heures)} de travail le ${jour(new Date(d.jour + 'T12:00'))} (max ${d.max} h)`, date: d.jour, evt: d.items.find(ici).e })
  }
  for (const r of c.repos.filter((r) => r.items.some(ici))) {
    out.push({ niveau: 'orange', texte: `${nom(r.pid)} : amplitude de ${fmtH(r.amplitude)} à partir du ${jour(r.deb)}, ${r.amplMax ? `amplitude maximale ${r.amplMax} h dépassée` : `repos de ${r.repos} h impossible`}`, date: isoMinute(r.deb), evt: r.items.find(ici).e })
  }
  for (const d of (c.dureeDerogation || []).filter((d) => d.items.some(ici))) {
    out.push({ niveau: 'info', texte: `${nom(d.pid)} : ${fmtH(d.heures)} de travail le ${jour(new Date(d.jour + 'T12:00'))}, durée portée à ${d.derog} h (montage/démontage)`, date: d.jour, evt: d.items.find(ici).e })
  }
  for (const r of (c.reposReduit || []).filter((r) => r.items.some(ici))) {
    out.push({ niveau: 'info', texte: `${nom(r.pid)} : repos réduit à ${r.reduit} h (amplitude ${fmtH(r.amplitude)} à partir du ${jour(r.deb)}), ${fmtH(r.recuperer)} à récupérer`, date: isoMinute(r.deb), evt: r.items.find(ici).e })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
})

// --- Calendrier ---
// Services présents dans l'équipe du projet, et membres du service filtré
const servicesEquipe = computed(() => {
  const presents = new Set(lignesEquipe.value.map((x) => (x.accueilli ? x.groupe : serviceDe(x.a, x.p))))
  const connus = nomsServices()
  return [...connus.filter((n) => presents.has(n)), ...[...presents].filter((n) => !connus.includes(n))]
})
const idsService = computed(() => new Set(lignesEquipe.value.filter((x) => (x.accueilli ? x.groupe : serviceDe(x.a, x.p)) === service.value).map((x) => x.p.id)))
const evenementsFiltres = computed(() =>
  service.value ? planning.value.etat.doc.items.filter((e) => (e.convoques || []).some((id) => idsService.value.has(id))) : planning.value.etat.doc.items,
)

// Réunions avec un compte rendu : marquées 📝 dans le calendrier
const avecNotes = computed(() => new Set(notesDe(props.projet.id).etat.doc.items.map((n) => n.evenementId).filter(Boolean)))
const evenementsFC = computed(() =>
  evenementsFiltres.value.map((e) => ({
    id: e.id,
    title: e.titre || e.type,
    start: e.debut,
    end: e.fin,
    backgroundColor: couleurType(e.type),
    borderColor: couleurType(e.type),
    classNames: selection.value.has(e.id) ? ['evt-selectionne'] : [],
    extendedProps: { e, note: avecNotes.value.has(e.id) },
  })),
)

// --- Sélection multiple (⌘-clic ou mode Sélection) : postes ajoutés, lieu, affectations… sur tous les événements choisis ---
const selection = ref(new Set())
const modeSelection = ref(false)
const selectionnes = computed(() => planning.value.etat.doc.items.filter((e) => selection.value.has(e.id)))
function basculerSelection(id) {
  const s = new Set(selection.value)
  s.has(id) ? s.delete(id) : s.add(id)
  selection.value = s
}
function viderSelection() {
  selection.value = new Set()
  modeSelection.value = false
}
// Tous les événements de la période affichée (hors repas)
function selectionnerAffiches() {
  const v = calendrier.value?.getApi().view
  if (!v) return
  const deb = isoMinute(v.activeStart)
  const fin = isoMinute(v.activeEnd)
  const typesHors = state.config.listes.typesHorsTravail || []
  selection.value = new Set(evenementsFiltres.value.filter((e) => e.debut < fin && e.fin > deb && !typesHors.includes(e.type)).map((e) => e.id))
  modeSelection.value = true
}
const fonctionLot = ref('')
const nombreLot = ref(1)
async function ajouterPostesLot() {
  const f = fonctionLot.value.trim()
  const n = Math.max(1, Math.min(20, Number(nombreLot.value) || 1))
  const evts = selectionnes.value
  if (!f || !evts.length) return
  const ids = new Set(evts.map((e) => e.id))
  await planning.value.annulable(`${n} × ${f} ajouté(s) à ${evts.length} événement(s)`, () => {
    for (const e of planning.value.etat.doc.items) {
      if (!ids.has(e.id)) continue
      e.postes ||= []
      for (let i = 0; i < n; i++) e.postes.push(nouveauPoste(f))
    }
  })
  synchroniserAgrege(props.projet.id, planning.value.etat.doc.items)
  fonctionLot.value = ''
  nombreLot.value = 1
}
async function retirerPostesLot() {
  const f = fonctionLot.value.trim()
  const evts = selectionnes.value
  if (!f || !evts.length) return
  const ids = new Set(evts.map((e) => e.id))
  let n = 0
  await planning.value.annulable(`Postes libres « ${f} » retirés`, () => {
    for (const e of planning.value.etat.doc.items) {
      if (!ids.has(e.id) || !e.postes) continue
      const avant = e.postes.length
      e.postes = e.postes.filter((p) => p.personneId || p.fonction !== f)
      n += avant - e.postes.length
    }
  })
  synchroniserAgrege(props.projet.id, planning.value.etat.doc.items)
  if (!n) toast(`Aucun poste libre « ${f} » dans la sélection.`)
}
// --- Modifications groupées de la sélection : lieu, affectation, remplacement, convocation ---
const lieuLot = ref('')
const fonctionAffLot = ref('')
const personneAffLot = ref('')
const ancienLot = ref('')
const nouveauLot = ref('')
const convoqueLot = ref('')
const lieuxLot = computed(() => {
  const ids = props.projet.lieux || []
  const duProjet = ids.map((id) => lieux.trouver(id)).filter(Boolean)
  const autres = lieux.etat.doc.items.filter((l) => !ids.includes(l.id)).sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr'))
  return [...duProjet, ...autres]
})
// Fonctions des postes de la sélection, puis celles de l'équipe et les métiers
const fonctionsLot = computed(() => {
  const vues = new Set()
  for (const e of selectionnes.value) for (const p of e.postes || []) if (p.fonction) vues.add(p.fonction)
  for (const x of lignesEquipe.value) if (x.a.fonction) vues.add(x.a.fonction)
  for (const m of state.config.listes.metiers || []) vues.add(m)
  return [...vues]
})
// Personnes présentes dans la sélection (postes ou convoqués)
const presentsSelection = computed(() => {
  const ids = new Set()
  for (const e of selectionnes.value) {
    for (const id of e.convoques || []) ids.add(id)
    for (const p of e.postes || []) if (p.personneId) ids.add(p.personneId)
  }
  return lignesEquipe.value.filter((x) => ids.has(x.p.id))
})
async function appliquerLot(libelle, fn) {
  const ids = new Set(selectionnes.value.map((e) => e.id))
  if (!ids.size) return 0
  let n = 0
  await planning.value.annulable(libelle, () => {
    n = fn(planning.value.etat.doc.items.filter((e) => ids.has(e.id)))
  })
  synchroniserAgrege(props.projet.id, planning.value.etat.doc.items)
  if (!n) toast('Aucun événement à modifier dans la sélection.')
  return n
}
const nomLot = (pid) => nomComplet(personnes.trouver(pid))
async function lieuSelection() {
  if (!lieuLot.value) return
  await appliquerLot(`Lieu « ${lieux.trouver(lieuLot.value)?.nom || ''} » appliqué à la sélection`, (l) => lotLieu(l, lieuLot.value))
}
async function affecterSelection() {
  const f = fonctionAffLot.value.trim()
  if (!f) return
  const pid = personneAffLot.value === '-' ? '' : personneAffLot.value
  if (!pid && personneAffLot.value !== '-') return
  await appliquerLot(pid ? `${f} : ${nomLot(pid)} sur la sélection` : `Postes « ${f} » libérés sur la sélection`, (l) => lotAffecter(l, f, pid))
}
async function remplacerSelection() {
  if (!ancienLot.value || !nouveauLot.value || ancienLot.value === nouveauLot.value) return
  const nouveau = nouveauLot.value === '-' ? '' : nouveauLot.value
  const n = await appliquerLot(
    nouveau ? `${nomLot(ancienLot.value)} remplacé·e par ${nomLot(nouveau)}` : `${nomLot(ancienLot.value)} retiré·e de la sélection`,
    (l) => lotRemplacer(l, ancienLot.value, nouveau),
  )
  if (n) ancienLot.value = ''
}
async function convoquerSelection() {
  if (!convoqueLot.value) return
  await appliquerLot(`${nomLot(convoqueLot.value)} convoqué·e sur la sélection`, (l) => lotConvoquer(l, convoqueLot.value))
}

// Fonctions déjà présentes dans les postes de la sélection (pour retirer)
const fonctionsSelection = computed(() => {
  const m = new Map()
  for (const e of selectionnes.value) for (const p of e.postes || []) if (!p.personneId) m.set(p.fonction, (m.get(p.fonction) || 0) + 1)
  return [...m].map(([f, n]) => `${n} × ${f}`)
})
function touche(ev) {
  if (ev.key === 'Escape' && selection.value.size && !edition.value) viderSelection()
}
window.addEventListener('keydown', touche)
onBeforeUnmount(() => window.removeEventListener('keydown', touche))
watch(() => props.projet.id, viderSelection)

const debutAffiche = () => {
  const auj = isoLocal()
  const d = props.projet.debut
  if (!d) return auj
  const f = props.projet.fin || d
  return auj >= d && auj <= f ? auj : d
}

const options = computed(() => ({
  plugins: [timeGridPlugin, dayGridPlugin, listPlugin, interactionPlugin],
  locale: frLocale,
  initialView: 'timeGridWeek',
  initialDate: debutAffiche(),
  headerToolbar: { left: 'prev,next today', center: 'title', right: 'timeGridDay,timeGridWeek,dayGridMonth,listWeek' },
  buttonText: { listWeek: 'déroulé' },
  allDaySlot: false,
  slotMinTime: '06:00:00',
  slotMaxTime: '27:00:00',
  scrollTime: '08:00:00',
  slotDuration: '00:30:00',
  snapDuration: '00:15:00',
  nowIndicator: true,
  height: 'auto',
  expandRows: true,
  editable: true,
  selectable: true,
  selectMirror: true,
  eventTimeFormat: { hour: 'numeric', minute: '2-digit', meridiem: false },
  events: evenementsFC.value,
  select: (info) => {
    calendrier.value.getApi().unselect()
    const debut = info.allDay ? info.startStr + 'T09:00' : isoMinute(info.start)
    const fin = info.allDay ? info.startStr + 'T12:00' : isoMinute(info.end)
    const type = state.config.listes.typesEvenement[0] || 'Montage'
    ouvrir({ id: '', type, titre: type, debut, fin, lieuId: (props.projet.lieux || [])[0] || '', public: publicParDefaut(type), convoques: [], notes: '' })
  },
  eventClick: (info) => {
    const ev = info.jsEvent
    if (modeSelection.value || ev.metaKey || ev.ctrlKey || ev.shiftKey) {
      ev.preventDefault()
      basculerSelection(info.event.id)
    } else ouvrir(info.event.extendedProps.e)
  },
  eventDrop: deplace,
  eventResize: deplace,
  eventContent: contenu,
  eventMinHeight: 4, // FullCalendar étire les événements courts (15 px par défaut) et les croit alors en chevauchement : un quart d'heure suivi d'un autre événement passait en côte à côte
  slotEventOverlap: false,
}))

function contenu(arg) {
  const e = arg.event.extendedProps.e
  // Aperçu de sélection (bloc gris pendant un cliquer-glisser) : pas encore
  // d'événement enregistré, on laisse FullCalendar l'afficher lui-même.
  if (!e) return true
  const p = problemes(e)
  const alerte = p.some((x) => x.type === 'conflit' || (x.type === 'duree' && niveauDuree(x.heures, x.seuil) === 'rouge')) ? 'rouge' : p.length ? 'orange' : ''
  const lieu = nomLieuEvenement(e)
  const vueListe = arg.view.type.startsWith('list')
  const el = document.createElement('div')
  el.className = 'evt'
  const t = document.createElement('div')
  t.className = 'evt-titre'
  const sp = e.spectacleId ? trouverSpectacle(e.spectacleId)?.sp.titre : ''
  const cie = sp && sp !== e.titre ? sp : e.structureId ? structures.trouver(e.structureId)?.nom : ''
  t.textContent = (alerte ? '⚠ ' : '') + (arg.event.extendedProps.note ? '📝 ' : '') + (e.titre || e.type) + (cie ? ' · ' + cie : '')
  const d = document.createElement('div')
  d.className = 'evt-info'
  const libres = (e.postes || []).filter((x) => !x.personneId).length
  d.textContent = [vueListe ? '' : arg.timeText, `${(e.convoques || []).length} pers.`, libres ? `▢ ${libres} à pourvoir` : '', lieu].filter(Boolean).join(' · ')
  el.append(t, d)
  if (alerte) el.dataset.alerte = alerte
  if (arg.view.type.startsWith('timeGrid') && typeof ResizeObserver !== 'undefined') observateur.observe(el)
  return { domNodes: [el] }
}

// Masque la ligne horaire · personnes · lieu quand elle ne tient pas dans la case
// (événement court, ou colonne étroite quand plusieurs événements se chevauchent).
function ajuster(el) {
  if (!el.isConnected) return observateur.unobserve(el)
  el.classList.remove('compact')
  if (el.scrollHeight > el.clientHeight + 1) el.classList.add('compact')
}
const observateur = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((entrees) => entrees.forEach((x) => ajuster(x.target))) : null
onBeforeUnmount(() => observateur?.disconnect())

function deplace(info) {
  const e = info.event
  const copie = estCopie(info)
  if (copie) info.revert()
  deplacerEvenement(props.projet.id, e.id, isoMinute(e.start), isoMinute(e.end || e.start), { copie })
}

function ouvrir(e) {
  edition.value = JSON.parse(JSON.stringify(e))
}
function fermer() {
  edition.value = null
  if (route.query.evt) router.replace({ query: {} })
}
async function enregistrer(e) {
  if (!e.id) {
    e.id = nouvelId('evt')
    await planning.value.ajouter(e)
  } else await planning.value.remplacer(e)
  synchroniserAgrege(props.projet.id, planning.value.etat.doc.items)
  fermer()
}
async function supprimer(id) {
  const e = planning.value.trouver(id)
  await planning.value.supprimer(id, `Événement « ${e?.titre || e?.type || ''} » supprimé`)
  synchroniserAgrege(props.projet.id, planning.value.etat.doc.items)
  fermer()
}
async function dupliquer(e) {
  const decale = (iso) => {
    const d = new Date(iso)
    d.setDate(d.getDate() + 1)
    return isoMinute(d)
  }
  const copie = { ...JSON.parse(JSON.stringify(e)), id: nouvelId('evt'), debut: decale(e.debut), fin: decale(e.fin) }
  await planning.value.ajouter(copie)
  synchroniserAgrege(props.projet.id, planning.value.etat.doc.items)
  toast('Événement dupliqué le lendemain')
  edition.value = JSON.parse(JSON.stringify(copie))
  calendrier.value?.getApi().gotoDate(copie.debut.slice(0, 10))
}
function nouveau() {
  const api = calendrier.value.getApi()
  const jour = isoLocal(api.getDate())
  const type = state.config.listes.typesEvenement[0] || 'Montage'
  ouvrir({ id: '', type, titre: type, debut: jour + 'T09:00', fin: jour + 'T12:00', lieuId: (props.projet.lieux || [])[0] || '', public: publicParDefaut(type), convoques: [], notes: '' })
}

// Journées types (modèles)
const modelesOuverts = ref(null) // jour affiché à l'ouverture
function ouvrirModeles() {
  const api = calendrier.value?.getApi()
  modelesOuverts.value = api ? isoLocal(api.getDate()) : props.projet.debut || isoLocal()
}
async function appliquerModele(evts, jour, nom) {
  planning.value.etat.doc.items.push(...evts)
  await planning.value.sauver()
  synchroniserAgrege(props.projet.id, planning.value.etat.doc.items)
  modelesOuverts.value = null
  calendrier.value?.getApi().gotoDate(jour)
  toast(`« ${nom} » appliqué : ${evts.length} événement(s) ajouté(s)`)
}

function exporterAgenda() {
  const evts = planning.value.etat.doc.items.map((e) => ({ e, projet: { cle: props.projet.id, nom: props.projet.nom } }))
  if (!evts.length) return toast('Aucun événement à exporter.', 'erreur')
  telecharger(`agenda-${nomFichier(props.projet.nom)}.ics`, ics(`RG — ${props.projet.nom}`, evts, personnes.etat.doc.items), 'text/calendar')
}

const totalHeures = computed(() => planning.value.etat.doc.items.length)
</script>

<template>
  <div class="planning-projet">
    <div class="barre-outils no-print">
      <button class="btn primaire" @click="nouveau">+ Événement</button>
      <div class="bascule-vue">
        <button :class="{ actif: affichage === 'calendrier' }" @click="affichage = 'calendrier'">Calendrier</button>
        <button :class="{ actif: affichage === 'services' }" @click="affichage = 'services'">Journée par corps de métier</button>
      </div>
      <select v-if="affichage === 'calendrier'" v-model="service" aria-label="Corps de métier" class="choix-service">
        <option value="">Tous les corps de métier</option>
        <option v-for="s in servicesEquipe" :key="s" :value="s">{{ s }}</option>
      </select>
      <button class="btn" title="Enregistrer une journée comme modèle, ou appliquer une journée type" @click="ouvrirModeles">Journées types…</button>
      <button class="btn" title="Fichier .ics de tous les événements du projet" @click="exporterAgenda">Agenda (.ics)</button>
      <button v-if="affichage === 'calendrier'" class="btn" :class="{ actif: modeSelection }" title="Cliquer les événements pour les sélectionner (ou ⌘-clic à tout moment)" @click="modeSelection ? viderSelection() : (modeSelection = true)">{{ modeSelection ? '✓ Sélection' : 'Sélectionner' }}</button>
      <button v-if="affichage === 'calendrier'" class="btn" title="Imprimer la période affichée (semaine, jour, mois ou déroulé), en paysage" @click="imprimerCalendrier(calendrier.getApi())">Imprimer / PDF</button>
      <span class="small muted">{{ totalHeures }} événement(s)<template v-if="service"> · {{ evenementsFiltres.length }} pour ce corps de métier</template></span>
    </div>

    <div v-if="alertesProjet.length" class="panneau alertes no-print" :class="{ replie: !controlesOuverts }">
      <button class="entete-controles" :aria-expanded="controlesOuverts" @click="basculerControles">
        <span class="ico orange">!</span>
        <b>{{ alertesProjet.length }} contrôle(s) à vérifier</b>
        <span v-if="!controlesOuverts" class="small muted resume-ctl">{{ alertesProjet[0].texte }}{{ alertesProjet.length > 1 ? '…' : '' }}</span>
        <span class="small muted">{{ controlesOuverts ? 'Masquer ▴' : 'Afficher ▾' }}</span>
      </button>
      <template v-if="controlesOuverts">
        <button v-for="(a, i) in toutesAlertes ? alertesProjet : alertesProjet.slice(0, 5)" :key="i" class="alerte" @click="ouvrir(a.evt); calendrier.getApi().gotoDate(a.date.slice(0, 10))">
          <span class="ico" :class="a.niveau">!</span>{{ a.texte }}
        </button>
        <button v-if="alertesProjet.length > 5" class="btn discret voir" @click="toutesAlertes = !toutesAlertes">
          {{ toutesAlertes ? 'Réduire' : `Voir les ${alertesProjet.length - 5} autres` }}
        </button>
      </template>
    </div>

    <div v-if="affichage === 'calendrier' && (modeSelection || selection.size)" class="panneau barre-selection no-print">
      <b>{{ selection.size }} événement(s) sélectionné(s)</b>
      <template v-if="selection.size">
        <input v-model.number="nombreLot" type="number" min="1" max="20" aria-label="Nombre de postes" class="nb" />
        <span>×</span>
        <input v-model="fonctionLot" list="fonctions-lot" placeholder="Fonction (ex. Régie lumière)" aria-label="Fonction" class="fonction" @keydown.enter.prevent="ajouterPostesLot" />
        <datalist id="fonctions-lot"><option v-for="m in state.config.listes.metiers" :key="m" :value="m" /></datalist>
        <button class="btn primaire" :disabled="!fonctionLot.trim()" @click="ajouterPostesLot">+ Postes à chaque événement</button>
        <button class="btn discret" :disabled="!fonctionLot.trim()" title="Retire les postes libres (non pourvus) de cette fonction dans la sélection" @click="retirerPostesLot">Retirer</button>
      </template>
      <span v-else class="small muted">Cliquez les événements à inclure (⌘-clic à tout moment).</span>
      <button class="btn discret" title="Tous les événements de la période affichée, hors repas" @click="selectionnerAffiches">Tout l'affiché</button>
      <button class="btn discret" @click="viderSelection">Terminer</button>
      <span v-if="fonctionsSelection.length" class="small muted large">Postes libres dans la sélection : {{ fonctionsSelection.join(' · ') }}</span>
      <div v-if="selection.size" class="lots large">
        <div class="lot">
          <span class="lbl">Lieu</span>
          <select v-model="lieuLot" aria-label="Lieu pour la sélection">
            <option value="">—</option>
            <option v-for="l in lieuxLot" :key="l.id" :value="l.id">{{ l.nom }}</option>
          </select>
          <button class="btn" :disabled="!lieuLot" title="Les repas gardent leur lieu (Catering / Extérieur)" @click="lieuSelection">Appliquer</button>
        </div>
        <div class="lot">
          <span class="lbl">Affecter</span>
          <input v-model="fonctionAffLot" list="fonctions-aff-lot" placeholder="Fonction" aria-label="Fonction à affecter" class="fonction-aff" />
          <datalist id="fonctions-aff-lot"><option v-for="f in fonctionsLot" :key="f" :value="f" /></datalist>
          <span>→</span>
          <select v-model="personneAffLot" aria-label="Personne à affecter">
            <option value="">—</option>
            <option v-for="x in lignesEquipe" :key="x.p.id" :value="x.p.id">{{ nomComplet(x.p) }}</option>
            <option value="-">(libérer le poste)</option>
          </select>
          <button class="btn" :disabled="!fonctionAffLot.trim() || !personneAffLot" title="Premier poste libre de cette fonction, sinon remplace la personne qui l'occupe, sinon crée le poste" @click="affecterSelection">Appliquer</button>
        </div>
        <div class="lot">
          <span class="lbl">Remplacer</span>
          <select v-model="ancienLot" aria-label="Personne à remplacer">
            <option value="">—</option>
            <option v-for="x in presentsSelection" :key="x.p.id" :value="x.p.id">{{ nomComplet(x.p) }}</option>
          </select>
          <span>par</span>
          <select v-model="nouveauLot" aria-label="Remplaçant·e">
            <option value="">—</option>
            <option v-for="x in lignesEquipe.filter((y) => y.p.id !== ancienLot)" :key="x.p.id" :value="x.p.id">{{ nomComplet(x.p) }}</option>
            <option value="-">(personne : retirer)</option>
          </select>
          <button class="btn" :disabled="!ancienLot || !nouveauLot" title="Postes et convoqués de chaque événement sélectionné" @click="remplacerSelection">Appliquer</button>
        </div>
        <div class="lot">
          <span class="lbl">Convoquer</span>
          <select v-model="convoqueLot" aria-label="Personne à convoquer">
            <option value="">—</option>
            <option v-for="x in lignesEquipe" :key="x.p.id" :value="x.p.id">{{ nomComplet(x.p) }}</option>
          </select>
          <button class="btn" :disabled="!convoqueLot" @click="convoquerSelection">Appliquer</button>
        </div>
      </div>
    </div>

    <div v-show="affichage === 'calendrier'" class="panneau cal">
      <div class="titre-impression">
        <span v-if="!soutien.actif" class="mention-rgtool">Réalisé avec RGtool</span>
        <b>{{ projet.nom }}</b> · planning<template v-if="service"> · {{ service }}</template><template v-if="state.config.identite?.nom"> · {{ state.config.identite.nom }}</template>
      </div>
      <p class="small muted aide-souris no-print">Glisser un événement pour le déplacer · tirer son bord du bas pour changer la durée · ⌥ (Option) en glissant pour le copier · ⌘-clic pour sélectionner plusieurs événements · glisser sur une plage vide pour en créer un.</p>
      <FullCalendar ref="calendrier" :options="options" />
    </div>

    <PlanningServices
      v-if="affichage === 'services'"
      :projet="projet"
      :evenements="planning.etat.doc.items"
      :equipe="lignesEquipe"
      @ouvrir="ouvrir"
    />

    <div class="legende small">
      <span v-for="t in state.config.listes.typesEvenement" :key="t"><i :style="{ background: couleurType(t) }"></i>{{ t }}</span>
    </div>

    <ModelesJournee v-if="modelesOuverts" :evenements="planning.etat.doc.items" :fonction-de="fonctionsEquipe(equipe.etat.doc.items, personnes.trouver)" :jour="modelesOuverts" @appliquer="appliquerModele" @fermer="modelesOuverts = null" />

    <EvenementEditeur
      v-if="edition"
      :key="edition.id || 'nouveau'"
      :evenement="edition"
      :projet="projet"
      :spectacles="spectaclesDuProjet"
      :equipe="lignesEquipe"
      @enregistrer="enregistrer"
      @supprimer="supprimer"
      @dupliquer="dupliquer"
      @fermer="fermer"
    />
  </div>
</template>

<style scoped>
.barre-outils { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
.bascule-vue { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.bascule-vue button { border: 0; background: var(--panel); color: var(--ink); padding: 7px 12px; font: inherit; cursor: pointer; }
.bascule-vue button + button { border-left: 1px solid var(--line); }
.bascule-vue button.actif { background: var(--ink); color: var(--bg); }
.choix-service { width: auto; min-width: 170px; }
.cal { padding: 14px; }
.barre-selection { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 14px; margin-bottom: 14px; border-color: var(--accent); background: var(--accent-soft); }
.barre-selection .nb { width: 64px; }
.barre-selection .fonction { width: 260px; }
.barre-selection .large { flex-basis: 100%; }
.barre-selection .lots { display: flex; flex-wrap: wrap; gap: 8px 18px; padding-top: 8px; border-top: 1px solid var(--line); }
.barre-selection .lot { display: flex; align-items: center; gap: 6px; }
.barre-selection .lot .lbl { font-weight: 600; font-size: 0.85em; }
.barre-selection .lot select { max-width: 200px; }
.barre-selection .fonction-aff { width: 170px; }
.btn.actif { background: var(--ink); color: var(--bg); }
.alertes { padding: 10px 14px; margin-bottom: 14px; border-color: #e7c07a; }
.alertes.replie { padding: 6px 14px; }
.entete-controles { display: flex; align-items: center; gap: 10px; width: 100%; background: none; border: 0; padding: 4px 0; font: inherit; color: inherit; cursor: pointer; text-align: left; }
.entete-controles .resume-ctl { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.entete-controles > span:last-child { margin-left: auto; white-space: nowrap; }
.alerte { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; background: none; border: 0; padding: 5px 0; font: inherit; color: inherit; cursor: pointer; }
.alerte:hover { color: var(--accent); }
.ico { width: 18px; height: 18px; border-radius: 50%; display: inline-grid; place-items: center; font-size: 11px; font-weight: 800; color: #fff; flex: none; }
.ico.rouge { background: var(--err); }
.ico.orange { background: var(--warn); }
.ico.info { background: var(--muted); }
.voir { font-size: 12.5px; padding: 3px 8px; margin-top: 4px; }
.legende { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; color: var(--muted); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.legende i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
</style>

<style>
/* FullCalendar : ajustements au thème de l'appli */
.fc { --fc-border-color: var(--line); --fc-page-bg-color: var(--panel); --fc-neutral-bg-color: var(--soft); --fc-today-bg-color: var(--accent-soft); --fc-now-indicator-color: var(--accent); --fc-button-bg-color: var(--panel); --fc-button-border-color: var(--line); --fc-button-text-color: var(--ink); --fc-button-hover-bg-color: var(--soft); --fc-button-hover-border-color: var(--muted); --fc-button-active-bg-color: var(--ink); --fc-button-active-border-color: var(--ink); --fc-list-event-hover-bg-color: var(--soft); font-size: 13px; }
.fc .fc-button { font-size: 13px; padding: 5px 10px; text-transform: none; }
.fc .fc-button-primary:not(:disabled).fc-button-active { color: var(--bg); }
.fc .fc-toolbar-title { font-size: 17px; text-transform: capitalize; }
.fc .fc-col-header-cell-cushion { text-transform: capitalize; color: var(--ink); text-decoration: none; }
.fc .fc-timegrid-slot { height: 22px; }
.fc-event { cursor: pointer; }
.fc .evt-selectionne { outline: 3px solid var(--accent); outline-offset: 1px; box-shadow: 0 0 0 5px var(--accent-soft); }
.fc .evt { overflow: hidden; line-height: 1.25; padding: 1px 2px; }
.fc .fc-timegrid-event .fc-event-main, .fc .fc-timegrid-event .evt { height: 100%; overflow: hidden; }
.fc .fc-timegrid-event .evt-info { white-space: normal; }
.fc .evt.compact .evt-info { display: none; }
.fc .evt-titre { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fc .evt-info { font-size: 11px; opacity: 0.9; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fc .evt[data-alerte='rouge'] .evt-titre { text-decoration: underline wavy #fff; }
.fc-list .evt-info { color: var(--muted); }
.fc a { color: inherit; }
</style>
