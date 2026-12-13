<script setup>
import { onMounted, ref } from 'vue'
import { api } from '../api.js'
import { state, toast } from '../state.js'
import { relais, chargerRelais, accepterInvitation, estInvite } from '../relais.js'
import { tour } from '../synchro.js'
import { soutien, chargerSoutien } from '../soutien.js'

const emit = defineEmits(['termine'])

// Premier lancement (identité vide) : nom, coordonnées et lien d'invitation éventuel.
const id = state.config?.identite || {}
const f = ref({ nom: id.nom || '', fonction: id.fonction || 'Régie générale', telephone: id.telephone || '', email: id.email || '' })
const lien = ref('')
const lienDuZip = ref(false) // lien glissé dans le zip téléchargé depuis la page d'invitation
onMounted(async () => {
  if (estInvite()) return
  const l = (await api.invitationLocale().catch(() => ({}))).lien
  if (l) {
    lien.value = l
    lienDuZip.value = true
  }
})
const occupe = ref(false)
const initiales = (nom) => nom.split(/[\s-]+/).filter(Boolean).map((m) => m[0].toUpperCase()).join('').slice(0, 3)

async function valider() {
  occupe.value = true
  try {
    if (lien.value.trim()) {
      if (!relais.charge) await chargerRelais()
      const r = await accepterInvitation(lien.value)
      toast(`Invitation acceptée${r.nom ? ' (' + r.nom + ')' : ''} : synchronisation en ligne activée`, 'ok')
      await tour() // la licence offerte par la personne qui invite s'active pendant ce premier tour
      api.oublierInvitationLocale().catch(() => {}) // au mieux : le lien est maintenant dans relais.json
    }
    const c = { ...state.config, identite: { ...state.config.identite, ...f.value, nom: f.value.nom.trim(), initiales: initiales(f.value.nom.trim()) } }
    state.config = await api.saveConfig(c)
    toast('Bienvenue dans RGtool !', 'ok')
    if (!soutien.charge) await chargerSoutien()
    emit('termine', { licence: !!soutien.actif }) // licence active : l'app mobile est proposée tout de suite
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    occupe.value = false
  }
}
</script>

<template>
  <section class="panneau bienvenue">
    <h2>Bienvenue dans RGtool</h2>
    <p class="muted small">Ces informations figurent sur vos feuilles de route et plannings ; tout se modifie ensuite dans Paramètres. Vos données restent sur cet ordinateur (dossier data, à côté du programme).</p>
    <form class="grille" @submit.prevent="valider">
      <label class="champ"><span>Prénom et nom</span><input v-model="f.nom" required autofocus /></label>
      <label class="champ"><span>Fonction</span><input v-model="f.fonction" /></label>
      <label class="champ"><span>Téléphone</span><input v-model="f.telephone" type="tel" /></label>
      <label class="champ"><span>E-mail</span><input v-model="f.email" type="email" /></label>
      <label v-if="!estInvite()" class="champ large"><span>Lien d'invitation reçu (facultatif)</span><input v-model="lien" placeholder="https://…/?i=…" /></label>
      <p v-if="lienDuZip && !estInvite()" class="small ok-txt large">✓ Votre lien d'invitation est déjà là (il était dans le téléchargement) : cliquez simplement sur Commencer.</p>
      <p v-else-if="!estInvite()" class="small muted large">Si quelqu'un vous a invité·e, collez ici son lien : il active la synchronisation avec votre téléphone et vous prévient des nouvelles versions. Vous pourrez aussi le faire plus tard (Paramètres → Synchronisation en ligne).</p>
      <div class="large"><button class="btn primaire" :disabled="!f.nom.trim() || occupe">{{ occupe ? 'Un instant…' : 'Commencer' }}</button></div>
    </form>
  </section>
</template>

<style scoped>
.bienvenue { border: 2px solid var(--accent); margin-bottom: 18px; }
.bienvenue h2 { margin-top: 0; }
.grille { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 16px; }
.large { grid-column: 1 / -1; }
@media (max-width: 700px) { .grille { grid-template-columns: 1fr; } }
</style>
