<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { state, isoLocal } from '../state.js'
import { personnes, equipeDe, nomComplet, alerteAdmin, totalCachets, euros, ETATS_CONTRAT } from '../annuaire.js'

// RH → Contrats & DPAE : le personnel embauché de tous les projets non archivés,
// modifiable sur place (mêmes données que l'onglet Équipe de chaque projet).
const charge = ref(false)
const projets = computed(() => state.projets.filter((p) => p.statut !== 'Archivé'))
async function charger() {
  await Promise.all([personnes.etat.charge ? null : personnes.charger(), ...projets.value.map((p) => equipeDe(p.id).charger())])
  charge.value = true
}
onMounted(charger)
watch(() => projets.value.map((p) => p.id).join(), charger)

let filtreInitial = 'atraiter'
try {
  filtreInitial = localStorage.getItem('rg-contrats-filtre') || 'atraiter'
} catch {
  // localStorage indisponible : filtre par défaut
}
const filtre = ref(filtreInitial) // atraiter | avenir | tous
watch(filtre, (v) => {
  try {
    localStorage.setItem('rg-contrats-filtre', v)
  } catch {
    // localStorage indisponible : filtre non mémorisé
  }
})
const recherche = ref('')

const auj = isoLocal()
const lignes = computed(() => {
  const out = []
  for (const projet of projets.value) {
    for (const a of equipeDe(projet.id).etat.doc.items || []) {
      const p = personnes.trouver(a.personneId)
      const debut = a.debut || projet.debut || ''
      const fin = a.fin || projet.fin || debut
      out.push({ a, p, projet, debut, fin, passe: !!fin && fin < auj, alerte: alerteAdmin(a, projet), complet: a.contrat === 'signe' && a.dpae })
    }
  }
  const q = recherche.value.trim().toLowerCase()
  return out
    .filter((l) => {
      if (filtre.value === 'atraiter' && (l.complet || l.passe)) return false
      if (filtre.value === 'avenir' && l.passe) return false
      if (q && ![nomComplet(l.p), l.a.fonction, l.projet.nom].join(' ').toLowerCase().includes(q)) return false
      return true
    })
    .sort((x, y) => (x.debut || '9').localeCompare(y.debut || '9') || nomComplet(x.p).localeCompare(nomComplet(y.p), 'fr'))
})
const nbATraiter = computed(() => {
  let n = 0
  for (const projet of projets.value) for (const a of equipeDe(projet.id).etat.doc.items || []) {
    const fin = a.fin || projet.fin || a.debut || projet.debut
    if (!(a.contrat === 'signe' && a.dpae) && !(fin && fin < auj)) n++
  }
  return n
})

const fmtCourt = (d) => (d ? new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: '2-digit' }) : '—')
function quand(l) {
  if (!l.debut) return ''
  const j = Math.round((new Date(l.debut + 'T12:00') - new Date(auj + 'T12:00')) / 86400000)
  return j > 1 ? `J-${j}` : j === 1 ? 'demain' : j === 0 ? "aujourd'hui" : 'commencé'
}
function maj(l, champ, valeur) {
  const patch = { [champ]: valeur }
  if (champ === 'dpae') patch.dpaeDate = valeur ? isoLocal() : ''
  equipeDe(l.projet.id).modifier(l.a.id, patch)
}
</script>

