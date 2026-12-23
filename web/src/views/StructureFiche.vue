<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { state, toast, formatPeriode } from '../state.js'
import {
  structures, structureVide, personnes, nomComplet, membresIds, TYPES_STRUCTURE, DISCIPLINES, ROLES_STRUCTURE,
  spectacleVide, fmtDuree, FONCTIONS_PREPARATION, personneVide, categorieDuRole, horsRepertoire, effectifScene,
} from '../annuaire.js'
import SpectacleEditeur from '../components/SpectacleEditeur.vue'
import { nouvelId } from '../collection.js'
import { garderModifications } from '../garde.js'
import BarreEnregistrer from '../components/BarreEnregistrer.vue'
import ChoixPersonne from '../components/ChoixPersonne.vue'
import Documents from '../components/Documents.vue'

const props = defineProps({ id: String })
const router = useRouter()
// Fiche créée depuis l'onglet Infos d'un projet (?projet=ID) : retour au projet après l'enregistrement, la fiche y est ajoutée
const route = useRoute()
const projetRetour = computed(() => (typeof route.query.projet === 'string' && /^[a-z0-9-]+$/.test(route.query.projet) ? route.query.projet : ''))
const nomProjetRetour = computed(() => state.projets.find((p) => p.id === projetRetour.value)?.nom || 'le projet')
const estNouveau = computed(() => props.id === 'nouveau')
const original = ref(null)
const f = ref(null)
const introuvable = ref(false)

async function charger() {
  introuvable.value = false
  await Promise.all([structures.etat.charge ? null : structures.charger(), personnes.etat.charge ? null : personnes.charger()])
  let s = { ...structureVide(), spectacles: [] }
  if (!estNouveau.value) {
    const x = structures.trouver(props.id)
    if (!x) {
      introuvable.value = true
      return
    }
    s = { ...s, ...JSON.parse(JSON.stringify(x)), accueil: { ...s.accueil, ...(x.accueil || {}) } }
    s.spectacles ||= []
  }
  original.value = JSON.parse(JSON.stringify(s))
  f.value = s
}
watch(() => props.id, charger, { immediate: true })

const modifie = computed(() => f.value && JSON.stringify(f.value) !== JSON.stringify(original.value))

async function enregistrer() {
  if (!f.value.nom.trim()) {
    toast('Le nom est obligatoire.', 'erreur')
    return
  }
  const s = JSON.parse(JSON.stringify(f.value))
  if (estNouveau.value) s.id = nouvelId('str')
  await structures.remplacer(s)
  original.value = JSON.parse(JSON.stringify(s))
  f.value = JSON.parse(JSON.stringify(s))
  toast('Fiche enregistrée')
  if (estNouveau.value && projetRetour.value) router.push(`/projets/${projetRetour.value}?ajouterStructure=${s.id}`)
  else if (estNouveau.value) router.replace(`/compagnies/${s.id}`)
}
garderModifications(modifie, enregistrer)

// --- Membres ---
const roleParDefaut = computed(() => (f.value?.type === 'Groupe' || f.value?.type === 'Orchestre' ? 'Musicien·ne' : 'Artiste'))
function ajouterMembre(pid) {
  const p = personnes.trouver(pid)
  const role = p?.categorie === 'Technique' ? 'Régie générale' : roleParDefaut.value
  f.value.membres.push({ personneId: pid, role, fonctions: p?.categorie === 'Technique' ? ['Régie générale'] : [], contact: !f.value.membres.length })
}
// Fonctions de préparation (cumulables) : production, régie générale…
function ajouterFonction(m, ev) {
  const v = ev.target.value
  ev.target.value = ''
  if (v && !(m.fonctions || []).includes(v)) m.fonctions = [...(m.fonctions || []), v]
}
const retirerFonction = (m, v) => (m.fonctions = (m.fonctions || []).filter((x) => x !== v))

