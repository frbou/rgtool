<script setup>
import { computed, ref, watch } from 'vue'
import { state, isoLocal, ajouterJours } from '../state.js'
import { nomComplet, lieux, structures } from '../annuaire.js'
import { serviceDe, nomsServices, horsTravail, couleurType, fmtHeureCourt, fmtFinCourt, nomLieuEvenement } from '../planning.js'
import { telecharger, nomFichier } from '../exports.js'
import { classeur, TYPE_XLSX } from '../xlsx.js'
import { feuillesJournee } from '../exportsExcel.js'

// Planning d'une journée, une colonne par service (plateau, lumière, son…).
// Chaque événement apparaît dans la colonne de chaque service dont au moins
// une personne est convoquée, avec les noms concernés.
const props = defineProps({
  projet: Object,
  evenements: Array,
  equipe: Array, // [{ a, p }]
})
const emit = defineEmits(['ouvrir'])

// Jour affiché : premier jour à venir avec des événements, sinon début du projet
function jourParDefaut() {
  const auj = isoLocal()
  const dates = [...new Set(props.evenements.map((e) => e.debut.slice(0, 10)))].sort()
  return dates.find((d) => d >= auj) || dates[0] || props.projet.debut || auj
}
const jour = ref(jourParDefaut())
watch(() => props.projet.id, () => (jour.value = jourParDefaut()))
const joursAvecEvts = computed(() => [...new Set(props.evenements.map((e) => e.debut.slice(0, 10)))].sort())
const precedent = computed(() => [...joursAvecEvts.value].reverse().find((d) => d < jour.value))
const suivant = computed(() => joursAvecEvts.value.find((d) => d > jour.value))

const fmtJour = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

// Service de chaque membre
const serviceMembre = computed(() => new Map(props.equipe.map((x) => [x.p.id, x.accueilli ? x.groupe : serviceDe(x.a, x.p)])))
const colonnes = computed(() => {
  const presents = new Set(serviceMembre.value.values())
  const connus = nomsServices()
  // services de l'équipe embauchée, puis une colonne par compagnie accueillie
  return [...connus.filter((n) => presents.has(n)), ...[...presents].filter((n) => !connus.includes(n))]
})

const evtsJour = computed(() => props.evenements.filter((e) => e.debut.slice(0, 10) === jour.value).sort((a, b) => a.debut.localeCompare(b.debut)))

// Heures en décimal depuis minuit du jour affiché (> 24 si le lendemain)
const h = (iso) => (new Date(iso) - new Date(jour.value + 'T00:00')) / 3600000
const plage = computed(() => {
  const debuts = evtsJour.value.map((e) => h(e.debut))
  const fins = evtsJour.value.map((e) => h(e.fin))
  return {
    min: Math.min(8, Math.floor(Math.min(...debuts, 24))),
    max: Math.max(20, Math.ceil(Math.max(...fins, 0))),
  }
})
const PX = 46 // pixels par heure
const heures = computed(() => Array.from({ length: plage.value.max - plage.value.min + 1 }, (_, i) => plage.value.min + i))

