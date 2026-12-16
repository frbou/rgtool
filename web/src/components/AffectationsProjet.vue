<script setup>
import { computed, ref, watch } from 'vue'
import { toast } from '../state.js'
import { personnes, nomComplet, lieux, equipeDe } from '../annuaire.js'
import { planningDe, agregePlanning, chargerPlanningsAgreges, synchroniserAgrege, fmtHeureCourt } from '../planning.js'
import { nouvelId } from '../collection.js'
import { candidats, affecter, joursAlertePostes } from '../postes.js'
import { demandesDispo, etatDispo } from '../disponibilites.js'

// Affectation des postes non nominatifs du planning : pour chaque poste,
// les techniciens proposés selon leurs compétences et leur disponibilité.
const props = defineProps({ projet: Object })
const planning = computed(() => planningDe(props.projet.id))
const equipe = computed(() => equipeDe(props.projet.id))
watch(
  () => props.projet.id,
  () =>
    Promise.all([
      planning.value.charger(), equipe.value.charger(), chargerPlanningsAgreges(),
      personnes.etat.charge ? null : personnes.charger(), lieux.etat.charge ? null : lieux.charger(),
      demandesDispo.etat.charge ? null : demandesDispo.charger(),
    ]),
  { immediate: true },
)

// Plannings de tous les projets, avec la version locale de celui-ci (disponibilités)
const sources = computed(() => {
  const l = agregePlanning.sources.map((s) => (s.cle === props.projet.id ? { ...s, doc: planning.value.etat.doc } : s))
  if (!l.some((s) => s.cle === props.projet.id)) l.push({ cle: props.projet.id, nom: props.projet.nom, statut: props.projet.statut, doc: planning.value.etat.doc })
  return l
})

// Réponses aux demandes de disponibilité (RH → Disponibilités)
const dispo = (pid, jour) => etatDispo(demandesDispo.etat.doc.items, pid, jour)

const seulementLibres = ref(true)
const evenements = computed(() =>
  planning.value.etat.doc.items
    .filter((e) => (e.postes || []).length && (!seulementLibres.value || e.postes.some((p) => !p.personneId)))
    .sort((a, b) => a.debut.localeCompare(b.debut)),
)
const parJour = computed(() => {
  const g = []
  for (const e of evenements.value) {
    const j = e.debut.slice(0, 10)
    if (!g.length || g.at(-1).jour !== j) g.push({ jour: j, evts: [] })
    g.at(-1).evts.push(e)
  }
  return g
})
const stats = computed(() => {
  let total = 0
  let libres = 0
  for (const e of planning.value.etat.doc.items) for (const p of e.postes || []) {
    total++
    if (!p.personneId) libres++
  }
  return { total, libres }
})
// Lien vers les demandes de disponibilité, sur les jours qui ont encore des postes libres
const lienDispos = computed(() => {
  const jours = planning.value.etat.doc.items.filter((e) => (e.postes || []).some((p) => !p.personneId) && e.debut).map((e) => e.debut.slice(0, 10)).sort()
  return jours.length ? { path: '/disponibilites', query: { du: jours[0], au: jours[jours.length - 1] } } : { path: '/disponibilites' }
})
const fmtJour = (iso) => {
  const s = new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  return s[0].toUpperCase() + s.slice(1)
}
const nomLieu = (id) => (id ? lieux.trouver(id)?.nom || '' : '')

