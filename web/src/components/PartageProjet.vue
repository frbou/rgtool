<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { api } from '../api.js'
import { toast } from '../state.js'
import { personnes, equipeDe, structures } from '../annuaire.js'
import { programmationDe } from '../programmation.js'
import { tailleFichier as taille, dateCourte as date } from '../partage.js'
import AccesNextcloud from './AccesNextcloud.vue'
import AccesDossier from './AccesDossier.vue'

// Onglet Partage, le même pour Nextcloud et les dossiers synchronisés (Google
// Drive, OneDrive, Dropbox, iCloud) : un dossier en ligne par projet, copie
// automatique du sous-dossier Partage de la clé, fichiers déposés par les
// régisseurs ramenés dans RG. Seuls les accès diffèrent : lien + mot de passe
// avec Nextcloud, partage par e-mail dans le service sinon.
const props = defineProps({ projet: Object })
const reglages = ref(null) // GET /api/dossier-sync : mode, racine, chemin, service…
const nc = ref(null) // GET /api/nextcloud : connecte, envoiManuel…
const p = ref(null) // dossier, fichiers, erreur ; acces (Nextcloud) ou invites (dossier)
const locaux = ref([])
const charge = ref(false)
const occupe = ref('')

const estNC = computed(() => reglages.value?.mode !== 'dossier')
const service = computed(() => (estNC.value ? 'Nextcloud' : reglages.value?.nomService || 'Dossier'))
const pret = computed(() => (estNC.value ? nc.value?.connecte : reglages.value?.existe))
const dossierAffiche = computed(() => (estNC.value ? p.value?.dossier : `${reglages.value?.racine}/${p.value?.dossier}`))
const enLigne = computed(() => (estNC.value ? p.value?.webUrl : p.value?.web))

