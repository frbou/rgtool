<script setup>
import { computed } from 'vue'
import { etatPointage, nomRef, reference, STATUTS_POINTAGE } from '../materiel.js'

// Une ligne de pointage (une étape) : attendu, état Bon / Manquant / Problème-abîmé, nombre concerné, remarque, ↺.
// Cellules avant le matériel : slot « avant » ; emit pointer({ statut, nb, note } | null)
const props = defineProps({ m: Object, pointages: Object, etape: String })
const emit = defineEmits(['pointer'])
const e = computed(() => etatPointage(props.m, props.pointages || {}, props.etape))
const choisir = (statut) => emit('pointer', { statut, nb: statut === 'bon' ? 0 : e.value.nb || 1 })
const nombre = (v) => emit('pointer', { statut: e.value.statut, nb: Math.max(1, Math.min(e.value.attendu, Math.round(Number(v)) || 1)) })
const noter = (note) => emit('pointer', { statut: e.value.statut, nb: e.value.nb, note })
</script>

<template>
  <tr :class="'p-' + e.etat">
    <slot name="avant" />
    <td>{{ nomRef(m.refId) }} <span class="small muted">· {{ reference(m.refId)?.famille }}</span></td>
    <td class="n"><b>{{ e.attendu }}</b></td>
    <td class="statuts">
      <div class="choix no-print">
        <button v-for="s in STATUTS_POINTAGE" :key="s.v" type="button" :class="['s-' + s.v, { actif: e.statut === s.v }]" @click="choisir(s.v)">{{ s.court }}</button>
      </div>
      <span class="print-only">{{ e.statut ? STATUTS_POINTAGE.find((s) => s.v === e.statut).label : '☐ Bon  ☐ Manquant  ☐ Abîmé' }}</span>
    </td>
    <td>
      <div v-if="e.statut === 'manquant' || e.statut === 'abime'" class="detail">
        <label class="nb no-print"><input type="number" min="1" :max="e.attendu" :value="e.nb" @change="nombre($event.target.value)" /> {{ e.statut === 'manquant' ? 'manquant(s)' : 'abîmé(s)' }}</label>
        <input class="note no-print" :value="e.note" :placeholder="e.statut === 'abime' ? 'quel problème ?' : 'à venir, perdu…'" @change="noter($event.target.value.trim())" />
        <span class="print-only">{{ e.nb }} {{ e.statut === 'manquant' ? 'manquant(s)' : 'abîmé(s)' }}<template v-if="e.note"> — {{ e.note }}</template></span>
      </div>
    </td>
    <td class="act no-print">
      <button v-if="e.statut" class="btn discret mini" title="Annuler ce pointage (saisie erronée)" @click="emit('pointer', null)">↺</button>
    </td>
  </tr>
</template>

<style scoped>
.n { text-align: right; width: 50px; }
.choix { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.choix button { border: 0; border-right: 1px solid var(--line); background: none; padding: 5px 10px; font: inherit; font-size: 13px; color: var(--muted); cursor: pointer; }
.choix button:last-child { border-right: 0; }
.choix button.actif { color: #fff; font-weight: 600; }
.choix .s-bon.actif { background: #2e7d4f; }
.choix .s-manquant.actif { background: var(--danger, #c0392b); }
.choix .s-abime.actif { background: #c77700; }
.detail { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; min-height: 34px; }
.nb { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; white-space: nowrap; }
.nb input { width: 56px; padding: 3px 6px; text-align: right; }
.note { flex: 1; min-width: 140px; padding: 4px 8px; font-size: 13px; }
.act { width: 36px; text-align: right; }
.mini { font-size: 12px; padding: 3px 8px; }
tr.p-manquant td:first-of-type, tr.p-abime td:first-of-type { box-shadow: inset 3px 0 0 var(--danger, #c0392b); }
tr.p-abime td:first-of-type { box-shadow: inset 3px 0 0 #c77700; }
.print-only { display: none; }
@media print { .print-only { display: inline; } }
</style>
