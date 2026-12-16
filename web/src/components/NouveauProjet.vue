<script setup>
import { computed, reactive, ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api.js'
import { state, chargerProjets, toast, marquerEcriture } from '../state.js'
import { chargerTaches, ajouterTache } from '../taches.js'
import { lieux } from '../annuaire.js'
import { profilsDe, trouverProfil, tachesAAjouter } from '../profils.js'
import { modeles, depuisModeleProjet, resumeModele } from '../modeles.js'

const props = defineProps({ initial: Object }) // champs pré-remplis (ex. piste du Bureau)
const emit = defineEmits(['fermer', 'cree'])
const router = useRouter()
const couleurs = ['#b8452f', '#1f5fa8', '#2e7d4f', '#8e44ad', '#b7791f', '#16808a', '#c2185b', '#546e7a']
const f = reactive({
  nom: '',
  structure: '',
  statut: 'Option',
  profil: '',
  debut: '',
  fin: '',
  couleur: couleurs[state.projets.length % couleurs.length],
  ...(props.initial || {}),
})
const envoi = ref(false)
const champNom = ref(null)
onMounted(() => {
  champNom.value?.focus()
  if (!modeles.etat.charge) modeles.charger()
  if (!lieux.etat.charge) lieux.charger()
})

// Projet type (facultatif) : planning, tâches, équipe et infos recalés sur la date de début
const modeleId = ref('')
const garderPersonnes = ref(true)
const projetsTypes = computed(() => modeles.etat.doc.items.filter((m) => m.type === 'projet').sort((a, b) => a.nom.localeCompare(b.nom, 'fr')))
const modele = computed(() => projetsTypes.value.find((m) => m.id === modeleId.value))

// Écrit un fichier du projet (lecture d'abord pour la révision)
async function ecrire(pid, nom, items) {
  if (!items.length) return
  const d = await api.fichier(pid, nom)
  await api.saveFichier(pid, nom, { ...d, items })
}

async function creer() {
  if (!f.nom.trim()) return
  if (f.debut && f.fin && f.fin < f.debut) {
    toast('La date de fin est avant la date de début.', 'erreur')
    return
  }
  if (modele.value && !f.debut) {
    toast('Indiquez la date de début : le planning du modèle est recalé dessus.', 'erreur')
    return
  }
  envoi.value = true
  try {
    const docs = modele.value ? depuisModeleProjet(modele.value, f.debut, { avecPersonnes: garderPersonnes.value }) : null
    const champs = { ...f }
    if (docs) {
      const { structure, lieux, contacts, feuilleRoute } = docs.infos
      if (!champs.structure) champs.structure = structure || ''
      if (!champs.fin) champs.fin = docs.fin
      Object.assign(champs, JSON.parse(JSON.stringify({ lieux: lieux || [], contacts: contacts || [], ...(feuilleRoute ? { feuilleRoute } : {}) })))
    }
    // Type de manifestation : démarches à prévoir (et GN 6 si un lieu du modèle ne convient pas)
    const nouvelles = tachesAAjouter(champs, trouverProfil(state.config, champs.profil), (champs.lieux || []).map((id) => lieux.trouver(id)).filter(Boolean))
    if (nouvelles.length) champs.tachesAuto = nouvelles.map((x) => x.cle)
    const p = await api.creerProjet(champs)
    if (docs) {
      await ecrire(p.id, 'planning', docs.evenements)
      await ecrire(p.id, 'taches', docs.taches)
      await ecrire(p.id, 'equipe', docs.equipe)
      await chargerTaches()
    }
    if (nouvelles.length) {
      await chargerTaches()
      for (const x of nouvelles) await ajouterTache(p.id, { titre: x.titre, notes: x.notes, echeance: x.echeance, priorite: x.priorite })
      toast(`${nouvelles.length} démarche(s) ajoutée(s) à la to-do du projet`)
    }
    marquerEcriture()
    await chargerProjets()
    emit('cree', p)
    emit('fermer')
    router.push(`/projets/${p.id}`)
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    envoi.value = false
  }
}
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')" @keydown.esc="emit('fermer')">
    <form class="modale" @submit.prevent="creer">
      <h2>Nouveau projet</h2>
      <div class="grille">
        <label class="champ large">
          <span>Nom du projet</span>
          <input ref="champNom" v-model="f.nom" required placeholder="Ex. Aux confins de l'univers — tournée 2026" />
        </label>
        <label class="champ large">
          <span>Compagnie ou structure</span>
          <input v-model="f.structure" placeholder="Ex. Compagnie Tsemerys" />
        </label>
        <label v-if="projetsTypes.length" class="champ large">
          <span>Partir d'un projet type (facultatif)</span>
          <select v-model="modeleId">
            <option value="">Aucun : projet vide</option>
            <option v-for="m in projetsTypes" :key="m.id" :value="m.id">{{ m.nom }} — {{ resumeModele(m) }}</option>
          </select>
        </label>
        <p v-if="modele" class="large small muted note-modele">
          {{ modele.description || 'Planning, tâches' + (modele.contenu.equipe.length ? ', équipe' : '') + ', lieux et contacts repris du modèle.' }}
          Les dates sont recalées sur le début ; la fin est proposée d'après la durée du modèle ({{ modele.contenu.jours }} jour(s)).
          <label v-if="modele.avecPersonnes" class="case"><input v-model="garderPersonnes" type="checkbox" /> Garder les personnes du modèle (sinon : postes à pourvoir)</label>
        </p>
        <label class="champ large">
          <span>Type de manifestation</span>
          <select v-model="f.profil">
            <option value="">— Non précisé —</option>
            <option v-for="pr in profilsDe(state.config)" :key="pr.id" :value="pr.id">{{ pr.nom }}</option>
          </select>
          <small v-if="trouverProfil(state.config, f.profil)?.taches?.length" class="muted">À la to-do : {{ trouverProfil(state.config, f.profil).taches.map((t) => t.titre).join(' ; ') }}. Une demande GN 6 sera ajoutée si le lieu choisi ensuite n'est pas du bon type.</small>
          <small v-else-if="f.profil" class="muted">Une demande GN 6 sera ajoutée à la to-do si le lieu choisi ensuite n'est pas du bon type.</small>
        </label>
        <label class="champ">
          <span>Début</span>
          <input type="date" v-model="f.debut" />
        </label>
        <label class="champ">
          <span>Fin</span>
          <input type="date" v-model="f.fin" :min="f.debut || undefined" />
        </label>
        <label class="champ">
          <span>Statut</span>
          <select v-model="f.statut">
            <option v-for="s in state.config.listes.statutsProjet" :key="s">{{ s }}</option>
          </select>
        </label>
        <div class="champ">
          <span>Couleur</span>
          <div class="couleurs">
            <button
              v-for="c in couleurs"
              :key="c"
              type="button"
              class="c"
              :class="{ choisie: f.couleur === c }"
              :style="{ background: c }"
              :aria-label="`Couleur ${c}`"
              @click="f.couleur = c"
            ></button>
          </div>
        </div>
      </div>
      <div class="actions">
        <button type="button" class="btn" @click="emit('fermer')">Annuler</button>
        <button class="btn primaire" :disabled="!f.nom.trim() || envoi">Créer le projet</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.note-modele { margin: -6px 0 0; }
.case { display: flex; gap: 8px; align-items: center; margin-top: 4px; color: var(--ink); }
.case input { width: auto; }
.couleurs { display: flex; gap: 6px; flex-wrap: wrap; padding-top: 4px; }
.c { width: 24px; height: 24px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; padding: 0; }
.c.choisie { outline: 2px solid var(--ink); outline-offset: 2px; }
</style>
