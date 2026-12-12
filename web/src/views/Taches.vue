<script setup>
import { computed, onMounted, ref } from 'vue'
import { taches, toutes, chargerTaches } from '../taches.js'
import ListeTaches from '../components/ListeTaches.vue'

const filtre = ref('tous')
const recherche = ref('')
const responsable = ref('')

onMounted(() => chargerTaches())

const sources = computed(() => Object.values(taches.sources).filter((s) => s.statut !== 'Archivé'))
const responsables = computed(() => [...new Set(toutes.value.map((x) => x.t.responsable).filter(Boolean))].sort())

const liste = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  return toutes.value.filter(
    (x) =>
      x.s.statut !== 'Archivé' &&
      (filtre.value === 'tous' || x.s.cle === filtre.value) &&
      (!responsable.value || x.t.responsable === responsable.value) &&
      (!q || x.t.titre.toLowerCase().includes(q) || (x.t.notes || '').toLowerCase().includes(q)),
  )
})
</script>

<template>
  <div class="entete">
    <h1>To-do</h1>
    <p class="muted">Toutes les tâches : générales et de chaque projet actif.</p>
  </div>

  <div class="filtres">
    <select v-model="filtre" aria-label="Projet">
      <option value="tous">Tous les projets</option>
      <option v-for="s in sources" :key="s.cle" :value="s.cle">{{ s.nom }}</option>
    </select>
    <select v-model="responsable" aria-label="Responsable">
      <option value="">Tous les responsables</option>
      <option v-for="r in responsables" :key="r" :value="r">{{ r }}</option>
    </select>
    <input v-model="recherche" type="search" placeholder="Rechercher…" aria-label="Rechercher" />
  </div>

  <ListeTaches
    v-if="taches.charge"
    :key="filtre"
    :liste="liste"
    :afficher-source="filtre === 'tous'"
    :cle-saisie="filtre === 'tous' ? 'general' : filtre"
    :choix-source="filtre === 'tous'"
  />
</template>

<style scoped>
.entete { margin-bottom: 16px; }
.entete p { margin: 4px 0 0; }
.filtres { display: flex; gap: 8px; margin-bottom: 14px; flex-wrap: wrap; }
.filtres select { width: auto; min-width: 180px; }
.filtres input { width: 220px; margin-left: auto; }
</style>
