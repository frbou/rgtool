<script setup>
import { computed } from 'vue'
import { nomComplet, CATEGORIES } from '../annuaire.js'

// Cases à cocher des membres de l'équipe, groupées par catégorie.
const props = defineProps({
  equipe: Array, // [{ a, p }]
  modelValue: Array, // [personneId]
  desactives: { type: Array, default: () => [] }, // ids non sélectionnables (déjà ailleurs)
})
const emit = defineEmits(['update:modelValue'])

const groupes = computed(() => {
  const m = new Map()
  for (const x of props.equipe) {
    const g = x.groupe || x.p?.categorie || 'Autre'
    if (!m.has(g)) m.set(g, { c: g, membres: [] })
    m.get(g).membres.push(x)
  }
  return [...m.values()]
})
function basculer(id) {
  const v = [...props.modelValue]
  const i = v.indexOf(id)
  if (i >= 0) v.splice(i, 1)
  else v.push(id)
  emit('update:modelValue', v)
}
function categorie(c) {
  const ids = props.equipe.filter((x) => (x.groupe || x.p?.categorie) === c && !props.desactives.includes(x.p.id)).map((x) => x.p.id)
  const tous = ids.every((id) => props.modelValue.includes(id))
  emit('update:modelValue', tous ? props.modelValue.filter((id) => !ids.includes(id)) : [...new Set([...props.modelValue, ...ids])])
}
</script>

<template>
  <div class="selection">
    <p v-if="!equipe.length" class="muted small">L'équipe du projet est vide : ajoutez des personnes dans l'onglet Équipe.</p>
    <div v-for="g in groupes" :key="g.c" class="groupe">
      <button type="button" class="cat" :title="'Tout cocher / décocher : ' + g.c" @click="categorie(g.c)">{{ g.c }}</button>
      <label
        v-for="x in g.membres"
        :key="x.p.id"
        class="membre"
        :class="{ coche: modelValue.includes(x.p.id), off: desactives.includes(x.p.id) && !modelValue.includes(x.p.id) }"
      >
        <input type="checkbox" :checked="modelValue.includes(x.p.id)" :disabled="desactives.includes(x.p.id) && !modelValue.includes(x.p.id)" @change="basculer(x.p.id)" />
        {{ nomComplet(x.p) }}
      </label>
    </div>
  </div>
</template>

<style scoped>
.groupe { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 0; border-top: 1px solid var(--line); }
.groupe:first-child { border-top: 0; }
.cat { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); background: none; border: 0; cursor: pointer; width: 88px; text-align: left; padding: 0; font-weight: 600; }
.membre { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 99px; padding: 3px 10px 3px 6px; cursor: pointer; font-size: 13px; }
.membre input { width: auto; margin: 0; }
.membre.coche { border-color: var(--accent); background: var(--accent-soft); }
.membre.off { opacity: 0.45; cursor: default; }
</style>
