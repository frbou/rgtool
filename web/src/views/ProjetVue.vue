<script setup>
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import { api } from '../api.js'
import { state, chargerProjets, toast, marquerEcriture, STATUT_CLASSES, formatPeriode } from '../state.js'
import { taches, toutes, chargerTaches } from '../taches.js'
import ListeTaches from '../components/ListeTaches.vue'
import EquipeProjet from '../components/EquipeProjet.vue'
import PlanningProjet from '../components/PlanningProjet.vue'
import LogistiqueProjet from '../components/LogistiqueProjet.vue'
import FeuillesDeRoute from '../components/FeuillesDeRoute.vue'
import ProgrammationProjet from '../components/ProgrammationProjet.vue'
import PointageProjet from '../components/PointageProjet.vue'
import Documents from '../components/Documents.vue'
import NotesListe from '../components/NotesListe.vue'
import JournalProjet from '../components/JournalProjet.vue'
import AffectationsProjet from '../components/AffectationsProjet.vue'
import EnregistrerModeleProjet from '../components/EnregistrerModeleProjet.vue'
import PartageProjet from '../components/PartageProjet.vue'
import AvancementProjet from '../components/AvancementProjet.vue'
import MaterielProjet from '../components/MaterielProjet.vue'
import { planningDe } from '../planning.js'
import { listeConventions, conventionDuProjet } from '../conventions.js'
import { lieux, structures, nomStructure, tousSpectacles, trouverSpectacle, fmtDuree } from '../annuaire.js'

const props = defineProps({ id: String, onglet: String })
const router = useRouter()
const route = useRoute()

// Onglets rangés dans l'ordre du travail : préparer, diffuser, exploiter, suivre
const ONGLETS = [
  { id: 'infos', label: 'Infos', groupe: 'Préparer' },
  { id: 'programmation', label: 'Programmation', groupe: 'Préparer' },
  { id: 'equipe', label: 'Équipe', groupe: 'Préparer' },
  { id: 'planning', label: 'Planning', groupe: 'Préparer' },
  { id: 'affectations', label: 'Affectations', groupe: 'Préparer' },
  { id: 'materiel', label: 'Matériel', titre: 'Matériel : besoins, ce qui est sur place, locations', groupe: 'Préparer' },
  { id: 'logistique', label: 'VHR', titre: 'Voyages, hébergement, restauration', groupe: 'Préparer' },
  { id: 'feuilles', label: 'Feuilles de route', groupe: 'Diffuser' },
  { id: 'partage', label: 'Partage', titre: 'Documents partagés avec les régisseurs (Nextcloud, Google Drive, OneDrive…)', groupe: 'Diffuser' },
  { id: 'journal', label: 'Main courante', groupe: 'Exploiter' },
  { id: 'pointage', label: 'Pointage', groupe: 'Exploiter' },
  { id: 'taches', label: 'To-do', groupe: 'Suivre' },
  { id: 'notes', label: 'Notes', groupe: 'Suivre' },
]
const GROUPES = [...new Set(ONGLETS.map((o) => o.groupe))].map((g) => ({ nom: g, onglets: ONGLETS.filter((o) => o.groupe === g) }))
// Menu « ⋯ » des actions rares (dupliquer, modèle, archiver)
const menuPlus = ref(null)
const fermerMenu = () => menuPlus.value?.removeAttribute('open')
const clicAilleurs = (e) => { if (menuPlus.value && !menuPlus.value.contains(e.target)) fermerMenu() }
onMounted(() => document.addEventListener('click', clicAilleurs))
onUnmounted(() => document.removeEventListener('click', clicAilleurs))
const ongletActif = computed(() => ONGLETS.find((o) => o.id === props.onglet) || ONGLETS[0])
// Une seule ligne : le groupe de l'onglet actif est déplié, les autres sont repliés sur leur nom
// (clic → dernier onglet ouvert de ce groupe, localStorage rg-onglets-groupes)
const derniers = ref({})
try { derniers.value = JSON.parse(localStorage.getItem('rg-onglets-groupes') || '{}') } catch {}
watch(ongletActif, (o) => {
  derniers.value = { ...derniers.value, [o.groupe]: o.id }
  try { localStorage.setItem('rg-onglets-groupes', JSON.stringify(derniers.value)) } catch {}
}, { immediate: true })
const lienOnglet = (oid) => `/projets/${props.id}/${oid === 'infos' ? '' : oid}`
const lienGroupe = (g) => lienOnglet(g.onglets.some((o) => o.id === derniers.value[g.nom]) ? derniers.value[g.nom] : g.onglets[0].id)

