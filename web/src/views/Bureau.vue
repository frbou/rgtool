<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { state, isoLocal, toast, chargerProjets, marquerEcriture } from '../state.js'
import { api } from '../api.js'
import { taches, toutes, chargerTaches, grouper, deplacerToutesTaches } from '../taches.js'
import { notesDe, notesGenerales } from '../notes.js'
import { opportunites, frais, echeances, ETAPES, estOuverte, relancesAFaire, echeancesProches, montantFrais, euros } from '../bureau.js'
import ListeTaches from '../components/ListeTaches.vue'
import TacheLigne from '../components/TacheLigne.vue'
import NotesListe from '../components/NotesListe.vue'
import OpportunitesBureau from '../components/OpportunitesBureau.vue'
import FraisBureau from '../components/FraisBureau.vue'
import AdminBureau from '../components/AdminBureau.vue'
import IntermittenceBureau from '../components/IntermittenceBureau.vue'
import RevenusBureau from '../components/RevenusBureau.vue'
import PrestationsBureau from '../components/PrestationsBureau.vue'
import { intermittence, aemManquantes } from '../intermittence.js'

// Bureau : tout ce qui n'appartient à aucun projet (gestion, prospection, booking,
// avant-projets, to-do et notes du bureau, notes de frais, administratif).
const props = defineProps({ onglet: String })
const route = useRoute()
const router = useRouter()
const ONGLETS = [
  { id: 'synthese', label: 'Synthèse' },
  { id: 'prospection', label: 'Prospection & booking' },
  { id: 'taches', label: 'To-do' },
  { id: 'notes', label: 'Notes' },
  { id: 'prestations', label: 'Prestations' },
  { id: 'frais', label: 'Notes de frais' },
  { id: 'admin', label: 'Administratif' },
  { id: 'intermittence', label: 'Intermittence' },
  { id: 'revenus', label: 'Revenus' },
]
const actif = computed(() => ONGLETS.find((o) => o.id === props.onglet) || ONGLETS[0])

onMounted(() =>
  Promise.all([
    opportunites.charger(), frais.charger(), echeances.charger(), notesGenerales.charger(), intermittence.charger(),
    taches.charge ? null : chargerTaches(),
  ]),
)

const auj = isoLocal()
const tachesBureau = computed(() => toutes.value.filter((x) => x.s.cle === 'general'))
const gTaches = computed(() => grouper(tachesBureau.value))
const aTraiter = computed(() => [...gTaches.value.retard, ...gTaches.value.aujourdhui, ...gTaches.value.semaine])
const nbTachesOuvertes = computed(() => tachesBureau.value.filter((x) => x.t.statut !== 'fait').length)
const relances = computed(() => relancesAFaire(7))
const prochesEcheances = computed(() => echeancesProches(30))
const pipeline = computed(() =>
  ETAPES.filter((e) => e.v !== 'perdu').map((e) => {
    const l = opportunites.etat.doc.items.filter((o) => o.etape === e.v)
    return { ...e, n: l.length, total: l.reduce((t, o) => t + (Number(o.montant) || 0), 0) }
  }),
)
const nbPistes = computed(() => opportunites.etat.doc.items.filter(estOuverte).length)
const fraisARembourser = computed(() => frais.etat.doc.items.filter((f) => f.statut !== 'rembourse'))
const totalARembourser = computed(() => fraisARembourser.value.reduce((t, f) => t + montantFrais(f), 0))
const fraisDuMois = computed(() => frais.etat.doc.items.filter((f) => f.date?.startsWith(auj.slice(0, 7))).reduce((t, f) => t + montantFrais(f), 0))
const compteur = (id) =>
  ({ prospection: nbPistes.value, taches: nbTachesOuvertes.value, frais: fraisARembourser.value.length, admin: prochesEcheances.value.filter((e) => e.date <= auj).length, intermittence: aemManquantes.value.length })[id] || 0

const fmt = (d) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })

