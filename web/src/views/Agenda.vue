<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FullCalendar from '@fullcalendar/vue3'
import timeGridPlugin from '@fullcalendar/timegrid'
import dayGridPlugin from '@fullcalendar/daygrid'
import listPlugin from '@fullcalendar/list'
import interactionPlugin from '@fullcalendar/interaction'
import frLocale from '@fullcalendar/core/locales/fr'
import { state, isoLocal, ajouterJours, toast } from '../state.js'
import { personnes, nomComplet, lieux, structures } from '../annuaire.js'
import { agregePlanning, chargerPlanningsAgreges, isoMinute, fmtHeureCourt, estCopie } from '../planning.js'
import { nouvelId } from '../collection.js'
import { agenda, typesAgenda, couleurAgenda, externe, chargerExterne, synchroniserExterne, calendrierDe, calendriersConfigures } from '../agenda.js'
import { notesGenerales, notesDe } from '../notes.js'
import { ics, telecharger } from '../exports.js'
import AgendaEditeur from '../components/AgendaEditeur.vue'
import { datesEnOption, etape } from '../bureau.js'

// Agenda personnel : mes rendez-vous (avec ou sans projet) et, en transparence,
// les plannings des projets en cours.
const route = useRoute()
const router = useRouter()
const calendrier = ref(null)
const edition = ref(null)

let voirProjetsInitial = true
try {
  voirProjetsInitial = localStorage.getItem('rg-agenda-projets') !== 'non'
} catch {}
const voirProjets = ref(voirProjetsInitial)
const detail = ref(null) // rendez-vous iCloud affiché (lecture seule)
watch(voirProjets, (v) => {
  try {
    localStorage.setItem('rg-agenda-projets', v ? 'oui' : 'non')
  } catch {}
})

onMounted(async () => {
  await Promise.all([
    agenda.charger(), chargerPlanningsAgreges(), notesGenerales.charger(),
    personnes.etat.charge ? null : personnes.charger(), lieux.etat.charge ? null : lieux.charger(),
    structures.etat.charge ? null : structures.charger(),
    chargerExterne().catch(() => null),
  ])
  const x = route.query.evt && agenda.trouver(route.query.evt)
  if (x) {
    calendrier.value?.getApi().gotoDate(x.debut.slice(0, 10))
    ouvrir(x)
  }
})

// Rendez-vous avec compte rendu (notes générales, ou du projet lié)
const avecNotes = computed(() => {
  const s = new Set(notesGenerales.etat.doc.items.map((n) => n.agendaId).filter(Boolean))
  for (const r of agenda.etat.doc.items) {
    if (r.projetId && notesDe(r.projetId).etat.doc.items.some((n) => n.agendaId === r.id)) s.add(r.id)
  }
  return s
})
const nomProjet = (id) => state.projets.find((p) => p.id === id)?.nom || ''
const avecQui = (r) =>
  [...(r.personnes || []).map((id) => nomComplet(personnes.trouver(id))), r.structureId ? structures.trouver(r.structureId)?.nom : '', r.avec].filter(Boolean).join(', ')
const ou = (r) => (r.lieuId ? lieux.trouver(r.lieuId)?.nom : r.lieuLibre) || ''