const projet = ref(null) // version enregistrée
const f = ref(null) // version en cours d'édition
const erreur = ref('')
const enregistrement = ref(false)

const modifie = computed(() => f.value && projet.value && JSON.stringify(f.value) !== JSON.stringify(projet.value))

async function charger() {
  erreur.value = ''
  try {
    const p = await api.projet(props.id)
    p.contacts ||= []
    projet.value = p
    f.value = JSON.parse(JSON.stringify(p))
  } catch (e) {
    erreur.value = e.status === 404 ? "Ce projet n'existe pas (ou plus)." : e.message
  }
}
watch(() => props.id, charger)
onMounted(charger)

// To-do du projet : chargée à l'ouverture de l'onglet (ou si le projet vient d'être créé)
const tachesProjet = computed(() => toutes.value.filter((x) => x.s.cle === props.id))
// Postes à pourvoir (compteur de l'onglet Affectations)
const planningProjet = computed(() => planningDe(props.id))
watch(() => props.id, () => planningProjet.value.etat.charge || planningProjet.value.charger(), { immediate: true })
const nbPostesLibres = computed(() => planningProjet.value.etat.doc.items.reduce((n, e) => n + (e.postes || []).filter((p) => !p.personneId).length, 0))
const nbTachesOuvertes = computed(() => tachesProjet.value.filter((x) => x.t.statut !== 'fait').length)
watch(
  () => [props.id, props.onglet],
  () => {
    if (!taches.charge || !taches.sources[props.id]) chargerTaches()
  },
  { immediate: true },
)

async function enregistrer() {
  if (f.value.debut && f.value.fin && f.value.fin < f.value.debut) {
    toast('La date de fin est avant la date de début.', 'erreur')
    return
  }
  enregistrement.value = true
  try {
    const p = await api.saveProjet(f.value)
    p.contacts ||= []
    projet.value = p
    f.value = JSON.parse(JSON.stringify(p))
    marquerEcriture()
    await chargerProjets()
    toast('Projet enregistré')
  } catch (e) {
    if (e.status === 409) {
      toast('Le projet a été modifié ailleurs (autre onglet ?). Rechargez avant de réenregistrer.', 'erreur')
    } else toast(e.message, 'erreur')
  } finally {
    enregistrement.value = false
  }
}

// Projet enregistré par un onglet (ex. textes des feuilles de route)
function majProjet(p) {
  const avaitModifs = modifie.value
  p.contacts ||= []
  projet.value = p
  if (!avaitModifs) f.value = JSON.parse(JSON.stringify(p))
  else f.value.rev = p.rev
  chargerProjets()
}

function annuler() {
  f.value = JSON.parse(JSON.stringify(projet.value))
}

const enregistrerModele = ref(false)

async function dupliquer() {
  const nom = prompt('Nom du nouveau projet :', `${projet.value.nom} (copie)`)
  if (!nom) return
  try {
    const p = await api.dupliquerProjet(props.id, nom)
    marquerEcriture()
    await chargerProjets()
    await chargerTaches()
    toast('Projet dupliqué')
    router.push(`/projets/${p.id}`)
  } catch (e) {
    toast(e.message, 'erreur')
  }
}

async function archiver(val) {
  f.value.statut = val ? 'Archivé' : 'Terminé'
  await enregistrer()
}

// Lieux du projet (références vers le répertoire)
if (!lieux.etat.charge) lieux.charger()
const lieuAAjouter = ref('')
// Convention reprise du lieu quand le projet n'en indique pas
const conventionLieu = computed(() => {
  const r = f.value && conventionDuProjet({ lieux: f.value.lieux })
  return r?.convention ? r : null
})