// Artiste hors répertoire : fiche créée ici, rattachée à la compagnie (personne.compagnie)
const nouvelArtiste = ref(null)
const ouvrirNouvelArtiste = () => (nouvelArtiste.value = { prenom: '', nom: '', telephone: '', email: '', role: roleParDefaut.value })
async function ajouterArtiste() {
  const a = nouvelArtiste.value
  if (!a.nom.trim() && !a.prenom.trim()) return toast('Indiquez au moins un nom ou un prénom.', 'erreur')
  const p = {
    ...personneVide(), id: nouvelId('per'), prenom: a.prenom.trim(), nom: a.nom.trim(), telephone: a.telephone.trim(), email: a.email.trim(),
    categorie: categorieDuRole(a.role), statut: 'Autre', compagnie: props.id,
  }
  await personnes.ajouter(p)
  f.value.membres.push({ personneId: p.id, role: a.role, fonctions: [], contact: !f.value.membres.length })
  nouvelArtiste.value = null
  await enregistrer()
}
// Retirer un membre : une fiche hors répertoire rejoint le répertoire (rien n'est perdu)
async function retirerMembre(x) {
  if (x.p && horsRepertoire(x.p)) {
    if (!confirm(`Retirer ${nomComplet(x.p)} de la compagnie ? Sa fiche rejoindra le Répertoire (vous pourrez l'y supprimer).`)) return
    await personnes.modifier(x.p.id, { compagnie: '' })
  }
  f.value.membres.splice(x.i, 1)
}
function definirContact(i) {
  f.value.membres.forEach((m, j) => (m.contact = j === i ? !m.contact : false))
}
const membresTries = computed(() =>
  f.value.membres.map((m, i) => ({ m, i, p: personnes.trouver(m.personneId) })),
)

// --- Spectacles ---
const edSpectacle = ref(null)
function nouveauSpectacle() {
  const sp = spectacleVide()
  sp.id = nouvelId('spc')
  edSpectacle.value = sp
}
function ouvrirSpectacle(sp) {
  const base = spectacleVide()
  edSpectacle.value = { ...base, ...JSON.parse(JSON.stringify(sp)), plateau: { ...base.plateau, ...(sp.plateau || {}) }, montage: { ...base.montage, ...(sp.montage || {}) } }
}
async function validerSpectacle(sp) {
  const l = f.value.spectacles
  const i = l.findIndex((x) => x.id === sp.id)
  if (i >= 0) l.splice(i, 1, sp)
  else l.push(sp)
  edSpectacle.value = null
  await enregistrer()
}
async function supprimerSpectacle(id) {
  const utilise = state.projets.filter((p) => (p.spectacles || []).includes(id))
  if (utilise.length) {
    toast(`Ce spectacle est programmé dans ${utilise.length} projet(s) : retirez-le d'abord.`, 'erreur')
    return
  }
  if (!confirm('Supprimer ce spectacle ?')) return
  f.value.spectacles.splice(f.value.spectacles.findIndex((x) => x.id === id), 1)
  edSpectacle.value = null
  await enregistrer()
}
const projetsDuSpectacle = (id) => state.projets.filter((p) => (p.spectacles || []).includes(id))

const projets = computed(() => state.projets.filter((p) => (p.structures || []).includes(props.id)))

async function supprimer() {
  if (projets.value.length) {
    toast('Cette compagnie est liée à des projets : retirez-la d\'abord de leurs infos.', 'erreur')
    return
  }
  if (!confirm(`Supprimer « ${original.value.nom} » ? Les fiches de ses membres restent (celles hors répertoire rejoignent le Répertoire).`)) return
  original.value = f.value
  // Les fiches hors répertoire de ses membres rejoignent le Répertoire
  for (const m of f.value.membres) if (horsRepertoire(personnes.trouver(m.personneId))) await personnes.modifier(m.personneId, { compagnie: '' })
  await structures.supprimer(props.id, 'Compagnie supprimée')
  toast('Fiche supprimée')
  router.push('/compagnies')
}
</script>