const evenements = computed(() => {
  const mes = agenda.etat.doc.items.map((r) => ({
    id: 'a/' + r.id,
    title: (avecNotes.value.has(r.id) ? '📝 ' : '') + (r.titre || r.type),
    start: r.journee ? r.debut.slice(0, 10) : r.debut,
    end: r.journee ? r.fin.slice(0, 10) : r.fin,
    allDay: !!r.journee,
    ordre: 0,
    backgroundColor: couleurAgenda(r.type),
    borderColor: couleurAgenda(r.type),
    extendedProps: { r, info: [r.journee ? '' : `${fmtHeureCourt(r.debut)} – ${fmtHeureCourt(r.fin)}`, avecQui(r), ou(r), r.projetId ? nomProjet(r.projetId) : ''].filter(Boolean).join(' · ') },
  }))
  // Calendriers en ligne : lecture seule
  for (const x of externe.items) {
    const cal = calendrierDe(x.calId)
    if (!cal || !calendriersConfigures().some((c) => c.id === x.calId)) continue
    mes.push({
      id: 'x/' + x.calId + '/' + x.id,
      title: x.titre,
      start: x.journee ? x.debut.slice(0, 10) : x.debut,
      end: x.journee ? x.fin.slice(0, 10) : x.fin,
      allDay: !!x.journee,
      backgroundColor: cal.couleur || '#0a84ff',
      borderColor: cal.couleur || '#0a84ff',
      editable: false,
      classNames: ['evt-externe'],
      ordre: 1,
      extendedProps: { x, info: [x.journee ? '' : `${fmtHeureCourt(x.debut)} – ${fmtHeureCourt(x.fin)}`, x.lieu, cal.nom].filter(Boolean).join(' · ') },
    })
  }
  if (!voirProjets.value) return mes
  const projets = []
  for (const s of agregePlanning.sources) {
    if (s.statut === 'Archivé') continue
    for (const e of s.doc.items || []) {
      if (!e.debut || !e.fin) continue
      projets.push({
        id: 'p/' + s.cle + '/' + e.id,
        title: `${e.titre || e.type} · ${s.nom}`,
        start: e.debut,
        end: e.fin,
        backgroundColor: 'transparent',
        borderColor: s.couleur || '#7a8793',
        textColor: 'var(--muted)',
        editable: false,
        classNames: ['evt-projet'],
        ordre: 2,
        extendedProps: { projet: s.cle, e, info: `${fmtHeureCourt(e.debut)} – ${fmtHeureCourt(e.fin)}` },
      })
    }
  }
  // Dates en option des pistes du Bureau (hachurées, journée entière)
  for (const x of datesEnOption()) {
    projets.push({
      id: 'opt/' + x.o.id + '/' + x.d.id,
      title: `Option : ${x.o.titre}${x.d.libelle ? ' — ' + x.d.libelle : ''}`,
      start: x.d.debut,
      end: ajouterJours(x.fin, 1),
      allDay: true,
      backgroundColor: 'transparent',
      borderColor: etape(x.o.etape).couleur,
      textColor: 'var(--ink)',
      editable: false,
      classNames: ['evt-option'],
      ordre: 3,
      extendedProps: { piste: x.o.id, info: `${x.o.type} · ${etape(x.o.etape).label}` },
    })
  }
  return [...projets, ...mes]
})

function ouvrir(r) {
  edition.value = JSON.parse(JSON.stringify(r))
}
function fermer() {
  edition.value = null
  if (route.query.evt) router.replace({ query: {} })
}
function nouveau(debut, fin, journee = false) {
  const type = typesAgenda()[0] || 'Réunion'
  ouvrir({ id: '', type, titre: type, debut, fin, journee, lieuId: '', lieuLibre: '', personnes: [], structureId: '', avec: '', projetId: '', notes: '' })
}
function nouveauBouton() {
  const jour = isoLocal(calendrier.value?.getApi().getDate() || new Date())
  nouveau(jour + 'T10:00', jour + 'T11:00')
}
async function enregistrer(r) {
  if (!r.id) {
    r.id = nouvelId('rdv')
    await agenda.ajouter(r)
  } else await agenda.remplacer(r)
  fermer()
}
async function supprimer(id) {
  const r = agenda.trouver(id)
  await agenda.supprimer(id, `Rendez-vous « ${r?.titre || ''} » supprimé`)
  fermer()
}
async function dupliquer(r) {
  const decale = (iso) => ajouterJours(iso.slice(0, 10), 7) + iso.slice(10)
  const copie = { ...JSON.parse(JSON.stringify(r)), id: nouvelId('rdv'), debut: decale(r.debut), fin: decale(r.fin) }
  await agenda.ajouter(copie)
  toast('Rendez-vous dupliqué la semaine suivante')
  edition.value = JSON.parse(JSON.stringify(copie))
  calendrier.value?.getApi().gotoDate(copie.debut.slice(0, 10))
}
// Glisser = déplacer, ⌥ (Option) en glissant = copier ; annulable 8 s
function deplace(info) {
  const r = info.event.extendedProps.r
  if (!r) return info.revert()
  const s = info.event.start
  const e = info.event.end
  const champs = info.event.allDay
    ? { journee: true, debut: isoLocal(s) + 'T00:00', fin: (e ? isoLocal(e) : ajouterJours(isoLocal(s), 1)) + 'T00:00' }
    : { journee: false, debut: isoMinute(s), fin: isoMinute(e || new Date(s.getTime() + 3600000)) }
  const copie = estCopie(info)
  if (copie) info.revert()
  agenda.annulable(copie ? `« ${r.titre || r.type} » copié` : `« ${r.titre || r.type} » déplacé`, () => {
    if (copie) agenda.etat.doc.items.push({ ...JSON.parse(JSON.stringify(r)), id: nouvelId('rdv'), ...champs })
    else Object.assign(agenda.trouver(r.id), champs)
  })
}