// Compagnies / groupes du projet (références vers le répertoire)
if (!structures.etat.charge) structures.charger()
const structureAAjouter = ref('')
const structuresDispo = computed(() =>
  structures.etat.doc.items.filter((x) => !(f.value?.structures || []).includes(x.id)).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
)
function ajouterStructure() {
  if (!structureAAjouter.value) return
  f.value.structures ||= []
  f.value.structures.push(structureAAjouter.value)
  structureAAjouter.value = ''
}
// Spectacles programmés : ajouter un spectacle ajoute aussi sa compagnie
const spectacleAAjouter = ref('')
const spectaclesDispo = computed(() => {
  const deja = new Set(f.value?.spectacles || [])
  return tousSpectacles.value.filter((x) => !deja.has(x.sp.id) && x.sp.statut !== 'Archivé')
})
const compagniesAvecSpectacles = computed(() => {
  const m = new Map()
  for (const x of spectaclesDispo.value) {
    if (!m.has(x.st.id)) m.set(x.st.id, { st: x.st, sps: [] })
    m.get(x.st.id).sps.push(x.sp)
  }
  return [...m.values()].sort((a, b) => a.st.nom.localeCompare(b.st.nom, 'fr'))
})
function ajouterSpectacle() {
  const x = trouverSpectacle(spectacleAAjouter.value)
  spectacleAAjouter.value = ''
  if (!x) return
  f.value.spectacles ||= []
  f.value.spectacles.push(x.sp.id)
  f.value.structures ||= []
  if (!f.value.structures.includes(x.st.id)) f.value.structures.push(x.st.id)
}

const nomsCompagnies = computed(() => (projet.value?.structures || []).map(nomStructure).join(', '))
const nomLieu = (id) => lieux.trouver(id)?.nom || 'Lieu supprimé'
const lieuxDispo = computed(() =>
  lieux.etat.doc.items.filter((l) => !(f.value?.lieux || []).includes(l.id)).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
)
function ajouterLieu() {
  if (!lieuAAjouter.value) return
  f.value.lieux ||= []
  f.value.lieux.push(lieuAAjouter.value)
  lieuAAjouter.value = ''
}

function ajouterContact() {
  f.value.contacts.push({ nom: '', fonction: '', telephone: '', email: '' })
}

// Protection contre la perte de modifications non enregistrées
onBeforeRouteLeave(() => !modifie.value || confirm('Des modifications ne sont pas enregistrées. Quitter quand même ?'))
function avantFermeture(e) {
  if (modifie.value) {
    e.preventDefault()
    e.returnValue = ''
  }
}
function raccourci(e) {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault()
    if (modifie.value) enregistrer()
  }
}
onMounted(() => {
  window.addEventListener('beforeunload', avantFermeture)
  window.addEventListener('keydown', raccourci)
})
onUnmounted(() => {
  window.removeEventListener('beforeunload', avantFermeture)
  window.removeEventListener('keydown', raccourci)
})
</script>