// --- Choix d'une personne ---
const ouvert = ref(null) // { evtId, posteId }
const toutLeMonde = ref(false)
const partout = ref(true)
function ouvrir(e, p) {
  ouvert.value = ouvert.value?.posteId === p.id ? null : { evtId: e.id, posteId: p.id }
  toutLeMonde.value = false
}
const listeCandidats = (e, p) => {
  const l = candidats(p, e, { projetId: props.projet.id, sources: sources.value, equipeItems: equipe.value.etat.doc.items, dispo })
  return toutLeMonde.value ? l : l.filter((c) => c.competent)
}
// Autres postes libres de même fonction où la personne est disponible
function autresPostes(pid, fonction, saufPoste) {
  const out = []
  for (const e of planning.value.etat.doc.items) {
    for (const p of e.postes || []) {
      if (p.id === saufPoste || p.personneId || p.fonction !== fonction) continue
      if ((e.postes || []).some((x) => x.personneId === pid)) continue
      const c = candidats(p, e, { projetId: props.projet.id, sources: sources.value, equipeItems: equipe.value.etat.doc.items, dispo }).find((x) => x.p.id === pid)
      if (c && !c.conflit) out.push({ e, p })
    }
  }
  return out
}
async function choisir(e, poste, pid) {
  affecter(e, poste, pid)
  let n = 1
  if (partout.value) {
    for (const x of autresPostes(pid, poste.fonction, poste.id)) {
      if ((x.e.postes || []).some((y) => y.personneId === pid)) continue // un seul poste par événement
      affecter(x.e, x.p, pid)
      n++
    }
  }
  await planning.value.sauver()
  synchroniserAgrege(props.projet.id, planning.value.etat.doc.items)
  // Personnel embauché : ajouté à l'équipe du projet s'il n'y est pas
  let ajoute = false
  if (!equipe.value.etat.doc.items.some((a) => a.personneId === pid)) {
    await equipe.value.ajouter({ id: nouvelId('aff'), personneId: pid, fonction: poste.fonction, debut: '', fin: '', contrat: 'a_faire', dpae: false, dpaeDate: '', cachets: [], notes: '' })
    ajoute = true
  }
  ouvert.value = null
  toast(`${nomComplet(personnes.trouver(pid))} affecté(e) à ${n} poste(s)${ajoute ? " ; ajouté(e) à l'équipe (contrat et DPAE à faire)" : ''}`)
}
async function retirer(e, poste) {
  affecter(e, poste, '')
  await planning.value.sauver()
  synchroniserAgrege(props.projet.id, planning.value.etat.doc.items)
}
</script>

