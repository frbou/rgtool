<script setup>
import { computed, onMounted, ref } from 'vue'
import { state } from '../state.js'
import { structures, personnes, nomComplet, TYPES_STRUCTURE, DISCIPLINES } from '../annuaire.js'

const recherche = ref('')
const type = ref('')
const discipline = ref('')
onMounted(() => structures.charger())

const liste = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  return structures.etat.doc.items
    .filter(
      (s) =>
        (!type.value || s.type === type.value) &&
        (!discipline.value || s.discipline === discipline.value) &&
        (!q ||
          [s.nom, s.ville, ...(s.spectacles || []).map((x) => x.titre), ...(s.membres || []).map((m) => nomComplet(personnes.trouver(m.personneId)))].join(' ').toLowerCase().includes(q)),
    )
    .sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr'))
})
const nbProjets = (id) => state.projets.filter((p) => (p.structures || []).includes(id)).length
const contact = (s) => {
  const m = (s.membres || []).find((x) => x.contact) || null
  return m ? nomComplet(personnes.trouver(m.personneId)) : ''
}
</script>

<template>
  <div class="entete">
    <div>
      <h1>Compagnies et groupes</h1>
      <p class="muted">Compagnies, groupes, artistes : membres, besoins d'accueil, fiches techniques.</p>
    </div>
    <router-link to="/compagnies/nouveau" class="btn primaire">+ Nouvelle compagnie / groupe</router-link>
  </div>

  <div class="filtres">
    <select v-model="type" aria-label="Type">
      <option value="">Tous types</option>
      <option v-for="t in TYPES_STRUCTURE" :key="t">{{ t }}</option>
    </select>
    <select v-model="discipline" aria-label="Discipline">
      <option value="">Toutes disciplines</option>
      <option v-for="d in DISCIPLINES" :key="d">{{ d }}</option>
    </select>
    <input v-model="recherche" type="search" placeholder="Nom, ville, membre…" aria-label="Rechercher" />
  </div>

  <div v-if="structures.etat.charge && !liste.length" class="panneau vide">
    <p>{{ structures.etat.doc.items.length ? 'Aucun résultat.' : 'Aucune compagnie ni groupe enregistré.' }}</p>
    <router-link to="/compagnies/nouveau" class="btn primaire">Ajouter une compagnie ou un groupe</router-link>
  </div>

  <div v-else class="cartes">
    <router-link v-for="s in liste" :key="s.id" :to="`/compagnies/${s.id}`" class="panneau carte">
      <div class="haut"><span class="type">{{ s.type }}</span><span class="small muted">{{ s.discipline }}</span></div>
      <h3>{{ s.nom || 'Sans nom' }}</h3>
      <div class="small muted">{{ s.ville || 'Ville non renseignée' }}</div>
      <div v-if="(s.spectacles || []).length" class="titres small">{{ s.spectacles.map((x) => x.titre).join(' · ') }}</div>
      <div class="bas small">
        <span>{{ (s.membres || []).length }} membre(s)</span>
        <span v-if="(s.spectacles || []).length">{{ s.spectacles.length }} spectacle(s)</span>
        <span v-if="contact(s)">Contact : {{ contact(s) }}</span>
        <span v-if="nbProjets(s.id)">{{ nbProjets(s.id) }} projet(s)</span>
      </div>
    </router-link>
  </div>
</template>

<style scoped>
.entete { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px; gap: 12px; }
.entete p { margin: 4px 0 0; }
.filtres { display: flex; gap: 8px; margin-bottom: 14px; flex-wrap: wrap; }
.filtres select { width: auto; min-width: 160px; }
.filtres input { width: 240px; margin-left: auto; }
.cartes { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 14px; }
.carte { text-decoration: none; }
.carte:hover { border-color: var(--muted); }
.haut { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.type { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: var(--accent); }
.carte h3 { margin-bottom: 2px; font-size: 15px; }
.titres { margin-top: 8px; font-style: italic; }
.bas { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 14px; color: var(--muted); }
</style>