<template>
  <div v-if="erreur" class="panneau vide">
    <p>{{ erreur }}</p>
    <router-link to="/" class="btn">Retour au tableau de bord</router-link>
  </div>

  <template v-else-if="f">
    <div class="entete no-print">
      <div class="titre">
        <span class="pastille" :style="{ background: projet.couleur }"></span>
        <div>
          <h1>{{ projet.nom }}</h1>
          <div class="muted">
            {{ nomsCompagnies || projet.structure || 'Structure non renseignée' }} · {{ formatPeriode(projet.debut, projet.fin) }}
            <span class="statut" :class="STATUT_CLASSES[projet.statut]">{{ projet.statut }}</span>
          </div>
        </div>
      </div>
      <details ref="menuPlus" class="menu-plus">
        <summary class="btn" title="Autres actions" aria-label="Autres actions">⋯</summary>
        <div class="menu panneau" @click="fermerMenu">
          <button class="item" @click="dupliquer">Dupliquer le projet…</button>
          <button class="item" title="Réutiliser ce projet comme modèle pour de futurs projets" @click="enregistrerModele = true">Enregistrer comme modèle…</button>
          <button v-if="projet.statut !== 'Archivé'" class="item" @click="archiver(true)">Archiver</button>
          <button v-else class="item" @click="archiver(false)">Désarchiver</button>
        </div>
      </details>
    </div>

    <AvancementProjet v-if="projet.statut !== 'Archivé' && projet.statut !== 'Terminé'" :projet="projet" />

    <nav class="onglets no-print">
      <template v-for="g in GROUPES" :key="g.nom">
        <div v-if="g.nom === ongletActif.groupe" class="groupe ouvert">
          <span class="groupe-nom">{{ g.nom }}</span>
          <router-link
            v-for="o in g.onglets"
            :key="o.id"
            :to="lienOnglet(o.id)"
            class="onglet"
            :title="o.titre"
            :class="{ actif: ongletActif.id === o.id, futur: o.phase }"
          >{{ o.label }}<span v-if="o.id === 'taches' && nbTachesOuvertes" class="compte">{{ nbTachesOuvertes }}</span><span v-if="o.id === 'affectations' && nbPostesLibres" class="compte attention" title="Postes à pourvoir">{{ nbPostesLibres }}</span></router-link>
        </div>
        <router-link v-else :to="lienGroupe(g)" class="groupe replie" :title="g.onglets.map((o) => o.label).join(', ')">
          {{ g.nom }} <span class="chevron">▸</span>
          <span v-if="g.onglets.some((o) => o.id === 'taches') && nbTachesOuvertes" class="compte">{{ nbTachesOuvertes }}</span>
          <span v-if="g.onglets.some((o) => o.id === 'affectations') && nbPostesLibres" class="compte attention">{{ nbPostesLibres }}</span>
        </router-link>
      </template>
    </nav>

    <form v-if="ongletActif.id === 'infos'" @submit.prevent="enregistrer">
      <section class="panneau">
        <h2>Informations générales</h2>
        <div class="grille">
          <label class="champ large"><span>Nom du projet</span><input v-model="f.nom" required /></label>
          <label class="champ large"><span>Structure porteuse / producteur</span><input v-model="f.structure" placeholder="Qui vous emploie sur ce projet" /></label>
          <label class="champ"><span>Début</span><input type="date" v-model="f.debut" /></label>
          <label class="champ"><span>Fin</span><input type="date" v-model="f.fin" :min="f.debut || undefined" /></label>
          <label class="champ">
            <span>Statut</span>
            <select v-model="f.statut">
              <option v-for="s in state.config.listes.statutsProjet" :key="s">{{ s }}</option>
            </select>
          </label>
          <label class="champ"><span>Couleur</span><input type="color" v-model="f.couleur" /></label>
          <label class="champ large" title="Seuils de durée, repos, amplitude et pauses pour les contrôles de ce projet. Juridiquement : la convention de l'employeur.">
            <span>Convention collective</span>
            <select :value="f.convention || ''" @change="f.convention = $event.target.value">
              <option value="">{{ conventionLieu ? `D'après le lieu : ${conventionLieu.convention.nom}` : '— Règles générales (Paramètres) —' }}</option>
              <option v-for="c in listeConventions()" :key="c.id" :value="c.id">{{ c.nom }}</option>
            </select>
          </label>
          <label class="champ large"><span>Notes</span><textarea v-model="f.notes" rows="4" placeholder="Contexte, spécificités, historique…"></textarea></label>
        </div>
      </section>

      <section class="panneau">
        <div class="titre-bloc">
          <h2>Compagnies et groupes</h2>
          <router-link to="/compagnies/nouveau" class="btn">Nouvelle compagnie / groupe</router-link>
        </div>
        <div class="lieux">
          <span v-for="(sid, i) in f.structures || []" :key="sid" class="lieu">
            <router-link :to="`/compagnies/${sid}`">{{ nomStructure(sid) }}</router-link>
            <button type="button" class="x" aria-label="Retirer" @click="f.structures.splice(i, 1)">✕</button>
          </span>
          <select v-model="structureAAjouter" aria-label="Ajouter une compagnie" class="choix-lieu" @change="ajouterStructure">
            <option value="">{{ structures.etat.doc.items.length ? '+ Ajouter une compagnie ou un groupe…' : 'Aucune compagnie : créez-en une' }}</option>
            <option v-for="x in structuresDispo" :key="x.id" :value="x.id">{{ x.nom }} — {{ x.type }}</option>
          </select>
        </div>
      </section>

      <p class="small muted rappel">Les spectacles achetés et leurs contrats (cession, coréalisation…) se gèrent dans l'onglet <router-link :to="`/projets/${id}/programmation`">Programmation</router-link>.</p>

      <section class="panneau">
        <div class="titre-bloc">
          <h2>Lieux</h2>
          <router-link to="/lieux/nouveau" class="btn">Nouveau lieu</router-link>
        </div>
        <div class="lieux">
          <span v-for="(id, i) in f.lieux || []" :key="id" class="lieu">
            <router-link :to="`/lieux/${id}`">{{ nomLieu(id) }}</router-link>
            <button type="button" class="x" aria-label="Retirer ce lieu" @click="f.lieux.splice(i, 1)">✕</button>
          </span>
          <select v-model="lieuAAjouter" aria-label="Ajouter un lieu" class="choix-lieu" @change="ajouterLieu">
            <option value="">{{ lieux.etat.doc.items.length ? '+ Ajouter un lieu du répertoire…' : 'Répertoire vide : créez un lieu' }}</option>
            <option v-for="l in lieuxDispo" :key="l.id" :value="l.id">{{ l.nom }}{{ l.ville ? ' — ' + l.ville : '' }}</option>
          </select>
        </div>
      </section>

      <section class="panneau">
        <div class="titre-bloc">
          <h2>Contacts production</h2>
          <button type="button" class="btn" @click="ajouterContact">+ Ajouter</button>
        </div>
        <p v-if="!f.contacts.length" class="muted small">Chargé(e) de production, administration, direction… Les membres de l'équipe seront gérés dans l'onglet Équipe.</p>
        <table v-else class="liste">
          <thead><tr><th>Nom</th><th>Fonction</th><th>Téléphone</th><th>E-mail</th><th></th></tr></thead>
          <tbody>
            <tr v-for="(c, i) in f.contacts" :key="i">
              <td><input v-model="c.nom" aria-label="Nom" /></td>
              <td><input v-model="c.fonction" aria-label="Fonction" /></td>
              <td><input v-model="c.telephone" type="tel" aria-label="Téléphone" /></td>
              <td><input v-model="c.email" type="email" aria-label="E-mail" /></td>
              <td><button type="button" class="btn discret danger" @click="f.contacts.splice(i, 1)" aria-label="Supprimer">✕</button></td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="panneau">
        <h2>Documents</h2>
        <Documents portee="projets" :id="id" />
      </section>

      <div class="barre" :class="{ visible: modifie }">
        <span>Modifications non enregistrées</span>
        <button type="button" class="btn" @click="annuler">Annuler</button>
        <button class="btn primaire" :disabled="enregistrement">Enregistrer <span class="touche">⌘S</span></button>
      </div>
    </form>

    <EquipeProjet v-else-if="ongletActif.id === 'equipe'" :projet="projet" />

    <ProgrammationProjet v-else-if="ongletActif.id === 'programmation'" :projet="projet" @maj="majProjet" />

    <PlanningProjet v-else-if="ongletActif.id === 'planning'" :projet="projet" />

    <PointageProjet v-else-if="ongletActif.id === 'pointage'" :projet="projet" />

    <MaterielProjet v-else-if="ongletActif.id === 'materiel'" :key="'mat-' + id" :projet="projet" />

    <LogistiqueProjet v-else-if="ongletActif.id === 'logistique'" :projet="projet" />

    <FeuillesDeRoute v-else-if="ongletActif.id === 'feuilles'" :projet="projet" @maj="majProjet" />

    <AffectationsProjet v-else-if="ongletActif.id === 'affectations'" :key="'aff-' + id" :projet="projet" />

    <JournalProjet v-else-if="ongletActif.id === 'journal'" :key="'journal-' + id" :projet="projet" />

    <PartageProjet v-else-if="ongletActif.id === 'partage'" :key="'partage-' + id" :projet="projet" />

    <NotesListe
      v-else-if="ongletActif.id === 'notes'"
      :key="'notes-' + id"
      :sources="[{ cle: id, nom: projet.nom, couleur: projet.couleur }]"
      :cle-par-defaut="id"
      :ouvrir="route.query.note"
    />

    <template v-else-if="ongletActif.id === 'taches'">
      <ListeTaches v-if="taches.sources[id]" :key="id" :liste="tachesProjet" :cle-saisie="id" />
    </template>

    <div v-else class="panneau vide">
      <h2>{{ ongletActif.label }}</h2>
      <p>Ce module arrive en phase {{ ongletActif.phase }}.</p>
    </div>

    <EnregistrerModeleProjet v-if="enregistrerModele" :projet="projet" @fermer="enregistrerModele = false" />
  </template>
