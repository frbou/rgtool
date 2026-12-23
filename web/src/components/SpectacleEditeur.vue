<script setup>
import { computed, ref } from 'vue'
import { personnes, nomComplet, STATUTS_SPECTACLE, fmtDuree } from '../annuaire.js'
import Documents from './Documents.vue'
import InventaireMateriel from './InventaireMateriel.vue'

// Fiche d'un spectacle, dans sa compagnie.
const props = defineProps({ spectacle: Object, structure: Object })
const emit = defineEmits(['valider', 'supprimer', 'fermer'])

const s = ref(JSON.parse(JSON.stringify(props.spectacle)))
s.value.materiel ||= []
const estNouveau = !props.structure.spectacles?.some((x) => x.id === props.spectacle.id)

// Distribution : parmi les membres de la compagnie
const membres = computed(() => (props.structure.membres || []).map((m) => ({ m, p: personnes.trouver(m.personneId) })).filter((x) => x.p))
const dansDistribution = (pid) => s.value.distribution.some((d) => d.personneId === pid)
function basculer(x) {
  const i = s.value.distribution.findIndex((d) => d.personneId === x.p.id)
  if (i >= 0) s.value.distribution.splice(i, 1)
  else s.value.distribution.push({ personneId: x.p.id, role: x.m.role || '' })
}
const toute = () => (s.value.distribution = membres.value.map((x) => ({ personneId: x.p.id, role: x.m.role || '' })))

function valider() {
  if (!s.value.titre.trim()) return
  emit('valider', JSON.parse(JSON.stringify(s.value)))
}
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')">
    <form class="modale large" @submit.prevent="valider">
      <h2>{{ estNouveau ? 'Nouveau spectacle' : s.titre }} <span class="muted small">— {{ structure.nom }}</span></h2>
      <div class="grille">
        <label class="champ large"><span>Titre</span><input v-model="s.titre" required autofocus /></label>
        <label class="champ"><span>Genre</span><input v-model="s.genre" placeholder="Théâtre d'objets, concert, solo…" /></label>
        <label class="champ">
          <span>Statut</span>
          <select v-model="s.statut"><option v-for="x in STATUTS_SPECTACLE" :key="x">{{ x }}</option></select>
        </label>
        <label class="champ"><span>Année de création</span><input v-model="s.creation" inputmode="numeric" placeholder="2026" /></label>
        <label class="champ"><span>Durée (minutes)</span><input v-model.number="s.duree" type="number" min="0" /><small class="muted">{{ fmtDuree(s.duree) }}</small></label>
        <label class="champ"><span>Entracte (minutes)</span><input v-model.number="s.entracte" type="number" min="0" /></label>
        <label class="champ"><span>Jauge maximale</span><input v-model.number="s.jauge" type="number" min="0" /></label>
        <label class="champ"><span>Personnes sur scène</span><input v-model.number="s.effectifScene" type="number" min="0" :placeholder="structure.effectifScene ? `${structure.effectifScene} (compagnie)` : ''" /></label>
        <label class="champ"><span>Public</span><input v-model="s.publicCible" placeholder="Tout public, jeune public…" /></label>
        <label class="champ"><span>Âge minimum</span><input v-model.number="s.ageMin" type="number" min="0" /></label>
      </div>

      <h3>Plateau et montage</h3>
      <div class="grille">
        <label class="champ"><span>Ouverture (m)</span><input v-model.number="s.plateau.ouverture" type="number" min="0" step="0.1" /></label>
        <label class="champ"><span>Profondeur (m)</span><input v-model.number="s.plateau.profondeur" type="number" min="0" step="0.1" /></label>
        <label class="champ"><span>Hauteur sous perches (m)</span><input v-model.number="s.plateau.hauteur" type="number" min="0" step="0.1" /></label>
        <label class="champ"><span>Montage (heures)</span><input v-model.number="s.montage.heures" type="number" min="0" step="0.5" /></label>
        <label class="champ"><span>Démontage (heures)</span><input v-model.number="s.montage.demontage" type="number" min="0" step="0.5" /></label>
        <label class="champ"><span>Services / personnel demandé</span><input v-model="s.montage.services" placeholder="2 services, 1 régisseur lumière du lieu…" /></label>
        <label class="champ large"><span>Besoins techniques</span><textarea v-model="s.besoinsTech" rows="3" placeholder="Son, lumière, vidéo, puissance électrique, noir salle…"></textarea></label>
      </div>

      <div class="bloc-dist">
        <div class="titre-dist"><span class="lbl">Fiche technique matériel ({{ s.materiel.length }})</span></div>
        <p class="muted small">Ce que le spectacle demande au lieu, et ce que la compagnie amène. Repris dans l'onglet Matériel des projets qui le programment.</p>
        <InventaireMateriel v-model="s.materiel" avec-fournisseur vide="Aucun matériel renseigné." />
      </div>

      <div class="bloc-dist">
        <div class="titre-dist">
          <span class="lbl">Distribution et équipe du spectacle ({{ s.distribution.length }})</span>
          <button v-if="membres.length" type="button" class="btn discret mini" @click="toute">Tous les membres</button>
        </div>
        <p v-if="!membres.length" class="muted small">Ajoutez d'abord les membres de la compagnie dans sa fiche.</p>
        <div class="membres">
          <label v-for="x in membres" :key="x.p.id" class="membre" :class="{ coche: dansDistribution(x.p.id) }">
            <input type="checkbox" :checked="dansDistribution(x.p.id)" @change="basculer(x)" />
            {{ nomComplet(x.p) }}
          </label>
        </div>
        <table v-if="s.distribution.length" class="liste mini-tab">
          <tbody>
            <tr v-for="d in s.distribution" :key="d.personneId">
              <td>{{ nomComplet(personnes.trouver(d.personneId)) }}</td>
              <td><input v-model="d.role" placeholder="Rôle dans ce spectacle" aria-label="Rôle" /></td>
            </tr>
          </tbody>
        </table>
      </div>

      <label class="champ"><span>Notes</span><textarea v-model="s.notes" rows="2"></textarea></label>

      <div class="docs">
        <span class="lbl">Documents du spectacle (fiche technique, plan de feu, conduite…)</span>
        <Documents portee="spectacles" :id="s.id" />
      </div>

      <div class="actions">
        <button v-if="!estNouveau" type="button" class="btn discret danger" @click="emit('supprimer', s.id)">Supprimer</button>
        <span class="espace"></span>
        <button type="button" class="btn" @click="emit('fermer')">Annuler</button>
        <button class="btn primaire" :disabled="!s.titre.trim()">Enregistrer</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.modale.large { width: min(780px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; }
h3 { margin: 18px 0 8px; }
.bloc-dist { border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; margin: 16px 0 12px; }
.titre-dist { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.lbl { font-size: 12.5px; font-weight: 600; color: var(--muted); }
.mini { font-size: 12px; padding: 3px 8px; }
.membres { display: flex; flex-wrap: wrap; gap: 6px; }
.membre { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 99px; padding: 3px 10px 3px 6px; cursor: pointer; font-size: 13px; }
.membre input { width: auto; margin: 0; }
.membre.coche { border-color: var(--accent); background: var(--accent-soft); }
.mini-tab { margin-top: 8px; }
.mini-tab td { border: 0; padding: 3px 6px 3px 0; }
.docs { margin-top: 14px; display: flex; flex-direction: column; gap: 6px; }
.espace { flex: 1; }
.actions { align-items: center; }
</style>