// Blocs par colonne, avec répartition en voies quand des événements se chevauchent
const blocs = computed(() => {
  const out = {}
  for (const col of colonnes.value) {
    const items = []
    for (const e of evtsJour.value) {
      const ids = (e.convoques || []).filter((id) => serviceMembre.value.get(id) === col)
      if (!ids.length) continue
      items.push({ e, ids, deb: h(e.debut), fin: Math.max(h(e.fin), h(e.debut) + 0.25) })
    }
    // voies
    const voies = []
    for (const it of items) {
      let v = voies.findIndex((finVoie) => finVoie <= it.deb + 1e-9)
      if (v < 0) {
        v = voies.length
        voies.push(0)
      }
      voies[v] = it.fin
      it.voie = v
    }
    for (const it of items) {
      const chevauchants = items.filter((o) => o.deb < it.fin && o.fin > it.deb)
      it.nbVoies = Math.max(...chevauchants.map((o) => o.voie)) + 1
    }
    out[col] = items
  }
  return out
})
const effectif = (col) => new Set((blocs.value[col] || []).filter((b) => !horsTravail(b.e)).flatMap((b) => b.ids)).size
const nomCourt = (id) => {
  const p = props.equipe.find((x) => x.p.id === id)?.p
  return p ? [p.prenom, p.nom ? p.nom[0] + '.' : ''].filter(Boolean).join(' ') : '?'
}
const lieuNom = (id) => (id ? lieux.trouver(id)?.nom || '' : '')
const style = (b) => ({
  top: (b.deb - plage.value.min) * PX + 'px',
  height: Math.max(20, (b.fin - b.deb) * PX - 2) + 'px',
  left: `calc(${(100 / b.nbVoies) * b.voie}% + 2px)`,
  width: `calc(${100 / b.nbVoies}% - 4px)`,
  borderLeftColor: couleurType(b.e.type),
})
const fin = (e) => fmtFinCourt(e.debut, e.fin)
// Excel : onglet Événements (un par ligne, corps de métier et noms) + onglet Planning (quart d'heure par ligne, voies comme à l'écran)
function exporterExcel() {
  const cie = (e) => (e.structureId ? structures.trouver(e.structureId)?.nom : '')
  const evenements = evtsJour.value.map((e) => ({
    debut: fmtHeureCourt(e.debut),
    fin: fin(e),
    titre: [e.titre, cie(e)].filter(Boolean).join(' · '),
    type: e.type,
    lieu: nomLieuEvenement(e),
    corps: colonnes.value.filter((c) => (blocs.value[c] || []).some((b) => b.e.id === e.id)).join(', '),
    noms: (e.convoques || []).map(nomCourt).join(', '),
    notes: e.notes || '',
  }))
  const cols = colonnes.value.map((c) => ({
    nom: c + (effectif(c) ? ` (${effectif(c)} pers.)` : ''),
    blocs: (blocs.value[c] || []).map((b) => ({
      deb: b.deb,
      fin: b.fin,
      voie: b.voie,
      nbVoies: b.nbVoies,
      repas: horsTravail(b.e),
      couleur: couleurType(b.e.type),
      texte: [`${fmtHeureCourt(b.e.debut)}–${fin(b.e)} ${b.e.titre}`, cie(b.e), b.ids.map(nomCourt).join(', '), nomLieuEvenement(b.e)].filter(Boolean).join('\n'),
    })),
  }))
  const jt = fmtJour(jour.value)
  const f = feuillesJournee({ projet: props.projet, jourTexte: jt.charAt(0).toUpperCase() + jt.slice(1), evenements, colonnes: cols, plage: plage.value })
  telecharger(nomFichier(`Journee ${jour.value} ${props.projet.nom || ''}`) + '.xlsx', classeur(f), TYPE_XLSX)
}
// Impression en paysage : règle @page ajoutée le temps de l'impression
function imprimer() {
  const st = document.createElement('style')
  st.textContent = '@page { size: A4 landscape; margin: 8mm; }'
  document.head.appendChild(st)
  window.print()
  setTimeout(() => st.remove(), 1000)
}
</script>