function contenu(arg) {
  const el = document.createElement('div')
  el.className = 'evt'
  const t = document.createElement('div')
  t.className = 'evt-titre'
  t.textContent = arg.event.title
  el.appendChild(t)
  const d = document.createElement('div')
  d.className = 'evt-info'
  d.textContent = arg.event.extendedProps.info || ''
  el.appendChild(d)
  return { domNodes: [el] }
}

const options = computed(() => ({
  plugins: [timeGridPlugin, dayGridPlugin, listPlugin, interactionPlugin],
  locale: frLocale,
  initialView: 'timeGridWeek',
  headerToolbar: { left: 'prev,next today', center: 'title', right: 'timeGridDay,timeGridWeek,dayGridMonth,listWeek' },
  buttonText: { listWeek: 'liste' },
  allDaySlot: true,
  allDayText: 'journée',
  slotMinTime: '06:00:00',
  slotMaxTime: '26:00:00',
  scrollTime: '08:00:00',
  slotDuration: '00:30:00',
  snapDuration: '00:15:00',
  nowIndicator: true,
  height: 'auto',
  eventMinHeight: 4, // FullCalendar étire les événements courts (15 px par défaut) et les croit alors en chevauchement : un quart d'heure suivi d'un autre événement passait en côte à côte
  slotEventOverlap: false, // côte à côte : un planning de projet ne recouvre jamais un rendez-vous
  eventOrder: 'ordre,start,-duration,title',
  editable: true,
  selectable: true,
  selectMirror: true,
  eventTimeFormat: { hour: 'numeric', minute: '2-digit', meridiem: false },
  events: evenements.value,
  eventContent: contenu,
  select: (info) => {
    calendrier.value.getApi().unselect()
    if (info.allDay) nouveau(info.startStr + 'T00:00', info.endStr + 'T00:00', true)
    else nouveau(isoMinute(info.start), isoMinute(info.end))
  },
  eventClick: (info) => {
    const p = info.event.extendedProps
    if (p.r) ouvrir(p.r)
    else if (p.x) detail.value = p.x
    else if (p.projet) router.push({ path: `/projets/${p.projet}/planning`, query: { evt: p.e.id } })
    else if (p.piste) router.push({ path: '/bureau/prospection', query: { piste: p.piste } })
  },
  eventDrop: deplace,
  eventResize: deplace,
}))

// Prochains rendez-vous (7 jours)
const prochains = computed(() => {
  const auj = isoLocal()
  const limite = ajouterJours(auj, 7)
  const cals = new Set(calendriersConfigures().map((c) => c.id))
  return [...agenda.etat.doc.items, ...externe.items.filter((x) => cals.has(x.calId))]
    .filter((r) => r.fin.slice(0, 10) >= auj && r.debut.slice(0, 10) <= limite)
    .sort((a, b) => a.debut.localeCompare(b.debut))
})
const ouvrirProchain = (r) => (r.calId ? (detail.value = r) : ouvrir(r))
const couleurProchain = (r) => (r.calId ? calendrierDe(r.calId)?.couleur || '#0a84ff' : couleurAgenda(r.type))

