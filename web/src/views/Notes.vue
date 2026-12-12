<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { state } from '../state.js'
import NotesListe from '../components/NotesListe.vue'

// Toutes les notes : générales et celles de chaque projet.
const route = useRoute()
const sources = computed(() => [
  { cle: 'general', nom: 'Bureau', couleur: '#7a8793' },
  ...state.projets.map((p) => ({ cle: p.id, nom: p.nom + (p.statut === 'Archivé' ? ' (archivé)' : ''), couleur: p.couleur })),
])
</script>

<template>
  <div class="entete">
    <h1>Notes</h1>
    <p class="muted small">Notes du Bureau et de tous les projets. Les comptes rendus de réunion se prennent aussi depuis l'événement, dans le planning.</p>
  </div>
  <NotesListe :sources="sources" cle-par-defaut="general" :ouvrir="route.query.note" />
</template>

<style scoped>
.entete { margin-bottom: 14px; }
.entete h1 { margin-bottom: 4px; }
</style>
