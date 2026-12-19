<script setup>
import { computed, ref } from 'vue'
import { api } from '../api.js'
import { state, toast } from '../state.js'
import { personnes, nomComplet } from '../annuaire.js'
import { candidatsPartage, copierTexte, dateHeure } from '../partage.js'

// Accès des régisseurs avec Nextcloud : un lien personnel + mot de passe par
// personne, sans compte à créer (ce que Nextcloud apporte en plus d'un Drive).
const props = defineProps({ projet: Object, p: Object, nc: Object, equipe: Array, programmation: Array })
const emit = defineEmits(['maj', 'nc'])
const occupe = ref('')
async function action(cle, f) {
  occupe.value = cle
  try {
    return await f()
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    occupe.value = ''
  }
}

const acces = computed(() => props.p?.acces || [])
const candidats = computed(() => candidatsPartage(props.equipe, props.programmation, new Set(acces.value.map((a) => a.personneId))))
const qui = ref('')
const ecriture = ref(false)
const message = ref('')
async function donnerAcces() {
  const r = await action('acces', () => api.partageAcces(props.projet.id, { personneId: qui.value, ecriture: ecriture.value, message: message.value }))
  if (!r) return
  emit('maj', r)
  const a = r.acces.find((x) => x.personneId === qui.value)
  qui.value = ''
  ecriture.value = false
  message.value = ''
  details.value = { a, nouveau: true }
  // Lien à envoyer soi-même : la messagerie s'ouvre avec le message prêt
  if (a?.sansMail) window.location.href = lienMail(a)
}
async function envoiManuel(v) {
  try {
    emit('nc', await api.nextcloudReglages({ envoiManuel: v }))
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function changerDroit(a, v) {
  const r = await action('droit' + a.id, () => api.partageDroit(props.projet.id, a.id, v))
  if (r) emit('maj', r)
}
async function renvoyer(a) {
  const r = await action('renv' + a.id, () => api.partageRenvoyer(props.projet.id, a.id))
  if (!r) return
  emit('maj', r.partage)
  if (r.envoye) toast(`E-mail d'accès renvoyé à ${a.email}`)
  else details.value = { a, nouveau: false, aEnvoyer: true }
}
async function retirer(a) {
  if (!confirm(`Retirer l'accès de ${a.nom} ? Son lien ne fonctionnera plus.`)) return
  const r = await action('ret' + a.id, () => api.partageRetirer(props.projet.id, a.id))
  if (r) {
    emit('maj', r)
    details.value = null
    toast(`Accès de ${a.nom} retiré`)
  }
}

// --- Fenêtre lien + mot de passe ---
const details = ref(null) // { a, nouveau, aEnvoyer }
const personneDe = (a) => personnes.trouver(a.personneId)
const telephone = (a) => personneDe(a)?.telephone || ''
const prenom = (a) => personneDe(a)?.prenom || a.nom
function lienMail(a) {
  const signature = state.config?.identite?.nom || ''
  const droit = a.ecriture ? 'Vous pouvez consulter les documents et y déposer les vôtres.' : 'Vous pouvez consulter et télécharger les documents.'
  const corps = `Bonjour ${prenom(a)},\n\nVoici l'accès au dossier de documents du projet « ${props.projet.nom} » :\n${a.lien}\n\n${droit} Le mot de passe vous est communiqué séparément (SMS).${signature ? '\n\n' + signature : ''}`
  return `mailto:${encodeURIComponent(a.email)}?subject=${encodeURIComponent('Documents — ' + props.projet.nom)}&body=${encodeURIComponent(corps)}`
}
const lienSMS = (a) => `sms:${telephone(a).replace(/[^+0-9]/g, '')}?&body=${encodeURIComponent(`Mot de passe du dossier de documents « ${props.projet.nom} » : ${a.motDePasse}`)}`
const copie = ref('')
async function copier(texte, cle) {
  await copierTexte(texte)
  copie.value = cle
  setTimeout(() => (copie.value = ''), 2000)
}
</script>

<template>
  <div v-for="a in acces" :key="a.id" class="acces">
    <div class="qui">
      <b>{{ a.nom }}</b>
      <div class="small muted">{{ a.email }} · 🔑 {{ a.sansMail ? 'lien personnel' : 'e-mail Nextcloud' }} · {{ dateHeure(a.envoyeLe) }}</div>
    </div>
    <select :value="a.ecriture ? '1' : ''" :disabled="occupe === 'droit' + a.id" aria-label="Droit" @change="changerDroit(a, $event.target.value === '1')">
      <option value="">Lecture seule</option>
      <option value="1">Lecture + dépôt</option>
    </select>
    <a v-if="nc.envoiManuel && !a.sansMail" class="btn" title="Nextcloud n'a pas pu envoyer l'e-mail : envoyez le lien vous-même" :href="lienMail(a)">✉︎ Envoyer</a>
    <button class="btn" @click="details = { a, nouveau: false }">•••</button>
  </div>
  <p v-if="!acces.length" class="small muted">Personne pour l'instant.</p>

  <form class="ajout" @submit.prevent="donnerAcces">
    <h3>Donner un accès (lien + mot de passe)</h3>
    <select v-model="qui" required aria-label="Personne">
      <option value="" disabled>Choisir une personne (avec e-mail)…</option>
      <optgroup v-for="g in candidats" :key="g.label" :label="g.label">
        <option v-for="x in g.l" :key="x.id" :value="x.id">{{ nomComplet(x) }} — {{ x.email }}</option>
      </optgroup>
    </select>
    <div class="droits">
      <label class="case"><input v-model="ecriture" type="radio" :value="false" /> Lecture seule</label>
      <label class="case"><input v-model="ecriture" type="radio" :value="true" /> Lecture + dépôt (il peut vous renvoyer des fichiers)</label>
    </div>
    <textarea v-model="message" rows="2" placeholder="Message joint (facultatif)"></textarea>
    <button class="btn primaire" :disabled="!qui || occupe === 'acces'">{{ occupe === 'acces' ? 'Envoi…' : "Envoyer l'accès" }}</button>
    <label class="case small"><input type="checkbox" :checked="nc.envoiManuel" @change="envoiManuel($event.target.checked)" /> Mon Nextcloud n'envoie pas d'e-mail : j'envoie les liens moi-même</label>
    <p class="small muted">{{ nc.envoiManuel ? "RG crée un lien personnel et ouvre votre messagerie avec le message prêt : il n'y a plus qu'à envoyer." : 'Nextcloud envoie le lien par e-mail ; à défaut, RG crée un lien personnel à transmettre.' }} Le mot de passe se communique à part (SMS, téléphone).</p>
  </form>

  <div v-if="details" class="voile" @mousedown.self="details = null" @keydown.esc="details = null">
    <div class="modale">
      <h2>{{ details.nouveau ? (details.a.sansMail ? 'Lien à envoyer' : 'Accès envoyé') : details.a.nom }}</h2>
      <p v-if="details.nouveau && !details.a.sansMail">Nextcloud envoie le lien par e-mail à <b>{{ details.a.nom }}</b> ({{ details.a.email }}).</p>
      <p v-else-if="details.a.sansMail || details.aEnvoyer">Transmettez ce lien personnel à <b>{{ details.a.nom }}</b> ({{ details.a.email }}).</p>
      <p v-else class="small muted">{{ details.a.email }} · accès {{ details.a.ecriture ? 'lecture + dépôt' : 'lecture seule' }}, envoyé le {{ dateHeure(details.a.envoyeLe) }}.</p>
      <label class="champ"><span>Lien personnel</span>
        <div class="ligne-copie"><input readonly :value="details.a.lien" /><button type="button" class="btn" @click="copier(details.a.lien, 'lien')">{{ copie === 'lien' ? 'Copié ✓' : 'Copier' }}</button></div>
      </label>
      <label class="champ"><span>Mot de passe</span>
        <div class="ligne-copie"><input readonly class="mdp" :value="details.a.motDePasse" /><button type="button" class="btn" @click="copier(details.a.motDePasse, 'mdp')">{{ copie === 'mdp' ? 'Copié ✓' : 'Copier' }}</button></div>
      </label>
      <p class="small muted">Le mot de passe se communique séparément (SMS, téléphone).<template v-if="!details.a.sansMail"> Rien reçu (indésirables) ? Envoyez le lien vous-même.</template></p>
      <div class="boutons">
        <a class="btn" :class="{ primaire: details.a.sansMail || details.aEnvoyer }" :href="lienMail(details.a)">Envoyer le lien par e-mail</a>
        <a v-if="telephone(details.a)" class="btn" :href="lienSMS(details.a)">Mot de passe par SMS</a>
        <template v-if="!details.nouveau">
          <button v-if="!details.a.sansMail" class="btn" :disabled="occupe === 'renv' + details.a.id" @click="renvoyer(details.a)">Renvoyer l'e-mail Nextcloud</button>
          <button class="btn danger" :disabled="occupe === 'ret' + details.a.id" @click="retirer(details.a)">Retirer l'accès</button>
        </template>
      </div>
      <div class="actions"><button class="btn" @click="details = null">Fermer</button></div>
    </div>
  </div>
</template>