<template>
  <div v-if="introuvable" class="panneau vide">
    <p>Cette fiche n'existe pas (ou plus).</p>
    <router-link to="/compagnies" class="btn">Retour aux compagnies</router-link>
  </div>

  <form v-else-if="f" @submit.prevent="enregistrer">
    <div class="entete">
      <div>
        <router-link v-if="projetRetour" :to="`/projets/${projetRetour}`" class="small muted retour">← Retour à {{ nomProjetRetour }}</router-link>
        <router-link v-else to="/compagnies" class="small muted retour">← Compagnies et groupes</router-link>
        <p v-if="projetRetour && estNouveau" class="small muted">À l'enregistrement, la fiche est ajoutée à « {{ nomProjetRetour }} » et vous revenez au projet.</p>
        <h1>{{ estNouveau ? 'Nouvelle compagnie / groupe' : original.nom }}</h1>
      </div>
      <button v-if="!estNouveau" type="button" class="btn danger" @click="supprimer">Supprimer</button>
    </div>

    <section class="panneau">
      <h2>Identité</h2>
      <div class="grille">
        <label class="champ large"><span>Nom</span><input v-model="f.nom" placeholder="Ex. Compagnie Tsemerys" /></label>
        <label class="champ">
          <span>Type</span>
          <select v-model="f.type"><option v-for="t in TYPES_STRUCTURE" :key="t">{{ t }}</option></select>
        </label>
        <label class="champ">
          <span>Discipline</span>
          <select v-model="f.discipline"><option v-for="d in DISCIPLINES" :key="d">{{ d }}</option></select>
        </label>
        <label class="champ"><span>Ville</span><input v-model="f.ville" /></label>
        <label class="champ"><span>Site web</span><input v-model="f.siteWeb" type="url" placeholder="https://" /></label>
        <label class="champ"><span>Licence d'entrepreneur de spectacles</span><input v-model="f.licence" placeholder="N° de récépissé" /></label>
        <label class="champ"><span>Personnes sur scène</span><input v-model.number="f.effectifScene" type="number" min="0" placeholder="ex. 45" /><small class="muted">Effectif total, même si toutes n'ont pas de fiche ({{ f.membres.length }} membre(s) dans RG). Un spectacle peut préciser le sien.</small></label>
      </div>
    </section>

    <section class="panneau">
      <div class="titre-bloc">
        <h2>Membres ({{ f.membres.length }})</h2>
        <div class="ajouts">
          <button type="button" class="btn" :disabled="estNouveau" :title="estNouveau ? 'Enregistrez d\'abord la fiche' : 'Fiche visible seulement dans cette compagnie, pas dans le Répertoire'" @click="ouvrirNouvelArtiste">+ Artiste hors répertoire</button>
          <ChoixPersonne :exclure="membresIds(f)" categorie="Artistique" libelle="+ Ajouter un membre du répertoire…" @choisir="ajouterMembre" />
        </div>
      </div>
      <div v-if="nouvelArtiste" class="nouvel-artiste" @keydown.enter.prevent="ajouterArtiste">
        <input v-model="nouvelArtiste.prenom" placeholder="Prénom" aria-label="Prénom" />
        <input v-model="nouvelArtiste.nom" placeholder="Nom" aria-label="Nom" />
        <input v-model="nouvelArtiste.telephone" placeholder="Téléphone" aria-label="Téléphone" />
        <input v-model="nouvelArtiste.email" type="email" placeholder="E-mail" aria-label="E-mail" />
        <select v-model="nouvelArtiste.role" aria-label="Rôle dans les spectacles">
          <option v-for="r in ROLES_STRUCTURE" :key="r">{{ r }}</option>
        </select>
        <button type="button" class="btn primaire" @click="ajouterArtiste">Ajouter</button>
        <button type="button" class="btn discret" @click="nouvelArtiste = null">Annuler</button>
        <p class="small muted large">Fiche rattachée à la compagnie : convocable, logeable, sur les feuilles de route, mais absente du Répertoire et des listes de choix. Le reste (régime, urgence…) se complète en ouvrant sa fiche.</p>
      </div>
      <p v-if="!f.membres.length" class="muted small">Artistes, régisseurs de la compagnie, administration, tour manager… Fiches du répertoire, ou fiches « hors répertoire » propres à la compagnie : elles s'ajoutent en un clic à l'équipe d'un projet.</p>
      <table v-else class="liste edit">
        <thead><tr><th>Nom</th><th>Rôle dans les spectacles</th><th title="Interlocuteur pour la préparation : production, régie générale… (contacts des feuilles de route)">Fonctions de préparation</th><th>Téléphone</th><th>E-mail</th><th title="Contact principal">Contact</th><th></th></tr></thead>
        <tbody>
          <tr v-for="x in membresTries" :key="x.m.personneId">
            <td>
              <router-link v-if="x.p" :to="`/annuaire/${x.p.id}`"><b>{{ nomComplet(x.p) }}</b></router-link>
              <span v-else class="muted">Fiche supprimée</span>
              <span v-if="horsRepertoire(x.p)" class="badge-hr" title="Fiche visible seulement dans cette compagnie">hors répertoire</span>
            </td>
            <td>
              <select v-model="x.m.role" aria-label="Rôle dans les spectacles">
                <option value="">—</option>
                <option v-for="r in ROLES_STRUCTURE" :key="r">{{ r }}</option>
                <option v-if="x.m.role && !ROLES_STRUCTURE.includes(x.m.role)">{{ x.m.role }}</option>
              </select>
            </td>
            <td class="fonctions">
              <span v-for="v in x.m.fonctions || []" :key="v" class="puce">{{ v }} <button type="button" :aria-label="`Retirer ${v}`" @click="retirerFonction(x.m, v)">×</button></span>
              <select class="plus" aria-label="Ajouter une fonction de préparation" @change="ajouterFonction(x.m, $event)">
                <option value="">+</option>
                <option v-for="v in FONCTIONS_PREPARATION.filter((y) => !(x.m.fonctions || []).includes(y))" :key="v" :value="v">{{ v }}</option>
              </select>
            </td>
            <td class="small">{{ x.p?.telephone }}</td>
            <td class="small">{{ x.p?.email }}</td>
            <td class="centre"><input type="checkbox" :checked="x.m.contact" aria-label="Contact principal" @change="definirContact(x.i)" /></td>
            <td><button type="button" class="btn discret danger" aria-label="Retirer" @click="retirerMembre(x)">✕</button></td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="panneau">
      <div class="titre-bloc">
        <h2>Spectacles ({{ f.spectacles.length }})</h2>
        <button type="button" class="btn" :disabled="!f.nom.trim()" @click="nouveauSpectacle">+ Spectacle</button>
      </div>
      <p v-if="!f.spectacles.length" class="muted small">Les spectacles ou shows de la compagnie : durée, jauge, plateau, temps de montage, distribution, fiche technique.</p>
      <div class="spectacles">
        <button v-for="sp in f.spectacles" :key="sp.id" type="button" class="spectacle" @click="ouvrirSpectacle(sp)">
          <span class="statut-sp">{{ sp.statut }}</span>
          <b>{{ sp.titre }}</b>
          <span class="small muted">{{ [sp.genre, fmtDuree(sp.duree), sp.jauge ? sp.jauge + ' places' : '', sp.publicCible, effectifScene(sp, f) ? effectifScene(sp, f) + ' sur scène' : ''].filter(Boolean).join(' · ') }}</span>
          <span class="small muted">{{ (sp.distribution || []).length }} personne(s)<template v-if="projetsDuSpectacle(sp.id).length"> · {{ projetsDuSpectacle(sp.id).length }} projet(s)</template></span>
        </button>
      </div>
    </section>

    <section class="panneau">
      <h2>Accueil</h2>
      <div class="grille">
        <label class="champ"><span>Loges</span><textarea v-model="f.accueil.loges" rows="3" placeholder="Nombre de loges, miroirs, douches, portants…"></textarea></label>
        <label class="champ"><span>Catering</span><textarea v-model="f.accueil.catering" rows="3" placeholder="Eau, fruits, repas chauds, horaires…"></textarea></label>
        <label class="champ large"><span>Autres besoins</span><textarea v-model="f.accueil.besoins" rows="2" placeholder="Parking bus, blanchisserie, accès wifi…"></textarea></label>
      </div>
    </section>

    <section class="panneau">
      <h2>Technique</h2>
      <label class="champ"><span>Résumé de la fiche technique</span><textarea v-model="f.ficheTechnique" rows="4" placeholder="Plateau minimum, puissance, besoins son / lumière / vidéo, temps de montage…"></textarea></label>
      <template v-if="!estNouveau">
        <h3 class="docs-titre">Documents</h3>
        <Documents portee="structures" :id="id" />
      </template>
    </section>

    <section class="panneau">
      <h2>Notes</h2>
      <textarea v-model="f.notes" rows="3"></textarea>
    </section>

    <section v-if="projets.length" class="panneau">
      <h2>Projets</h2>
      <ul class="projets">
        <li v-for="p in projets" :key="p.id"><router-link :to="`/projets/${p.id}`">{{ p.nom }}</router-link> <span class="small muted">{{ formatPeriode(p.debut, p.fin) }} · {{ p.statut }}</span></li>
      </ul>
    </section>

    <SpectacleEditeur
      v-if="edSpectacle"
      :spectacle="edSpectacle"
      :structure="f"
      @valider="validerSpectacle"
      @supprimer="supprimerSpectacle"
      @fermer="edSpectacle = null"
    />

    <BarreEnregistrer :visible="modifie || estNouveau" @annuler="estNouveau ? router.push('/compagnies') : (f = JSON.parse(JSON.stringify(original)))" />
  </form>