// --- Reprendre un projet qui servait de « bureau » : ses tâches et notes viennent ici ---
const projetATransferer = ref('')
const transfert = ref(false)
async function transferer() {
  const p = state.projets.find((x) => x.id === projetATransferer.value)
  if (!p) return
  if (!confirm(`Déplacer les tâches et les notes de « ${p.nom} » dans le Bureau ?`)) return
  transfert.value = true
  try {
    if (!taches.sources[p.id]) await chargerTaches()
    const nT = await deplacerToutesTaches(p.id, 'general')
    const src = notesDe(p.id)
    await src.charger()
    const notes = JSON.parse(JSON.stringify(src.etat.doc.items))
    if (notes.length) {
      notesGenerales.etat.doc.items.push(...notes.map((n) => ({ ...n, evenementId: '' })))
      await notesGenerales.sauver()
      src.etat.doc.items.splice(0)
      await src.sauver()
    }
    toast(`${nT} tâche(s) et ${notes.length} note(s) déplacées dans le Bureau`)
    if (p.statut !== 'Archivé' && confirm(`Archiver le projet « ${p.nom} » ? (Rien n'est effacé ; le planning et les documents y restent.)`)) {
      const doc = await api.projet(p.id)
      await api.saveProjet({ ...doc, statut: 'Archivé' })
      marquerEcriture()
      await chargerProjets()
    }
    projetATransferer.value = ''
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    transfert.value = false
  }
}
</script>

<template>
  <div class="entete">
    <h1>Bureau</h1>
    <p class="muted small">Votre gestion hors projets : prospection et booking, to-do, notes, prestations, frais, administratif, heures d'intermittent, revenus.</p>
  </div>

  <nav class="onglets">
    <router-link v-for="o in ONGLETS" :key="o.id" :to="o.id === 'synthese' ? '/bureau' : `/bureau/${o.id}`" :class="{ actif: actif.id === o.id }">
      {{ o.label }}<span v-if="compteur(o.id)" class="compte">{{ compteur(o.id) }}</span>
    </router-link>
  </nav>

  <template v-if="actif.id === 'synthese'">
    <div class="cartes">
      <router-link to="/bureau/prospection" class="panneau chiffre"><b>{{ nbPistes }}</b><span class="small muted">piste(s) en cours</span></router-link>
      <router-link to="/bureau/taches" class="panneau chiffre"><b>{{ nbTachesOuvertes }}</b><span class="small muted">tâche(s) ouverte(s)</span></router-link>
      <router-link to="/bureau/frais" class="panneau chiffre"><b>{{ euros(totalARembourser) }}</b><span class="small muted">frais à rembourser · {{ euros(fraisDuMois) }} ce mois</span></router-link>
      <router-link to="/bureau/admin" class="panneau chiffre"><b>{{ prochesEcheances.length }}</b><span class="small muted">échéance(s) dans les 30 jours</span></router-link>
    </div>

    <div class="deux">
      <section>
        <h2>Relances</h2>
        <div class="panneau liste-courte">
          <p v-if="!relances.length" class="small muted">Aucune relance dans les 7 prochains jours.</p>
          <router-link v-for="o in relances" :key="o.id" :to="{ path: '/bureau/prospection', query: { piste: o.id } }" class="ligne">
            <span class="date" :class="{ retard: o.relance < auj }">{{ o.relance === auj ? "Aujourd'hui" : fmt(o.relance) }}</span>
            <span><b>{{ o.titre }}</b><span class="small muted"> · {{ o.type }}</span><div v-if="o.prochaineAction" class="small">→ {{ o.prochaineAction }}</div></span>
          </router-link>
        </div>

        <h2>Échéances administratives</h2>
        <div class="panneau liste-courte">
          <p v-if="!prochesEcheances.length" class="small muted">Rien dans les 30 prochains jours.</p>
          <router-link v-for="e in prochesEcheances" :key="e.id" to="/bureau/admin" class="ligne">
            <span class="date" :class="{ retard: e.date < auj }">{{ fmt(e.date) }}</span>
            <span><b>{{ e.titre }}</b> <span class="small muted">{{ e.categorie }}</span></span>
          </router-link>
        </div>

        <h2>Pistes</h2>
        <div class="panneau pipeline">
          <router-link v-for="e in pipeline" :key="e.v" to="/bureau/prospection" class="etape" :style="{ '--c': e.couleur }">
            <b>{{ e.n }}</b><span class="small">{{ e.label }}</span><span v-if="e.total" class="small muted">{{ euros(e.total) }}</span>
          </router-link>
        </div>
      </section>

      <section>
        <h2>To-do du bureau</h2>
        <div class="panneau liste-courte">
          <p v-if="!aTraiter.length" class="small muted">Rien d'urgent cette semaine.</p>
          <TacheLigne v-for="x in aTraiter.slice(0, 8)" :key="x.t.id" :x="x" />
          <router-link to="/bureau/taches" class="small muted">Toute la to-do du bureau →</router-link>
        </div>

        <h2>Vous utilisiez un projet comme bureau ?</h2>
        <div class="panneau transfert">
          <p class="small muted">Déplacez ses tâches et ses notes ici, puis archivez-le si vous le souhaitez (planning et documents restent dans le projet).</p>
          <div class="ligne-transfert">
            <select v-model="projetATransferer" aria-label="Projet">
              <option value="">Choisir le projet…</option>
              <option v-for="p in state.projets" :key="p.id" :value="p.id">{{ p.nom }}{{ p.statut === 'Archivé' ? ' (archivé)' : '' }}</option>
            </select>
            <button class="btn" :disabled="!projetATransferer || transfert" @click="transferer">Déplacer dans le Bureau</button>
          </div>
        </div>
      </section>
    </div>
  </template>

  <OpportunitesBureau v-else-if="actif.id === 'prospection'" :ouvrir="route.query.piste" />

  <template v-else-if="actif.id === 'taches'">
    <ListeTaches v-if="taches.sources.general" :liste="tachesBureau" cle-saisie="general" />
  </template>

  <NotesListe v-else-if="actif.id === 'notes'" :sources="[{ cle: 'general', nom: 'Bureau', couleur: '#7a8793' }]" cle-par-defaut="general" :ouvrir="route.query.note" />

  <PrestationsBureau v-else-if="actif.id === 'prestations'" />

  <FraisBureau v-else-if="actif.id === 'frais'" />

  <AdminBureau v-else-if="actif.id === 'admin'" />

  <IntermittenceBureau v-else-if="actif.id === 'intermittence'" />

  <RevenusBureau v-else-if="actif.id === 'revenus'" />
