<script setup>
// Gantt de la to-do d'un projet (onglet Gantt, à côté des phases) : une ligne par tâche, regroupées par phase.
// Barre = durée finissant à l'échéance (un jour sans durée) ; jalon (t.jalon) = losange ◆. Glisser la barre la déplace, tirer un bord
// change la durée ; un clic sur une ligne sans échéance pose l'échéance à ce jour.
import { computed, ref, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { modifierTache, trier, ui } from '../taches.js'
import { state, isoLocal } from '../state.js'
import { phasesDe, phaseDe } from '../phases.js'
import { barre, dureeDe, patchGlisser, plageGantt, etenduePhase, ecartJours, plusJours, semaineISO, reunionsGantt } from '../gantt.js'
import { useRouter } from 'vue-router'
import TacheLigne from './TacheLigne.vue'
import { telecharger, nomFichier } from '../exports.js'
import { classeur, TYPE_XLSX } from '../xlsx.js'
import { feuillesGantt } from '../exportsExcel.js'

const props = defineProps({
  liste: Array, // [{ t, s }]
  projet: Object, // { id, nom, debut, fin, reunions (événements du planning) }
  responsables: { type: Array, default: () => [] },
})
const aujourdhui = isoLocal()
// Les jours s'étirent sur toute la largeur, sans descendre sous JOUR_MIN px (au-delà : défilement)
const JOUR_MIN = 22
const largeurDispo = ref(0)
const px = computed(() => Math.max(JOUR_MIN, largeurDispo.value / nbJours.value || JOUR_MIN))

const COULEURS = { etude: '#8e44ad', preparation: '#1f5fa8', exploitation: '#b8452f', bilan: '#2e7d4f' }
const couleurPhase = (id) => COULEURS[id] || '#546e7a'

// Réunions du planning : une ligne en tête, un repère par jour (clic → l'événement dans le planning)
const reunions = computed(() => reunionsGantt(props.projet?.reunions))
const router = useRouter()
const ouvrirReunion = (r) => props.projet?.id && router.push({ path: `/projets/${props.projet.id}/planning`, query: { evt: r.items[0].id } })
const texteReunion = (r) => {
  const j = new Date(r.jour + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  return j + '\n' + r.items.map((x) => `${x.heure}${x.fin ? '–' + x.fin : ''} ${x.titre}`).join('\n') + '\n(clic : ouvrir dans le planning)'
}
const plage = computed(() => plageGantt(props.liste.map((x) => x.t), { debut: props.projet?.debut, fin: props.projet?.fin, aujourdhui, autres: reunions.value.map((r) => r.jour) }) || { du: plusJours(aujourdhui, -3), au: plusJours(aujourdhui, 30) })
const nbJours = computed(() => ecartJours(plage.value.du, plage.value.au) + 1)
const largeur = computed(() => Math.max(nbJours.value * px.value, largeurDispo.value))
const xDe = (d) => ecartJours(plage.value.du, d) * px.value

// Lignes : par phase (ordre des phases), tâches avec échéance triées par début, puis sans échéance
const groupes = computed(() =>
  phasesDe(state.config)
    .map((p) => {
      const l = props.liste.filter((x) => phaseDe(x.t, state.config) === p.id)
      const avec = l.filter((x) => x.t.echeance).sort((a, b) => barre(a.t).debut.localeCompare(barre(b.t).debut) || trier(a, b))
      const sans = l.filter((x) => !x.t.echeance).sort(trier)
      return { ...p, lignes: [...avec, ...sans], etendue: etenduePhase(l.map((x) => x.t)) }
    })
    .filter((g) => g.lignes.length),
)

// En-tête : mois, et jours (numéros si la place le permet, lundis sinon)
const mois = computed(() => {
  const out = []
  for (let i = 0; i < nbJours.value; i++) {
    const d = plusJours(plage.value.du, i)
    const m = d.slice(0, 7)
    if (!out.length || out.at(-1).m !== m) out.push({ m, x: i * px.value, n: 0, label: new Date(d + 'T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) })
    out.at(-1).n++
  }
  return out
})
const jours = computed(() => {
  const out = []
  for (let i = 0; i < nbJours.value; i++) {
    const d = plusJours(plage.value.du, i)
    const dt = new Date(d + 'T12:00')
    const we = dt.getDay() === 0 || dt.getDay() === 6
    const lundi = dt.getDay() === 1
    out.push({ d, x: i * px.value, we, lundi, num: dt.getDate(), lettre: LETTRES[dt.getDay()] })
  }
  return out
})
// Semaines (lundi → dimanche), numéro ISO ; la première et la dernière peuvent être coupées
const semaines = computed(() => {
  const out = []
  for (const j of jours.value) {
    if (!out.length || j.lundi) out.push({ d: j.d, x: j.x, n: 0, num: semaineISO(j.d) })
    out.at(-1).n++
  }
  return out
})
const LETTRES = ['D', 'L', 'M', 'M', 'J', 'V', 'S']

// --- Glisser ---
const glisse = ref(null) // { x, mode, depart, dj, bouge }
function commencer(e, x, mode) {
  if (e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  e.currentTarget.setPointerCapture?.(e.pointerId)
  glisse.value = { x, mode, depart: e.clientX, dj: 0, bouge: false }
}
function bouger(e) {
  const g = glisse.value
  if (!g) return
  const dj = Math.round((e.clientX - g.depart) / px.value)
  if (dj !== g.dj) {
    g.dj = dj
    g.bouge = true
  }
}
function finir() {
  const g = glisse.value
  glisse.value = null
  if (!g) return
  if (!g.bouge || !g.dj) {
    if (g.mode === 'deplacer') ui.ouverte = ui.ouverte === g.x.t.id ? null : g.x.t.id
    return
  }
  const patch = patchGlisser(g.x.t, g.dj, g.mode)
  if (patch) modifierTache(g.x.s.cle, g.x.t.id, patch)
}
// Aperçu pendant le glisser
function barreAffichee(x) {
  const g = glisse.value
  if (g && g.x.t.id === x.t.id && g.dj) {
    const p = patchGlisser(x.t, g.dj, g.mode)
    if (p) return barre({ ...x.t, ...p })
  }
  return barre(x.t)
}
function style(x) {
  const b = barreAffichee(x)
  if (!b) return null
  return { left: xDe(b.debut) + 'px', width: (b.jalon ? px.value : (ecartJours(b.debut, b.fin) + 1) * px.value) + 'px' }
}
// Ligne sans échéance : clic dans la grille → échéance à ce jour
function poserEcheance(e, x) {
  if (x.t.echeance) return
  const r = e.currentTarget.getBoundingClientRect()
  const i = Math.floor((e.clientX - r.left) / px.value)
  modifierTache(x.s.cle, x.t.id, { echeance: plusJours(plage.value.du, Math.max(0, i)) })
}
const infobulle = (x) => {
  const b = barre(x.t)
  if (!b) return `${x.t.titre} — sans échéance : cliquez dans la ligne pour la placer`
  const f = (d) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
  return `${x.t.titre} — ${b.jalon ? 'jalon le ' + f(b.fin) : `${f(b.debut)} → ${f(b.fin)} (${dureeDe(x.t) || 1} j)`}`
}
// Ouvert sur aujourd'hui (un peu avant), et après un changement d'échelle
const frise = ref(null)
const centrer = () => nextTick(() => frise.value && (frise.value.scrollLeft = Math.max(0, xDe(aujourdhui) - 7 * px.value - 40)))
let obs = null
onMounted(() => {
  largeurDispo.value = frise.value?.clientWidth || 0
  obs = new ResizeObserver(() => (largeurDispo.value = frise.value?.clientWidth || 0))
  if (frise.value) obs.observe(frise.value)
  centrer()
})
onBeforeUnmount(() => obs?.disconnect())
const enRetard = (x) => x.t.statut !== 'fait' && x.t.echeance && x.t.echeance < aujourdhui
const ouverte = computed(() => props.liste.find((x) => x.t.id === ui.ouverte))
// Excel : onglet Tâches (tableau) + onglet Gantt (un jour par colonne), mêmes phases et même période qu'à l'écran
function exporterExcel() {
  const phases = groupes.value.map((g) => ({ nom: g.nom, couleur: couleurPhase(g.id), taches: g.lignes.map((x) => x.t) }))
  const f = feuillesGantt({ projet: props.projet || {}, phases, plage: plage.value, aujourdhui, reunions: reunions.value })
  telecharger(nomFichier('Gantt ' + (props.projet?.nom || 'projet')) + '.xlsx', classeur(f), TYPE_XLSX)
}
</script>

<template>
  <div class="gantt-bloc">
    <div class="outils-gantt">
      <span class="legende small muted"><span class="pastille we"></span> week-end · <span class="pastille projet"></span> dates du projet · <span class="pastille auj"></span> aujourd'hui · ◆ jalon<template v-if="reunions.length"> · <span class="pastille reu"></span> réunion du planning</template></span>
      <button type="button" class="btn discret" title="Classeur Excel : onglet Tâches et onglet Gantt" @click="exporterExcel">⇩ Excel</button>
    </div>
    <div class="gantt panneau" @pointermove="bouger" @pointerup="finir" @pointercancel="glisse = null">
      <div class="etiquettes">
        <div class="tete"></div>
        <div v-if="reunions.length" class="ligne reunions-lbl"><b>Réunions</b> <span class="small muted">{{ reunions.reduce((n, r) => n + r.items.length, 0) }}</span></div>
        <template v-for="g in groupes" :key="g.id">
          <div class="ligne phase" :style="{ '--c': couleurPhase(g.id) }"><b>{{ g.nom }}</b> <span class="small muted">{{ g.lignes.length }}</span></div>
          <button v-for="x in g.lignes" :key="x.t.id" type="button" class="ligne etiquette" :class="{ fait: x.t.statut === 'fait', retard: enRetard(x), choisie: ui.ouverte === x.t.id }" :title="infobulle(x)" @click="ui.ouverte = ui.ouverte === x.t.id ? null : x.t.id">
            <span v-if="x.t.priorite === 1 && x.t.statut !== 'fait'" class="drapeau">!</span>{{ x.t.titre }}
          </button>
        </template>
      </div>
      <div ref="frise" class="frise">
        <div class="g-grille" :style="{ width: largeur + 'px' }">
          <div class="tete">
            <div class="mois">
              <span v-for="m in mois" :key="m.m" :style="{ left: m.x + 'px', width: m.n * px + 'px' }">{{ m.label }}</span>
            </div>
            <div class="semaines">
              <span v-for="s in semaines" :key="s.d" :style="{ left: s.x + 'px', width: s.n * px + 'px' }">{{ s.n * px >= 34 ? 'S' + s.num : '' }}</span>
            </div>
            <div class="jours">
              <span v-for="j in jours" :key="j.d" :class="{ we: j.we, auj: j.d === aujourdhui }" :style="{ left: j.x + 'px', width: px + 'px' }"><i>{{ j.lettre }}</i>{{ j.num }}</span>
            </div>
          </div>
          <div class="fond">
            <span v-for="j in jours.filter((j) => j.we)" :key="j.d" class="we" :style="{ left: j.x + 'px', width: px + 'px' }"></span>
            <span v-for="s in semaines.slice(1)" :key="'s' + s.d" class="lundi" :style="{ left: s.x + 'px' }"></span>
            <span v-if="projet?.debut" class="periode" :style="{ left: xDe(projet.debut) + 'px', width: (ecartJours(projet.debut, projet.fin || projet.debut) + 1) * px + 'px' }"></span>
            <span class="auj" :style="{ left: xDe(aujourdhui) + px / 2 + 'px' }"></span>
          </div>
          <div v-if="reunions.length" class="ligne reunions">
            <button v-for="r in reunions" :key="r.jour" type="button" class="reunion" :style="{ left: xDe(r.jour) + 'px', width: px + 'px' }" :title="texteReunion(r)" :aria-label="texteReunion(r)" @click="ouvrirReunion(r)"><span>{{ r.items.length > 1 ? r.items.length : '' }}</span></button>
          </div>
          <template v-for="g in groupes" :key="g.id">
            <div class="ligne phase" :style="{ '--c': couleurPhase(g.id) }">
              <span v-if="g.etendue" class="etendue" :style="{ left: xDe(g.etendue.debut) + 'px', width: (ecartJours(g.etendue.debut, g.etendue.fin) + 1) * px + 'px' }"></span>
            </div>
            <div v-for="x in g.lignes" :key="x.t.id" class="ligne piste" :class="{ 'sans-date': !x.t.echeance }" @click="poserEcheance($event, x)">
              <div
                v-if="x.t.echeance"
                class="barre"
                :class="{ jalon: barreAffichee(x).jalon, fait: x.t.statut === 'fait', retard: enRetard(x), choisie: ui.ouverte === x.t.id, glisse: glisse?.x.t.id === x.t.id }"
                :style="{ ...style(x), '--c': couleurPhase(g.id) }"
                :title="infobulle(x)"
                @pointerdown="commencer($event, x, 'deplacer')"
              >
                <template v-if="!barreAffichee(x).jalon">
                  <span class="bord gauche" title="Changer la durée" @pointerdown="commencer($event, x, 'debut')"></span>
                  <span class="bord droit" title="Changer la fin et la durée" @pointerdown="commencer($event, x, 'fin')"></span>
                </template>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
    <div v-if="ouverte" class="panneau detail-gantt">
      <TacheLigne :x="ouverte" :responsables="responsables" />
    </div>
  </div>
</template>

<style scoped>
.outils-gantt { display: flex; align-items: center; gap: 4px; margin-bottom: 8px; flex-wrap: wrap; }
.legende { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; }
.pastille { display: inline-block; width: 12px; height: 10px; border-radius: 2px; }
.pastille.projet { background: color-mix(in srgb, var(--accent) 14%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent); }
.pastille.auj { width: 2px; background: var(--err); }
.gantt { display: flex; padding: 0; overflow: hidden; --h: 30px; --t: 64px; user-select: none; }
.etiquettes { flex: 0 0 260px; border-right: 1px solid var(--line); min-width: 0; }
.frise { flex: 1; min-width: 0; overflow-x: auto; }
.g-grille { position: relative; }
.tete { height: var(--t); border-bottom: 1px solid var(--line); position: relative; }
.mois, .semaines { position: relative; height: 18px; }
.jours { position: relative; height: 28px; }
.mois span, .semaines span, .jours span { position: absolute; top: 0; font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; }
.mois span { height: 18px; padding: 2px 6px; border-left: 1px solid var(--line); font-weight: 600; text-transform: capitalize; }
.semaines span { height: 18px; padding: 2px 5px; border-left: 1px solid var(--line); font-size: 10.5px; font-weight: 600; }
.jours span { display: flex; flex-direction: column; align-items: center; line-height: 1.1; padding-top: 2px; }
.jours span i { font-style: normal; font-size: 9.5px; opacity: 0.75; }
.jours span.we { background: color-mix(in srgb, var(--muted) 12%, transparent); }
.jours span.auj { color: var(--err); font-weight: 700; }
.fond { position: absolute; top: var(--t); bottom: 0; left: 0; right: 0; pointer-events: none; }
.fond .we { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--muted) 10%, transparent); }
.fond .lundi { position: absolute; top: 0; bottom: 0; width: 1px; background: color-mix(in srgb, var(--line) 80%, transparent); }
.pastille.we { background: color-mix(in srgb, var(--muted) 18%, transparent); }
.fond .periode { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--accent) 9%, transparent); border-left: 1px dashed color-mix(in srgb, var(--accent) 45%, transparent); border-right: 1px dashed color-mix(in srgb, var(--accent) 45%, transparent); }
.fond .auj { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--err); opacity: 0.7; }
.ligne { height: var(--h); border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent); position: relative; display: flex; align-items: center; }
.ligne.phase { background: color-mix(in srgb, var(--c) 8%, transparent); }
.etiquettes .ligne.phase { padding: 0 10px; gap: 6px; color: var(--c); font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.4px; }
.etiquette { width: 100%; text-align: left; background: none; border: 0; border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent); padding: 0 10px 0 18px; font: inherit; font-size: 13px; color: var(--ink); cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; line-height: var(--h); }
.etiquette:hover, .etiquette.choisie { background: var(--soft); }
.etiquette.fait { color: var(--muted); text-decoration: line-through; }
.etiquette.retard { color: var(--err); }
.drapeau { color: var(--err); font-weight: 700; margin-right: 4px; }
.etendue { position: absolute; height: 4px; bottom: 6px; background: var(--c); border-radius: 2px; opacity: 0.6; }
.piste.sans-date { cursor: copy; }
.piste.sans-date:hover { background: color-mix(in srgb, var(--accent) 5%, transparent); }
.barre { position: absolute; top: 6px; height: calc(var(--h) - 12px); background: var(--c); border-radius: 5px; cursor: grab; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2); }
.barre.glisse { cursor: grabbing; opacity: 0.85; }
.barre.fait { background: color-mix(in srgb, var(--c) 35%, var(--panel)); }
.barre.retard { outline: 2px solid var(--err); outline-offset: 1px; }
.barre.choisie { outline: 2px solid var(--ink); outline-offset: 1px; }
.barre.jalon { background: none; box-shadow: none; display: grid; place-items: center; }
.barre.jalon::before { content: ''; width: 12px; height: 12px; background: var(--c); transform: rotate(45deg); border-radius: 2px; }
.barre.jalon.fait::before { background: color-mix(in srgb, var(--c) 35%, var(--panel)); }
.bord { position: absolute; top: 0; bottom: 0; width: 7px; cursor: ew-resize; }
.bord.gauche { left: -2px; }
.bord.droit { right: -2px; }
.detail-gantt { margin-top: 10px; padding: 4px 10px; }
.ligne.reunions, .ligne.reunions-lbl { background: color-mix(in srgb, #0f7c7c 7%, transparent); }
.etiquettes .ligne.reunions-lbl { padding: 0 10px; gap: 6px; color: #0f7c7c; font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.4px; }
.reunion { position: absolute; top: 0; bottom: 0; display: grid; place-items: center; background: none; border: 0; padding: 0; cursor: pointer; }
.reunion span { min-width: 14px; height: 14px; border-radius: 7px; background: #0f7c7c; color: #fff; font-size: 9.5px; font-weight: 700; line-height: 14px; padding: 0 3px; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25); }
.reunion:hover span { outline: 2px solid var(--ink); outline-offset: 1px; }
.pastille.reu { width: 10px; background: #0f7c7c; border-radius: 50%; }
</style>
