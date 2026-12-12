<script setup>
import { computed, onMounted, ref } from 'vue'
import { toast } from '../state.js'
import { telecharger } from '../exports.js'
import QrTelephone from './QrTelephone.vue'
import { relais, chargerRelais, enregistrerRelais, nouveauSecret, fichierServeur, lister, lienAssociation, relaisActif, VERSION_SERVEUR, estInvite, accepterInvitation, pageTelechargement } from '../relais.js'
import { tour } from '../synchro.js'

// Paramètres → Synchronisation en ligne (boîte d'échange chiffrée sur un hébergement web)
const url = ref('')
const test = ref(null) // { ok, texte }
onMounted(async () => {
  if (!relais.charge) await chargerRelais()
  url.value = relais.doc.url || ''
})
const propre = (u) => u.trim().replace(/\/+$/, '').replace(/\/index\.php$/, '')
async function enregistrer(champs) {
  try {
    await enregistrerRelais(champs)
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function genererCle() {
  if (relais.doc.secret && !confirm("Nouvelle clé : il faudra redéposer index.php sur le serveur et réassocier le téléphone. Continuer ?")) return
  await enregistrer({ url: propre(url.value), secret: nouveauSecret(), actif: false })
  test.value = null
  toast('Clé créée : téléchargez index.php et déposez-le sur le serveur', 'ok')
}
async function telechargerPhp() {
  telecharger('index.php', await fichierServeur(), 'application/x-httpd-php')
}
async function tester() {
  test.value = { ok: null, texte: 'Test en cours…' }
  try {
    const f = await lister({ url: propre(url.value), secret: relais.doc.secret })
    test.value = relais.versionServeur < VERSION_SERVEUR
      ? { ok: false, texte: 'Connexion réussie, mais index.php est ancien : téléchargez-le de nouveau et redéposez-le (même clé).' }
      : { ok: true, texte: `Connexion réussie : ${Object.keys(f).length} fichier(s) sur le serveur.` }
    if (propre(url.value) !== relais.doc.url) await enregistrer({ url: propre(url.value) })
  } catch (e) {
    test.value = { ok: false, texte: e.message }
  }
}
async function basculer(ev) {
  await enregistrer({ url: propre(url.value), actif: ev.target.checked })
  if (ev.target.checked) tour({ manuel: true })
}
async function copierLien() {
  try {
    await navigator.clipboard.writeText(lienAssociation())
    toast("Lien copié : envoyez-le à votre téléphone (AirDrop, Notes, e-mail à vous-même…) et ouvrez-le (iPhone : Safari, Android : Chrome). Il contient la clé : ne le partagez pas.", 'ok')
  } catch {
    toast("Copie impossible : utilisez plutôt l'envoi par AirDrop d'une journée ou des dispos", 'erreur')
  }
}
const qrOuvert = ref(false)
// Invitation reçue d'un·e autre régisseur·euse : sa boîte d'échange sert de serveur
const lienInv = ref('')
async function accepter() {
  try {
    await accepterInvitation(lienInv.value)
    lienInv.value = ''
    url.value = relais.doc.url
    toast('Invitation acceptée : synchronisation en ligne activée', 'ok')
    tour({ manuel: true })
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function quitterInvitation() {
  if (!confirm("Ne plus utiliser le serveur de l'invitation ? La synchronisation avec votre téléphone s'arrête (vous pourrez recoller le lien plus tard).")) return
  await enregistrer({ url: '', secret: '', actif: false, invitation: '' })
  url.value = ''
}
const derniere = computed(() => (relais.derniere ? new Date(relais.derniere).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''))
</script>

<template>
  <section id="en-ligne" class="panneau">
    <h2>Synchronisation en ligne avec le téléphone</h2>
    <p class="small muted">
      Sans AirDrop : la journée et vos dispos partent vers l'app RGtool Jour J, et la main courante, les heures, les options et les photos de l'iPhone arrivent ici toutes seules (toutes les 20 s quand RG est ouvert et connecté).
      Passe par un petit fichier <b>index.php</b> sur votre hébergement, sans base de données. Tout est <b>chiffré</b> sur l'ordinateur et le téléphone : l'hébergeur ne peut rien lire.
    </p>
    <div v-if="estInvite()" class="invite small">
      <p>Serveur de votre invitation : <b>{{ relais.doc.url }}</b> <span class="muted">(rien à installer : la boîte d'échange est prête)</span></p>
      <p>
        <label class="case"><input type="checkbox" :checked="relais.doc.actif" @change="basculer" /> Synchronisation en ligne activée</label>
      </p>
      <p v-if="relais.soutienServeur?.exige && relais.soutienServeur.etat !== 'ok'" class="err">
        <template v-if="relais.soutienServeur.etat === 'grace'">Votre clé Soutien a expiré : la synchronisation continue encore quelques jours, puis passera en lecture seule.</template>
        <template v-else>Sur ce serveur, la synchronisation en ligne est réservée aux personnes qui soutiennent RGtool.</template>
        <router-link to="/parametres#soutien">Activer ou renouveler une clé Soutien</router-link>
      </p>
      <p>
        Associer le téléphone : <button class="btn" :disabled="!relaisActif()" @click="qrOuvert = true">📱 QR code</button> à scanner avec l'appareil photo, ou <button class="btn discret" :disabled="!relaisActif()" @click="copierLien">copier le lien d'association</button>
        · <a :href="pageTelechargement()" target="_blank">page de téléchargement de RG</a>
        · <button class="btn discret" @click="quitterInvitation">Quitter l'invitation</button>
      </p>
    </div>
    <div v-else-if="!relais.doc.secret" class="invite small">
      <p>Quelqu'un vous a invité·e ? Collez son lien : tout est prêt, sans hébergement à vous.</p>
      <div class="ligne">
        <input v-model="lienInv" placeholder="https://…/?i=…" aria-label="Lien d'invitation" />
        <button class="btn primaire" :disabled="!lienInv.trim()" @click="accepter">Utiliser ce lien</button>
      </div>
      <p class="muted">Sinon, avec votre propre hébergement web :</p>
    </div>
    <ol v-if="!estInvite()" class="etapes small">
      <li>Adresse du serveur (sous-domaine créé dans Hostinger) :
        <input v-model="url" class="url" placeholder="https://rg.mondomaine.fr" @change="relais.doc.secret && enregistrer({ url: propre(url) })" />
      </li>
      <li>
        <button class="btn" @click="genererCle">{{ relais.doc.secret ? 'Nouvelle clé…' : 'Créer la clé secrète' }}</button>
        <span v-if="relais.doc.secret" class="muted"> clé créée</span>
      </li>
      <li>
        <button class="btn" :disabled="!relais.doc.secret" @click="telechargerPhp">⬇ Télécharger index.php</button>
        puis déposez-le à la racine du sous-domaine (Hostinger → Gestionnaire de fichiers → dossier du sous-domaine).
      </li>
      <li>
        <button class="btn" :disabled="!relais.doc.secret" @click="tester">Tester la connexion</button>
        <span v-if="test" :class="test.ok ? 'ok' : test.ok === false ? 'err' : 'muted'"> {{ test.texte }}</span>
      </li>
      <li>
        <label class="case"><input type="checkbox" :checked="relais.doc.actif" :disabled="!relais.doc.secret" @change="basculer" /> Activer la synchronisation en ligne</label>
      </li>
      <li>
        Associer le téléphone (iPhone ou Android) : <button class="btn" :disabled="!relaisActif()" @click="qrOuvert = true">📱 QR code</button> à scanner avec l'appareil photo (installe l'app et la relie à RG), ou
        <button class="btn discret" :disabled="!relaisActif()" @click="copierLien">copier le lien d'association</button>. Sur Mac, l'envoi d'une journée par AirDrop <i>après</i> l'activation l'associe aussi.
      </li>
    </ol>
    <p v-if="!estInvite() && relaisActif() && relais.versionServeur && relais.versionServeur < VERSION_SERVEUR" class="small err">
      ⚠ Le fichier index.php du serveur est ancien : téléchargez-le de nouveau ci-dessus et redéposez-le à la place de l'ancien (la clé ne change pas).
    </p>
    <p v-if="relaisActif()" class="small">
      État :
      <span v-if="relais.erreur" class="err">⚠ {{ relais.erreur }}</span>
      <span v-else-if="derniere" class="ok">✓ synchronisé à {{ derniere }}</span>
      <span v-if="!relais.erreur && derniere" :class="relais.iphoneVu ? 'ok' : 'muted'"> · {{ relais.iphoneVu ? 'téléphone associé' : 'téléphone pas encore associé (📱 QR code ci-dessus)' }}</span>
      <span v-else class="muted">en attente</span>
      · <button class="btn discret" :disabled="relais.enCours" @click="tour({ manuel: true })">Synchroniser maintenant</button>
    </p>
    <QrTelephone v-if="qrOuvert" @fermer="qrOuvert = false" />
  </section>
</template>

<style scoped>
.etapes li { margin: 6px 0; }
.url { max-width: 320px; display: inline-block; margin-left: 6px; }
.ok { color: var(--ok, #2e7d4f); }
.err { color: var(--danger, #c0392b); }
.case input { width: auto; }
.invite { margin: 8px 0; }
.invite .ligne { display: flex; gap: 8px; }
.invite .ligne input { flex: 1; }
</style>
