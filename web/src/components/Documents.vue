<script setup>
import { ref, watch } from 'vue'
import { api } from '../api.js'
import { toast, marquerEcriture } from '../state.js'

// Pièces jointes d'un projet ou d'un lieu (PDF, plans, photos…).
const props = defineProps({ portee: String, id: String })
const docs = ref([])
const envoi = ref(0)
const survol = ref(false)
const champ = ref(null)

async function charger() {
  try {
    docs.value = await api.documents(props.portee, props.id)
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
watch(() => [props.portee, props.id], charger, { immediate: true })

async function envoyer(fichiers) {
  for (const f of fichiers) {
    if (f.size > 50 * 1024 * 1024) {
      toast(`${f.name} : fichier trop volumineux (50 Mo maximum)`, 'erreur')
      continue
    }
    envoi.value++
    try {
      await api.envoyerDocument(props.portee, props.id, f)
      marquerEcriture()
    } catch (e) {
      toast(`${f.name} : ${e.message}`, 'erreur')
    } finally {
      envoi.value--
    }
  }
  await charger()
}
function choisir(ev) {
  envoyer([...ev.target.files])
  ev.target.value = ''
}
function deposer(ev) {
  survol.value = false
  envoyer([...ev.dataTransfer.files])
}
async function supprimer(d) {
  if (!confirm(`Supprimer « ${d.nom} » ? Le fichier sera effacé de la clé.`)) return
  try {
    await api.supprimerDocument(props.portee, props.id, d.nom)
    await charger()
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
const taille = (o) => (o > 1e6 ? (o / 1e6).toFixed(1) + ' Mo' : Math.max(1, Math.round(o / 1e3)) + ' ko')
const icone = (nom) => {
  const ext = nom.split('.').pop().toLowerCase()
  if (ext === 'pdf') return 'PDF'
  if (['jpg', 'jpeg', 'png', 'gif', 'heic', 'webp'].includes(ext)) return 'IMG'
  if (['dwg', 'dxf', 'vwx'].includes(ext)) return 'PLAN'
  if (['doc', 'docx', 'odt', 'pages'].includes(ext)) return 'DOC'
  if (['xls', 'xlsx', 'ods', 'numbers', 'csv'].includes(ext)) return 'TAB'
  return ext.slice(0, 4).toUpperCase() || 'FIC'
}
</script>

<template>
  <div
    class="documents"
    :class="{ survol }"
    @dragover.prevent="survol = true"
    @dragleave.self="survol = false"
    @drop.prevent="deposer"
  >
    <ul v-if="docs.length" class="liste-docs">
      <li v-for="d in docs" :key="d.nom">
        <span class="ico">{{ icone(d.nom) }}</span>
        <a :href="api.urlDocument(portee, id, d.nom)" target="_blank" rel="noopener" class="nom">{{ d.nom }}</a>
        <span class="small muted">{{ taille(d.taille) }} · {{ new Date(d.date).toLocaleDateString('fr-FR') }}</span>
        <a :href="api.urlDocument(portee, id, d.nom) + '?telecharger'" class="btn discret mini" title="Télécharger une copie">⤓</a>
        <button type="button" class="btn discret danger mini" aria-label="Supprimer" @click="supprimer(d)">✕</button>
      </li>
    </ul>
    <div class="depot">
      <span class="small muted">{{ envoi ? 'Envoi en cours…' : docs.length ? 'Glissez d\'autres fichiers ici, ou' : 'Glissez des fichiers ici (fiche technique, plans, rider…), ou' }}</span>
      <button type="button" class="btn mini" @click="champ.click()">choisir des fichiers</button>
      <input ref="champ" type="file" multiple hidden @change="choisir" />
    </div>
  </div>
</template>

<style scoped>
.documents { border: 1px dashed var(--line); border-radius: 8px; padding: 8px 12px; transition: 0.1s; }
.documents.survol { border-color: var(--accent); background: var(--accent-soft); }
.liste-docs { list-style: none; margin: 0 0 6px; padding: 0; }
.liste-docs li { display: flex; align-items: center; gap: 10px; padding: 6px 0; border-bottom: 1px solid var(--line); }
.ico { font-size: 9.5px; font-weight: 800; letter-spacing: 0.3px; color: var(--accent); background: var(--accent-soft); border-radius: 4px; padding: 3px 5px; min-width: 38px; text-align: center; }
.nom { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-decoration: none; font-weight: 500; }
.nom:hover { text-decoration: underline; }
.depot { display: flex; align-items: center; gap: 8px; padding: 4px 0; }
.mini { font-size: 12px; padding: 3px 8px; text-decoration: none; }
</style>
