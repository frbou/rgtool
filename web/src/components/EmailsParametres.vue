<script setup>
import { nextTick, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api.js'
import { state, toast } from '../state.js'
import { smtp, chargerSmtp, FOURNISSEURS_SMTP } from '../emails.js'

// Paramètres → Envoi des e-mails : serveur SMTP de la messagerie de la personne
// (demandes de disponibilité). Le mot de passe n'est jamais relu par l'interface.
const f = reactive({ hote: '', port: 465, securite: 'ssl', utilisateur: '', motDePasse: '', expediteur: '', nom: '' })
const note = ref('')
const enCours = ref(false)
const section = ref(null)
const route = useRoute()
onMounted(async () => {
  await chargerSmtp()
  Object.assign(f, { port: 465, securite: 'ssl', ...smtp.reglages, motDePasse: '' })
  if (!f.nom) f.nom = state.config?.identite?.nom || ''
  // Lien « Paramètres → Envoi des e-mails » (page Disponibilités) : amène à cette section
  if (route.hash === '#emails') nextTick(() => setTimeout(() => section.value?.scrollIntoView({ block: 'start' }), 400))
})
function choisir(nom) {
  const x = FOURNISSEURS_SMTP.find((y) => y.nom === nom)
  if (!x) return
  Object.assign(f, { hote: x.hote, port: x.port, securite: x.securite })
  note.value = x.note || ''
}
async function enregistrer() {
  enCours.value = true
  try {
    await api.saveSmtp({ ...f, expediteur: f.expediteur || f.utilisateur })
    f.motDePasse = ''
    await chargerSmtp()
    toast('Envoi des e-mails enregistré', 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    enCours.value = false
  }
}
async function tester() {
  enCours.value = true
  try {
    const a = smtp.reglages.expediteur
    const r = await api.envoyerEmails([{ a, sujet: 'RGtool : e-mail de test', corps: "Ceci est un e-mail de test envoyé par RGtool.\n\nSi vous le lisez, l'envoi des demandes de disponibilité fonctionne." }])
    const x = r.resultats?.[0]
    x?.ok ? toast(`E-mail de test envoyé à ${a} : vérifiez votre boîte (et les indésirables)`, 'ok') : toast(x?.erreur || 'Envoi impossible', 'erreur')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    enCours.value = false
  }
}
async function oublier() {
  if (!confirm("Oublier les réglages d'envoi (et le mot de passe) ?")) return
  await api.supprimerSmtp()
  await chargerSmtp()
  Object.assign(f, { hote: '', utilisateur: '', motDePasse: '', expediteur: '' })
}
</script>

<template>
  <section id="emails" ref="section" class="panneau">
    <h2>Envoi des e-mails</h2>
    <p class="small muted">
      Pour envoyer les demandes de disponibilité en un clic, depuis votre adresse (Mac, Windows, Linux) : réglez le serveur d'envoi (SMTP) de votre messagerie. Sans réglage, RG ouvre votre messagerie pour chaque personne.
      Le mot de passe reste sur cet ordinateur (dossier data), jamais affiché : préférez un <b>mot de passe d'application</b> quand votre messagerie en propose.
    </p>
    <div class="grille">
      <label class="champ"><span>Messagerie</span>
        <select @change="choisir($event.target.value)">
          <option value="">Choisir pour pré-remplir…</option>
          <option v-for="x in FOURNISSEURS_SMTP" :key="x.nom">{{ x.nom }}</option>
        </select>
      </label>
      <label class="champ"><span>Serveur d'envoi (SMTP)</span><input v-model.trim="f.hote" placeholder="smtp.exemple.fr" /></label>
      <label class="champ"><span>Port</span><input v-model.number="f.port" type="number" min="1" /></label>
      <label class="champ"><span>Sécurité</span>
        <select v-model="f.securite"><option value="ssl">SSL/TLS (465)</option><option value="starttls">STARTTLS (587)</option></select>
      </label>
      <label class="champ"><span>Identifiant (souvent l'adresse)</span><input v-model.trim="f.utilisateur" autocomplete="off" /></label>
      <label class="champ"><span>Mot de passe</span><input v-model="f.motDePasse" type="password" autocomplete="new-password" :placeholder="smtp.motDePasseEnregistre ? 'enregistré (laisser vide pour le garder)' : ''" /></label>
      <label class="champ"><span>Adresse d'envoi</span><input v-model.trim="f.expediteur" :placeholder="f.utilisateur || 'vous@exemple.fr'" /></label>
      <label class="champ"><span>Nom affiché</span><input v-model="f.nom" /></label>
    </div>
    <p v-if="note" class="small">{{ note }}</p>
    <div class="boutons">
      <button class="btn primaire" :disabled="enCours || !f.hote || !(f.expediteur || f.utilisateur)" @click="enregistrer">Enregistrer</button>
      <button v-if="smtp.pret" class="btn" :disabled="enCours" @click="tester">Envoyer un e-mail de test à {{ smtp.reglages.expediteur }}</button>
      <button v-if="smtp.pret" class="btn discret" @click="oublier">Oublier</button>
      <span v-if="smtp.pret" class="small ok">✓ Envoi réglé ({{ smtp.reglages.hote }})</span>
    </div>
  </section>
</template>

<style scoped>
.boutons { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 10px; }
.ok { color: var(--ok); }
</style>
