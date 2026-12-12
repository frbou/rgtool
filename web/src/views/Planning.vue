<script setup>
import { soutien } from '../soutien.js'
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FullCalendar from '@fullcalendar/vue3'
import timeGridPlugin from '@fullcalendar/timegrid'
import dayGridPlugin from '@fullcalendar/daygrid'
import listPlugin from '@fullcalendar/list'
import interactionPlugin from '@fullcalendar/interaction'
import frLocale from '@fullcalendar/core/locales/fr'
import { state, isoLocal, ajouterJours } from '../state.js'
import { personnes, nomComplet } from '../annuaire.js'
import { agregePlanning, chargerPlanningsAgreges, calculerControles, couleurType, fmtH, fmtHeureCourt, isoMinute, ensembleEmbauches, deplacerEvenement, estCopie, niveauDuree } from '../planning.js'
import { agrege, chargerEquipesAgregees } from '../annuaire.js'
import Frise from '../components/Frise.vue'
import { opportunites, datesEnOption, etape } from '../bureau.js'
import { imprimerPaysage, imprimerCalendrier } from '../impression.js'

const route = useRoute()
const router = useRouter()
const vue = computed({
  get: () => route.query.vue || 'projets',
  set: (v) => router.replace({ query: { ...route.query, vue: v } }),
})

const calendrier = ref(null)
const zoneFrise = ref(null)
const fmtImpr = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
function imprimer() {
  if (vue.value === 'calendrier') imprimerCalendrier(calendrier.value.getApi())
  else imprimerPaysage({ cible: zoneFrise.value?.querySelector('.frise') })
}

onMounted(() => Promise.all([chargerPlanningsAgreges(), chargerEquipesAgregees(), personnes.etat.charge ? null : personnes.charger(), opportunites.etat.charge ? null : opportunites.charger()]))

// Dates en option des pistes du Bureau (prospection, booking, avant-projets), hachurées
let voirOptionsInitial = true
try {
  voirOptionsInitial = localStorage.getItem('rg-planning-options') !== 'non'
} catch {}
const voirOptions = ref(voirOptionsInitial)
const basculerOptions = () => {
  voirOptions.value = !voirOptions.value
  try {
    localStorage.setItem('rg-planning-options', voirOptions.value ? 'oui' : 'non')
  } catch {}
}
const options = computed(() => (voirOptions.value ? datesEnOption() : []))
const fmtCourt = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
const lignesOptions = computed(() => {
  const parOpp = new Map()
  for (const x of options.value) {
    if (!parOpp.has(x.o.id)) parOpp.set(x.o.id, { o: x.o, l: [] })
    parOpp.get(x.o.id).l.push(x)
  }
  return [...parOpp.values()].map(({ o, l }) => ({
    cle: 'opp:' + o.id,
    label: '▨ ' + o.titre,
    sous: `Option · ${o.type} · ${etape(o.etape).label}`,
    couleur: etape(o.etape).couleur,
    barres: l.map((x) => ({ debut: x.d.debut, fin: x.fin, couleur: etape(o.etape).couleur, option: true, titre: `Option : ${o.titre}\n${fmtCourt(x.d.debut)}${x.fin !== x.d.debut ? ' → ' + fmtCourt(x.fin) : ''}${x.d.libelle ? ' — ' + x.d.libelle : ''}` })),
    marques: [],
  }))
})
const ouvrirPiste = (id) => router.push({ path: '/bureau/prospection', query: { piste: id } })
const clicLigne = (l) => (l.cle.startsWith('opp:') ? ouvrirPiste(l.cle.slice(4)) : router.push(`/projets/${l.cle}/planning`))

const sources = computed(() => agregePlanning.sources.filter((s) => s.statut !== 'Archivé'))
const controles = computed(() => calculerControles(agregePlanning.sources, { embauches: ensembleEmbauches(agrege.equipes) }))

// --- Fenêtre de la frise ---
const lundi = (iso) => {
  const d = new Date(iso + 'T12:00')
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return isoLocal(d)
}
const debut = ref(ajouterJours(lundi(isoLocal()), -7))
const duree = ref(92)
const largeur = computed(() => (duree.value > 120 ? 8 : duree.value > 40 ? 16 : 30))
const finFenetre = computed(() => ajouterJours(debut.value, duree.value - 1))
const decaler = (sens) => (debut.value = ajouterJours(debut.value, sens * Math.round(duree.value / 3)))

const fmtJour = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })

