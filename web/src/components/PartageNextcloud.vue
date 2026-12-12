<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { api } from '../api.js'
import { state, toast } from '../state.js'
import { personnes, nomComplet, equipeDe, structures } from '../annuaire.js'
import { programmationDe } from '../programmation.js'

// Partage des documents du projet avec les régisseurs, via Nextcloud :
// un dossier par projet, un accès personnel (lien + mot de passe) par personne.
const props = defineProps({ projet: Object })
const nc = ref(null) // état de la connexion
const p = ref(null) // { dossier, webUrl, fichiers, acces, erreur }
const charge = ref(false)
const occupe = ref('')
const locaux = ref([]) // documents joints au projet dans RG

async function charger() {
  try {
    nc.value = await api.nextcloud()
    p.value = await api.partage(props.projet.id)
    locaux.value = await api.documents('projets', props.projet.id).catch(() => [])
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    charge.value = true
  }
}
const equipe = computed(() => equipeDe(props.projet.id))
const prog = computed(() => programmationDe(props.projet.id))
onMounted(() => {
  charger()
  if (!personnes.etat.charge) personnes.charger()
  if (!structures.etat.charge) structures.charger()
  equipe.value.charger()
  prog.value.charger()
})
watch(() => props.projet.id, charger)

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

// --- Dossier ---
const nomDossier = computed(() => `${nc.value?.racine || 'RG'}/${props.projet.nom}`)
async function creerDossier() {
  const r = await action('dossier', () => api.partageDossier(props.projet.id))
  if (r) {
    toast(`Dossier « ${r.dossier} » créé sur Nextcloud`)
    await charger()
  }
}

// --- Documents ---
const survol = ref(false)
const envoi = ref(0)
async function envoyer(fichiers) {
  for (const f of fichiers) {
    envoi.value++
    try {
      await api.partageEnvoyer(props.projet.id, f)
    } catch (e) {
      toast(`${f.name} : ${e.message}`, 'erreur')
    } finally {
      envoi.value--
    }
  }
  await charger()
}
const surDepot = (ev) => {
  survol.value = false
  envoyer([...(ev.dataTransfer?.files || [])])
}
const choisis = (ev) => {
  envoyer([...ev.target.files])
  ev.target.value = ''
}
const nomsDistants = computed(() => new Set((p.value?.fichiers || []).map((f) => f.nom)))
const aCopier = computed(() => locaux.value.filter((d) => !nomsDistants.value.has(d.nom)))
const selection = ref([])
async function copier() {
  const r = await action('copier', () => api.partageCopier(props.projet.id, selection.value))
  if (r) {
    toast(`${r.length} document(s) copié(s) sur Nextcloud`)
    selection.value = []
    await charger()
  }
}
async function supprimerFichier(f) {
  if (!confirm(`Supprimer « ${f.nom} » du dossier partagé ? (Il va dans la corbeille Nextcloud.)`)) return
  if (await action('suppr' + f.nom, () => api.partageSupprimerFichier(props.projet.id, f.nom))) await charger()
}
const taille = (o) => (o < 1024 ? o + ' o' : o < 1048576 ? Math.round(o / 1024) + ' Ko' : (o / 1048576).toFixed(1).replace('.', ',') + ' Mo')
const date = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

