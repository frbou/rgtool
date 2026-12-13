<script setup>
import { computed } from 'vue'
import { reference, trierParFamille, SOURCES, STATUTS } from '../materiel.js'

// Tableau besoin ↔ lieu : lignes de rapprocher() (+ origines), matériel amené par la compagnie,
// décisions modifiables pour le manque (projet) si `decisions` est fourni.
const props = defineProps({
  lignes: { type: Array, default: () => [] },
  cie: { type: Array, default: () => [] },
  decisions: { type: Object, default: null },
  loueurs: { type: Array, default: () => [] },
})
const emit = defineEmits(['changer', 'accepter', 'retirer'])

const triees = computed(() => trierParFamille(props.lignes, reference))
const nouvelleFamille = (liste, i) => i === 0 || reference(liste[i].refId)?.famille !== reference(liste[i - 1].refId)?.famille
const ETATS = { ok: ['✓', 'Sur place'], equiv: ['≈', 'Équivalent accepté'], partiel: ['⚠', 'Partiel'], manque: ['✕', 'Manquant'] }
// Décision de chaque ligne en manque : créée par le parent (decisionVide) avant l'affichage
const dec = (refId) => props.decisions[refId]
const colonnes = computed(() => (props.decisions ? 9 : 5))
const origines = (l) => (l.origines || []).filter((o) => !o.cie).map((o) => `${o.titre} : ${o.qte}`).join(' · ')
</script>

<template>
  <div class="rapprochement">
    <div v-if="triees.length" class="defile">
    <table class="liste">
      <thead>
        <tr>
          <th>Matériel</th><th class="n">Besoin</th><th class="n">Sur place</th><th class="n">Manque</th><th>État</th>
          <template v-if="decisions"><th>Source du manque</th><th>Loueur</th><th>Statut</th><th class="n">Prix HT</th></template>
        </tr>
      </thead>
      <tbody>
        <template v-for="(l, i) in triees" :key="l.refId">
          <tr v-if="nouvelleFamille(triees, i)" class="famille"><td :colspan="colonnes">{{ reference(l.refId)?.famille || 'Autre' }}</td></tr>
          <tr>
            <td class="mat">
              {{ reference(l.refId)?.nom || 'Référence supprimée' }}
              <div v-for="e in l.equivalents" :key="e.refId" class="small equiv">
                ≈ accepté : {{ e.qte }} × {{ reference(e.refId)?.nom }}
                <button v-if="decisions" type="button" class="lien-btn no-print" @click="emit('retirer', l.refId, e.refId)">retirer</button>
              </div>
              <div v-for="p in l.propositions" :key="'p' + p.refId" class="small propose">
                ≈ possible : {{ p.qte }} × {{ reference(p.refId)?.nom }} <span class="muted">— à valider entre régisseur·euses</span>
                <button v-if="decisions" type="button" class="lien-btn no-print" @click="emit('accepter', l.refId, p)">accepter</button>
              </div>
              <div v-if="origines(l)" class="small muted">{{ origines(l) }}</div>
            </td>
            <td class="n">{{ l.besoin }}</td>
            <td class="n">{{ l.surPlace + l.equivalents.reduce((t, e) => t + e.qte, 0) }}</td>
            <td class="n"><b v-if="l.manque">{{ l.manque }}</b><span v-else class="muted">—</span></td>
            <td><span class="etat" :class="l.etat">{{ ETATS[l.etat][0] }} {{ ETATS[l.etat][1] }}</span></td>
            <template v-if="decisions">
              <template v-if="l.manque && decisions[l.refId]">
                <td><select v-model="dec(l.refId).source" @change="emit('changer')"><option v-for="s in SOURCES" :key="s.v" :value="s.v">{{ s.label }}</option></select></td>
                <td>
                  <select v-if="dec(l.refId).source === 'location'" v-model="dec(l.refId).loueurId" @change="emit('changer')">
                    <option value="">— à choisir</option>
                    <option v-for="x in loueurs" :key="x.id" :value="x.id">{{ x.nom }}</option>
                  </select>
                </td>
                <td><select v-model="dec(l.refId).statut" :class="'st-' + dec(l.refId).statut" @change="emit('changer')"><option v-for="s in STATUTS" :key="s.v" :value="s.v">{{ s.label }}</option></select></td>
                <td class="n"><input v-model.number="dec(l.refId).prix" type="number" min="0" step="1" class="prix" placeholder="€" @change="emit('changer')" /></td>
              </template>
              <td v-else colspan="4"></td>
            </template>
          </tr>
        </template>
      </tbody>
    </table>
    </div>
    <p v-else class="small muted">Aucun besoin pour le lieu : renseignez la fiche technique matériel des spectacles ou ajoutez du matériel.</p>

    <template v-if="cie.length">
      <h3>Amené par la compagnie</h3>
      <table class="liste">
        <tbody>
          <tr v-for="l in trierParFamille(cie, reference)" :key="l.refId">
            <td>{{ reference(l.refId)?.nom }} <span class="small muted">· {{ reference(l.refId)?.famille }}</span></td>
            <td class="n">{{ l.qte }}</td>
          </tr>
        </tbody>
      </table>
    </template>
  </div>
</template>

<style scoped>
.defile { overflow-x: auto; }
.famille td { font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); padding-top: 12px; }
.n { text-align: right; width: 70px; }
.etat { font-size: 12.5px; font-weight: 600; white-space: nowrap; }
.etat.ok { color: #2e7d4f; }
.etat.equiv { color: #2e6f9e; }
.propose { color: #b7791f; }
.lien-btn { background: none; border: 0; padding: 0 0 0 6px; color: var(--accent); text-decoration: underline; cursor: pointer; font: inherit; }
.etat.partiel { color: #b7791f; }
.etat.manque { color: var(--danger, #c0392b); }
.equiv { color: #2e6f9e; }
td select { width: auto; max-width: 140px; padding: 4px 6px; font-size: 13px; }
td.mat { min-width: 230px; }
.rapprochement td { padding-top: 5px; padding-bottom: 5px; }
.prix { width: 80px; text-align: right; padding: 4px 6px; font-size: 13px; }
.st-confirme { color: #2e7d4f; font-weight: 600; }
.st-demande { color: #b7791f; }
h3 { margin: 18px 0 6px; }
</style>
