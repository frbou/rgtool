<script setup>
import { computed, ref } from 'vue'
import { state, toast, isoLocal } from '../state.js'
import { api } from '../api.js'
import { csv, telecharger } from '../exports.js'
import { frais, fraisVide, categoriesFrais, CATEGORIE_KM, tauxKm, PAIEMENTS, STATUTS_FRAIS, montantFrais, euros } from '../bureau.js'

// Notes de frais : saisie rapide, justificatifs, statut de remboursement, totaux et export.
const periode = ref(isoLocal().slice(0, 7)) // 'AAAA-MM', 'AAAA' ou '' (tout)
const statut = ref('')
const projetsActifs = computed(() => state.projets.filter((p) => p.statut !== 'Archivé'))
const nomProjet = (id) => state.projets.find((p) => p.id === id)?.nom || ''

// Périodes proposées : mois et années présents dans les frais, plus le mois en cours
const periodes = computed(() => {
  const mois = new Set([isoLocal().slice(0, 7), ...frais.etat.doc.items.map((f) => f.date?.slice(0, 7)).filter(Boolean)])
  const annees = new Set([...mois].map((m) => m.slice(0, 4)))
  return { mois: [...mois].sort().reverse(), annees: [...annees].sort().reverse() }
})
const libMois = (m) => {
  const s = new Date(m + '-15T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
  return s[0].toUpperCase() + s.slice(1)
}
const liste = computed(() =>
  frais.etat.doc.items
    .filter((f) => (!periode.value || f.date?.startsWith(periode.value)) && (!statut.value || f.statut === statut.value))
    .sort((a, b) => b.date.localeCompare(a.date)),
)
const total = computed(() => liste.value.reduce((t, f) => t + montantFrais(f), 0))
const aRembourser = computed(() => frais.etat.doc.items.filter((f) => f.statut !== 'rembourse').reduce((t, f) => t + montantFrais(f), 0))
const parCategorie = computed(() => {
  const m = new Map()
  for (const f of liste.value) m.set(f.categorie, (m.get(f.categorie) || 0) + montantFrais(f))
  return [...m].sort((a, b) => b[1] - a[1])
})

// --- Saisie ---
const n = ref(fraisVide())
const estKm = (f) => f.categorie === CATEGORIE_KM
function ajouter() {
  const f = n.value
  if (!f.date || (estKm(f) ? !(Number(f.km) > 0) : !(Number(f.montant) > 0))) return toast(estKm(f) ? 'Indiquez les kilomètres.' : 'Indiquez le montant.', 'erreur')
  if (estKm(f)) f.montant = montantFrais(f)
  frais.ajouter({ ...f, libelle: f.libelle.trim() })
  n.value = fraisVide({ date: f.date, categorie: f.categorie, paiement: f.paiement, projetId: f.projetId })
  toast('Frais ajouté')
}
function modifier(f, champ, v) {
  const patch = { [champ]: champ === 'montant' || champ === 'km' || champ === 'tva' ? v : v }
  const apres = { ...f, ...patch }
  if (estKm(apres)) patch.montant = montantFrais(apres)
  frais.modifier(f.id, patch)
}
function supprimer(f) {
  frais.supprimer(f.id, `Frais supprimé (${f.libelle || f.categorie}, ${euros(montantFrais(f))})`)
}

// --- Justificatifs (dossier bureau/frais) ---
async function joindre(f, ev) {
  const fichier = ev.target.files?.[0]
  ev.target.value = ''
  if (!fichier) return
  try {
    const info = await api.envoyerDocument('bureau', 'frais', fichier)
    frais.modifier(f.id, { justificatif: info.nom })
    toast('Justificatif joint')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function retirerJustificatif(f) {
  if (!confirm(`Retirer le justificatif « ${f.justificatif} » ?`)) return
  try {
    await api.supprimerDocument('bureau', 'frais', f.justificatif)
  } catch {}
  frais.modifier(f.id, { justificatif: '' })
}
const urlJustif = (f) => api.urlDocument('bureau', 'frais', f.justificatif)

// Tout marquer remboursé (période affichée)
function toutRembourse() {
  const l = liste.value.filter((f) => f.statut !== 'rembourse')
  if (!l.length) return
  frais.annulable(`${l.length} frais marqué(s) remboursé(s)`, () => {
    for (const f of l) f.statut = 'rembourse'
  })
}

function exporter() {
  if (!liste.value.length) return toast('Aucun frais à exporter.', 'erreur')
  const l = [['Date', 'Catégorie', 'Libellé', 'Km', 'Montant TTC', 'dont TVA', 'Paiement', 'Projet', 'Statut', 'Justificatif']]
  for (const f of [...liste.value].reverse()) {
    l.push([f.date, f.categorie, f.libelle, estKm(f) ? Number(f.km) || 0 : '', montantFrais(f), Number(f.tva) || '', f.paiement, nomProjet(f.projetId), STATUTS_FRAIS.find((s) => s.v === f.statut)?.label || '', f.justificatif ? 'oui' : 'non'])
  }
  l.push(['Total', '', '', '', total.value, '', '', '', '', ''])
  telecharger(`notes-de-frais-${periode.value || 'tout'}.csv`, csv(l), 'text/csv')
}
const imprimer = () => window.print()
</script>

<template>
  <div class="frais">
    <div class="barre no-print">
      <select v-model="periode" aria-label="Période" class="periode">
        <option value="">Toutes les dates</option>
        <optgroup label="Années"><option v-for="a in periodes.annees" :key="a" :value="a">Année {{ a }}</option></optgroup>
        <optgroup label="Mois"><option v-for="m in periodes.mois" :key="m" :value="m">{{ libMois(m) }}</option></optgroup>
      </select>
      <select v-model="statut" aria-label="Statut">
        <option value="">Tous les statuts</option>
        <option v-for="s in STATUTS_FRAIS" :key="s.v" :value="s.v">{{ s.label }}</option>
      </select>
      <span class="espace"></span>
      <button class="btn" :disabled="!liste.some((f) => f.statut !== 'rembourse')" @click="toutRembourse">Tout marquer remboursé</button>
      <button class="btn" @click="exporter">CSV</button>
      <button class="btn" @click="imprimer">Imprimer</button>
    </div>

    <div class="resume">
      <div class="panneau chiffre"><b>{{ euros(total) }}</b><span class="small muted">{{ periode ? (periode.length === 4 ? 'Année ' + periode : libMois(periode)) : 'Total' }} · {{ liste.length }} frais</span></div>
      <div class="panneau chiffre"><b>{{ euros(aRembourser) }}</b><span class="small muted">à rembourser ou demandé (toutes dates)</span></div>
      <div v-if="parCategorie.length" class="panneau categories small">
        <div v-for="[c, m] in parCategorie" :key="c"><span>{{ c }}</span><b>{{ euros(m) }}</b></div>
      </div>
    </div>

    <form class="panneau saisie no-print" @submit.prevent="ajouter">
      <input v-model="n.date" type="date" aria-label="Date" required />
      <select v-model="n.categorie" aria-label="Catégorie"><option v-for="c in categoriesFrais()" :key="c">{{ c }}</option></select>
      <input v-model="n.libelle" class="libelle" :placeholder="estKm(n) ? 'Trajet (ex. Lyon → Villefranche A/R)' : 'Libellé (ex. Déjeuner repérage théâtre)'" aria-label="Libellé" />
      <label v-if="estKm(n)" class="unite"><input v-model="n.km" type="number" min="0" step="1" aria-label="Kilomètres" /> km <span class="small muted">= {{ euros(montantFrais(n)) }}</span></label>
      <label v-else class="unite"><input v-model="n.montant" type="number" min="0" step="0.01" aria-label="Montant TTC" /> € TTC</label>
      <select v-model="n.paiement" aria-label="Paiement"><option v-for="p in PAIEMENTS" :key="p">{{ p }}</option></select>
      <select v-model="n.projetId" aria-label="Projet"><option value="">Sans projet</option><option v-for="p in projetsActifs" :key="p.id" :value="p.id">{{ p.nom }}</option></select>
      <button class="btn primaire">Ajouter</button>
    </form>

    <div v-if="frais.etat.charge && !liste.length" class="panneau vide"><p>Aucun frais {{ periode ? 'sur cette période' : '' }}.</p></div>
    <div v-else class="panneau tableau">
      <table class="liste">
        <thead><tr><th>Date</th><th>Catégorie</th><th>Libellé</th><th class="droite">Montant</th><th>Paiement</th><th>Projet</th><th>Justificatif</th><th>Statut</th><th class="no-print"></th></tr></thead>
        <tbody>
          <tr v-for="f in liste" :key="f.id">
            <td><input type="date" :value="f.date" aria-label="Date" @change="$event.target.value && modifier(f, 'date', $event.target.value)" /></td>
            <td><select :value="f.categorie" aria-label="Catégorie" @change="modifier(f, 'categorie', $event.target.value)"><option v-for="c in [...new Set([...categoriesFrais(), f.categorie])]" :key="c">{{ c }}</option></select></td>
            <td><input :value="f.libelle" aria-label="Libellé" @change="modifier(f, 'libelle', $event.target.value)" /></td>
            <td class="droite nowrap">
              <template v-if="estKm(f)"><input class="nombre" type="number" min="0" :value="f.km" aria-label="Kilomètres" @change="modifier(f, 'km', $event.target.value)" /> km<div class="small muted">{{ euros(montantFrais(f)) }}</div></template>
              <template v-else><input class="nombre" type="number" min="0" step="0.01" :value="f.montant" aria-label="Montant" @change="modifier(f, 'montant', $event.target.value)" /> €</template>
            </td>
            <td><select :value="f.paiement" aria-label="Paiement" @change="modifier(f, 'paiement', $event.target.value)"><option v-for="p in PAIEMENTS" :key="p">{{ p }}</option></select></td>
            <td><select :value="f.projetId" aria-label="Projet" @change="modifier(f, 'projetId', $event.target.value)"><option value="">—</option><option v-for="p in state.projets" :key="p.id" :value="p.id">{{ p.nom }}</option></select></td>
            <td class="justif">
              <template v-if="f.justificatif"><a :href="urlJustif(f)" target="_blank" :title="f.justificatif">📎 voir</a> <button class="btn discret mini no-print" aria-label="Retirer le justificatif" @click="retirerJustificatif(f)">✕</button></template>
              <label v-else class="btn discret mini joindre no-print">+ joindre<input type="file" accept="image/*,application/pdf" @change="joindre(f, $event)" /></label>
            </td>
            <td><select :value="f.statut" aria-label="Statut" :class="'st-' + f.statut" @change="modifier(f, 'statut', $event.target.value)"><option v-for="s in STATUTS_FRAIS" :key="s.v" :value="s.v">{{ s.label }}</option></select></td>
            <td class="no-print actions"><button class="btn discret danger mini" aria-label="Supprimer" @click="supprimer(f)">✕</button></td>
          </tr>
        </tbody>
        <tfoot><tr><td colspan="3" class="muted small">{{ liste.length }} frais</td><td class="droite"><b>{{ euros(total) }}</b></td><td colspan="5"></td></tr></tfoot>
      </table>
    </div>
    <p class="small muted no-print">Indemnités kilométriques : {{ tauxKm().toLocaleString('fr-FR') }} €/km (Paramètres → Bureau). Les justificatifs (photo, PDF) sont rangés dans le dossier bureau/frais des données.</p>
  </div>
</template>

<style scoped>
.barre { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.barre select { width: auto; }
.espace { flex: 1; }
.resume { display: grid; grid-template-columns: 200px 240px 1fr; gap: 10px; margin-bottom: 12px; }
.chiffre { padding: 12px 14px; display: flex; flex-direction: column; gap: 2px; }
.chiffre b { font-size: 22px; }
.categories { padding: 8px 14px; columns: 2; column-gap: 20px; }
.categories div { display: flex; justify-content: space-between; gap: 10px; padding: 2px 0; break-inside: avoid; }
.saisie { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 10px 12px; margin-bottom: 12px; }
.saisie > * { width: auto; }
.saisie .libelle { flex: 1; min-width: 220px; }
.unite { display: inline-flex; gap: 4px; align-items: center; white-space: nowrap; }
.unite input { width: 90px; }
.tableau { padding: 6px 10px; overflow-x: auto; }
table.liste td { padding: 5px 6px 5px 0; vertical-align: middle; }
table.liste td input, table.liste td select { padding: 4px 6px; font-size: 13px; }
.nombre { width: 80px; text-align: right; }
table.liste td:nth-child(1) input { width: 135px; }
table.liste td:nth-child(2) select { max-width: 150px; }
table.liste td:nth-child(3) input { min-width: 170px; }
table.liste td:nth-child(5) select { max-width: 130px; }
table.liste td:nth-child(6) select { max-width: 150px; }
table.liste td:nth-child(8) select { min-width: 125px; }
.droite { text-align: right; }
.nowrap { white-space: nowrap; }
.mini { padding: 2px 6px; font-size: 12px; }
.joindre { position: relative; overflow: hidden; cursor: pointer; }
.joindre input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.justif a { text-decoration: none; white-space: nowrap; }
.st-rembourse { color: var(--ok); }
.st-a_rembourser { color: var(--err); }
@media (max-width: 1000px) { .resume { grid-template-columns: 1fr 1fr; } .categories { grid-column: 1 / -1; } }
@media print { table.liste td input, table.liste td select { border: 0; background: none; appearance: none; } }
</style>