// --- Frise des projets ---
const lignesProjets = computed(() =>
  sources.value
    .slice()
    .sort((a, b) => (a.debut || '9999').localeCompare(b.debut || '9999'))
    .map((s) => {
      const parJour = new Map()
      for (const e of s.doc.items || []) {
        const j = e.debut.slice(0, 10)
        if (!parJour.has(j)) parJour.set(j, [])
        parJour.get(j).push(e)
      }
      const marques = [...parJour].map(([jour, evts]) => {
        evts.sort((a, b) => a.debut.localeCompare(b.debut))
        return {
          jour,
          parts: [...new Set(evts.filter((e) => e.type !== 'Repas').map((e) => couleurType(e.type)))].slice(0, 3),
          titre: fmtJour(jour) + '\n' + evts.map((e) => `${fmtHeureCourt(e.debut)} ${e.titre}`).join('\n'),
          alerte: evts.some((e) => controles.value.parEvenement.has(s.cle + '/' + e.id)),
        }
      })
      return {
        cle: s.cle,
        label: s.nom,
        sous: [s.statut, (s.doc.items || []).length + ' événement(s)'].join(' · '),
        couleur: s.couleur,
        barres: s.debut ? [{ debut: s.debut, fin: s.fin || s.debut, couleur: s.couleur, titre: s.nom }] : [],
        marques: marques.filter((m) => m.parts.length),
      }
    }),
)

// --- Frise des personnes ---
const lignesPersonnes = computed(() => {
  const parP = new Map()
  for (const s of sources.value) {
    for (const e of s.doc.items || []) {
      const j = e.debut.slice(0, 10)
      if (j < debut.value || j > finFenetre.value) continue
      for (const pid of e.convoques || []) {
        if (!parP.has(pid)) parP.set(pid, new Map())
        const jours = parP.get(pid)
        if (!jours.has(j)) jours.set(j, [])
        jours.get(j).push({ e, s })
      }
    }
  }
  const out = []
  for (const [pid, jours] of parP) {
    const p = personnes.trouver(pid)
    out.push({
      cle: pid,
      label: nomComplet(p),
      sous: `${jours.size} jour(s) convoqué(e)` + (p?.metiers?.[0] ? ' · ' + p.metiers[0] : ''),
      marques: [...jours].map(([jour, liste]) => {
        liste.sort((a, b) => a.e.debut.localeCompare(b.e.debut))
        return {
          jour,
          parts: [...new Set(liste.map((x) => x.s.couleur))],
          titre: fmtJour(jour) + '\n' + liste.map((x) => `${fmtHeureCourt(x.e.debut)}–${fmtHeureCourt(x.e.fin)} ${x.e.titre} (${x.s.nom})`).join('\n'),
          alerte: liste.some((x) => (controles.value.parEvenement.get(x.s.cle + '/' + x.e.id) || []).some((m) => m.pid === pid)),
          cible: liste[0],
        }
      }),
    })
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, 'fr'))
})

// --- Calendrier de tous les projets ---
const optionsCal = computed(() => ({
  plugins: [timeGridPlugin, dayGridPlugin, listPlugin, interactionPlugin],
  locale: frLocale,
  initialView: 'dayGridMonth',
  editable: true, // événements des projets seulement (les options des pistes sont figées)
  snapDuration: '00:15:00',
  headerToolbar: { left: 'prev,next today', center: 'title', right: 'timeGridWeek,dayGridMonth,listMonth' },
  buttonText: { listMonth: 'liste' },
  allDaySlot: true,
  allDayText: 'options',
  slotMinTime: '06:00:00',
  eventMinHeight: 4, // FullCalendar étire les événements courts (15 px par défaut) et les croit alors en chevauchement : un quart d'heure suivi d'un autre événement passait en côte à côte
  slotMaxTime: '27:00:00',
  scrollTime: '08:00:00',
  height: 'auto',
  dayMaxEvents: 4,
  eventTimeFormat: { hour: 'numeric', minute: '2-digit', meridiem: false },
  events: [
    ...sources.value.flatMap((s) =>
      (s.doc.items || [])
        .filter((e) => e.type !== 'Repas')
        .map((e) => ({ id: s.cle + '/' + e.id, title: `${e.titre} · ${s.nom}`, start: e.debut, end: e.fin, backgroundColor: s.couleur, borderColor: s.couleur, extendedProps: { s, e } })),
    ),
    ...options.value.map((x) => ({
      id: 'opt/' + x.o.id + '/' + x.d.id,
      title: `Option : ${x.o.titre}${x.d.libelle ? ' — ' + x.d.libelle : ''}`,
      start: x.d.debut,
      end: ajouterJours(x.fin, 1),
      allDay: true,
      editable: false,
      backgroundColor: 'transparent',
      borderColor: etape(x.o.etape).couleur,
      textColor: 'var(--ink)',
      classNames: ['evt-option'],
      extendedProps: { piste: x.o.id },
    })),
  ],
  eventClick: (info) => (info.event.extendedProps.piste ? ouvrirPiste(info.event.extendedProps.piste) : ouvrirEvt(info.event.extendedProps.s.cle, info.event.extendedProps.e.id)),
  eventDrop: deplace,
  eventResize: deplace,
}))
function deplace(info) {
  const { s, e } = info.event.extendedProps
  if (!s || !info.event.end) return info.revert()
  const copie = estCopie(info)
  if (copie) info.revert()
  deplacerEvenement(s.cle, e.id, isoMinute(info.event.start), isoMinute(info.event.end), { copie })
}

