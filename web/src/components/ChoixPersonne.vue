<script setup>
import { computed, nextTick, reactive, ref } from 'vue'
import { personnes, personneVide, nomComplet, CATEGORIES, horsRepertoire } from '../annuaire.js'
import { nouvelId } from '../collection.js'
import { toast } from '../state.js'

// Sélection d'une personne de l'annuaire, avec création rapide d'une fiche
// sans quitter la page. Émet « choisir » avec l'id de la personne.
const props = defineProps({
  exclure: { type: Array, default: () => [] },
  categorie: { type: String, default: 'Accueil' }, // catégorie proposée pour une nouvelle fiche
  libelle: { type: String, default: "Choisir dans le répertoire…" },
})
const emit = defineEmits(['choisir'])

const choix = ref('')
const creation = ref(false)
const champ = ref(null)
const f = reactive({ prenom: '', nom: '', telephone: '', email: '', categorie: props.categorie })

const disponibles = computed(() =>
  personnes.etat.doc.items
    .filter((p) => !props.exclure.includes(p.id) && !horsRepertoire(p))
    .sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr') || (a.prenom || '').localeCompare(b.prenom || '', 'fr')),
)

function choisir() {
  if (choix.value === '__nouveau') {
    choix.value = ''
    ouvrirCreation()
    return
  }
  if (choix.value) emit('choisir', choix.value)
  choix.value = ''
}
async function ouvrirCreation() {
  creation.value = true
  await nextTick()
  champ.value?.focus()
}
async function creer() {
  if (!f.nom.trim() && !f.prenom.trim()) {
    toast('Indiquez au moins un nom ou un prénom.', 'erreur')
    return
  }
  const p = { ...personneVide(), ...JSON.parse(JSON.stringify(f)), id: nouvelId('per'), statut: f.categorie === 'Accueil' ? 'Autre' : 'Intermittent·e' }
  await personnes.ajouter(p)
  emit('choisir', p.id)
  toast(`${nomComplet(p)} ajouté(e) au répertoire`)
  Object.assign(f, { prenom: '', nom: '', telephone: '', email: '', categorie: props.categorie })
  creation.value = false
}
</script>

<template>
  <div class="choix-personne">
    <select v-if="!creation" v-model="choix" :aria-label="libelle" @change="choisir">
      <option value="">{{ libelle }}</option>
      <option value="__nouveau">+ Nouvelle fiche…</option>
      <option v-for="p in disponibles" :key="p.id" :value="p.id">
        {{ nomComplet(p) }}{{ p.metiers?.length ? ' — ' + p.metiers[0] : p.categorie ? ' — ' + p.categorie : '' }}
      </option>
    </select>
    <div v-else class="creation" @keydown.enter.prevent="creer" @keydown.esc="creation = false">
      <input ref="champ" v-model="f.prenom" placeholder="Prénom" aria-label="Prénom" />
      <input v-model="f.nom" placeholder="Nom" aria-label="Nom" />
      <input v-model="f.telephone" type="tel" placeholder="Téléphone" aria-label="Téléphone" />
      <input v-model="f.email" type="email" placeholder="E-mail" aria-label="E-mail" />
      <select v-model="f.categorie" aria-label="Catégorie">
        <option v-for="c in CATEGORIES" :key="c">{{ c }}</option>
      </select>
      <button type="button" class="btn primaire" @click="creer">Créer</button>
      <button type="button" class="btn discret" @click="creation = false">Annuler</button>
    </div>
  </div>
</template>

<style scoped>
.choix-personne select { width: auto; min-width: 280px; }
.creation { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; background: var(--soft); padding: 8px; border-radius: 8px; }
.creation input { width: 140px; flex: 1; }
.creation select { width: 130px; }
</style>
