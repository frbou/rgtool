<script setup>
import { computed } from 'vue'
import { isoLocal } from '../state.js'

// Frise chronologique jour par jour, défilante horizontalement.
// lignes : [{ cle, label, sous, couleur, lien,
//             barres: [{ debut, fin, couleur, titre, option }], // périodes (jours inclus) ; option : hachurée
//             marques: [{ jour, couleur, titre, alerte, parts }] // pastilles d'un jour
//           }]
const props = defineProps({
  debut: String, // AAAA-MM-JJ
  nbJours: Number,
  lignes: Array,
  largeurJour: { type: Number, default: 16 },
})
const emit = defineEmits(['clic-ligne', 'clic-marque'])

const jours = computed(() => {
  const out = []
  const d = new Date(props.debut + 'T12:00')
  for (let i = 0; i < props.nbJours; i++) {
    out.push({ iso: isoLocal(d), j: d.getDate(), dow: d.getDay(), m: d.getMonth(), a: d.getFullYear() })
    d.setDate(d.getDate() + 1)
  }
  return out
})
const index = computed(() => Object.fromEntries(jours.value.map((j, i) => [j.iso, i])))
const fin = computed(() => jours.value.at(-1)?.iso)
const mois = computed(() => {
  const out = []
  for (const [i, j] of jours.value.entries()) {
    if (!out.length || out.at(-1).m !== j.m) out.push({ m: j.m, a: j.a, debut: i, n: 0 })
    out.at(-1).n++
  }
  const noms = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
  return out.map((x) => ({ ...x, label: noms.format(new Date(x.a, x.m, 15)) }))
})
const aujourdhui = computed(() => index.value[isoLocal()])
const L = computed(() => props.largeurJour)

// Position d'une barre (bornée à la fenêtre affichée)
function barre(b) {
  if (!b.debut || b.fin < props.debut || b.debut > fin.value) return null
  const i0 = b.debut < props.debut ? 0 : index.value[b.debut]
  const i1 = (b.fin || b.debut) > fin.value ? props.nbJours - 1 : index.value[b.fin || b.debut]
  if (i0 === undefined || i1 === undefined) return null
  return { left: i0 * L.value + 'px', width: (i1 - i0 + 1) * L.value - 2 + 'px' }
}
const marqueStyle = (m) => (index.value[m.jour] === undefined ? null : { left: index.value[m.jour] * L.value + 'px', width: L.value - 2 + 'px' })
</script>

<template>
  <div class="frise">
    <div class="gauche">
      <div class="entete-g"></div>
      <div v-for="l in lignes" :key="l.cle" class="lbl" @click="emit('clic-ligne', l)">
        <span v-if="l.couleur" class="pt" :style="{ background: l.couleur }"></span>
        <div class="txt"><div class="nom">{{ l.label }}</div><div v-if="l.sous" class="sous">{{ l.sous }}</div></div>
      </div>
    </div>
    <div class="droite">
      <div class="piste" :style="{ width: nbJours * L + 'px' }">
        <div class="mois">
          <div v-for="m in mois" :key="m.a + '-' + m.m" class="m" :style="{ left: m.debut * L + 'px', width: m.n * L + 'px' }">{{ m.label }}</div>
        </div>
        <div class="jours">
          <div v-for="(j, i) in jours" :key="j.iso" class="j" :class="{ we: j.dow === 0 || j.dow === 6, lundi: j.dow === 1 }" :style="{ left: i * L + 'px', width: L + 'px' }">{{ L >= 14 ? j.j : '' }}</div>
        </div>
        <div class="corps">
          <div v-for="(j, i) in jours" :key="'f' + j.iso" class="fond" :class="{ we: j.dow === 0 || j.dow === 6, lundi: j.dow === 1 }" :style="{ left: i * L + 'px', width: L + 'px' }"></div>
          <div v-if="aujourdhui !== undefined" class="auj" :style="{ left: aujourdhui * L + L / 2 + 'px' }"></div>
          <div v-for="l in lignes" :key="l.cle" class="ligne">
            <template v-for="(b, k) in l.barres || []" :key="'b' + k">
              <div v-if="barre(b)" class="barre" :class="{ option: b.option }" :style="{ ...barre(b), background: b.option ? undefined : b.couleur, '--c': b.couleur }" :title="b.titre" @click="emit('clic-ligne', l)"></div>
            </template>
            <template v-for="(m, k) in l.marques || []" :key="'m' + k">
              <div v-if="marqueStyle(m)" class="marque" :class="{ alerte: m.alerte }" :style="marqueStyle(m)" :title="m.titre" @click="emit('clic-marque', { ligne: l, marque: m })">
                <span v-for="(c, n) in m.parts || [m.couleur]" :key="n" :style="{ background: c }"></span>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.frise { display: grid; grid-template-columns: 220px 1fr; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); overflow: hidden; }
.gauche { border-right: 1px solid var(--line); background: var(--panel); z-index: 2; }
.entete-g { height: 44px; border-bottom: 1px solid var(--line); }
.lbl { height: 40px; display: flex; align-items: center; gap: 8px; padding: 0 12px; border-bottom: 1px solid var(--line); cursor: pointer; }
.lbl:hover { background: var(--soft); }
.pt { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.txt { min-width: 0; }
.nom { font-weight: 500; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sous { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.droite { overflow-x: auto; }
.piste { position: relative; }
.mois { position: relative; height: 22px; border-bottom: 1px solid var(--line); }
.m { position: absolute; top: 0; height: 22px; line-height: 22px; font-size: 11.5px; font-weight: 600; padding-left: 6px; border-left: 1px solid var(--line); text-transform: capitalize; white-space: nowrap; overflow: hidden; }
.jours { position: relative; height: 22px; border-bottom: 1px solid var(--line); }
.j { position: absolute; top: 0; height: 22px; line-height: 22px; font-size: 10px; text-align: center; color: var(--muted); }
.j.we { color: var(--err); opacity: 0.7; }
.corps { position: relative; }
.fond { position: absolute; top: 0; bottom: 0; }
.fond.we { background: var(--soft); }
.fond.lundi { border-left: 1px solid var(--line); }
.auj { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--accent); z-index: 1; opacity: 0.8; }
.ligne { position: relative; height: 40px; border-bottom: 1px solid var(--line); }
.barre { position: absolute; top: 9px; height: 10px; border-radius: 5px; opacity: 0.35; cursor: pointer; }
.marque { position: absolute; top: 14px; height: 18px; border-radius: 3px; overflow: hidden; display: flex; flex-direction: column; cursor: pointer; z-index: 1; }
.marque span { flex: 1; }
.marque.alerte { outline: 2px solid var(--err); outline-offset: 1px; }
.barre.option { opacity: 0.85; height: 14px; top: 7px; border: 1.5px dashed var(--c); background: repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in srgb, var(--c) 45%, transparent) 4px 7px); }
</style>
