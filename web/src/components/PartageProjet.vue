<script setup>
import { onMounted, ref } from 'vue'
import { api } from '../api.js'
import PartageNextcloud from './PartageNextcloud.vue'
import PartageDossier from './PartageDossier.vue'

// Onglet Partage : Nextcloud ou dossier synchronisé, selon Paramètres.
defineProps({ projet: Object })
const reglages = ref(null)
onMounted(async () => {
  try {
    reglages.value = await api.dossierSync()
  } catch {
    reglages.value = { mode: 'nextcloud' }
  }
})
</script>

<template>
  <p v-if="!reglages" class="muted">Chargement…</p>
  <PartageDossier v-else-if="reglages.mode === 'dossier'" :projet="projet" :reglages="reglages" />
  <PartageNextcloud v-else :projet="projet" />
</template>
