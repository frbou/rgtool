<script setup>
import { computed, onMounted, ref } from 'vue'
import { toast } from '../state.js'
import { api } from '../api.js'
import { planningDe } from '../planning.js'
import { equipeDe, personnes } from '../annuaire.js'
import { modeles, modeleProjet, referenceProjet, resumeModele, fonctionsEquipe } from '../modeles.js'

// Enregistre le projet comme projet type : planning, tâches, équipe (facultatif), infos.
const props = defineProps({ projet: Object })
const emit = defineEmits(['fermer'])
const nom = ref(props.projet.nom)
const description = ref('')
const avecPersonnes = ref(false)
const donnees = ref(null)
onMounted(async () => {
  const planning = planningDe(props.projet.id)
  const equipe = equipeDe(props.projet.id)
  const [taches] = await Promise.all([api.fichier(props.projet.id, 'taches'), planning.charger(), equipe.charger(), modeles.etat.charge || modeles.charger(), personnes.etat.charge || personnes.charger()])
  donnees.value = { planning: planning.etat.doc.items, taches: taches.items || [], equipe: equipe.etat.doc.items }
})
const reference = computed(() => donnees.value && referenceProjet(props.projet, donnees.value.planning))
const fonctionDe = computed(() => donnees.value && fonctionsEquipe(donnees.value.equipe, personnes.trouver))
const apercu = computed(() => donnees.value && modeleProjet(props.projet, donnees.value, { nom: nom.value || '-', avecPersonnes: avecPersonnes.value, fonctionDe: fonctionDe.value }))

function enregistrer() {
  if (!nom.value.trim() || !apercu.value) return
  const existant = modeles.etat.doc.items.find((m) => m.type === 'projet' && m.nom.toLowerCase() === nom.value.trim().toLowerCase())
  if (existant && !confirm(`Remplacer le modèle « ${existant.nom} » ?`)) return
  const m = modeleProjet(props.projet, donnees.value, { nom: nom.value, description: description.value, avecPersonnes: avecPersonnes.value, fonctionDe: fonctionDe.value })
  if (existant) {
    m.id = existant.id
    modeles.remplacer(m)
  } else modeles.ajouter(m)
  toast(`Projet type « ${m.nom} » enregistré`)
  emit('fermer')
}
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')" @keydown.esc="emit('fermer')">
    <form class="modale" @submit.prevent="enregistrer">
      <h2>Enregistrer comme projet type</h2>
      <div class="grille">
        <label class="champ large"><span>Nom du modèle</span><input v-model="nom" required /></label>
        <label class="champ large"><span>Description (facultatif)</span><input v-model="description" placeholder="Ex. ouverture de saison : montage J-1, 2 représentations" /></label>
        <label class="case large"><input v-model="avecPersonnes" type="checkbox" /> Garder les personnes (équipe, convocations, affectations, responsables des tâches) — sinon : chaque technicien convoqué devient un poste à pourvoir à sa fonction</label>
      </div>
      <div v-if="apercu" class="apercu small">
        <p><b>Contenu :</b> {{ resumeModele(apercu) }}.</p>
        <p class="muted" v-if="reference">Les dates seront recalées sur le début du nouveau projet (référence ici : {{ new Date(reference + 'T12:00').toLocaleDateString('fr-FR') }}).</p>
        <p class="muted">Repris aussi : compagnie, lieux, contacts de production, textes des feuilles de route. Non repris : programmation et contrats, VHR, pointage, notes, main courante, documents.</p>
      </div>
      <p v-else class="muted small">Chargement…</p>
      <div class="actions">
        <button type="button" class="btn" @click="emit('fermer')">Annuler</button>
        <button class="btn primaire" :disabled="!nom.trim() || !apercu">Enregistrer le modèle</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.case { display: flex; gap: 8px; align-items: center; font-size: 13.5px; }
.case input { width: auto; }
.apercu { margin-top: 14px; border-top: 1px solid var(--line); padding-top: 10px; }
.apercu p { margin: 4px 0; }
</style>