</template>

<style scoped>
.entete { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 16px; }
.retour { text-decoration: none; display: inline-block; margin-bottom: 4px; }
.titre-bloc { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px; flex-wrap: wrap; }
.titre-bloc h2 { margin: 0; }
table.edit td, table.edit th { border: 0; padding: 4px 6px 4px 0; }
td a { text-decoration: none; }
.centre { text-align: center; }
.centre input { width: auto; }
.ajouts { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.nouvel-artiste { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 10px; margin-bottom: 10px; border: 1px dashed var(--line); border-radius: 8px; }
.nouvel-artiste input { width: 150px; }
.nouvel-artiste select { width: auto; }
.nouvel-artiste .large { flex-basis: 100%; margin: 2px 0 0; }
.badge-hr { margin-left: 6px; font-size: 10.5px; padding: 1px 6px; border-radius: 99px; background: var(--soft); color: var(--muted); white-space: nowrap; }
.fonctions { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; min-width: 160px; }
.puce { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; padding: 1px 4px 1px 8px; border-radius: 99px; background: var(--accent-soft); white-space: nowrap; }
.puce button { border: 0; background: none; cursor: pointer; color: var(--muted); padding: 0 2px; font: inherit; }
.fonctions select.plus { width: 52px; padding: 2px 4px; }
.docs-titre { margin-top: 16px; }
.spectacles { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
.spectacle { display: flex; flex-direction: column; gap: 3px; text-align: left; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; background: var(--panel); font: inherit; color: inherit; cursor: pointer; }
.spectacle:hover { border-color: var(--muted); }
.statut-sp { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; color: var(--accent); }
.projets { margin: 0; padding-left: 18px; }
</style>
