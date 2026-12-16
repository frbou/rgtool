<script setup>
import { computed, ref, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { taches, ui, modifierTache, supprimerTache, deplacerTache, PRIORITES, STATUTS } from '../taches.js'
import { isoLocal, ajouterJours, state } from '../state.js'
import { phasesDe, phaseDe } from '../phases.js'

const props = defineProps({
  x: Object, // { t: tâche, s: source }
  afficherSource: Boolean,
  responsables: { type: Array, default: () => [] },
})
const router = useRouter()
const champTitre = ref(null)

const t = computed(() => props.x.t)
const ouvert = computed(() => ui.ouverte === props.x.t.id)
const cle = computed(() => props.x.s.cle)
const fait = computed(() => t.value.statut === 'fait')

const fmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
const echeance = computed(() => {
  const e = t.value.echeance
  if (!e) return null
  const auj = isoLocal()
  let texte = fmt.format(new Date(e + 'T12:00'))
  if (e === auj) texte = "aujourd'hui"
  else if (e === ajouterJours(auj, 1)) texte = 'demain'
  else if (e === ajouterJours(auj, -1)) texte = 'hier'
  const classe = fait.value ? '' : e < auj ? 'retard' : e === auj ? 'jour' : ''
  return { texte, classe }
})

const sourcesDispo = computed(() =>
  Object.values(taches.sources).filter((s) => s.cle === cle.value || s.statut !== 'Archivé'),
)

function basculer() {
  modifierTache(cle.value, t.value.id, { statut: fait.value ? 'a_faire' : 'fait' })
}
function maj(champ, valeur) {
  if (champ === 'titre' && !valeur.trim()) return
  modifierTache(cle.value, t.value.id, { [champ]: valeur })
}
function fermer() {
  ui.ouverte = null
}
async function ouvrir() {
  ui.ouverte = ouvert.value ? null : t.value.id
  if (ouvert.value) {
    await nextTick()
    champTitre.value?.focus()
  }
}
function supprimer() {
  supprimerTache(cle.value, t.value.id, `Tâche « ${t.value.titre} » supprimée`)
}
function deplacer(ev) {
  deplacerTache(cle.value, t.value.id, ev.target.value)
  fermer()
}
function allerSource() {
  if (cle.value !== 'general') router.push(`/projets/${cle.value}/todo-${phaseDe(t.value, state.config)}`)
}
</script>

<template>
  <div class="tache" :class="{ fait, ouvert, prio: t.priorite === 1 && !fait }">
    <div class="ligne">
      <button class="case" :class="{ coche: fait, encours: t.statut === 'en_cours' }" :aria-label="fait ? 'Marquer à faire' : 'Marquer comme faite'" @click="basculer">
        <svg v-if="fait" viewBox="0 0 16 16" width="12" height="12"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>
      <button class="titre" @click="ouvrir">
        <span v-if="t.priorite === 1 && !fait" class="drapeau" title="Priorité haute">!</span>
        {{ t.titre }}
        <span v-if="t.notes && !ouvert" class="indic" title="Notes">≡</span>
      </button>
      <span v-if="t.statut === 'en_cours'" class="badge encours">en cours</span>
      <span v-if="t.jalon" class="badge jalon" title="Jalon">◆ jalon</span>
      <span v-else-if="t.duree > 0" class="badge" title="Durée jusqu'à l'échéance">{{ t.duree }} j</span>
      <span v-if="t.responsable" class="badge">{{ t.responsable }}</span>
      <button v-if="afficherSource" class="badge source" :title="x.s.nom" @click="allerSource">
        <span class="pt" :style="{ background: x.s.couleur || 'var(--muted)' }"></span>{{ x.s.nom }}
      </button>
      <span v-if="echeance" class="date" :class="echeance.classe">{{ echeance.texte }}</span>
    </div>

    <div v-if="ouvert" class="detail">
      <div class="grille">
        <label class="champ large">
          <span>Titre</span>
          <input ref="champTitre" :value="t.titre" @change="maj('titre', $event.target.value)" @keydown.enter="$event.target.blur()" />
        </label>
        <label class="champ">
          <span>Échéance</span>
          <input type="date" :value="t.echeance" @change="maj('echeance', $event.target.value)" />
        </label>
        <label class="champ">
          <span>Durée (jours)</span>
          <input type="number" min="0" step="1" :value="t.jalon ? '' : t.duree || ''" :disabled="t.jalon" title="Nombre de jours jusqu'à l'échéance (barre du Gantt)" @change="maj('duree', $event.target.value === '' ? '' : Math.max(0, Math.round(Number($event.target.value))))" />
        </label>
        <label v-if="cle !== 'general'" class="champ case-jalon" title="Étape sans durée, représentée par un losange ◆ à son échéance">
          <span>Jalon</span>
          <span class="coche-jalon"><input type="checkbox" :checked="!!t.jalon" @change="maj('jalon', $event.target.checked)" /> ◆ jalon</span>
        </label>
        <label v-if="cle !== 'general'" class="champ">
          <span>Phase</span>
          <select :value="phaseDe(t, state.config)" @change="maj('phase', $event.target.value)">
            <option v-for="p in phasesDe(state.config)" :key="p.id" :value="p.id">{{ p.nom }}</option>
          </select>
        </label>
        <label class="champ">
          <span>Priorité</span>
          <select :value="t.priorite" @change="maj('priorite', Number($event.target.value))">
            <option v-for="p in PRIORITES" :key="p.v" :value="p.v">{{ p.label }}</option>
          </select>
        </label>
        <label class="champ">
          <span>Statut</span>
          <select :value="t.statut" @change="maj('statut', $event.target.value)">
            <option v-for="s in STATUTS" :key="s.v" :value="s.v">{{ s.label }}</option>
          </select>
        </label>
        <label class="champ">
          <span>Responsable</span>
          <input :value="t.responsable" list="liste-responsables" placeholder="Moi, ou un nom" @change="maj('responsable', $event.target.value.trim())" />
        </label>
        <label class="champ large">
          <span>Notes</span>
          <textarea :value="t.notes" rows="3" @change="maj('notes', $event.target.value)"></textarea>
        </label>
      </div>
      <div class="pied">
        <label class="deplacer small">
          Projet :
          <select :value="cle" @change="deplacer">
            <option v-for="s in sourcesDispo" :key="s.cle" :value="s.cle">{{ s.nom }}</option>
          </select>
        </label>
        <span class="muted small">Créée le {{ new Date(t.cree).toLocaleDateString('fr-FR') }}<template v-if="t.faitLe"> · faite le {{ new Date(t.faitLe).toLocaleDateString('fr-FR') }}</template></span>
        <button class="btn discret danger" @click="supprimer">Supprimer</button>
        <button class="btn" @click="fermer">Fermer</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.coche-jalon { display: flex; align-items: center; gap: 6px; height: 36px; }
.coche-jalon input { width: auto; }
.badge.jalon { color: var(--accent); }
.tache { border-bottom: 1px solid var(--line); }
.tache:last-child { border-bottom: 0; }
.tache.ouvert { background: var(--soft); border-radius: 6px; border-bottom-color: transparent; margin: 4px 0; }
.ligne { display: flex; align-items: center; gap: 10px; padding: 7px 8px; min-height: 40px; }
.case { width: 18px; height: 18px; border-radius: 50%; border: 1.6px solid var(--muted); background: transparent; display: grid; place-items: center; cursor: pointer; padding: 0; flex: none; color: #fff; }
.case:hover { border-color: var(--accent); }
.case.coche { background: var(--ok); border-color: var(--ok); }
.case.encours { border-color: var(--accent); border-style: dashed; }
.prio .case { border-color: var(--err); }
.titre { flex: 1; min-width: 0; text-align: left; background: none; border: 0; padding: 0; font: inherit; color: inherit; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fait .titre { color: var(--muted); text-decoration: line-through; }
.drapeau { color: var(--err); font-weight: 800; margin-right: 2px; }
.indic { color: var(--muted); margin-left: 4px; }
.badge { font-size: 11.5px; padding: 1px 8px; border-radius: 99px; background: var(--soft); color: var(--muted); white-space: nowrap; border: 0; font-family: inherit; }
.ouvert .badge { background: var(--panel); }
.badge.encours { color: var(--accent); background: var(--accent-soft); }
.badge.source { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; max-width: 180px; overflow: hidden; text-overflow: ellipsis; }
.pt { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.date { font-size: 12.5px; color: var(--muted); white-space: nowrap; min-width: 70px; text-align: right; }
.date.retard { color: var(--err); font-weight: 600; }
.date.jour { color: var(--accent); font-weight: 600; }
.detail { padding: 4px 12px 12px 36px; }
.pied { display: flex; align-items: center; gap: 12px; margin-top: 12px; flex-wrap: wrap; }
.deplacer { display: flex; align-items: center; gap: 6px; color: var(--muted); }
.deplacer select { width: auto; padding: 4px 8px; }
.pied .muted { margin-right: auto; }
</style>