const ouvrirEvt = (projet, evt) => router.push({ path: `/projets/${projet}/planning`, query: { evt } })

// --- Liste des contrôles à venir ---
const alertes = computed(() => {
  const auj = isoLocal()
  const c = controles.value
  const nom = (pid) => nomComplet(personnes.trouver(pid))
  const out = []
  for (const k of c.conflits) if (k.a.e.fin.slice(0, 10) >= auj) out.push({ niveau: 'rouge', date: k.a.e.debut, texte: `${nom(k.pid)} : conflit entre « ${k.a.e.titre} » (${k.a.s.nom}) et « ${k.b.e.titre} » (${k.b.s.nom})`, x: k.a })
  for (const d of c.duree) if (d.jour >= auj) out.push({ niveau: niveauDuree(d.heures), date: d.jour, texte: `${nom(d.pid)} : ${fmtH(d.heures)} de travail le ${fmtJour(d.jour)}`, x: d.items[0] })
  for (const r of c.repos) if (isoMinute(r.fin).slice(0, 10) >= auj) out.push({ niveau: 'orange', date: isoMinute(r.deb), texte: `${nom(r.pid)} : amplitude de ${fmtH(r.amplitude)} à partir du ${fmtJour(isoMinute(r.deb).slice(0, 10))}`, x: r.items[0] })
  for (const d of c.dureeDerogation || []) if (d.jour >= auj) out.push({ niveau: 'info', date: d.jour, texte: `${nom(d.pid)} : ${fmtH(d.heures)} de travail le ${fmtJour(d.jour)}, durée portée à ${state.config.regles.dureeMaxDerogationHeures} h`, x: d.items[0] })
  for (const r of c.reposReduit || []) if (isoMinute(r.fin).slice(0, 10) >= auj) out.push({ niveau: 'info', date: isoMinute(r.deb), texte: `${nom(r.pid)} : repos réduit le ${fmtJour(isoMinute(r.deb).slice(0, 10))} (amplitude ${fmtH(r.amplitude)}), ${fmtH(r.recuperer)} à récupérer`, x: r.items[0] })
  return out.sort((a, b) => a.date.localeCompare(b.date))
})
</script>

