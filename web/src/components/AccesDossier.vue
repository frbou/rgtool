<script setup>
import { computed, ref } from 'vue'
import { api } from '../api.js'
import { state, toast } from '../state.js'
import { personnes, nomComplet } from '../annuaire.js'
import { candidatsPartage, copierTexte, dateCourte } from '../partage.js'

// Accès des régisseurs avec Google Drive, OneDrive… : le partage se fait dans
// le service (par e-mail) ; RG garde la liste des personnes qui ont accès.
const props = defineProps({ projet: Object, p: Object, service: String, serviceId: String, equipe: Array, programmation: Array })
const emit = defineEmits(['maj'])
const occupe = ref('')

const invites = computed(() => props.p?.invites || [])
const candidats = computed(() => candidatsPartage(props.equipe, props.programmation, new Set(invites.value.map((a) => a.personneId))))
const choix = ref([])
const choisies = computed(() => choix.value.map((id) => personnes.trouver(id)).filter(Boolean))
const copie = ref(false)
async function copierAdresses() {
  await copierTexte(choisies.value.map((x) => x.email).join(', '))
  copie.value = true
  setTimeout(() => (copie.value = false), 2000)
}
async function enregistrer(l, cle) {
  occupe.value = cle
  try {
    const r = await api.syncInvites(props.projet.id, l)
    emit('maj', { invites: r.invites })
    return true
  } catch (e) {
    toast(e.message, 'erreur')
    return false
  } finally {
    occupe.value = ''
  }
}
async function noterPartage() {
  const le = new Date().toISOString()
  const n = choisies.value.length
  if (await enregistrer([...invites.value, ...choisies.value.map((x) => ({ personneId: x.id, nom: nomComplet(x), email: x.email, le }))], 'invites')) {
    toast(`${n} personne(s) notée(s) comme ayant accès`)
    choix.value = []
  }
}
async function retirerInvite(a) {
  if (await enregistrer(invites.value.filter((x) => x !== a), 'ret' + a.email)) toast(`${a.nom} retiré·e de la liste : pensez à retirer aussi son accès dans ${props.service}`)
}
const lienPrevenir = computed(() => {
  const signature = state.config?.identite?.nom || ''
  const corps = `Bonjour,\n\nLes documents du projet « ${props.projet.nom} » sont dans le dossier partagé « ${props.p?.dossier} » (${props.service}).${props.p?.web ? '\n' + props.p.web : ''}\n\nIls sont mis à jour au fil de la préparation.${signature ? '\n\n' + signature : ''}`
  return `mailto:${choisies.value.map((x) => encodeURIComponent(x.email)).join(',')}?subject=${encodeURIComponent('Documents — ' + props.projet.nom)}&body=${encodeURIComponent(corps)}`
})
</script>

<template>
  <div v-for="a in invites" :key="a.email" class="acces">
    <div class="qui">
      <b>{{ a.nom }}</b>
      <div class="small muted">{{ a.email }} · depuis le {{ dateCourte(a.le) }}</div>
    </div>
    <button class="btn discret mini danger" :disabled="occupe === 'ret' + a.email" aria-label="Retirer de la liste" @click="retirerInvite(a)">✕</button>
  </div>
  <p v-if="!invites.length" class="small muted">Personne pour l'instant.</p>

  <div class="ajout">
    <h3>Donner un accès (dans {{ service }})</h3>
    <select v-model="choix" multiple size="7" aria-label="Personnes">
      <optgroup v-for="g in candidats" :key="g.label" :label="g.label">
        <option v-for="x in g.l" :key="x.id" :value="x.id">{{ nomComplet(x) }} — {{ x.email }}</option>
      </optgroup>
    </select>
    <p class="small muted">⌘-clic (Ctrl-clic sur PC) pour en choisir plusieurs.</p>
    <ol class="etapes small">
      <li><button class="btn mini" :disabled="!choix.length" @click="copierAdresses">{{ copie ? 'Copié ✓' : `Copier les ${choix.length || ''} adresse(s)` }}</button></li>
      <li>Dans {{ service }} : clic droit sur le dossier « {{ p.dossier }} » → <b>Partager</b>, collez les adresses, choisissez « Lecteur » (consulter) ou « Éditeur » (déposer aussi des fichiers).<template v-if="serviceId === 'google' || serviceId === 'onedrive'"> {{ service }} leur envoie le lien par e-mail.</template></li>
      <li><button class="btn mini" :disabled="!choix.length || occupe === 'invites'" @click="noterPartage">C'est fait : noter qu'ils·elles ont accès</button> <a v-if="choix.length" class="btn mini discret" :href="lienPrevenir">✉︎ Prévenir par e-mail</a></li>
    </ol>
    <p class="small muted">Pas de mot de passe possible avec {{ service }} : l'accès est lié au compte de la personne. Pour un lien + mot de passe sans compte, choisissez Nextcloud (Paramètres → Partage avec les régisseurs).</p>
  </div>
</template>
