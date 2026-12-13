<script setup>
import { computed, onMounted, ref } from 'vue'
import { state, toast } from '../state.js'
import { soutien, chargerSoutien } from '../soutien.js'
import { relais, chargerRelais, enregistrerRelais, relaisActif, estInvite, listerInvites, inviter, offrirLicence, revoquerInvite, oublierInvite, lienInvitation, publierPaquet, publierVersion, VERSION_SERVEUR, versionPlusRecente } from '../relais.js'

// Paramètres → Régisseur·euses invité·es : diffuser RG par lien personnel (téléchargement +
// synchronisation de leur téléphone sur votre serveur), révocable ; publication des versions.
const distant = ref(null) // { invites: {id: {...}}, paquet }
// Clé Soutien exigée des invité·es sur ce serveur (écrite dans index.php : à redéposer)
const aRedeposer = ref(false)
async function basculerSoutien(e) {
  await enregistrerRelais({ exigerSoutien: e.target.checked })
  aRedeposer.value = true
}
const ETATS_SOUTIEN = { ok: 'clé Soutien ✓', grace: 'clé Soutien expirée (délai de 30 j)', expire: 'clé Soutien expirée : lecture seule', absent: 'sans clé Soutien : pas de synchro' }
const erreur = ref('')
const occupe = ref('')
async function charger() {
  erreur.value = ''
  try {
    distant.value = await listerInvites()
  } catch (e) {
    erreur.value = e.message
  }
}
onMounted(async () => {
  if (!relais.charge) await chargerRelais()
  if (!soutien.charge) await chargerSoutien()
  if (relaisActif() && !estInvite()) charger()
})
const serveurAJour = computed(() => !relais.versionServeur || relais.versionServeur >= VERSION_SERVEUR)
const liste = computed(() =>
  (relais.doc.invites || []).map((x) => ({ ...x, d: distant.value?.invites?.[x.id] || null })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
)
const paquet = computed(() => distant.value?.paquet || null)
const aPublier = computed(() => !paquet.value || versionPlusRecente(state.version, paquet.value.version) || Object.keys(paquet.value.systemes || {}).length < 2)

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

// --- Publier la version installée ---
const notes = ref('')
async function publier() {
  const ok = await action('publier', async () => {
    for (const os of ['mac', 'windows']) await publierPaquet(os)
    await publierVersion(state.version, notes.value)
    return true
  })
  if (ok) {
    toast(`RG ${state.version} publié pour vos invité·es (Mac et Windows)`)
    notes.value = ''
    await charger()
  }
}

// --- Inviter ---
const nouveau = ref({ nom: '', email: '', telephone: '' })
const testeur = ref(false) // licence perpétuelle offerte
const dernier = ref(null)
async function ajouter() {
  let inv = await action('inviter', () => inviter(nouveau.value))
  if (inv && testeur.value) {
    const cle = await action('inviter', () => offrirLicence(inv))
    if (cle) inv = { ...inv, licence: cle }
  }
  if (inv) {
    dernier.value = inv
    nouveau.value = { nom: '', email: '', telephone: '' }
    testeur.value = false
    await charger()
  }
}
async function licence(inv) {
  if (!confirm(`Offrir à ${inv.nom} une licence perpétuelle (clé Soutien sans date de fin) ? Elle s'active toute seule dans son RG à la prochaine synchronisation.`)) return
  if (await action('lic' + inv.id, () => offrirLicence(inv))) {
    toast(`Licence perpétuelle offerte à ${inv.nom}`)
    await charger()
  }
}
const message = (inv) =>
  `Bonjour ${inv.nom.split(' ')[0]},\n\nJe t'invite à utiliser RGtool, mon application de régie générale (planning, équipe, feuilles de route, Jour J…). Voici ton lien personnel pour la télécharger (Mac ou Windows) :\n${lienInvitation(inv)}\n\nGarde-le : il sert aussi au premier lancement (synchronisation avec ton téléphone, nouvelles versions). Il est personnel, ne le transmets pas.${inv.licence ? `\n\nMerci de tester RGtool : tu as une licence perpétuelle. Elle s'active toute seule au premier lancement ; sinon, colle cette clé dans Paramètres → Soutenir RGtool :\n${inv.licence}` : ''}${state.config?.identite?.nom ? '\n\n' + state.config.identite.nom : ''}`
const mailto = (inv) => `mailto:${encodeURIComponent(inv.email || '')}?subject=${encodeURIComponent('Invitation à RGtool')}&body=${encodeURIComponent(message(inv))}`
const sms = (inv) => `sms:${(inv.telephone || '').replace(/[^+0-9]/g, '')}?&body=${encodeURIComponent(`RGtool, ton lien personnel : ${lienInvitation(inv)}`)}`
const copie = ref('')
async function copier(inv) {
  try {
    await navigator.clipboard.writeText(lienInvitation(inv))
    copie.value = inv.id
    setTimeout(() => (copie.value = ''), 2000)
  } catch {
    toast('Copie impossible', 'erreur')
  }
}
async function basculer(inv) {
  const r = !inv.d?.revoque
  if (r && !confirm(`Retirer l'accès de ${inv.nom} ? Son lien et la synchronisation de son téléphone cessent de fonctionner (RG reste installé chez lui·elle, avec ses données).`)) return
  if (await action('rev' + inv.id, () => revoquerInvite(inv.id, r))) {
    toast(r ? `Accès de ${inv.nom} retiré` : `Accès de ${inv.nom} rétabli`)
    await charger()
  }
}
async function oublier(inv) {
  if (!confirm(`Supprimer l'invitation de ${inv.nom} ? Son lien ne marchera plus et ses envois en attente sur le serveur sont effacés.`)) return
  if ((await action('oub' + inv.id, () => oublierInvite(inv.id))) !== undefined) await charger()
}
const fmt = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const mo = (o) => (o / 1048576).toFixed(1).replace('.', ',') + ' Mo'
</script>

<template>
  <section v-if="!estInvite()" id="invitations" class="panneau">
    <h2>Régisseur·euses invité·es</h2>
    <p class="small muted">Proposez RG à d'autres régisseur·euses : chacun·e reçoit un <b>lien personnel</b> vers une page de téléchargement (Mac ou Windows) sur votre serveur. Sans lien valide, rien n'est accessible. Le même lien active la synchronisation de son téléphone (dans une boîte à part, chiffrée avec sa propre clé : vous ne pouvez pas lire ses données) et le prévient des nouvelles versions. Vous pouvez retirer un accès à tout moment.</p>

    <p v-if="!relaisActif()" class="small">Activez d'abord la synchronisation en ligne ci-dessus : les invitations passent par le même serveur.</p>
    <template v-else>
      <p v-if="!serveurAJour" class="err small">⚠ Le fichier index.php du serveur est ancien : téléchargez-le de nouveau (Synchronisation en ligne → ⬇ Télécharger index.php) et redéposez-le à la place de l'ancien. La clé ne change pas.</p>
      <p v-if="erreur" class="err small">⚠ {{ erreur }}</p>
      <p class="small">
        <label class="case"><input type="checkbox" :checked="!!relais.doc.exigerSoutien" @change="basculerSoutien" /> Réserver la synchronisation sur mon serveur aux invité·es ayant une <b>clé Soutien</b></label>
        <span class="muted">Vérifiée par votre serveur. Sans clé : RG fonctionne, téléchargement et mises à jour compris, mais rien n'est envoyé sur votre hébergement. Clé expirée : 30 jours de délai, puis lecture seule.</span>
      </p>
      <p v-if="aRedeposer" class="err small">⚠ Pour appliquer ce choix : Synchronisation en ligne → ⬇ Télécharger index.php, puis redéposez-le sur le serveur (la clé ne change pas).</p>

      <h3>Version proposée au téléchargement</h3>
      <p class="small">
        <template v-if="paquet">En ligne : <b>RG {{ paquet.version }}</b> du {{ fmt(paquet.le) }} <span class="muted">({{ Object.entries(paquet.systemes || {}).map(([k, v]) => `${k === 'mac' ? 'Mac' : 'Windows'} ${mo(v)}`).join(', ') }})</span></template>
        <template v-else>Aucune version en ligne.</template>
        · installée ici : RG {{ state.version }}
      </p>
      <div class="publier">
        <input v-model="notes" placeholder="Nouveautés (facultatif, affiché aux invité·es)" />
        <button class="btn" :class="{ primaire: aPublier }" :disabled="occupe === 'publier' || !serveurAJour" @click="publier">{{ occupe === 'publier' ? 'Envoi des zips…' : `Publier RG ${state.version}` }}</button>
      </div>
      <p class="small muted">RG fabrique les zips Mac et Windows à partir des programmes de cette clé (jamais vos données) et les envoie sur votre serveur. Les invité·es (et vous, sur un autre ordinateur) voient alors « ⬆ Mettre à jour » en haut du menu de RG : un clic installe la version et redémarre.</p>

      <h3>Invitations ({{ liste.length }})</h3>
      <table v-if="liste.length" class="liste">
        <tbody>
          <tr v-for="inv in liste" :key="inv.id" :class="{ revoque: inv.d?.revoque }">
            <td>
              <b>{{ inv.nom }}</b>
              <div class="small muted">
                invité·e le {{ fmt(inv.cree) }}
                <template v-if="inv.d?.telechargements?.length"> · téléchargé {{ inv.d.telechargements.length }}× (dernier : {{ fmt(inv.d.telechargements.at(-1).le) }}, {{ inv.d.telechargements.at(-1).os }})</template>
                <template v-if="inv.d?.inscrit"> · RG activé le {{ fmt(inv.d.inscrit) }}</template>
                <template v-if="inv.d?.taille"> · {{ mo(inv.d.taille) }} en attente</template>
                <template v-if="distant && !inv.d"> · ⚠ inconnue du serveur</template>
                <template v-if="inv.d?.soutien?.exige"> · <span :class="inv.d.soutien.etat === 'ok' ? 'ok' : 'err'">{{ ETATS_SOUTIEN[inv.d.soutien.etat] }}</span><template v-if="inv.d.soutien.fin"> (jusqu'au {{ fmt(inv.d.soutien.fin) }})</template></template>
                <template v-if="inv.licence || inv.d?.licence"> · <span class="ok">★ licence perpétuelle</span></template>
                <template v-if="inv.d?.revoque"> · <b>accès retiré</b></template>
              </div>
            </td>
            <td class="actions nowrap">
              <button class="btn discret mini" @click="copier(inv)">{{ copie === inv.id ? 'Copié ✓' : 'Copier le lien' }}</button>
              <a class="btn discret mini" :href="mailto(inv)">✉︎</a>
              <a v-if="inv.telephone" class="btn discret mini" :href="sms(inv)">SMS</a>
              <button v-if="soutien.peutFabriquer && !inv.licence && !inv.d?.licence" class="btn discret mini" :disabled="occupe === 'lic' + inv.id || !serveurAJour" title="Testeur·euse : clé Soutien sans date de fin" @click="licence(inv)">★ Licence</button>
              <button class="btn discret mini" :disabled="occupe === 'rev' + inv.id" @click="basculer(inv)">{{ inv.d?.revoque ? 'Rétablir' : "Retirer l'accès" }}</button>
              <button class="btn discret mini danger" aria-label="Supprimer l'invitation" :disabled="occupe === 'oub' + inv.id" @click="oublier(inv)">✕</button>
            </td>
          </tr>
        </tbody>
      </table>
      <form class="inviter" @submit.prevent="ajouter">
        <input v-model="nouveau.nom" required placeholder="Prénom et nom" aria-label="Nom" />
        <input v-model="nouveau.email" type="email" placeholder="E-mail (facultatif)" aria-label="E-mail" />
        <input v-model="nouveau.telephone" type="tel" placeholder="Téléphone (facultatif)" aria-label="Téléphone" />
        <button class="btn primaire" :disabled="!nouveau.nom.trim() || occupe === 'inviter' || !serveurAJour">{{ occupe === 'inviter' ? 'Création…' : 'Créer le lien' }}</button>
      </form>
      <p v-if="soutien.peutFabriquer" class="small">
        <label class="case"><input v-model="testeur" type="checkbox" /> <b>Testeur·euse</b> : offrir une licence perpétuelle (clé Soutien sans date de fin, activée toute seule dans son RG)</label>
      </p>
      <p v-if="dernier" class="small ok">
        Lien créé pour {{ dernier.nom }}<template v-if="dernier.licence"> (★ licence perpétuelle)</template> :
        <button class="btn discret mini" @click="copier(dernier)">{{ copie === dernier.id ? 'Copié ✓' : 'Copier' }}</button>
        <a class="btn discret mini" :href="mailto(dernier)">Envoyer par e-mail</a>
        <a v-if="dernier.telephone" class="btn discret mini" :href="sms(dernier)">par SMS</a>
      </p>
    </template>
  </section>
</template>

<style scoped>
h3 { margin: 16px 0 6px; font-size: 14px; }
.publier, .inviter { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.publier input { flex: 1; min-width: 240px; }
.inviter input { flex: 1; min-width: 160px; }
.inviter { margin-top: 10px; }
.mini { padding: 2px 6px; font-size: 12px; }
.nowrap { white-space: nowrap; }
.actions a { text-decoration: none; }
tr.revoque td:first-child { opacity: 0.55; }
.ok { color: var(--ok, #2e7d4f); }
.err { color: var(--danger, #c0392b); }
</style>