async function charger() {
  try {
    reglages.value = await api.dossierSync().catch(() => ({ mode: 'nextcloud' }))
    if (estNC.value) {
      nc.value = await api.nextcloud()
      p.value = nc.value.connecte ? await api.partage(props.projet.id) : null
    } else {
      p.value = reglages.value.existe ? await api.syncProjet(props.projet.id) : null
    }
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
const plusTard = () => setTimeout(charger, estNC.value ? 4000 : 2500) // le temps de la copie automatique

async function creerDossier() {
  const r = await action('dossier', () => (estNC.value ? api.partageDossier(props.projet.id) : api.syncDossier(props.projet.id)))
  if (r) {
    toast(`Dossier « ${r.dossier} » créé dans ${service.value}`)
    await charger()
  }
}
const ouvrir = () => action('ouvrir', () => api.syncOuvrir(props.projet.id))

// --- Documents : le dépôt range dans le sous-dossier Partage du projet ---
const survol = ref(false)
const envoi = ref(0)
async function envoyer(fichiers) {
  for (const f of fichiers) {
    if (f.size > 50 * 1024 * 1024) {
      toast(`${f.name} : fichier trop volumineux (50 Mo maximum)`, 'erreur')
      continue
    }
    envoi.value++
    try {
      await api.envoyerDocument('projets', props.projet.id, f, true)
    } catch (e) {
      toast(`${f.name} : ${e.message}`, 'erreur')
    } finally {
      envoi.value--
    }
  }
  toast(`Rangé dans Partage : copié dans ${service.value} dans un instant`)
  await charger()
  plusTard()
}
const surDepot = (ev) => {
  survol.value = false
  envoyer([...(ev.dataTransfer?.files || [])])
}
const choisis = (ev) => {
  envoyer([...ev.target.files])
  ev.target.value = ''
}
const fichiers = computed(() => p.value?.fichiers || [])
const distants = computed(() => new Set(fichiers.value.map((f) => f.nom)))
const enAttente = computed(() => locaux.value.filter((d) => d.partage && !distants.value.has(d.nom)))
const prives = computed(() => locaux.value.filter((d) => !d.partage))
const selection = ref([])
async function partager(noms) {
  if (
    await action('partager', async () => {
      for (const nom of noms) await api.partagerDocument(props.projet.id, nom, true)
      return true
    })
  ) {
    toast(`${noms.length} document(s) rangé(s) dans Partage : copiés dans ${service.value} dans un instant`)
    selection.value = []
    await charger()
    plusTard()
  }
}
const lienFichier = (f) => (estNC.value ? f.webUrl : api.syncUrlFichier(props.projet.id, f.nom))
async function importer(f) {
  const r = await action('imp' + f.nom, () => (estNC.value ? api.partageImporter(props.projet.id, f.nom) : api.syncImporter(props.projet.id, f.nom)))
  if (r) {
    toast(`« ${r.nom} » ajouté aux documents du projet (Partage)`)
    await charger()
  }
}
async function supprimerFichier(f) {
  // Document venu de RG : le retirer du partage = le remettre en privé sur la clé
  if (f.deRG && f.dansRG) {
    if (!confirm(`Retirer « ${f.nom} » du partage ? Il disparaît du dossier ${service.value} (corbeille du service) et redevient privé sur la clé, dans le dossier du projet.`)) return
    const r = await action('suppr' + f.nom, () => api.partagerDocument(props.projet.id, f.nom, false))
    if (r) {
      toast(`« ${f.nom} » retiré du partage : privé sur la clé`)
      await charger()
    }
    return
  }
  if (!confirm(`Supprimer « ${f.nom} » du dossier partagé ? Il disparaît aussi pour les régisseurs (récupérable dans la corbeille de ${service.value}).`)) return
  const r = await action('suppr' + f.nom, () => (estNC.value ? api.partageSupprimerFichier(props.projet.id, f.nom) : api.syncSupprimer(props.projet.id, f.nom)))
  if (r) await charger()
}
const majP = (d) => (p.value = { ...p.value, ...d })
</script>

<template>
  <div class="partage">
    <p v-if="!charge" class="muted">Chargement…</p>

    <div v-else-if="!pret" class="panneau vide">
      <h2>Partage avec les régisseurs ({{ service }})</h2>
      <p v-if="estNC">RG n'est pas connecté à Nextcloud.</p>
      <p v-else>Le dossier synchronisé de cet ordinateur ({{ reglages?.ordinateur }}) n'est pas choisi ou n'existe pas ici.</p>
      <p class="small"><router-link to="/parametres#partage">Paramètres → Partage avec les régisseurs</router-link> : Nextcloud ou Google Drive, OneDrive, Dropbox, iCloud.</p>
    </div>

    <template v-else>
      <div class="entete-partage">
        <div>
          <b>📁 {{ p?.dossier ? dossierAffiche : `${reglages.racine}/…` }}</b>
          <span class="small muted"> · {{ service }}<template v-if="estNC && nc?.nom"> de {{ nc.nom }}</template></span>
        </div>
        <div class="outils">
          <button v-if="!p?.dossier" class="btn primaire" :disabled="occupe === 'dossier'" @click="creerDossier">{{ occupe === 'dossier' ? 'Création…' : 'Créer le dossier' }}</button>
          <button v-if="p?.dossier && !estNC" class="btn" @click="ouvrir">{{ reglages.systeme === 'windows' ? "Ouvrir dans l'Explorateur" : 'Ouvrir dans le Finder' }}</button>
          <a v-if="enLigne" :href="enLigne" target="_blank" class="btn">Ouvrir {{ service }} en ligne</a>
          <button class="btn" @click="charger">Actualiser</button>
        </div>
      </div>
      <p v-if="p?.erreur" class="erreur-nc">⚠ {{ p.erreur }}</p>

      <div class="colonnes">
        <section class="panneau">
          <h2>Documents partagés <span class="muted small">({{ fichiers.length }})</span></h2>
          <label class="depot" :class="{ survol }" @dragover.prevent="survol = true" @dragleave="survol = false" @drop.prevent="surDepot">
            <input type="file" multiple @change="choisis" />
            <span v-if="envoi">Envoi en cours ({{ envoi }})…</span>
            <span v-else>Glissez des fichiers ici, ou <u>choisissez-les</u> : rangés dans le sous-dossier Partage du projet et copiés dans {{ service }}</span>
          </label>
          <p v-if="enAttente.length" class="small muted">⟳ En cours de copie : {{ enAttente.map((d) => d.nom).join(', ') }}</p>
          <table v-if="fichiers.length" class="liste fichiers">
            <tbody>
              <tr v-for="f in fichiers" :key="f.nom">
                <td>
                  <span v-if="f.dossier">📁 {{ f.nom }}</span>
                  <a v-else :href="lienFichier(f)" target="_blank">{{ f.nom }}</a>
                  <span v-if="f.depose && !f.dansRG" class="pastille" title="Ajouté par quelqu'un d'autre ou à la main, pas encore dans les documents du projet">déposé</span>
                </td>
                <td class="small muted nowrap">{{ f.dossier ? '' : taille(f.taille) }}</td>
                <td class="small muted nowrap">{{ date(f.modifLe) }}</td>
                <td class="actions nowrap">
                  <button v-if="f.depose && !f.dansRG" class="btn discret mini" :disabled="occupe === 'imp' + f.nom" title="Copier dans les documents du projet (sous-dossier Partage)" @click="importer(f)">→ RG</button>
                  <button v-if="!f.dossier" class="btn discret mini danger" :disabled="occupe === 'suppr' + f.nom" :title="f.deRG && f.dansRG ? 'Retirer du partage (redevient privé sur la clé)' : 'Supprimer du dossier partagé'" :aria-label="f.deRG && f.dansRG ? 'Retirer du partage' : 'Supprimer'" @click="supprimerFichier(f)">✕</button>
                </td>
              </tr>
            </tbody>
          </table>
          <p v-else-if="p?.dossier && p?.fichiers" class="small muted">Dossier vide.</p>

          <details v-if="prives.length" class="copie">
            <summary class="small">Partager des documents privés du projet ({{ prives.length }})</summary>
            <label v-for="d in prives" :key="d.nom" class="case small"><input v-model="selection" type="checkbox" :value="d.nom" /> {{ d.nom }} <span class="muted">{{ taille(d.taille) }}</span></label>
            <button class="btn" :disabled="!selection.length || occupe === 'partager'" @click="partager(selection)">{{ occupe === 'partager' ? 'Partage…' : `Partager ${selection.length} document(s)` }}</button>
          </details>
          <p class="small muted">Le sous-dossier <b>Partage</b> du projet (dossier Projets/… sur la clé ; bouton « privé / partagé » des documents, onglet Infos) est copié ici automatiquement, ajouts et modifications ; le reste demeure privé. Remis en « privé » (ou ✕ ici), un document est retiré d'ici si personne ne l'a modifié ; supprimé directement dans {{ service }}, il redevient privé sur la clé ; un fichier déposé par quelqu'un d'autre n'est jamais remplacé. <template v-if="!estNC">{{ service }} envoie lui-même le dossier en ligne (son application doit tourner sur cet ordinateur).</template></p>
        </section>

        <section class="panneau">
          <h2>Régisseur·euses <span class="muted small">({{ (estNC ? p?.acces : p?.invites)?.length || 0 }})</span></h2>
          <p v-if="!p?.dossier" class="small muted">Le dossier en ligne n'existe pas encore : il est créé au premier document partagé, ou par « Créer le dossier ».</p>
          <AccesNextcloud v-else-if="estNC" :projet="projet" :p="p" :nc="nc" :equipe="equipe.etat.doc.items" :programmation="prog.etat.doc.items" @maj="majP" @nc="(v) => (nc = v)" />
          <AccesDossier v-else :projet="projet" :p="p" :service="service" :service-id="reglages.service" :equipe="equipe.etat.doc.items" :programmation="prog.etat.doc.items" @maj="majP" />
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
.depot { display: block; border: 2px dashed var(--line); border-radius: 8px; padding: 18px; text-align: center; color: var(--muted); cursor: pointer; position: relative; margin-bottom: 10px; }
.depot.survol { border-color: var(--accent); color: var(--accent); }
.depot input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.fichiers td { padding: 6px 8px 6px 0; }
.fichiers a { text-decoration: none; }
.nowrap { white-space: nowrap; }
.pastille { margin-left: 6px; font-size: 11px; padding: 1px 6px; border-radius: 8px; background: var(--accent); color: #fff; }
.copie { margin: 10px 0; }
.copie .case { display: flex; gap: 6px; align-items: center; padding: 2px 0; }
.copie .case input { width: auto; }
.copie .btn { margin-top: 6px; }
/* Colonnes d'accès (AccesNextcloud, AccesDossier) */
.partage :deep(h3) { margin: 16px 0 8px; font-size: 14px; }
.partage :deep(.mini) { padding: 2px 6px; font-size: 12px; }
.partage :deep(.acces) { display: flex; gap: 8px; align-items: center; padding: 8px 0; border-top: 1px solid var(--line); }
.partage :deep(.acces .qui) { flex: 1; min-width: 0; }
.partage :deep(.acces select) { width: auto; }
.partage :deep(.ajout) { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--line); margin-top: 8px; }
.partage :deep(.ajout select[multiple]) { height: auto; }
.partage :deep(.droits) { display: flex; flex-direction: column; gap: 4px; }
.partage :deep(.case) { display: flex; gap: 6px; align-items: center; font-size: 13.5px; }
.partage :deep(.case input) { width: auto; }
.partage :deep(.etapes) { margin: 4px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 8px; }
.partage :deep(.etapes a), .partage :deep(.boutons a) { text-decoration: none; }
.partage :deep(.ligne-copie) { display: flex; gap: 6px; }
.partage :deep(.ligne-copie input) { flex: 1; }
.partage :deep(.mdp) { font-family: ui-monospace, Menlo, monospace; font-size: 15px; letter-spacing: 0.04em; }
.partage :deep(.modale .champ) { margin-bottom: 10px; }
.partage :deep(.boutons) { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
@media (max-width: 1000px) { .colonnes { grid-template-columns: 1fr; } }
</style>