<template>
  <div class="affectations">
    <div class="barre-outils">
      <div class="resume">
        <b>{{ stats.total }}</b> poste(s) · <b class="ok">{{ stats.total - stats.libres }}</b> pourvu(s) · <b :class="{ ko: stats.libres }">{{ stats.libres }}</b> à pourvoir
      </div>
      <router-link v-if="stats.libres" :to="lienDispos" class="btn mini" title="Demander leurs disponibilités aux intermittent·es pour les jours qui ont encore des postes libres">✉︎ Demander les disponibilités</router-link>
      <span class="espace"></span>
      <label class="small case"><input v-model="seulementLibres" type="checkbox" /> Seulement les événements avec des postes à pourvoir</label>
    </div>
    <p class="small muted rappel">
      Les postes se créent dans le planning (fenêtre d'un événement → « Postes à pourvoir »). Rappel : les postes encore libres {{ joursAlertePostes() }} jours avant l'événement apparaissent dans les alertes du tableau de bord (délai réglable dans Paramètres).
    </p>

    <div v-if="planning.etat.charge && !evenements.length" class="panneau vide">
      <p>{{ stats.total ? 'Tous les postes sont pourvus. 👍' : "Aucun poste non nominatif dans ce projet." }}</p>
      <p v-if="!stats.total" class="small">Dans le planning, ouvrez un événement et ajoutez par exemple « 2 × Régie lumière ».</p>
    </div>

    <section v-for="g in parJour" :key="g.jour" class="jour">
      <h3>{{ fmtJour(g.jour) }}</h3>
      <div v-for="e in g.evts" :key="e.id" class="panneau evt">
        <div class="entete-evt">
          <span class="h">{{ fmtHeureCourt(e.debut) }} – {{ fmtHeureCourt(e.fin) }}</span>
          <b>{{ e.titre || e.type }}</b>
          <span class="small muted">{{ nomLieu(e.lieuId) }}</span>
          <router-link :to="{ path: `/projets/${projet.id}/planning`, query: { evt: e.id } }" class="small ouvrir">Ouvrir l'événement</router-link>
        </div>
        <div v-for="p in e.postes" :key="p.id" class="poste-bloc">
          <div class="poste" :class="{ libre: !p.personneId }">
            <span class="fonction">{{ p.fonction }}</span>
            <span v-if="p.personneId" class="qui">
              <b>{{ nomComplet(personnes.trouver(p.personneId)) }}</b>
              <span class="small muted">{{ personnes.trouver(p.personneId)?.telephone }}</span>
            </span>
            <span v-else class="qui a-pourvoir">À pourvoir</span>
            <button class="btn mini" :class="{ primaire: !p.personneId }" @click="ouvrir(e, p)">{{ p.personneId ? 'Changer' : 'Choisir…' }}</button>
            <button v-if="p.personneId" class="btn discret mini" @click="retirer(e, p)">Retirer</button>
          </div>
          <div v-if="ouvert?.posteId === p.id" class="candidats">
            <div class="options small">
              <label class="case"><input v-model="partout" type="checkbox" /> Affecter aussi aux autres postes « {{ p.fonction }} » libres du projet (si disponible)</label>
              <label class="case"><input v-model="toutLeMonde" type="checkbox" /> Afficher tout le monde</label>
            </div>
            <div v-for="c in listeCandidats(e, p)" :key="c.p.id" class="candidat" :class="{ indispo: c.conflit }">
              <div class="nom">
                <b>{{ nomComplet(c.p) }}</b>
                <span class="small muted">{{ (c.p.metiers || []).join(', ') }}</span>
              </div>
              <div class="badges">
                <span v-for="b in c.badges" :key="b.t" class="badge" :class="b.genre">{{ b.t }}</span>
              </div>
              <button class="btn mini" :class="{ primaire: !c.conflit }" @click="choisir(e, p, c.p.id)">Affecter</button>
            </div>
            <p v-if="!listeCandidats(e, p).length" class="small muted">Personne dans le répertoire avec ce métier ou un métier du même corps de métier : cochez « Afficher tout le monde », ou complétez les métiers dans l'Annuaire.</p>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.barre-outils { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 6px; }
.resume { font-size: 15px; }
.barre-outils .espace { flex: 1; }
.resume .ok { color: var(--ok); }
.resume .ko { color: var(--warn); }
.case { display: inline-flex; gap: 6px; align-items: center; }
.case input { width: auto; }
.rappel { margin: 0 2px 14px; }
.jour h3 { font-size: 14px; margin: 16px 0 8px; }
.evt { padding: 10px 14px; margin-bottom: 10px; }
.entete-evt { display: flex; gap: 10px; align-items: baseline; margin-bottom: 6px; flex-wrap: wrap; }
.entete-evt .h { font-weight: 700; font-variant-numeric: tabular-nums; }
.ouvrir { margin-left: auto; }
.poste { display: grid; grid-template-columns: 220px 1fr auto auto; gap: 10px; align-items: center; padding: 6px 0; border-top: 1px solid var(--line); }
.fonction { font-weight: 600; }
.qui { display: flex; gap: 8px; align-items: baseline; }
.a-pourvoir { color: var(--warn); font-weight: 600; }
.poste.libre .fonction::before { content: '▢ '; color: var(--warn); }
.mini { font-size: 12.5px; padding: 4px 10px; }
.candidats { background: var(--soft); border-radius: 8px; padding: 8px 12px; margin: 4px 0 8px; }
.options { display: flex; gap: 18px; flex-wrap: wrap; margin-bottom: 6px; }
.candidat { display: grid; grid-template-columns: 240px 1fr auto; gap: 10px; align-items: center; padding: 6px 0; border-top: 1px solid var(--line); }
.candidat.indispo { opacity: 0.6; }
.nom { display: flex; flex-direction: column; }
.badges { display: flex; gap: 5px; flex-wrap: wrap; }
.badge { font-size: 11.5px; border-radius: 99px; padding: 1px 8px; background: var(--panel); border: 1px solid var(--line); }
.badge.ok { background: #e2f4e8; color: #2e7d4f; border-color: transparent; font-weight: 600; }
.badge.moyen { background: #e3f0ff; color: #1f5fa8; border-color: transparent; }
.badge.alerte { background: #fbf0dc; color: #7a5413; border-color: transparent; }
@media (prefers-color-scheme: dark) {
  .badge.ok { background: #1d3326; color: #6fcf97; }
  .badge.moyen { background: #1c2c40; color: #8ab8ee; }
  .badge.alerte { background: #3a2f1a; color: #e6c27a; }
}
</style>
