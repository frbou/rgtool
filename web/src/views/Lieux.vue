<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { state } from '../state.js'
import { lieux, resumeErp } from '../annuaire.js'

const router = useRouter()
const recherche = ref('')
onMounted(() => lieux.charger())

const liste = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  return lieux.etat.doc.items
    .filter((l) => !q || [l.nom, l.ville, l.codePostal, l.adresse, resumeErp(l.erp)].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr'))
})
const nbProjets = (id) => state.projets.filter((p) => (p.lieux || []).includes(id)).length
</script>

<template>
  <div class="entete">
    <div>
      <h1>Lieux</h1>
      <p class="muted">Répertoire des salles, réutilisable d'un projet à l'autre.</p>
    </div>
    <router-link to="/lieux/nouveau" class="btn primaire">+ Nouveau lieu</router-link>
  </div>

  <div class="filtres">
    <input v-model="recherche" type="search" placeholder="Nom, ville, type ERP…" aria-label="Rechercher" />
  </div>

  <div v-if="lieux.etat.charge && !liste.length" class="panneau vide">
    <p>{{ lieux.etat.doc.items.length ? 'Aucun résultat.' : 'Aucun lieu enregistré.' }}</p>
    <router-link to="/lieux/nouveau" class="btn primaire">Ajouter un lieu</router-link>
  </div>

  <div v-else class="cartes">
    <router-link v-for="l in liste" :key="l.id" :to="`/lieux/${l.id}`" class="panneau carte">
      <h3>{{ l.nom || 'Sans nom' }}</h3>
      <div class="small muted">{{ [l.codePostal, l.ville].filter(Boolean).join(' ') || 'Ville non renseignée' }}</div>
      <div v-if="resumeErp(l.erp)" class="small erp">{{ resumeErp(l.erp) }}</div>
      <div class="bas small">
        <span v-if="l.jauge">{{ l.jauge }} places</span>
        <span>{{ (l.contacts || []).length }} contact(s)</span>
        <span v-if="nbProjets(l.id)">{{ nbProjets(l.id) }} projet(s)</span>
      </div>
    </router-link>
  </div>
</template>

<style scoped>
.entete { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px; }
.entete p { margin: 4px 0 0; }
.filtres { display: flex; justify-content: flex-end; margin-bottom: 14px; }
.filtres input { width: 260px; }
.cartes { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; }
.carte { text-decoration: none; }
.carte:hover { border-color: var(--muted); }
.carte h3 { margin-bottom: 2px; font-size: 15px; }
.erp { margin-top: 4px; font-weight: 600; }
.bas { display: flex; gap: 12px; margin-top: 14px; color: var(--muted); }
</style>
