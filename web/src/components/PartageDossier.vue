<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { api } from '../api.js'
import { state, toast } from '../state.js'
import { personnes, nomComplet, equipeDe, structures } from '../annuaire.js'
import { programmationDe } from '../programmation.js'

// Partage par dossier synchronisé : RG dépose les documents du projet dans un
// dossier de Google Drive / OneDrive / Dropbox / iCloud du poste ; le partage
// avec les régisseurs se fait dans le service, par e-mail.
const props = defineProps({ projet: Object, reglages: Object })
const p = ref(null) // { dossier, chemin, fichiers, invites, web, erreur }
const locaux = ref([])
const charge = ref(false)
const occupe = ref('')
const service = computed(() => props.reglages?.nomService || 'Dossier')

async function charger() {
  try {
    p.value = await api.syncProjet(props.projet.id)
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

async function creerDossier() {
  const r = await action('dossier', () => api.syncDossier(props.projet.id))
  if (r) {
    toast(`Dossier « ${r.dossier} » créé dans ${service.value}`)
    await charger()
  }
}
const ouvrir = () => action('ouvrir', () => api.syncOuvrir(props.projet.id))

// --- Documents ---
const survol = ref(false)
const envoi = ref(0)
async function envoyer(fichiers) {
  for (const f of fichiers) {
    envoi.value++
    try {
      await api.syncEnvoyer(props.projet.id, f)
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
const distants = computed(() => new Map((p.value?.fichiers || []).map((f) => [f.nom, f])))
const aCopier = computed(() => locaux.value.filter((d) => !distants.value.has(d.nom)))
const perimes = computed(() => (p.value?.fichiers || []).filter((f) => f.deRG && f.dansRG && !f.aJour))
const selection = ref([])
async function copier(noms) {
  const r = await action('copier', () => api.syncCopier(props.projet.id, noms))
  if (r) {
    toast(`${r.copies} document(s) copié(s) dans le dossier partagé`)
    selection.value = []
    await charger()
  }
}
async function importer(f) {
  const r = await action('imp' + f.nom, () => api.syncImporter(props.projet.id, f.nom))
  if (r) {
    toast(`« ${r.nom} » ajouté aux documents du projet`)
    await charger()
  }
}
async function supprimerFichier(f) {
  if (!confirm(`Supprimer « ${f.nom} » du dossier partagé ? Il disparaît aussi pour les régisseurs (récupérable quelques jours dans la corbeille de ${service.value}).`)) return
  if (await action('suppr' + f.nom, () => api.syncSupprimer(props.projet.id, f.nom))) await charger()
}
const taille = (o) => (o < 1024 ? o + ' o' : o < 1048576 ? Math.round(o / 1024) + ' Ko' : (o / 1048576).toFixed(1).replace('.', ',') + ' Mo')
const date = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

// --- Régisseurs : aide-mémoire du partage fait dans le service ---
const invites = computed(() => p.value?.invites || [])
const dejaInvite = computed(() => new Set(invites.value.map((a) => a.personneId)))
const candidats = computed(() => {
  const avecMail = personnes.etat.doc.items.filter((x) => x.email && !dejaInvite.value.has(x.id))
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
const choix = ref([])
const choisies = computed(() => choix.value.map((id) => personnes.trouver(id)).filter(Boolean))
const adresses = computed(() => choisies.value.map((x) => x.email).join(', '))
const copie = ref(false)
async function copierAdresses() {
  try {
    await navigator.clipboard.writeText(adresses.value)
  } catch {
    const t = document.createElement('textarea')
    t.value = adresses.value
    document.body.append(t)
    t.select()
    document.execCommand('copy')
    t.remove()
  }
  copie.value = true
  setTimeout(() => (copie.value = false), 2000)
}
async function noterPartage() {
  const le = new Date().toISOString()
  const l = [...invites.value, ...choisies.value.map((x) => ({ personneId: x.id, nom: nomComplet(x), email: x.email, le }))]
  const r = await action('invites', () => api.syncInvites(props.projet.id, l))
  if (r) {
    p.value = { ...p.value, invites: r.invites }
    toast(`${choisies.value.length} personne(s) notée(s) comme ayant accès`)
    choix.value = []
  }
}
async function retirerInvite(a) {
  const l = invites.value.filter((x) => x !== a)
  const r = await action('ret' + a.email, () => api.syncInvites(props.projet.id, l))
  if (r) {
    p.value = { ...p.value, invites: r.invites }
    toast(`${a.nom} retiré·e de la liste : pensez à retirer aussi son accès dans ${service.value}`)
  }
}
const lienPrevenir = computed(() => {
  const signature = state.config?.identite?.nom || ''
  const corps = `Bonjour,\n\nLes documents du projet « ${props.projet.nom} » sont dans le dossier partagé « ${p.value?.dossier} » (${service.value}).${p.value?.web ? '\n' + p.value.web : ''}\n\nIls sont mis à jour au fil de la préparation.${signature ? '\n\n' + signature : ''}`
  return `mailto:${choisies.value.map((x) => encodeURIComponent(x.email)).join(',')}?subject=${encodeURIComponent('Documents — ' + props.projet.nom)}&body=${encodeURIComponent(corps)}`
})
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '')
</script>

<template>
  <div class="partage">
    <p v-if="!charge" class="muted">Chargement…</p>

    <div v-else-if="!reglages?.existe" class="panneau vide">
      <h2>Partage avec les régisseurs ({{ service }})</h2>
      <p>Le dossier synchronisé de cet ordinateur ({{ reglages?.ordinateur }}) n'est pas choisi ou n'existe pas ici.</p>
      <p class="small"><router-link to="/parametres#partage">Paramètres → Partage avec les régisseurs</router-link></p>
    </div>

    <div v-else-if="!p?.dossier" class="panneau vide">
      <h2>Partage avec les régisseurs ({{ service }})</h2>
      <p>Aucun dossier partagé pour ce projet.</p>
      <button class="btn primaire" :disabled="occupe === 'dossier'" @click="creerDossier">{{ occupe === 'dossier' ? 'Création…' : `Créer le dossier « ${reglages.racine}/${projet.nom} »` }}</button>
      <p class="small muted">Dans {{ reglages.chemin }}</p>
    </div>

    <template v-else>
      <div class="entete-partage">
        <div>
          <b>📁 {{ reglages.racine }}/{{ p.dossier }}</b>
          <span class="small muted"> · {{ service }}</span>
        </div>
        <div class="outils">
          <button class="btn" @click="ouvrir">{{ reglages.systeme === 'windows' ? "Ouvrir dans l'Explorateur" : 'Ouvrir dans le Finder' }}</button>
          <a v-if="p.web" :href="p.web" target="_blank" class="btn">Ouvrir {{ service }} en ligne</a>
          <button class="btn" @click="charger">Actualiser</button>
        </div>
      </div>
      <p v-if="p.erreur" class="erreur-nc">⚠ {{ p.erreur }}</p>

      <div class="colonnes">
        <section class="panneau">
          <h2>Documents partagés <span class="muted small">({{ (p.fichiers || []).length }})</span></h2>
          <label class="depot" :class="{ survol }" @dragover.prevent="survol = true" @dragleave="survol = false" @drop.prevent="surDepot">
            <input type="file" multiple @change="choisis" />
            <span v-if="envoi">Copie en cours ({{ envoi }})…</span>
            <span v-else>Glissez des fichiers ici, ou <u>choisissez-les</u></span>
          </label>
          <p v-if="perimes.length" class="perimes small">
            ⟳ {{ perimes.length }} document(s) modifié(s) dans RG depuis la copie : {{ perimes.map((f) => f.nom).join(', ') }}
            <button class="btn mini" :disabled="occupe === 'copier'" @click="copier(perimes.map((f) => f.nom))">Mettre à jour</button>
          </p>
          <table v-if="p.fichiers?.length" class="liste fichiers">
            <tbody>
              <tr v-for="f in p.fichiers" :key="f.nom">
                <td>
                  <span v-if="f.dossier">📁 {{ f.nom }}</span>
                  <a v-else :href="api.syncUrlFichier(projet.id, f.nom)" target="_blank">{{ f.nom }}</a>
                  <span v-if="f.depose && !f.dansRG" class="pastille" title="Ajouté par quelqu'un d'autre ou à la main, pas encore dans les documents RG du projet">déposé</span>
                </td>
                <td class="small muted nowrap">{{ f.dossier ? '' : taille(f.taille) }}</td>
                <td class="small muted nowrap">{{ date(f.modifLe) }}</td>
                <td class="actions nowrap">
                  <button v-if="f.depose && !f.dansRG" class="btn discret mini" :disabled="occupe === 'imp' + f.nom" title="Copier dans les documents du projet dans RG" @click="importer(f)">→ RG</button>
                  <button v-if="!f.dossier" class="btn discret mini danger" :disabled="occupe === 'suppr' + f.nom" aria-label="Supprimer" @click="supprimerFichier(f)">✕</button>
                </td>
              </tr>
            </tbody>
          </table>
          <p v-else-if="p.fichiers" class="small muted">Dossier vide.</p>

          <details v-if="aCopier.length" class="copie">
            <summary class="small">Copier des documents déjà joints au projet dans RG ({{ aCopier.length }})</summary>
            <label v-for="d in aCopier" :key="d.nom" class="case small"><input v-model="selection" type="checkbox" :value="d.nom" /> {{ d.nom }} <span class="muted">{{ taille(d.taille) }}</span></label>
            <button class="btn" :disabled="!selection.length || occupe === 'copier'" @click="copier(selection)">{{ occupe === 'copier' ? 'Copie…' : `Copier ${selection.length} document(s)` }}</button>
          </details>
          <p class="small muted">{{ service }} envoie lui-même le dossier en ligne : les régisseurs voient les documents dès la fin de la synchronisation (l'application {{ service }} doit tourner sur cet ordinateur).</p>
        </section>

        <section class="panneau">
          <h2>Régisseur·euses <span class="muted small">({{ invites.length }})</span></h2>
          <div v-for="a in invites" :key="a.email" class="acces">
            <div class="qui">
              <b>{{ a.nom }}</b>
              <div class="small muted">{{ a.email }} · depuis le {{ fmtDate(a.le) }}</div>
            </div>
            <button class="btn discret mini danger" :disabled="occupe === 'ret' + a.email" aria-label="Retirer de la liste" @click="retirerInvite(a)">✕</button>
          </div>
          <p v-if="!invites.length" class="small muted">Personne pour l'instant.</p>

          <div class="ajout">
            <h3>Partager le dossier</h3>
            <select multiple size="7" v-model="choix" aria-label="Personnes">
              <optgroup v-for="g in candidats" :key="g.label" :label="g.label">
                <option v-for="x in g.l" :key="x.id" :value="x.id">{{ nomComplet(x) }} — {{ x.email }}</option>
              </optgroup>
            </select>
            <p class="small muted">⌘-clic (Ctrl-clic sur PC) pour en choisir plusieurs.</p>
            <ol class="etapes small">
              <li><button class="btn mini" :disabled="!choix.length" @click="copierAdresses">{{ copie ? 'Copié ✓' : `Copier les ${choix.length || ''} adresse(s)` }}</button></li>
              <li>Dans {{ service }} : clic droit sur le dossier « {{ p.dossier }} » → <b>Partager</b>, collez les adresses, choisissez « Lecteur » (consulter) ou « Éditeur » (déposer aussi des fichiers).<template v-if="reglages.service === 'google' || reglages.service === 'onedrive'"> {{ service }} leur envoie le lien par e-mail.</template></li>
              <li><button class="btn mini" :disabled="!choix.length || occupe === 'invites'" @click="noterPartage">C'est fait : noter qu'ils·elles ont accès</button> <a v-if="choix.length" class="btn mini discret" :href="lienPrevenir">✉︎ Prévenir par e-mail</a></li>
            </ol>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.entete-partage { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
.outils { display: flex; gap: 8px; flex-wrap: wrap; }
.outils a { text-decoration: none; }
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
.pastille { margin-left: 6px; font-size: 11px; padding: 1px 6px; border-radius: 8px; background: var(--accent); color: #fff; }
.perimes { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.copie { margin: 10px 0; }
.copie .case { display: flex; gap: 6px; align-items: center; padding: 2px 0; }
.copie .case input { width: auto; }
.copie .btn { margin-top: 6px; }
.acces { display: flex; gap: 8px; align-items: center; padding: 8px 0; border-top: 1px solid var(--line); }
.acces .qui { flex: 1; min-width: 0; }
.ajout { display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--line); margin-top: 8px; }
.ajout select { height: auto; }
.etapes { margin: 4px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 8px; }
.etapes a { text-decoration: none; }
@media (max-width: 1000px) { .colonnes { grid-template-columns: 1fr; } }
</style>