<template>
  <div class="entete">
    <div>
      <h1>Planning général</h1>
      <p class="muted no-print">Tous les projets actifs. Les contrôles portent sur l'ensemble des convocations de chaque personne.</p>
    </div>
  </div>

  <div v-if="alertes.length" class="panneau alertes no-print">
    <h3>Contrôles à venir <span class="muted">({{ alertes.length }})</span></h3>
    <button v-for="(a, i) in alertes.slice(0, 12)" :key="i" class="alerte" @click="ouvrirEvt(a.x.s.cle, a.x.e.id)">
      <span class="ico" :class="a.niveau">!</span>{{ a.texte }}
    </button>
    <p v-if="alertes.length > 12" class="small muted">+ {{ alertes.length - 12 }} autre(s)</p>
  </div>

  <nav class="onglets no-print">
    <button :class="{ actif: vue === 'projets' }" @click="vue = 'projets'">Projets</button>
    <button :class="{ actif: vue === 'personnes' }" @click="vue = 'personnes'">Personnes</button>
    <button :class="{ actif: vue === 'calendrier' }" @click="vue = 'calendrier'">Calendrier</button>
  </nav>

  <template v-if="vue !== 'calendrier'">
    <div class="commandes no-print">
      <button class="btn" @click="decaler(-1)" aria-label="Période précédente">‹</button>
      <button class="btn" @click="debut = ajouterJours(lundi(isoLocal()), -7)">Aujourd'hui</button>
      <button class="btn" @click="decaler(1)" aria-label="Période suivante">›</button>
      <input v-model="debut" type="date" aria-label="Début de la frise" />
      <button class="btn" :class="{ actif: voirOptions }" title="Dates en option des pistes du Bureau (prospection, booking, avant-projets)" @click="basculerOptions">▨ Options{{ voirOptions ? '' : ' (masquées)' }}</button>
      <select v-model.number="duree" aria-label="Durée affichée">
        <option :value="31">1 mois</option>
        <option :value="92">3 mois</option>
        <option :value="183">6 mois</option>
      </select>
      <span class="espace"></span>
      <button class="btn" title="Imprimer la frise affichée, en paysage" @click="imprimer">Imprimer / PDF</button>
    </div>

    <div class="titre-impression"><span v-if="!soutien.actif" class="mention-rgtool">Réalisé avec RGtool</span>{{ vue === 'projets' ? 'Projets' : 'Personnes' }} · du {{ fmtImpr(debut) }} au {{ fmtImpr(ajouterJours(debut, duree - 1)) }}</div>
    <div ref="zoneFrise">
    <Frise
      v-if="vue === 'projets'"
      :debut="debut"
      :nb-jours="duree"
      :lignes="[...lignesProjets, ...lignesOptions]"
      :largeur-jour="largeur"
      @clic-ligne="clicLigne"
      @clic-marque="({ ligne }) => clicLigne(ligne)"
    />
    <Frise
      v-else
      :debut="debut"
      :nb-jours="duree"
      :lignes="lignesPersonnes"
      :largeur-jour="largeur"
      @clic-ligne="(l) => router.push(`/annuaire/${l.cle}`)"
      @clic-marque="({ marque }) => ouvrirEvt(marque.cible.s.cle, marque.cible.e.id)"
    />
    </div>
    <p v-if="vue === 'personnes' && !lignesPersonnes.length" class="muted small vide-frise">Aucune convocation sur cette période.</p>
    <p class="small muted aide no-print">
      <template v-if="vue === 'projets'">Barre hachurée (▨) : dates en option d'une piste du Bureau. Barre : période du projet. Pastilles : jours avec événements (couleur = type). Contour rouge : un contrôle signale un problème ce jour-là.</template>
      <template v-else>Pastilles : jours de convocation (couleur = projet). Contour rouge : conflit, durée ou repos à vérifier. Survolez pour le détail.</template>
    </p>
  </template>

  <div v-else class="panneau cal">
    <div class="haut-cal no-print"><button class="btn" :class="{ actif: voirOptions }" @click="basculerOptions">▨ Options{{ voirOptions ? '' : ' (masquées)' }}</button><button class="btn" title="Imprimer la période affichée, en paysage" @click="imprimer">Imprimer / PDF</button></div>
    <p class="small muted no-print">Glisser un événement pour le déplacer (autre jour ou, en vue Semaine, autre heure) · tirer son bord du bas pour la durée · ⌥ (Option) en glissant pour le copier.</p>
    <FullCalendar ref="calendrier" :options="optionsCal" />
  </div>
</template>

<style scoped>
.entete { margin-bottom: 16px; }
.entete p { margin: 4px 0 0; }
.onglets { display: flex; gap: 2px; border-bottom: 1px solid var(--line); margin-bottom: 14px; }
.onglets button { background: none; border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; padding: 9px 14px; font: inherit; color: var(--muted); cursor: pointer; }
.onglets button.actif { color: var(--ink); border-bottom-color: var(--accent); font-weight: 600; }
.commandes { display: flex; gap: 6px; margin-bottom: 12px; align-items: center; }
.espace { flex: 1; }
.commandes input { width: 160px; }
.commandes select { width: 110px; }
.aide { margin-top: 10px; }
.vide-frise { margin-top: 10px; }
.cal { padding: 14px; }
.haut-cal { margin-bottom: 8px; display: flex; gap: 6px; }
.btn.actif { background: var(--soft); }
:deep(.evt-option) { background-image: repeating-linear-gradient(135deg, transparent 0 5px, rgba(127, 127, 127, 0.22) 5px 9px) !important; border-style: dashed !important; border-width: 1.5px !important; font-weight: 600; }
.alertes { padding: 10px 14px; margin-bottom: 16px; border-color: #e7c07a; }
.alertes h3 { margin: 0 0 6px; }
.alerte { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; background: none; border: 0; padding: 5px 0; font: inherit; color: inherit; cursor: pointer; }
.alerte:hover { color: var(--accent); }
.ico { width: 18px; height: 18px; border-radius: 50%; display: inline-grid; place-items: center; font-size: 11px; font-weight: 800; color: #fff; flex: none; }
.ico.rouge { background: var(--err); }
.ico.orange { background: var(--warn); }
.ico.info { background: var(--muted); }
</style>