</template>

<style scoped>
.entete { margin-bottom: 10px; }
.entete h1 { margin-bottom: 2px; }
.onglets { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin-bottom: 16px; flex-wrap: wrap; }
.onglets a { padding: 8px 12px; text-decoration: none; color: var(--muted); border-bottom: 2px solid transparent; margin-bottom: -1px; display: inline-flex; gap: 6px; align-items: center; }
.onglets a.actif { color: var(--ink); border-bottom-color: var(--accent); font-weight: 600; }
.compte { font-size: 11px; background: var(--soft); color: var(--muted); border-radius: 99px; padding: 0 7px; }
.cartes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
.chiffre { padding: 14px 16px; display: flex; flex-direction: column; gap: 2px; text-decoration: none; color: inherit; }
.chiffre:hover { border-color: var(--accent); }
.chiffre b { font-size: 24px; }
.deux { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; align-items: start; }
h2 { margin: 6px 0 8px; font-size: 15px; }
.liste-courte { padding: 8px 14px; margin-bottom: 14px; }
.ligne { display: flex; gap: 12px; padding: 6px 0; border-top: 1px solid var(--line); text-decoration: none; color: inherit; align-items: baseline; }
.ligne:first-of-type { border-top: 0; }
.ligne:hover b { color: var(--accent); }
.date { min-width: 100px; font-size: 13px; font-variant-numeric: tabular-nums; }
.date.retard { color: var(--err); font-weight: 700; }
.pipeline { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; padding: 10px; margin-bottom: 14px; }
.etape { border-top: 3px solid var(--c); padding: 6px 4px; display: flex; flex-direction: column; text-decoration: none; color: inherit; }
.etape b { font-size: 18px; }
.transfert { padding: 10px 14px; }
.transfert p { margin: 0 0 8px; }
.ligne-transfert { display: flex; gap: 8px; }
.ligne-transfert select { flex: 1; }
@media (max-width: 1000px) { .cartes { grid-template-columns: 1fr 1fr; } .deux { grid-template-columns: 1fr; } }
</style>
