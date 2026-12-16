<script setup>
// To-do en colonnes À faire / En cours / Fait : glisser une carte change son statut
import { computed, ref } from 'vue'
import { modifierTache, trier, ui } from '../taches.js'
import { isoLocal } from '../state.js'
import { COLONNES_KANBAN, colonnesKanban, patchColonne } from '../kanban.js'
import TacheLigne from './TacheLigne.vue'

const props = defineProps({
  liste: Array, // [{ t, s }]
  afficherSource: Boolean,
  responsables: { type: Array, default: () => [] },
})
const c = computed(() => colonnesKanban(props.liste, { trier, aujourdhui: isoLocal() }))
const voirAnciennes = ref(false)
const glisse = ref(null) // { t, s }
const survol = ref('')

function deposer(statut) {
  const x = glisse.value
  glisse.value = null
  survol.value = ''
  const patch = x && patchColonne(x.t, statut)
  if (patch) modifierTache(x.s.cle, x.t.id, patch)
}
const cartes = (v) => (v === 'fait' && voirAnciennes.value ? [...c.value.fait, ...c.value.anciennes] : c.value[v])
</script>

<template>
  <div class="kanban">
    <section
      v-for="col in COLONNES_KANBAN"
      :key="col.v"
      class="colonne"
      :class="[col.v, { survol: survol === col.v }]"
      @dragover.prevent="survol = col.v"
      @dragleave.self="survol === col.v && (survol = '')"
      @drop.prevent="deposer(col.v)"
    >
      <header><b>{{ col.label }}</b> <span class="muted small">{{ c[col.v].length }}</span></header>
      <div
        v-for="x in cartes(col.v)"
        :key="x.t.id"
        class="carte panneau"
        :class="{ glissee: glisse?.t.id === x.t.id }"
        :draggable="ui.ouverte !== x.t.id"
        @dragstart="glisse = x"
        @dragend="glisse = null; survol = ''"
      >
        <TacheLigne :x="x" :afficher-source="afficherSource" :responsables="responsables" />
      </div>
      <p v-if="!cartes(col.v).length" class="small muted vide-col">{{ col.v === 'fait' ? 'Glissez ici une tâche terminée' : '—' }}</p>
      <button v-if="col.v === 'fait' && c.anciennes.length" class="btn discret mini" @click="voirAnciennes = !voirAnciennes">
        {{ voirAnciennes ? 'Masquer les plus anciennes' : `+ ${c.anciennes.length} faite(s) il y a plus de 14 jours` }}
      </button>
    </section>
  </div>
</template>

<style scoped>
.kanban { display: grid; grid-template-columns: repeat(3, minmax(240px, 1fr)); gap: 14px; align-items: start; }
.colonne { background: var(--soft); border-radius: 10px; padding: 10px; min-height: 120px; border: 2px dashed transparent; display: flex; flex-direction: column; gap: 8px; }
.colonne.survol { border-color: var(--accent); }
.colonne header { display: flex; align-items: baseline; gap: 6px; padding: 2px 4px 4px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; }
.colonne.en_cours header b { color: var(--accent); }
.colonne.fait header b { color: var(--muted); }
.carte { padding: 2px 6px; cursor: grab; }
.carte.glissee { opacity: 0.4; }
/* Ligne de tâche en carte : titre en entier, badges et échéance dessous */
.carte :deep(.ligne) { flex-wrap: wrap; row-gap: 4px; align-items: flex-start; padding: 7px 2px; }
.carte :deep(.ligne > .titre) { flex: 1 1 calc(100% - 30px); white-space: normal; overflow: visible; }
.carte :deep(.ligne > .case) { margin-top: 2px; }
.carte :deep(.ligne > .badge:first-of-type), .carte :deep(.ligne > .badge) { margin-left: 0; }
.carte :deep(.ligne > :nth-child(n + 3)) { order: 2; }
.carte :deep(.ligne)::after { content: ''; order: 1; flex-basis: 100%; height: 0; }
.carte :deep(.ligne > .badge:not(.source):not(.encours)), .carte :deep(.ligne > .badge.source), .carte :deep(.ligne > .date) { margin-left: 0; }
.carte :deep(.ligne > :nth-child(3)) { margin-left: 28px; }
.carte :deep(.badge.source) { max-width: 160px; }
.carte :deep(.date) { min-width: 0; margin-left: auto !important; }
.colonne.en_cours :deep(.badge.encours) { display: none; }
.colonne.en_cours :deep(.badge.encours + *) { margin-left: 28px; }
.vide-col { text-align: center; margin: 8px 0; }
.mini { font-size: 12px; align-self: center; }
@media (max-width: 800px) { .kanban { grid-template-columns: 1fr; } }
</style>