// --- Accès des régisseurs ---
// Suggestions : équipe embauchée, puis personnes des compagnies programmées, puis le reste de l'annuaire (avec e-mail)
const dejaAcces = computed(() => new Set((p.value?.acces || []).map((a) => a.personneId)))
const candidats = computed(() => {
  const avecMail = personnes.etat.doc.items.filter((x) => x.email && !dejaAcces.value.has(x.id))
  const idsEquipe = new Set(equipe.value.etat.doc.items.map((a) => a.personneId))
  const idsCies = new Set()
  for (const e of prog.value.etat.doc.items) {
    for (const pid of e.accueillis || []) idsCies.add(pid)
    for (const m of structures.trouver(e.structureId)?.membres || []) idsCies.add(m.personneId)
  }
  const tri = (a, b) => nomComplet(a).localeCompare(nomComplet(b), 'fr')
  return [
    { label: 'Équipe du projet', l: avecMail.filter((x) => idsEquipe.has(x.id)).sort(tri) },
    { label: 'Compagnies programmées', l: avecMail.filter((x) => !idsEquipe.has(x.id) && idsCies.has(x.id)).sort(tri) },
    { label: 'Répertoire', l: avecMail.filter((x) => !idsEquipe.has(x.id) && !idsCies.has(x.id)).sort(tri) },
  ].filter((g) => g.l.length)
})
const qui = ref('')
const ecriture = ref(false)
const message = ref('')
async function donnerAcces() {
  const r = await action('acces', () => api.partageAcces(props.projet.id, { personneId: qui.value, ecriture: ecriture.value, message: message.value }))
  if (!r) return
  p.value = { ...p.value, ...r }
  const a = r.acces.find((x) => x.personneId === qui.value)
  qui.value = ''
  ecriture.value = false
  message.value = ''
  details.value = { a, nouveau: true }
  // Lien à envoyer soi-même : la messagerie s'ouvre avec le message prêt
  if (a?.sansMail) window.location.href = lienMail(a)
}
// Nextcloud sans envoi d'e-mail : RG crée des liens personnels envoyés depuis votre messagerie
async function envoiManuel(v) {
  try {
    nc.value = await api.nextcloudReglages({ envoiManuel: v })
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function changerDroit(a, v) {
  const r = await action('droit' + a.id, () => api.partageDroit(props.projet.id, a.id, v))
  if (r) p.value = { ...p.value, ...r }
}
async function renvoyer(a) {
  const r = await action('renv' + a.id, () => api.partageRenvoyer(props.projet.id, a.id))
  if (!r) return
  p.value = { ...p.value, ...r.partage }
  if (r.envoye) toast(`E-mail d'accès renvoyé à ${a.email}`)
  else details.value = { a, nouveau: false, aEnvoyer: true }
}
async function retirer(a) {
  if (!confirm(`Retirer l'accès de ${a.nom} ? Son lien ne fonctionnera plus.`)) return
  const r = await action('ret' + a.id, () => api.partageRetirer(props.projet.id, a.id))
  if (r) {
    p.value = { ...p.value, ...r }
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
  const droit = a.ecriture ? "Vous pouvez consulter les documents et y déposer les vôtres." : 'Vous pouvez consulter et télécharger les documents.'
  const corps = `Bonjour ${prenom(a)},\n\nVoici l'accès au dossier de documents du projet « ${props.projet.nom} » :\n${a.lien}\n\n${droit} Le mot de passe vous est communiqué séparément (SMS).${signature ? '\n\n' + signature : ''}`
  return `mailto:${encodeURIComponent(a.email)}?subject=${encodeURIComponent('Documents — ' + props.projet.nom)}&body=${encodeURIComponent(corps)}`
}
const lienSMS = (a) => `sms:${telephone(a).replace(/[^+0-9]/g, '')}?&body=${encodeURIComponent(`Mot de passe du dossier de documents « ${props.projet.nom} » : ${a.motDePasse}`)}`
const copie = ref('')
async function copier2(texte, cle) {
  try {
    await navigator.clipboard.writeText(texte)
  } catch {
    const t = document.createElement('textarea')
    t.value = texte
    document.body.append(t)
    t.select()
    document.execCommand('copy')
    t.remove()
  }
  copie.value = cle
  setTimeout(() => (copie.value = ''), 2000)
}
const fmtDate = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
</script>

<template>
  <div class="partage">
    <p v-if="!charge" class="muted">Chargement…</p>

    <div v-else-if="!nc?.connecte" class="panneau vide">
      <h2>Partage avec les régisseurs (Nextcloud)</h2>
      <p>Déposez les documents du projet (plans, fiches techniques, conduites…) dans un dossier Nextcloud et donnez à chaque régisseur un accès personnel, sans compte à créer.</p>
      <p class="small">Connectez d'abord RG à votre Nextcloud : <router-link to="/parametres#nextcloud">Paramètres → Nextcloud</router-link>.</p>
    </div>

    <div v-else-if="!p?.dossier" class="panneau vide">
      <h2>Partage avec les régisseurs (Nextcloud)</h2>
      <p>Aucun dossier Nextcloud pour ce projet.</p>
      <button class="btn primaire" :disabled="occupe === 'dossier'" @click="creerDossier">{{ occupe === 'dossier' ? 'Création…' : `Créer le dossier « ${nomDossier} »` }}</button>
      <p class="small muted">Compte : {{ nc.nom }}<template v-if="nc.email"> ({{ nc.email }})</template></p>
    </div>

    <template v-else>
      <div class="entete-partage">
        <div>
          <b>📁 {{ p.dossier }}</b>
          <span class="small muted"> · Nextcloud de {{ nc.nom }}</span>
        </div>
        <div class="outils">
          <a v-if="p.webUrl" :href="p.webUrl" target="_blank" class="btn">Ouvrir dans Nextcloud</a>
          <button class="btn" @click="charger">Actualiser</button>
        </div>
      </div>
      <p v-if="p.erreur" class="erreur-nc">⚠ {{ p.erreur }}</p>

      <div class="colonnes">
        <section class="panneau">
          <h2>Documents partagés <span class="muted small">({{ (p.fichiers || []).length }})</span></h2>
          <label class="depot" :class="{ survol }" @dragover.prevent="survol = true" @dragleave="survol = false" @drop.prevent="surDepot">
            <input type="file" multiple @change="choisis" />
            <span v-if="envoi">Envoi en cours ({{ envoi }})…</span>
            <span v-else>Glissez des fichiers ici, ou <u>choisissez-les</u></span>
          </label>
          <table v-if="p.fichiers?.length" class="liste fichiers">
            <tbody>
              <tr v-for="f in p.fichiers" :key="f.chemin">
                <td>
                  <a :href="f.webUrl" target="_blank">{{ f.dossier ? '📁 ' : '' }}{{ f.nom }}</a>
                </td>
                <td class="small muted nowrap">{{ f.dossier ? '' : taille(f.taille) }}</td>
                <td class="small muted nowrap">{{ date(f.modifLe) }}</td>
                <td class="actions"><button class="btn discret mini danger" :disabled="occupe === 'suppr' + f.nom" aria-label="Supprimer" @click="supprimerFichier(f)">✕</button></td>
              </tr>
            </tbody>
          </table>
          <p v-else-if="p.fichiers" class="small muted">Dossier vide.</p>

          <details v-if="aCopier.length" class="copie">
            <summary class="small">Copier des documents déjà joints au projet dans RG ({{ aCopier.length }})</summary>
            <label v-for="d in aCopier" :key="d.nom" class="case small"><input v-model="selection" type="checkbox" :value="d.nom" /> {{ d.nom }} <span class="muted">{{ taille(d.taille) }}</span></label>
            <button class="btn" :disabled="!selection.length || occupe === 'copier'" @click="copier">{{ occupe === 'copier' ? 'Copie…' : `Copier ${selection.length} document(s)` }}</button>
          </details>
          <p class="small muted">Les documents ajoutés ensuite sont visibles tout de suite par les régisseurs : inutile de renvoyer l'accès.</p>
        </section>

        <section class="panneau">
          <h2>Régisseur·euses <span class="muted small">({{ (p.acces || []).length }})</span></h2>
          <div v-for="a in p.acces" :key="a.id" class="acces">
            <div class="qui">
              <b>{{ a.nom }}</b>
              <div class="small muted">{{ a.email }} · {{ a.sansMail ? 'lien personnel' : 'e-mail Nextcloud' }} · {{ fmtDate(a.envoyeLe) }}</div>
            </div>
            <select :value="a.ecriture ? '1' : ''" :disabled="occupe === 'droit' + a.id" aria-label="Droit" @change="changerDroit(a, $event.target.value === '1')">
              <option value="">Lecture seule</option>
              <option value="1">Lecture + dépôt</option>
            </select>
            <a v-if="nc.envoiManuel && !a.sansMail" class="btn" title="Nextcloud n'a pas pu envoyer l'e-mail : envoyez le lien vous-même" :href="lienMail(a)">✉︎ Envoyer</a>
            <button class="btn" @click="details = { a, nouveau: false }">•••</button>
          </div>
          <p v-if="!p.acces?.length" class="small muted">Aucun accès pour l'instant.</p>

          <form class="ajout" @submit.prevent="donnerAcces">
            <h3>Donner un accès</h3>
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
            <p class="small muted">{{ nc.envoiManuel ? "RG crée un lien personnel et ouvre votre messagerie avec le message prêt : il n'y a plus qu'à envoyer." : "Nextcloud envoie le lien par e-mail ; à défaut, RG crée un lien personnel à transmettre." }} Le mot de passe se communique à part (SMS, téléphone).</p>
          </form>
        </section>
      </div>
    </template>

    <div v-if="details" class="voile" @mousedown.self="details = null" @keydown.esc="details = null">
      <div class="modale">
        <h2>{{ details.nouveau ? (details.a.sansMail ? 'Lien à envoyer' : 'Accès envoyé') : details.a.nom }}</h2>
        <p v-if="details.nouveau && !details.a.sansMail">Nextcloud envoie le lien par e-mail à <b>{{ details.a.nom }}</b> ({{ details.a.email }}).</p>
        <p v-else-if="details.a.sansMail || details.aEnvoyer">Transmettez ce lien personnel à <b>{{ details.a.nom }}</b> ({{ details.a.email }}).</p>
        <p v-else class="small muted">{{ details.a.email }} · accès {{ details.a.ecriture ? 'lecture + dépôt' : 'lecture seule' }}, envoyé le {{ fmtDate(details.a.envoyeLe) }}.</p>
        <label class="champ"><span>Lien personnel</span>
          <div class="ligne-copie"><input readonly :value="details.a.lien" /><button type="button" class="btn" @click="copier2(details.a.lien, 'lien')">{{ copie === 'lien' ? 'Copié ✓' : 'Copier' }}</button></div>
        </label>
        <label class="champ"><span>Mot de passe</span>
          <div class="ligne-copie"><input readonly class="mdp" :value="details.a.motDePasse" /><button type="button" class="btn" @click="copier2(details.a.motDePasse, 'mdp')">{{ copie === 'mdp' ? 'Copié ✓' : 'Copier' }}</button></div>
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
  </div>
</template>

<style scoped>
.entete-partage { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
.outils { display: flex; gap: 8px; }
.erreur-nc { color: var(--err); font-weight: 600; }
.colonnes { display: grid; grid-template-columns: 1.2fr 1fr; gap: 14px; align-items: start; }
.colonnes .panneau { padding: 14px 16px; margin: 0; }
h2 { margin: 0 0 10px; }
h3 { margin: 16px 0 8px; font-size: 14px; }
.depot { display: block; border: 2px dashed var(--line); border-radius: 8px; padding: 18px; text-align: center; color: var(--muted); cursor: pointer; position: relative; margin-bottom: 10px; }
.depot.survol { border-color: var(--accent); color: var(--accent); }
.depot input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.fichiers td { padding: 6px 8px 6px 0; }
.fichiers a { text-decoration: none; }
.nowrap { white-space: nowrap; }
.mini { padding: 2px 6px; font-size: 12px; }
.copie { margin: 10px 0; }
.copie .case { display: flex; gap: 6px; align-items: center; padding: 2px 0; }
.copie .case input { width: auto; }
.copie .btn { margin-top: 6px; }
.acces { display: flex; gap: 8px; align-items: center; padding: 8px 0; border-top: 1px solid var(--line); }
.acces .qui { flex: 1; min-width: 0; }
.acces select { width: auto; }
.ajout { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--line); margin-top: 8px; }
.droits { display: flex; flex-direction: column; gap: 4px; }
.case { display: flex; gap: 6px; align-items: center; font-size: 13.5px; }
.case input { width: auto; }
.ligne-copie { display: flex; gap: 6px; }
.ligne-copie input { flex: 1; }
.mdp { font-family: ui-monospace, Menlo, monospace; font-size: 15px; letter-spacing: 0.04em; }
.modale .champ { margin-bottom: 10px; }
.boutons { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.boutons a { text-decoration: none; }
@media (max-width: 1000px) { .colonnes { grid-template-columns: 1fr; } }
</style>
