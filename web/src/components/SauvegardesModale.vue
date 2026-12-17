<script setup>
import { onMounted, ref } from 'vue'
import { api } from '../api.js'
import { toast } from '../state.js'

// Télécharger ou restaurer une sauvegarde (menu Sauvegardes, en bas du menu de gauche).
const props = defineProps({ mode: { type: String, default: 'telecharger' } }) // telecharger | restaurer
const emit = defineEmits(['fermer'])

const liste = ref([])
const chargement = ref(true)
const enCours = ref(false)
const fichier = ref(null)

onMounted(async () => {
  try {
    liste.value = await api.sauvegardes()
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    chargement.value = false
  }
})

const date = (iso) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' })
const taille = (o) => (o < 1024 * 1024 ? `${Math.max(1, Math.round(o / 1024))} Ko` : `${(o / 1024 / 1024).toFixed(1)} Mo`)

async function restaurer(s) {
  const quoi = s ? `la sauvegarde du ${date(s.date)}` : `le fichier « ${fichier.value.name} »`
  if (!confirm(`Restaurer ${quoi} ?\n\n• Toutes les données actuelles (projets, répertoire, réglages…) sont remplacées par celles de la sauvegarde.\n• L'état actuel est d'abord sauvegardé : vous pourrez y revenir.\n• Les documents joints restent en place.`)) return
  enCours.value = true
  try {
    const r = s ? await api.restaurerSauvegarde(s.nom) : await api.restaurerFichierSauvegarde(fichier.value)
    sessionStorage.setItem('rg-restauration', r.sauvegardeAvant)
    location.reload()
  } catch (e) {
    toast(e.message, 'erreur')
    enCours.value = false
  }
}
function choisir(e) {
  fichier.value = e.target.files[0] || null
  e.target.value = ''
  if (fichier.value) restaurer(null)
}
</script>

<template>
  <div class="voile" @mousedown.self="!enCours && emit('fermer')" @keydown.esc="!enCours && emit('fermer')">
    <div class="modale sauvegardes-modale" role="dialog" :aria-label="props.mode === 'restaurer' ? 'Restaurer une sauvegarde' : 'Télécharger une sauvegarde'">
      <h2>{{ props.mode === 'restaurer' ? 'Restaurer une sauvegarde' : 'Télécharger une sauvegarde' }}</h2>
      <p v-if="props.mode === 'restaurer'" class="small muted">
        Les données actuelles sont remplacées par celles de la sauvegarde choisie ; l'état actuel est sauvegardé juste avant. Les documents joints ne sont pas concernés.
      </p>
      <p v-else class="small muted">Le fichier .zip (sans les documents joints) est enregistré dans vos Téléchargements : copiez-le sur un disque ou un autre ordinateur.</p>

      <p v-if="chargement" class="muted">Chargement…</p>
      <p v-else-if="!liste.length" class="muted">Aucune sauvegarde pour l'instant.</p>
      <ul v-else class="liste-sauvegardes">
        <li v-for="(s, i) in liste" :key="s.nom">
          <span class="quand">{{ date(s.date) }}<span v-if="i === 0" class="badge">la plus récente</span></span>
          <span class="small muted">{{ taille(s.taille) }}</span>
          <a v-if="props.mode === 'telecharger'" class="btn discret" :href="`/api/sauvegardes/${s.nom}`" :download="`RG-sauvegarde-${s.nom}`">Télécharger</a>
          <button v-else class="btn discret" :disabled="enCours" @click="restaurer(s)">Restaurer</button>
        </li>
      </ul>

      <div class="actions">
        <label v-if="props.mode === 'restaurer'" class="btn" :class="{ desactive: enCours }">
          Depuis un fichier .zip…
          <input type="file" accept=".zip,application/zip" hidden :disabled="enCours" @change="choisir" />
        </label>
        <span v-if="enCours" class="muted">Restauration en cours…</span>
        <button class="btn" :disabled="enCours" @click="emit('fermer')">Fermer</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sauvegardes-modale { width: min(600px, 100%); }
.sauvegardes-modale p { margin: 0 0 12px; }
.liste-sauvegardes { list-style: none; margin: 0 0 14px; padding: 0; max-height: 50vh; overflow-y: auto; border: 1px solid var(--line); border-radius: 8px; }
.liste-sauvegardes li { display: flex; align-items: center; gap: 12px; padding: 7px 12px; border-bottom: 1px solid var(--line); }
.liste-sauvegardes li:last-child { border-bottom: 0; }
.quand { flex: 1; }
.badge { margin-left: 8px; font-size: 11px; color: var(--accent); }
.actions { display: flex; gap: 8px; align-items: center; justify-content: flex-end; }
.actions label.btn { margin-right: auto; cursor: pointer; }
.desactive { opacity: 0.5; pointer-events: none; }
</style>