</template>

<style scoped>
.entete { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 18px; flex-wrap: wrap; }
.titre { display: flex; gap: 12px; align-items: flex-start; }
.titre .pastille { width: 14px; height: 14px; border-radius: 50%; margin-top: 7px; flex: none; }
.titre .muted { margin-top: 4px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.menu-plus { position: relative; }
.menu-plus summary { list-style: none; font-size: 18px; line-height: 1; padding: 6px 14px; }
.menu-plus summary::-webkit-details-marker { display: none; }
.menu-plus .menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; padding: 6px; min-width: 240px; display: flex; flex-direction: column; }
.menu-plus .item { background: none; border: 0; text-align: left; padding: 8px 10px; border-radius: 6px; font: inherit; color: var(--ink); cursor: pointer; }
.menu-plus .item:hover { background: var(--soft); }
.onglets { display: flex; flex-wrap: wrap; align-items: stretch; gap: 0 6px; border-bottom: 1px solid var(--line); margin-bottom: 18px; }
.groupe { display: flex; align-items: center; flex-wrap: wrap; gap: 0 2px; }
.groupe.ouvert { background: color-mix(in srgb, var(--accent) 6%, transparent); border-radius: 8px 8px 0 0; padding: 0 4px; }
.groupe-nom { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--accent); font-weight: 700; padding: 0 6px 0 4px; }
.groupe.replie { padding: 8px 10px; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); text-decoration: none; white-space: nowrap; border-bottom: 2px solid transparent; margin-bottom: -1px; }
.groupe.replie:hover { color: var(--ink); border-bottom-color: var(--line); }
.chevron { font-size: 10px; opacity: 0.7; }
.onglet { padding: 8px 9px; text-decoration: none; color: var(--muted); border-bottom: 2px solid transparent; margin-bottom: -1px; white-space: nowrap; }
.onglet:hover { color: var(--ink); }
.onglet.actif { color: var(--ink); border-bottom-color: var(--accent); font-weight: 600; }
.onglet.futur { opacity: 0.55; }
.lieux { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.lieu { display: inline-flex; align-items: center; gap: 6px; background: var(--soft); border-radius: 99px; padding: 4px 6px 4px 12px; }
.lieu a { text-decoration: none; font-weight: 500; }
.lieu .x { border: 0; background: none; color: var(--muted); cursor: pointer; font-size: 12px; }
.choix-lieu { width: auto; min-width: 240px; }
.rappel { margin: 12px 4px; }
.compte.attention { background: #fbf0dc; color: #7a5413; }
.compte { font-size: 11px; background: var(--soft); color: var(--muted); border-radius: 99px; padding: 0 7px; margin-left: 6px; font-weight: 600; }
.titre-bloc { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.titre-bloc h2 { margin: 0; }
table.liste td { padding: 4px 6px 4px 0; border: 0; }
table.liste th { padding: 4px 6px 4px 0; border: 0; }
form { padding-bottom: 8px; }
.barre { position: sticky; bottom: 0; margin-top: 16px; display: flex; gap: 8px; align-items: center; justify-content: flex-end; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 10px 14px; box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.06); opacity: 0; pointer-events: none; transform: translateY(8px); transition: 0.15s; }
.barre.visible { opacity: 1; pointer-events: auto; transform: none; }
.barre span:first-child { margin-right: auto; color: var(--muted); }
.touche { font-size: 11px; opacity: 0.75; margin-left: 4px; }
</style>