<template>
  <div class="contrats">
    <div class="entete">
      <h1>Contrats & DPAE</h1>
      <p class="muted small">Personnel que vous embauchez, tous projets non archivés. Les modifications s'enregistrent dans l'onglet Équipe du projet.</p>
    </div>

    <div class="barre-outils">
      <div class="bascule">
        <button :class="{ actif: filtre === 'atraiter' }" @click="filtre = 'atraiter'">À traiter <span v-if="nbATraiter" class="nb">{{ nbATraiter }}</span></button>
        <button :class="{ actif: filtre === 'avenir' }" @click="filtre = 'avenir'">À venir et en cours</button>
        <button :class="{ actif: filtre === 'tous' }" @click="filtre = 'tous'">Tous</button>
      </div>
      <input v-model="recherche" type="search" placeholder="Rechercher (nom, fonction, projet)" aria-label="Rechercher" class="recherche" />
    </div>

    <div v-if="charge && !lignes.length" class="panneau vide">
      <p v-if="filtre === 'atraiter'">Rien à traiter : contrats signés et DPAE faites pour toutes les périodes à venir.</p>
      <p v-else>Aucune personne embauchée dans les projets.</p>
      <p class="small">Les personnes s'ajoutent dans l'onglet Équipe de chaque projet.</p>
    </div>

    <div v-else-if="charge" class="panneau tableau">
      <table class="liste">
        <thead>
          <tr>
            <th>Personne</th>
            <th>Projet</th>
            <th>Fonction</th>
            <th>Période</th>
            <th>Contrat</th>
            <th>DPAE</th>
            <th class="droite">Cachets</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="l in lignes" :key="l.projet.id + l.a.id" :class="{ passe: l.passe }">
            <td class="nom">
              <router-link v-if="l.p" :to="`/annuaire/${l.p.id}`"><b>{{ nomComplet(l.p) }}</b></router-link>
              <b v-else class="muted">Personne supprimée</b>
              <div v-if="l.p?.telephone" class="small muted">{{ l.p.telephone }}</div>
            </td>
            <td>
              <router-link :to="`/projets/${l.projet.id}/equipe`" class="projet"><span class="pastille" :style="{ background: l.projet.couleur || '#888' }"></span>{{ l.projet.nom }}</router-link>
            </td>
            <td>{{ l.a.fonction }}</td>
            <td class="nowrap">
              {{ fmtCourt(l.debut) }}<template v-if="l.fin && l.fin !== l.debut"> → {{ fmtCourt(l.fin) }}</template>
              <div v-if="!l.passe && quand(l)" class="small muted">{{ quand(l) }}</div>
            </td>
            <td>
              <select :value="l.a.contrat" aria-label="Contrat" :class="'ct-' + l.a.contrat" @change="maj(l, 'contrat', $event.target.value)">
                <option v-for="e in ETATS_CONTRAT" :key="e.v" :value="e.v">{{ e.label }}</option>
              </select>
            </td>
            <td class="dpae">
              <label :title="l.a.dpaeDate ? 'Faite le ' + new Date(l.a.dpaeDate + 'T12:00').toLocaleDateString('fr-FR') : 'À faire'">
                <input type="checkbox" :checked="l.a.dpae" aria-label="DPAE faite" @change="maj(l, 'dpae', $event.target.checked)" />
                <span class="small muted">{{ l.a.dpae ? (l.a.dpaeDate ? fmtCourt(l.a.dpaeDate) : 'faite') : 'à faire' }}</span>
              </label>
              <div v-if="l.alerte" class="attente" :class="{ retard: l.alerte.retard }" title="Contrat signé et DPAE faite attendus avant la première convocation">⚠ {{ l.alerte.manque.join(' + ') }}</div>
            </td>
            <td class="droite nowrap">{{ totalCachets(l.a).nombre || '' }}<span v-if="totalCachets(l.a).brut" class="small muted"> · {{ euros(totalCachets(l.a).brut) }}</span></td>
          </tr>
        </tbody>
      </table>
      <p class="small muted legende">⚠ en orange : contrat ou DPAE en attente à moins de {{ state.config.regles.alerteAdministratifJours }} jours du début ; en rouge : en retard. Les cachets se saisissent dans l'onglet Équipe du projet.</p>
    </div>
  </div>
</template>

<style scoped>
.entete { margin-bottom: 14px; }
.entete h1 { margin-bottom: 4px; }
.barre-outils { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
.bascule { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.bascule button { border: 0; background: var(--panel); color: var(--ink); padding: 7px 12px; font: inherit; cursor: pointer; }
.bascule button + button { border-left: 1px solid var(--line); }
.bascule button.actif { background: var(--ink); color: var(--bg); }
.nb { display: inline-block; min-width: 18px; padding: 0 5px; border-radius: 9px; background: var(--warn); color: #fff; font-size: 11px; text-align: center; margin-left: 4px; }
.recherche { width: 280px; }
.tableau { padding: 10px 14px; overflow-x: auto; }
.nom a, a.projet { text-decoration: none; color: inherit; }
a.projet { display: inline-flex; align-items: center; gap: 6px; }
a.projet:hover { color: var(--accent); }
.pastille { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.droite { text-align: right; }
.nowrap { white-space: nowrap; }
select { width: auto; }
.ct-a_faire { color: var(--err); }
.ct-envoye { color: var(--warn); }
.ct-signe { color: var(--ok); }
.dpae { white-space: nowrap; }
.dpae label { display: inline-flex; align-items: center; gap: 6px; }
.dpae input { width: auto; }
.attente { font-size: 11.5px; color: var(--warn); margin-top: 2px; }
.attente.retard { color: var(--err); font-weight: 600; }
tr.passe td { opacity: 0.6; }
.legende { margin-top: 10px; }
</style>
