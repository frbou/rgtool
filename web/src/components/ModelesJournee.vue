<script setup>
import { computed, onMounted, ref } from 'vue'
import { toast } from '../state.js'
import { fmtHeureCourt } from '../planning.js'
import { modeles, modeleJournee, appliquerJournee, evenementsDuJour } from '../modeles.js'

// Journées types : enregistrer une journée du planning, ou en appliquer une à une date.
const props = defineProps({ evenements: Array, jour: String, fonctionDe: Function })
const emit = defineEmits(['appliquer', 'fermer'])
onMounted(() => modeles.etat.charge || modeles.charger())

const journees = computed(() => modeles.etat.doc.items.filter((m) => m.type === 'journee').sort((a, b) => a.nom.localeCompare(b.nom, 'fr')))
const onglet = ref('appliquer')

// --- Appliquer ---
const choix = ref('')
const dateCible = ref(props.jour)
const garderPersonnes = ref(false)
const modeleChoisi = computed(() => journees.value.find((m) => m.id === choix.value))
const dejaCeJour = computed(() => evenementsDuJour(props.evenements, dateCible.value).length)
function appliquer() {
  const m = modeleChoisi.value
  if (!m || !dateCible.value) return
  emit('appliquer', appliquerJournee(m, dateCible.value, { avecPersonnes: garderPersonnes.value }), dateCible.value, m.nom)
}

// --- Enregistrer ---
const dateSource = ref(props.jour)
const nom = ref('')
const description = ref('')
const avecPersonnes = ref(false)
const aEnregistrer = computed(() => evenementsDuJour(props.evenements, dateSource.value).sort((a, b) => a.debut.localeCompare(b.debut)))
async function enregistrer() {
  if (!nom.value.trim() || !aEnregistrer.value.length) return
  const existant = journees.value.find((m) => m.nom.toLowerCase() === nom.value.trim().toLowerCase())
  if (existant && !confirm(`Remplacer le modèle « ${existant.nom} » ?`)) return
  const m = modeleJournee(props.evenements, dateSource.value, { nom: nom.value, description: description.value, avecPersonnes: avecPersonnes.value, fonctionDe: props.fonctionDe })
  if (existant) {
    m.id = existant.id
    modeles.remplacer(m)
  } else modeles.ajouter(m)
  toast(`Modèle « ${m.nom} » enregistré (${m.contenu.evenements.length} événement(s))`)
  emit('fermer')
}
const libJour = (j) => (j ? new Date(j + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : '')
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')" @keydown.esc="emit('fermer')">
    <div class="modale">
      <h2>Journées types</h2>
      <div class="bascule">
        <button :class="{ actif: onglet === 'appliquer' }" @click="onglet = 'appliquer'">Appliquer un modèle</button>
        <button :class="{ actif: onglet === 'enregistrer' }" @click="onglet = 'enregistrer'">Enregistrer une journée</button>
      </div>

      <form v-if="onglet === 'appliquer'" @submit.prevent="appliquer">
        <p v-if="modeles.etat.charge && !journees.length" class="muted small">Aucune journée type pour l'instant : préparez une journée dans le planning, puis « Enregistrer une journée ».</p>
        <div v-else class="grille">
          <label class="champ large">
            <span>Modèle</span>
            <select v-model="choix" required>
              <option value="" disabled>Choisir…</option>
              <option v-for="m in journees" :key="m.id" :value="m.id">{{ m.nom }} ({{ m.contenu.evenements.length }} évén.)</option>
            </select>
          </label>
          <label class="champ">
            <span>Jour</span>
            <input v-model="dateCible" type="date" required />
          </label>
          <label v-if="modeleChoisi?.avecPersonnes" class="case">
            <input v-model="garderPersonnes" type="checkbox" /> Garder les personnes du modèle
          </label>
        </div>
        <div v-if="modeleChoisi" class="apercu small">
          <p v-if="modeleChoisi.description" class="muted">{{ modeleChoisi.description }}</p>
          <div v-for="(x, i) in modeleChoisi.contenu.evenements" :key="i" class="ligne">
            <b>{{ x.h.replace(':', ' h ') }} – {{ x.hFin.replace(':', ' h ') }}<template v-if="x.djFin > x.dj"> (+{{ x.djFin - x.dj }})</template></b>
            {{ x.titre || x.type }}
            <span v-if="x.postes?.length" class="muted"> · {{ x.postes.length }} poste(s)</span>
          </div>
          <p v-if="dejaCeJour" class="attention">Il y a déjà {{ dejaCeJour }} événement(s) ce jour-là : les événements du modèle s'ajouteront à côté.</p>
          <p v-if="!garderPersonnes" class="muted">Les postes du modèle seront « à pourvoir » : affectez les techniciens dans l'onglet Affectations.</p>
        </div>
        <div class="actions">
          <button type="button" class="btn" @click="emit('fermer')">Annuler</button>
          <button class="btn primaire" :disabled="!modeleChoisi || !dateCible">Appliquer le {{ libJour(dateCible) }}</button>
        </div>
      </form>

      <form v-else @submit.prevent="enregistrer">
        <div class="grille">
          <label class="champ">
            <span>Journée à enregistrer</span>
            <input v-model="dateSource" type="date" required />
          </label>
          <label class="champ">
            <span>Nom du modèle</span>
            <input v-model="nom" required placeholder="Ex. Jour de représentation théâtre" />
          </label>
          <label class="champ large">
            <span>Description (facultatif)</span>
            <input v-model="description" placeholder="Ex. montage 8 h, raccords 14 h, jeu 20 h 30" />
          </label>
          <label class="case large">
            <input v-model="avecPersonnes" type="checkbox" /> Garder aussi les personnes convoquées et affectées (sinon : chaque technicien de l'équipe devient un poste à pourvoir à sa fonction)
          </label>
        </div>
        <div class="apercu small">
          <p v-if="!aEnregistrer.length" class="muted">Aucun événement ce jour-là dans le planning.</p>
          <div v-for="e in aEnregistrer" :key="e.id" class="ligne">
            <b>{{ fmtHeureCourt(e.debut) }} – {{ fmtHeureCourt(e.fin) }}</b> {{ e.titre || e.type }}
            <span class="muted"> · {{ (e.postes || []).length }} poste(s), {{ (e.convoques || []).length }} pers.</span>
          </div>
        </div>
        <div class="actions">
          <button type="button" class="btn" @click="emit('fermer')">Annuler</button>
          <button class="btn primaire" :disabled="!nom.trim() || !aEnregistrer.length">Enregistrer le modèle</button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.modale { width: min(620px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; }
.bascule { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; margin-bottom: 16px; }
.bascule button { border: 0; background: var(--panel); color: var(--ink); padding: 7px 12px; font: inherit; cursor: pointer; }
.bascule button + button { border-left: 1px solid var(--line); }
.bascule button.actif { background: var(--ink); color: var(--bg); }
.case { display: flex; gap: 8px; align-items: center; font-size: 13.5px; }
.case input { width: auto; }
.apercu { margin-top: 14px; border-top: 1px solid var(--line); padding-top: 10px; }
.apercu .ligne { padding: 3px 0; }
.apercu p { margin: 4px 0; }
.attention { color: var(--warn); font-weight: 600; }
</style>
