<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import qrcode from 'qrcode-generator'
import { state } from '../state.js'
import { nomRef } from '../materiel.js'

// Planche d'étiquettes à imprimer : QR du code (lu par le téléphone ou une douchette), code en clair,
// nom de l'article et propriétaire. Formats de planches A4 courants.
const props = defineProps({ articles: Array })
const FORMATS = [
  { v: '3x8', label: '24 par page (70 × 37 mm)', col: 3, lig: 8, l: 70, h: 37, haut: 0.5, gauche: 0 },
  { v: '4x10', label: '40 par page (48,5 × 25,4 mm)', col: 4, lig: 10, l: 48.5, h: 25.4, haut: 21.5, gauche: 8 },
  { v: '2x7', label: '14 par page (99 × 38 mm)', col: 2, lig: 7, l: 99, h: 38, haut: 15.5, gauche: 6 },
]
const format = ref(localStorage.getItem('rg-etiquettes-format') || '3x8')
watch(format, (v) => localStorage.setItem('rg-etiquettes-format', v))
const f = computed(() => FORMATS.find((x) => x.v === format.value) || FORMATS[0])
const proprietaire = ref(localStorage.getItem('rg-etiquettes-proprio') ?? [state.config?.identite?.nom, state.config?.identite?.telephone].filter(Boolean).join(' · '))
watch(proprietaire, (v) => localStorage.setItem('rg-etiquettes-proprio', v))
const sauter = ref(0) // étiquettes déjà utilisées en haut de la planche
const qr = (code) => {
  const q = qrcode(0, 'M')
  q.addData(code)
  q.make()
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })
}
const nom = (a) => a.nom || nomRef(a.refId)
const cases = computed(() => [...Array(Math.max(0, Math.min(sauter.value, f.value.col * f.value.lig - 1))).fill(null), ...props.articles])
const pages = computed(() => {
  const n = f.value.col * f.value.lig
  const out = []
  for (let i = 0; i < cases.value.length; i += n) out.push(cases.value.slice(i, i + n))
  return out
})
const imprimer = () => window.print()
// Planche imprimée sans marge de page : les marges de la planche sont dans sa position (haut, gauche)
let style = null
onMounted(() => {
  style = document.createElement('style')
  style.textContent = '@media print { @page { size: A4 portrait; margin: 0 } }'
  document.head.appendChild(style)
})
onBeforeUnmount(() => style?.remove())
</script>

<template>
  <div class="etiquettes">
    <div class="panneau no-print reglages">
      <label>Planche <select v-model="format"><option v-for="x in FORMATS" :key="x.v" :value="x.v">{{ x.label }}</option></select></label>
      <label>Cases déjà utilisées <input v-model.number="sauter" type="number" min="0" class="petit" /></label>
      <label class="large">Propriétaire (sur chaque étiquette) <input v-model="proprietaire" placeholder="Nom · téléphone" /></label>
      <button class="btn primaire" :disabled="!articles.length" @click="imprimer">Imprimer {{ articles.length }} étiquette(s)</button>
      <p class="small muted">Imprimez à 100 % (sans « Ajuster à la page »), marges d'impression à zéro si possible. Faites un essai sur papier ordinaire posé sur une planche.</p>
    </div>
    <div v-for="(page, k) in pages" :key="k" class="planche" :style="{ gridTemplateColumns: `repeat(${f.col}, ${f.l}mm)`, gridAutoRows: `${f.h}mm`, '--haut': f.haut + 'mm', '--gauche': f.gauche + 'mm' }">
      <div v-for="(a, i) in page" :key="i" class="etiquette" :class="{ libre: !a }">
        <template v-if="a">
          <div class="qr" v-html="qr(a.code)"></div>
          <div class="texte">
            <b class="code">{{ a.code }}</b>
            <span class="nom">{{ nom(a) }}<template v-if="a.lot"> · lot de {{ a.qte }}</template></span>
            <span v-if="proprietaire" class="proprio">{{ proprietaire }}</span>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.reglages { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; margin-bottom: 14px; }
.reglages label { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--muted); }
.reglages select, .reglages input { width: auto; }
.reglages .petit { width: 70px; }
.reglages .large { flex: 1; min-width: 220px; }
.reglages .large input { width: 100%; }
.reglages p { flex-basis: 100%; margin: 0; }
.planche { display: grid; gap: 0; background: #fff; color: #000; width: max-content; margin-bottom: 14px; }
.etiquette { box-sizing: border-box; padding: 2.5mm; display: flex; gap: 2.5mm; align-items: center; overflow: hidden; outline: 1px dashed #ccc; }
.etiquette.libre { outline-color: #eee; }
.qr { height: 100%; aspect-ratio: 1; flex: none; }
.qr :deep(svg) { width: 100%; height: 100%; display: block; }
.texte { display: flex; flex-direction: column; min-width: 0; line-height: 1.15; }
.code { font-size: 4.2mm; letter-spacing: 0.3mm; font-family: ui-monospace, Menlo, monospace; }
.nom { font-size: 2.8mm; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.proprio { font-size: 2.2mm; color: #444; margin-top: 0.8mm; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
@media print {
  .etiquette { outline: 0; }
  .planche { margin: 0; padding: var(--haut) 0 0 var(--gauche); break-after: page; }
  .planche:last-child { break-after: auto; }
  .etiquette { break-inside: avoid; }
}
</style>