// État des calendriers en ligne
const etatExterne = computed(() => {
  const cals = calendriersConfigures()
  if (!cals.length) return null
  return cals.map((c) => {
    const meta = calendrierDe(c.id)
    const etat = externe.etats[c.id]
    const copie = meta?.misAJour ? new Date(meta.misAJour).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : ''
    return { id: c.id, nom: c.nom, couleur: c.couleur, nb: meta?.nb || 0, copie, erreur: etat?.erreur || '' }
  })
})
async function synchroniser() {
  try {
    await synchroniserExterne()
    const e = Object.values(externe.etats).find((x) => x.erreur)
    toast(e ? e.erreur + ' : dernière copie conservée.' : 'Calendriers à jour', e ? 'erreur' : 'ok')
  } catch (err) {
    toast(err.message, 'erreur')
  }
}
const fmtDetail = (x) => {
  const j = (iso) => new Date(iso.slice(0, 10) + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  if (x.journee) {
    const der = ajouterJours(x.fin.slice(0, 10), -1)
    return der === x.debut.slice(0, 10) ? j(x.debut) : `du ${j(x.debut)} au ${j(der)}`
  }
  return `${j(x.debut)}, ${fmtHeureCourt(x.debut)} – ${fmtHeureCourt(x.fin)}`
}
const fmtQuand = (r) => {
  const j = new Date(r.debut.slice(0, 10) + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
  return r.journee ? j : `${j}, ${fmtHeureCourt(r.debut)}`
}

function exporter() {
  const evts = agenda.etat.doc.items.map((r) => ({
    e: { ...r, titre: r.titre || r.type, convoques: r.personnes || [], notes: [avecQui(r) ? 'Avec : ' + avecQui(r) : '', r.lieuLibre, r.notes].filter(Boolean).join('\n') },
    projet: { cle: 'agenda', nom: r.projetId ? nomProjet(r.projetId) : 'Agenda' },
  }))
  if (!evts.length) return toast('Aucun rendez-vous à exporter.', 'erreur')
  telecharger('agenda-rg.ics', ics('RG — Mon agenda', evts, personnes.etat.doc.items), 'text/calendar')
}
</script>

<template>
  <div class="agenda">
    <div class="entete">
      <div>
        <h1>Agenda</h1>
        <p class="muted small">Votre organisation personnelle : réunions clients, visites, déplacements, administratif… avec ou sans projet. Les plannings des projets peuvent s'afficher en transparence.</p>
      </div>
    </div>

    <div class="barre-outils">
      <button class="btn primaire" @click="nouveauBouton">+ Rendez-vous</button>
      <label class="small bascule"><input v-model="voirProjets" type="checkbox" /> Afficher les plannings des projets et les options (▨)</label>
      <button v-if="etatExterne" class="btn" :disabled="externe.enCours" @click="synchroniser">{{ externe.enCours ? 'Synchronisation…' : 'Synchroniser iCloud' }}</button>
      <button class="btn" title="Fichier .ics de tous vos rendez-vous" @click="exporter">Agenda (.ics)</button>
    </div>

    <div v-if="etatExterne" class="etat-externe small">
      <span v-for="c in etatExterne" :key="c.id" :class="{ ko: c.erreur }">
        <i :style="{ background: c.couleur }"></i><b>{{ c.nom }}</b> :
        <template v-if="c.erreur">{{ c.erreur }}<template v-if="c.copie"> — copie du {{ c.copie }} affichée ({{ c.nb }} rendez-vous)</template></template>
        <template v-else-if="c.copie">{{ c.nb }} rendez-vous, mis à jour le {{ c.copie }}</template>
        <template v-else>pas encore synchronisé</template>
      </span>
    </div>

    <div v-if="prochains.length" class="panneau prochains">
      <h3>Dans les 7 prochains jours</h3>
      <button v-for="r in prochains" :key="(r.calId || '') + r.id" class="rdv" @click="ouvrirProchain(r)">
        <i :style="{ background: couleurProchain(r) }"></i>
        <b>{{ fmtQuand(r) }}</b>
        <span>{{ r.titre || r.type }}</span>
        <span class="muted small">{{ r.calId ? [r.lieu, calendrierDe(r.calId)?.nom].filter(Boolean).join(' · ') : [avecQui(r), ou(r), r.projetId ? nomProjet(r.projetId) : ''].filter(Boolean).join(' · ') }}</span>
      </button>
    </div>

    <div class="panneau cal">
      <FullCalendar ref="calendrier" :options="options" />
    </div>

    <div class="legende small">
      <span v-for="t in typesAgenda()" :key="t"><i :style="{ background: couleurAgenda(t) }"></i>{{ t }}</span>
      <span v-for="c in etatExterne || []" :key="c.id"><i :style="{ background: c.couleur }"></i>{{ c.nom }} (lecture seule)</span>
      <span v-if="voirProjets"><i class="projet"></i>Planning d'un projet (cliquer pour l'ouvrir)</span>
    </div>

    <div v-if="detail" class="voile" @mousedown.self="detail = null">
      <div class="modale detail">
        <div class="cal-nom small"><i :style="{ background: calendrierDe(detail.calId)?.couleur }"></i>{{ calendrierDe(detail.calId)?.nom }} — lecture seule</div>
        <h2>{{ detail.titre }}</h2>
        <p>{{ fmtDetail(detail) }}</p>
        <p v-if="detail.lieu">📍 {{ detail.lieu }}</p>
        <p v-if="detail.notes" class="pre small">{{ detail.notes }}</p>
        <p class="small muted">Ce rendez-vous vient de votre calendrier en ligne : modifiez-le dans l'app Calendrier, il sera mis à jour ici à la prochaine synchronisation.</p>
        <div class="actions"><button class="btn primaire" @click="detail = null">Fermer</button></div>
      </div>
    </div>

    <AgendaEditeur v-if="edition" :key="edition.id || 'nouveau'" :rdv="edition" @enregistrer="enregistrer" @supprimer="supprimer" @dupliquer="dupliquer" @fermer="fermer" />
  </div>
</template>

<style scoped>
.entete { margin-bottom: 12px; }
.entete h1 { margin-bottom: 4px; }
.barre-outils { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.bascule { display: inline-flex; gap: 6px; align-items: center; }
.bascule input { width: auto; }
.prochains { padding: 10px 14px; margin-bottom: 14px; }
.prochains h3 { margin: 0 0 6px; font-size: 13.5px; }
.rdv { display: flex; align-items: baseline; gap: 10px; width: 100%; text-align: left; background: none; border: 0; padding: 5px 0; font: inherit; color: inherit; cursor: pointer; border-top: 1px solid var(--line); }
.rdv:first-of-type { border-top: 0; }
.rdv:hover span:first-of-type { color: var(--accent); }
.rdv i { width: 9px; height: 9px; border-radius: 3px; flex: none; align-self: center; }
.rdv b { white-space: nowrap; min-width: 150px; font-weight: 600; }
.cal { padding: 14px; }
.legende { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; color: var(--muted); }
.legende i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
.legende i.projet { border: 2px solid var(--muted); background: transparent; }
.etat-externe { display: flex; flex-direction: column; gap: 3px; margin: -4px 2px 12px; color: var(--muted); }
.etat-externe i { display: inline-block; width: 9px; height: 9px; border-radius: 3px; margin-right: 6px; }
.etat-externe .ko { color: var(--warn); }
.detail { width: min(480px, 100%); }
.detail h2 { margin: 4px 0 8px; }
.cal-nom { color: var(--muted); }
.cal-nom i { display: inline-block; width: 9px; height: 9px; border-radius: 3px; margin-right: 6px; }
.pre { white-space: pre-wrap; }
:deep(.evt-externe) { background-image: repeating-linear-gradient(135deg, transparent 0 6px, rgba(255, 255, 255, 0.14) 6px 12px); }
:deep(.evt-option) { background-image: repeating-linear-gradient(135deg, transparent 0 5px, rgba(127, 127, 127, 0.22) 5px 9px) !important; border-style: dashed !important; border-width: 1.5px !important; }
:deep(.evt-projet) { opacity: 0.75; border-width: 1px 1px 1px 4px !important; }
:deep(.evt-projet .evt-titre) { font-weight: 500; }
</style>
