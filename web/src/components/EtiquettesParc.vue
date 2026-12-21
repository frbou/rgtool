<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import qrcode from 'qrcode-generator'
import { state } from '../state.js'

// Planche d'étiquettes à imprimer : QR du code (lu par le téléphone ou une douchette), code en clair,
// propriétaire (nom, téléphone) ; pas la référence du matériel. Formats de planches A4 courants.
const props = defineProps({ articles: Array })
// ecart : espace entre deux colonnes (mm). Références de planches courantes (Avery / Herma) à vérifier par un essai.
const FORMATS = [
  { v: '2x7', label: '14 par page (99 × 38 mm)', col: 2, lig: 7, l: 99, h: 38, haut: 15.5, gauche: 6 },
  { v: '3x8', label: '24 par page (70 × 37 mm)', col: 3, lig: 8, l: 70, h: 37, haut: 0.5, gauche: 0 },
  { v: '4x10', label: '40 par page (48,5 × 25,4 mm)', col: 4, lig: 10, l: 48.5, h: 25.4, haut: 21.5, gauche: 8 },
  { v: '4x12', label: '48 par page (45,7 × 21,2 mm, type Avery L6009)', col: 4, lig: 12, l: 45.7, h: 21.2, haut: 21.5, gauche: 9.7, ecart: 2.5 },
  { v: '5x13', label: '65 par page (38,1 × 21,2 mm, type Avery L7651)', col: 5, lig: 13, l: 38.1, h: 21.2, haut: 10.7, gauche: 4.7, ecart: 2.5 },
  { v: '5x16', label: '80 par page (35,6 × 16,9 mm, type Avery L4732)', col: 5, lig: 16, l: 35.6, h: 16.9, haut: 13, gauche: 11, ecart: 2.5 },
]
const format = ref(localStorage.getItem('rg-etiquettes-format') || '3x8')
watch(format, (v) => localStorage.setItem('rg-etiquettes-format', v))
const f = computed(() => FORMATS.find((x) => x.v === format.value) || FORMATS[0])
const proprietaire = ref(localStorage.getItem('rg-etiquettes-proprio') ?? [state.config?.identite?.nom, state.config?.identite?.telephone].filter(Boolean).join(' · '))
watch(proprietaire, (v) => localStorage.setItem('rg-etiquettes-proprio', v))
// « Nom · téléphone » → une ligne par partie ; un numéro de téléphone n'est jamais coupé
const lignesProprio = computed(() =>
  proprietaire.value
    .split(/\s*[·|\n]\s*/)
    .map((t) => t.trim())
    .filter(Boolean)
    .flatMap((t) => {
      const m = t.match(/^(.*?[A-Za-zÀ-ÿ].*?)\s+(\+?\d[\d\s.()-]{7,})$/) // « Nom 06 12 34 56 78 » sans séparateur
      return m ? [m[1], m[2]] : [t]
    })
    .map((t) => ({ t, tel: /^[+\d][\d\s.()-]{5,}$/.test(t) })),
)
// Décalage d'impression (mm) pour caler sur la planche après un essai
const decalage = ref(JSON.parse(localStorage.getItem('rg-etiquettes-decalage') || '{"h":0,"g":0}'))
watch(decalage, (v) => localStorage.setItem('rg-etiquettes-decalage', JSON.stringify(v)), { deep: true })
const nb = (v) => (Number.isFinite(Number(v)) ? Math.max(-15, Math.min(15, Number(v))) : 0)
// Petites étiquettes : marge et textes réduits ; QR = moitié de la hauteur, au moins 9 mm (lisible) sans dépasser l'étiquette
const petit = computed(() => f.value.h < 22)
const marge = computed(() => (petit.value ? 1.5 : 2.5))
const qrMm = computed(() => Math.min(f.value.h - 2 * marge.value, Math.max(9, (f.value.h - 2 * marge.value) / 2)))
const sauter = ref(0) // étiquettes déjà utilisées en haut de la planche
const qr = (code) => {
  const q = qrcode(0, 'M')
  q.addData(code)
  q.make()
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })
}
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
      <label>Décalage haut (mm) <input v-model.number="decalage.h" type="number" step="0.5" class="petit" title="positif : vers le bas" /></label>
      <label>Décalage gauche (mm) <input v-model.number="decalage.g" type="number" step="0.5" class="petit" title="positif : vers la droite" /></label>
      <label>Cases déjà utilisées <input v-model.number="sauter" type="number" min="0" class="petit" /></label>
      <label class="large">Propriétaire (sur chaque étiquette) <input v-model="proprietaire" placeholder="Nom · téléphone" title="Séparez par « · » : une ligne par partie" /></label>
      <button class="btn primaire" :disabled="!articles.length" @click="imprimer">Imprimer {{ articles.length }} étiquette(s)</button>
      <p class="small muted">Imprimez à 100 % (sans « Ajuster à la page »), marges d'impression à zéro si possible. Faites un essai sur papier ordinaire posé sur une planche.</p>
    </div>
    <div v-for="(page, k) in pages" :key="k" class="planche" :class="{ petit }" :style="{ gridTemplateColumns: `repeat(${f.col}, ${f.l}mm)`, gridAutoRows: `${f.h}mm`, columnGap: `${f.ecart || 0}mm`, '--haut': f.haut + nb(decalage.h) + 'mm', '--gauche': f.gauche + nb(decalage.g) + 'mm', '--marge': marge + 'mm', '--qr': qrMm + 'mm' }">
      <div v-for="(a, i) in page" :key="i" class="etiquette" :class="{ libre: !a }">
        <template v-if="a">
          <div class="qr" v-html="qr(a.code)"></div>
          <div class="texte">
            <b class="code">{{ a.code }}</b>
            <span v-for="(l, j) in lignesProprio" :key="j" class="proprio" :class="{ tel: l.tel }">{{ l.t }}</span>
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
.etiquette { box-sizing: border-box; padding: var(--marge, 2.5mm); display: flex; gap: var(--marge, 2.5mm); align-items: center; overflow: hidden; outline: 1px dashed #ccc; }
.etiquette.libre { outline-color: #eee; }
.qr { width: var(--qr); height: var(--qr); flex: none; } /* moitié de la hauteur, au moins 9 mm : téléphone ou douchette */
.qr :deep(svg) { width: 100%; height: 100%; display: block; }
.texte { display: flex; flex-direction: column; min-width: 0; line-height: 1.15; }
.code { font-size: 4.2mm; letter-spacing: 0.3mm; font-family: ui-monospace, Menlo, monospace; }
.proprio { font-size: 2.6mm; color: #222; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.code + .proprio { margin-top: 0.8mm; }
.petit .code { font-size: 3.4mm; }
.petit .proprio { font-size: 2.3mm; }
.petit .code + .proprio { margin-top: 0.4mm; }
.proprio.tel { overflow: visible; text-overflow: clip; font-variant-numeric: tabular-nums; letter-spacing: -0.05mm; color: #000; }
@media print {
  .etiquette { outline: 0; }
  .planche { margin: 0; padding: var(--haut) 0 0 var(--gauche); break-after: page; }
  .planche:last-child { break-after: auto; }
  .etiquette { break-inside: avoid; }
}
</style>
