<script setup>
import { computed, ref } from 'vue'
import { taches, ajouterTache, grouper, GROUPES, PRIORITES } from '../taches.js'
import { isoLocal, ajouterJours } from '../state.js'
import TacheLigne from './TacheLigne.vue'
import KanbanTaches from './KanbanTaches.vue'
import { personnes, nomComplet } from '../annuaire.js'

const props = defineProps({
  liste: Array, // [{ t, s }]
  afficherSource: Boolean,
  cleSaisie: String, // source où ajouter les nouvelles tâches
  choixSource: Boolean, // proposer le choix du projet à la saisie
  masquerFaites: Boolean,
})

const g = computed(() => grouper(props.liste))
// Affichage en liste (par échéance) ou en colonnes (kanban, par statut), mémorisé
const vue = ref(localStorage.getItem('rg-taches-vue') === 'kanban' ? 'kanban' : 'liste')
function choisirVue(v) {
  vue.value = v
  localStorage.setItem('rg-taches-vue', v)
}
const voirFaites = ref(false)
const nbOuvertes = computed(() => props.liste.length - g.value.faites.length)

// Saisie rapide
const titre = ref('')
const echeance = ref('')
const priorite = ref(2)
const cible = ref(props.cleSaisie || 'general')
const sourcesDispo = computed(() => Object.values(taches.sources).filter((s) => s.statut !== 'Archivé'))

function ajouter() {
  if (!titre.value.trim()) return
  const cle = props.choixSource ? cible.value : props.cleSaisie
  ajouterTache(cle, { titre: titre.value, echeance: echeance.value, priorite: priorite.value })
  titre.value = ''
  echeance.value = ''
  priorite.value = 2
}
const raccourcis = [
  { label: "Auj.", v: () => isoLocal() },
  { label: 'Demain', v: () => ajouterJours(isoLocal(), 1) },
  { label: '+7 j', v: () => ajouterJours(isoLocal(), 7) },
]

// Noms déjà utilisés comme responsables, proposés à la saisie
const responsables = computed(() =>
  [...new Set([...personnes.etat.doc.items.map(nomComplet), ...Object.values(taches.sources).flatMap((s) => s.doc.items.map((t) => t.responsable))].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')),
)
</script>

<template>
  <div class="liste-taches">
    <form class="saisie panneau" @submit.prevent="ajouter">
      <input v-model="titre" class="saisie-titre" placeholder="Nouvelle tâche… (Entrée pour ajouter)" aria-label="Nouvelle tâche" />
      <div class="options">
        <input v-model="echeance" type="date" aria-label="Échéance" class="date" />
        <button v-for="r in raccourcis" :key="r.label" type="button" class="btn discret mini" @click="echeance = r.v()">{{ r.label }}</button>
        <select v-model.number="priorite" aria-label="Priorité" class="prio">
          <option v-for="p in PRIORITES" :key="p.v" :value="p.v">{{ p.label }}</option>
        </select>
        <select v-if="choixSource" v-model="cible" aria-label="Projet" class="cible">
          <option v-for="s in sourcesDispo" :key="s.cle" :value="s.cle">{{ s.nom }}</option>
        </select>
        <button class="btn primaire" :disabled="!titre.trim()">Ajouter</button>
      </div>
    </form>

    <datalist id="liste-responsables">
      <option v-for="r in responsables" :key="r" :value="r" />
    </datalist>

    <div v-if="liste.length && !masquerFaites" class="choix-vue" role="group" aria-label="Affichage">
      <button type="button" :class="{ actif: vue === 'liste' }" @click="choisirVue('liste')">☰ Liste</button>
      <button type="button" :class="{ actif: vue === 'kanban' }" @click="choisirVue('kanban')">▥ Colonnes</button>
      <span v-if="vue === 'kanban'" class="small muted">Glissez une carte d'une colonne à l'autre pour changer son statut.</span>
    </div>

    <div v-if="!liste.length" class="panneau vide">Aucune tâche. Ajoutez la première ci-dessus.</div>
    <KanbanTaches v-else-if="vue === 'kanban' && !masquerFaites" :liste="liste" :afficher-source="afficherSource" :responsables="responsables" />
    <div v-else-if="!nbOuvertes && !voirFaites" class="panneau vide">Tout est fait.</div>

    <template v-if="vue !== 'kanban' || masquerFaites"><template v-for="gr in GROUPES" :key="gr.cle">
      <section v-if="g[gr.cle].length" class="groupe">
        <h3 :class="gr.classe">{{ gr.label }} <span class="nb">{{ g[gr.cle].length }}</span></h3>
        <div class="panneau corps">
          <TacheLigne v-for="x in g[gr.cle]" :key="x.t.id" :x="x" :afficher-source="afficherSource" />
        </div>
      </section>
    </template></template>

    <section v-if="g.faites.length && !masquerFaites && vue !== 'kanban'" class="groupe">
      <button class="bascule" @click="voirFaites = !voirFaites">
        {{ voirFaites ? '▾' : '▸' }} Faites <span class="nb">{{ g.faites.length }}</span>
      </button>
      <div v-if="voirFaites" class="panneau corps">
        <TacheLigne v-for="x in g.faites" :key="x.t.id" :x="x" :afficher-source="afficherSource" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.saisie { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; margin-bottom: 18px; }
.saisie-titre { font-size: 15px; border: 0; padding: 6px 2px; }
.saisie-titre:focus { outline: none; }
.options { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; border-top: 1px solid var(--line); padding-top: 8px; }
.options .date { width: 150px; }
.options .prio { width: 110px; }
.options .cible { width: 200px; }
.options .btn.primaire { margin-left: auto; }
.mini { font-size: 12px; padding: 4px 8px; color: var(--muted); }
.groupe { margin-bottom: 18px; }
.groupe h3, .bascule { font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.6px; color: var(--muted); margin: 0 0 6px 4px; font-weight: 600; }
.groupe h3.alerte { color: var(--err); }
.groupe h3.fort { color: var(--accent); }
.nb { font-weight: 400; margin-left: 4px; }
.bascule { background: none; border: 0; cursor: pointer; padding: 0; font-family: inherit; }
.corps { padding: 4px 8px; }
.choix-vue { display: flex; align-items: center; gap: 4px; margin: -6px 0 12px; }
.choix-vue button { background: none; border: 1px solid var(--line); padding: 4px 10px; font: inherit; font-size: 12.5px; color: var(--muted); cursor: pointer; }
.choix-vue button:first-child { border-radius: 6px 0 0 6px; }
.choix-vue button:nth-child(2) { border-radius: 0 6px 6px 0; margin-left: -5px; margin-right: 8px; }
.choix-vue button.actif { background: var(--soft); color: var(--ink); border-color: var(--muted); }
</style>