<template>
  <div class="journee">
    <div class="commandes no-print">
      <button class="btn" :disabled="!precedent" title="Jour précédent avec des événements" @click="jour = precedent">‹</button>
      <input v-model="jour" type="date" aria-label="Jour affiché" />
      <button class="btn" :disabled="!suivant" title="Jour suivant avec des événements" @click="jour = suivant">›</button>
      <button class="btn discret" @click="jour = ajouterJours(jour, -1)">Veille</button>
      <button class="btn discret" @click="jour = ajouterJours(jour, 1)">Lendemain</button>
      <span class="espace"></span>
      <button class="btn" :disabled="!evtsJour.length || !colonnes.length" title="Classeur Excel : onglet Événements et onglet Planning" @click="exporterExcel">⇩ Excel</button>
      <button class="btn" @click="imprimer">Imprimer / PDF</button>
    </div>

    <div class="titre-jour">
      <h2 class="cap">{{ fmtJour(jour) }}</h2>
      <span class="muted small">{{ projet.nom }} · planning par corps de métier<span class="imprime-seul"> · {{ state.config.identite?.nom }}</span></span>
    </div>

    <p v-if="!colonnes.length" class="panneau vide">L'équipe du projet est vide : ajoutez des personnes dans l'onglet Équipe.</p>
    <p v-else-if="!evtsJour.length" class="panneau vide">Aucun événement ce jour-là.</p>

    <div v-else class="grille-jour" :style="{ '--nb': colonnes.length }">
      <div class="entete-h"></div>
      <div v-for="c in colonnes" :key="c" class="entete-col">
        {{ c }}<span class="nb">{{ effectif(c) ? effectif(c) + ' pers.' : '—' }}</span>
      </div>

      <div class="axe" :style="{ height: (plage.max - plage.min) * PX + 'px' }">
        <span v-for="x in heures" :key="x" class="heure" :style="{ top: (x - plage.min) * PX + 'px' }">{{ x % 24 }} h</span>
      </div>
      <div v-for="c in colonnes" :key="c" class="colonne" :style="{ height: (plage.max - plage.min) * PX + 'px' }">
        <div v-for="x in heures" :key="x" class="ligne-h" :style="{ top: (x - plage.min) * PX + 'px' }"></div>
        <button
          v-for="b in blocs[c]"
          :key="b.e.id"
          class="bloc"
          :class="{ repas: horsTravail(b.e), court: b.fin - b.deb < 1 }"
          :style="style(b)"
          :title="[b.e.titre, fmtHeureCourt(b.e.debut) + '–' + fin(b.e), nomLieuEvenement(b.e), b.ids.map(nomCourt).join(', '), b.e.notes].filter(Boolean).join('\n')"
          @click="emit('ouvrir', b.e)"
        >
          <span class="t"><b>{{ fmtHeureCourt(b.e.debut) }}–{{ fin(b.e) }}</b> {{ b.e.titre }}</span>
          <span v-if="b.e.structureId" class="cie">{{ structures.trouver(b.e.structureId)?.nom }}</span>
          <span class="n">{{ b.ids.map(nomCourt).join(', ') }}</span>
          <span v-if="nomLieuEvenement(b.e)" class="l">{{ nomLieuEvenement(b.e) }}</span>
        </button>
      </div>
    </div>

    <p class="small muted no-print aide">
      Un événement apparaît dans chaque corps de métier dont au moins une personne est convoquée, avec les noms concernés.
      Le service d'une personne vient de sa fonction sur le projet (onglet Équipe), sinon de son premier métier ; les regroupements se règlent dans Paramètres → Services.
    </p>
  </div>
</template>

<style scoped>
.commandes { display: flex; gap: 6px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; }
.commandes input { width: 160px; }
.espace { flex: 1; }
.titre-jour { display: flex; align-items: baseline; gap: 12px; margin-bottom: 10px; }
.titre-jour h2 { margin: 0; }
.cap::first-letter { text-transform: uppercase; }
.imprime-seul { display: none; }
.grille-jour { display: grid; grid-template-columns: 44px repeat(var(--nb), minmax(130px, 1fr)); background: var(--panel); border: 1px solid var(--line); border-radius: 8px; overflow-x: auto; }
.entete-h, .entete-col { position: sticky; top: 0; z-index: 2; background: var(--soft); border-bottom: 1px solid var(--line); }
.entete-col { padding: 8px 10px; font-weight: 600; font-size: 13px; border-left: 1px solid var(--line); display: flex; justify-content: space-between; gap: 6px; }
.nb { font-weight: 400; color: var(--muted); font-size: 12px; white-space: nowrap; }
.axe { position: relative; }
.heure { position: absolute; right: 6px; transform: translateY(-50%); font-size: 11px; color: var(--muted); }
.heure:first-child { transform: none; }
.colonne { position: relative; border-left: 1px solid var(--line); }
.ligne-h { position: absolute; left: 0; right: 0; border-top: 1px solid var(--line); opacity: 0.6; }
.bloc { position: absolute; display: flex; flex-direction: column; gap: 1px; overflow: hidden; text-align: left; background: var(--panel); border: 1px solid var(--line); border-left: 4px solid; border-radius: 5px; padding: 3px 6px; font: inherit; font-size: 12px; line-height: 1.25; color: inherit; cursor: pointer; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06); z-index: 1; }
.bloc:hover { border-color: var(--muted); z-index: 3; }
.bloc.repas { background: var(--soft); opacity: 0.75; }
.bloc .t { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bloc .cie { font-size: 11px; font-weight: 600; color: var(--accent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bloc .n { color: var(--ink); font-size: 11.5px; }
.bloc .l { color: var(--muted); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bloc.court { flex-direction: row; gap: 6px; align-items: baseline; }
.bloc.court .l { display: none; }
.aide { margin-top: 10px; }
@media print {
  .imprime-seul { display: inline; }
  .grille-jour { border-color: #bbb; overflow: visible; }
  .grille-jour { grid-template-columns: 34px repeat(var(--nb), 1fr); }
  .bloc { box-shadow: none; -webkit-print-color-adjust: exact; print-color-adjust: exact; font-size: 9pt; }
  .bloc .t { white-space: normal; }
}
</style>
