<script setup>
import { computed, watch } from 'vue'
import { planningDe } from '../planning.js'
import { equipeDe } from '../annuaire.js'
import { programmationDe } from '../programmation.js'
import { logistiqueDe } from '../logistique.js'
import { taches, toutes, chargerTaches } from '../taches.js'
import { etapesProjet, scoreAvancement } from '../avancement.js'

// Bandeau d'avancement en tête d'un projet : chaque étape mène à son onglet.
const props = defineProps({ projet: Object })

const sources = computed(() => ({
  planning: planningDe(props.projet.id),
  equipe: equipeDe(props.projet.id),
  programmation: programmationDe(props.projet.id),
  logistique: logistiqueDe(props.projet.id),
}))
watch(
  () => props.projet.id,
  () => {
    for (const s of Object.values(sources.value)) if (!s.etat.charge) s.charger().catch(() => null)
    if (!taches.charge) chargerTaches().catch(() => null)
  },
  { immediate: true },
)
const pret = computed(() => Object.values(sources.value).every((s) => s.etat.charge))
const etapes = computed(() =>
  pret.value
    ? etapesProjet({
        projet: props.projet,
        planning: sources.value.planning.etat.doc.items,
        equipe: sources.value.equipe.etat.doc.items,
        programmation: sources.value.programmation.etat.doc.items,
        logistique: sources.value.logistique.etat.doc,
        taches: toutes.value.filter((x) => x.s.cle === props.projet.id).map((x) => x.t),
      })
    : [],
)
const score = computed(() => scoreAvancement(etapes.value))
const ICONES = { ok: '✓', partiel: '◐', manque: '○' }
</script>

<template>
  <div v-if="etapes.length" class="avancement no-print">
    <div class="score" :title="`Préparation : ${score} %`">
      <div class="anneau" :style="{ '--p': score }"><span>{{ score }}%</span></div>
    </div>
    <router-link
      v-for="e in etapes"
      :key="e.id"
      :to="`/projets/${projet.id}/${e.onglet === 'infos' ? '' : e.onglet}`"
      class="etape"
      :class="e.etat"
      :title="e.detail"
    >
      <span class="ico">{{ ICONES[e.etat] }}</span>
      <span class="txt"><b>{{ e.label }}</b><span v-if="e.etat !== 'ok'">{{ e.detail }}</span></span>
    </router-link>
  </div>
</template>

<style scoped>
.avancement { display: flex; gap: 6px; align-items: stretch; flex-wrap: wrap; margin: 0 0 12px; }
.score { display: flex; align-items: center; padding-right: 4px; }
.anneau { --p: 0; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: conic-gradient(var(--ok) calc(var(--p) * 1%), var(--soft) 0); }
.anneau span { width: 32px; height: 32px; border-radius: 50%; background: var(--bg); display: grid; place-items: center; font-size: 10.5px; font-weight: 700; }
.etape { display: flex; align-items: center; gap: 7px; padding: 4px 10px 4px 7px; border: 1px solid var(--line); border-radius: 8px; text-decoration: none; color: inherit; background: var(--panel); line-height: 1.15; }
.etape:hover { border-color: var(--muted); }
.ico { width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; font-weight: 800; flex: none; }
.ok .ico { background: var(--ok); color: #fff; }
.partiel .ico { background: var(--warn); color: #fff; }
.manque .ico { border: 1.5px solid var(--err); color: var(--err); }
.txt { display: flex; flex-direction: column; }
.txt b { font-size: 12.5px; font-weight: 600; }
.txt span { font-size: 11.5px; color: var(--muted); white-space: nowrap; }
.manque .txt span { color: var(--err); }
</style>
