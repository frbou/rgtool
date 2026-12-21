<script setup>
import { computed, ref, onMounted } from 'vue'
import { api } from '../api.js'
import { state, toast, isoLocal } from '../state.js'
import { lieux, structures, personnes } from '../annuaire.js'
import { chargerSmtp } from '../emails.js'
import { nomRef, listesLocation, reference } from '../materiel.js'
import { chargerMaterielProjet } from '../materielProjet.js'
import { telecharger, nomFichier } from '../exports.js'
import { classeur, TYPE_XLSX } from '../xlsx.js'
import { nouvelId } from '../collection.js'
import {
  prestationsDe, nouvellePrestation, POSTES_PRESTATION, etapePrestation, etapeInfo, montants, budgetParPoste,
  aSuivre, propositionsMateriel, euros, feuillesPrestations, ecartFacture,
} from '../prestations.js'
import PrestationFiche from './PrestationFiche.vue'

// Onglet Prestations du projet : budget par poste, prestations (devis → commande → exécution → facture),
// propositions depuis les locations de l'onglet Matériel, export Excel.
const props = defineProps({ projet: Object })
const doc = prestationsDe(props.projet.id)
const d = computed(() => doc.etat.doc)
const sauver = () => doc.sauver()
const auj = isoLocal()

const materiel = ref(null)
onMounted(async () => {
  await Promise.all([
    doc.charger(),
    lieux.etat.charge ? null : lieux.charger(),
    structures.etat.charge ? null : structures.charger(),
    personnes.etat.charge ? null : personnes.charger(),
    chargerSmtp(),
  ])
  try {
    const m = await chargerMaterielProjet(props.projet)
    materiel.value = listesLocation(m.lignes, m.doc.etat.doc.decisions || {})
  } catch {
    materiel.value = [] // matériel illisible : pas de propositions
  }
})
const lieu = computed(() => lieux.trouver((props.projet.lieux || [])[0] || '') || null)
const nomPrestataire = (id) => structures.trouver(id)?.nom || 'Prestataire à choisir'

// Budget
const cle = computed(() => d.value.reglages?.budgetEn === 'ttc' ? 'ttc' : 'ht')
function basculerBudget(v) {
  d.value.reglages = { ...(d.value.reglages || {}), budgetEn: v }
  sauver()
}
const budget = computed(() => budgetParPoste(d.value.budget || [], d.value.items || [], cle.value))
const posteBudget = (poste) => (d.value.budget || []).find((b) => b.poste === poste)
function prevu(poste, v) {
  const n = v === '' || v === null ? null : Number(v)
  let b = posteBudget(poste)
  if (!b) (d.value.budget ||= []).push((b = { id: nouvelId('bud'), poste, prevu: 0 }))
  b.prevu = n ?? 0
  sauver()
}
const nouveauPoste = ref('')
const postesLibres = computed(() => POSTES_PRESTATION.filter((p) => !budget.value.lignes.some((l) => l.poste === p)))
function ajouterPoste() {
  if (!nouveauPoste.value) return
  ;(d.value.budget ||= []).push({ id: nouvelId('bud'), poste: nouveauPoste.value, prevu: 0 })
  nouveauPoste.value = ''
  sauver()
}
function retirerPoste(poste) {
  d.value.budget = (d.value.budget || []).filter((b) => b.poste !== poste)
  sauver()
}

// Prestations
const ouverte = ref('')
const filtre = ref(localStorage.getItem('rg-prestations-filtre') || 'toutes')
const FILTRES = [
  { id: 'toutes', label: 'Toutes' },
  { id: 'cours', label: 'En cours' },
  { id: 'payer', label: 'À payer' },
  { id: 'soldees', label: 'Payées' },
]
const items = computed(() =>
  (d.value.items || [])
    .filter((p) => {
      const e = etapePrestation(p)
      if (filtre.value === 'cours') return !['payee', 'annulee'].includes(e)
      if (filtre.value === 'payer') return e === 'facturee'
      if (filtre.value === 'soldees') return e === 'payee'
      return true
    })
    .sort((a, b) => POSTES_PRESTATION.indexOf(a.poste) - POSTES_PRESTATION.indexOf(b.poste) || (a.du || '9').localeCompare(b.du || '9')),
)
function choisirFiltre(f) {
  filtre.value = f
  localStorage.setItem('rg-prestations-filtre', f)
}
function nouvelle() {
  const p = nouvellePrestation({ du: props.projet.debut || '', au: props.projet.fin || '' })
  ;(d.value.items ||= []).push(p)
  ouverte.value = p.id
  choisirFiltre('toutes')
  sauver()
}
function supprimer(p) {
  if (!confirm(`Supprimer la prestation « ${p.objet || p.poste} » de ${nomPrestataire(p.prestataireId)} ? Les PDF joints restent dans les documents du projet.`)) return
  d.value.items = d.value.items.filter((x) => x.id !== p.id)
  sauver()
}
const suivi = computed(() => aSuivre(d.value.items || [], auj))

// Depuis le matériel : une prestation par loueur choisi dans l'onglet Matériel
const propositions = computed(() => propositionsMateriel(materiel.value || [], d.value.items || [], nomRef, (id) => reference(id)?.famille || ''))
function creerDepuisMateriel(x) {
  const p = { ...x.prestation, du: props.projet.debut || '', au: props.projet.fin || '' }
  ;(d.value.items ||= []).push(p)
  ouverte.value = p.id
  sauver()
  toast(`Prestation créée pour ${nomPrestataire(x.loueurId)} : choisissez le poste et vérifiez les prix`)
}

function exporter() {
  const f = feuillesPrestations({ projet: props.projet, items: d.value.items || [], budget: d.value.budget || [], cle: cle.value, nomPrestataire })
  telecharger(`${nomFichier(props.projet.nom)}-prestations.xlsx`, classeur(f), TYPE_XLSX)
}
const montantLigne = (p) => {
  const x = montants(p)
  const k = cle.value
  if (x.facture[k]) return { v: x.facture[k], l: 'facturé' }
  if (x.engage[k]) return { v: x.engage[k], l: 'commandé' }
  if (x.devis[k]) return { v: x.devis[k], l: 'devis' }
  return null
}
// Coordonnées imprimées sur les bons de commande (identité des Paramètres + facturation)
const facturation = ref(state.config?.identite?.facturation || '')
async function sauverFacturation() {
  try {
    state.config = await api.saveConfig({ ...state.config, identite: { ...(state.config.identite || {}), facturation: facturation.value.trim() } })
    toast('Coordonnées des bons de commande enregistrées')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
const fmtDate = (iso) => (iso ? iso.split('-').reverse().slice(0, 2).join('/') : '')
</script>

<template>
  <div v-if="!doc.etat.charge" class="muted">Chargement…</div>
  <div v-else class="prestations">
    <div class="barre">
      <button class="btn primaire" @click="nouvelle">＋ Nouvelle prestation</button>
      <span class="sep"></span>
      <label class="small">Budget en
        <select :value="cle" @change="basculerBudget($event.target.value)"><option value="ht">HT</option><option value="ttc">TTC</option></select>
      </label>
      <button class="btn" @click="exporter">⇩ Excel</button>
    </div>
    <details class="coord">
      <summary class="small">Mes coordonnées sur les bons de commande{{ facturation ? '' : ' (à compléter)' }}</summary>
      <p class="small muted">En tête du bon : {{ state.config?.identite?.nom || '(nom dans Paramètres)' }}, puis ce texte (structure, adresse, SIRET, n° de TVA, adresse de facturation…), puis téléphone et e-mail des Paramètres.</p>
      <textarea v-model="facturation" rows="4" placeholder="Association Les Tilleuls&#10;12 rue des Lilas, 69100 Villeurbanne&#10;SIRET 123 456 789 00012"></textarea>
      <button class="btn" @click="sauverFacturation">Enregistrer</button>
    </details>

    <div v-if="suivi.relances.length || suivi.aValider.length || suivi.enRetard.length || suivi.executions.length" class="panneau alertes">
      <p v-if="suivi.relances.length">⏳ {{ suivi.relances.length }} devis demandé(s) il y a plus de 7 jours sans réponse : {{ suivi.relances.map((p) => nomPrestataire(p.prestataireId)).join(', ') }}</p>
      <p v-if="suivi.executions.length">✓ {{ suivi.executions.length }} prestation(s) commandée(s) passée(s) : notez l'exécution.</p>
      <p v-if="suivi.aValider.length">🧾 {{ suivi.aValider.length }} facture(s) reçue(s) à contrôler et valider.</p>
      <p v-if="suivi.enRetard.length" class="err">⚠ {{ suivi.enRetard.length }} facture(s) en retard de paiement.</p>
    </div>

    <div v-if="propositions.length" class="panneau propositions">
      <b>Depuis l'onglet Matériel</b>
      <p class="small muted">Locations dont le loueur est choisi : créez la prestation (lignes et prix repris) pour suivre devis, commande et facture.</p>
      <div v-for="x in propositions" :key="x.loueurId" class="prop">
        <span>{{ nomPrestataire(x.loueurId) }} — {{ x.prestation.commande.lignes.length }} ligne(s)</span>
        <button class="btn" @click="creerDepuisMateriel(x)">Créer la prestation</button>
      </div>
    </div>

    <section>
      <h3>Budget par poste ({{ cle.toUpperCase() }})</h3>
      <table class="budget">
        <thead><tr><th>Poste</th><th class="n">Prévu</th><th class="n" title="Devis reçus pas encore commandés">Devis en attente</th><th class="n">Engagé</th><th class="n">Facturé</th><th class="n">Payé</th><th class="n">Reste</th><th></th></tr></thead>
        <tbody>
          <tr v-for="l in budget.lignes" :key="l.poste">
            <td>{{ l.poste }}</td>
            <td class="n"><input type="number" min="0" step="10" class="nb" :value="posteBudget(l.poste)?.prevu ?? ''" placeholder="—" @change="prevu(l.poste, $event.target.value)" /></td>
            <td class="n muted">{{ l.estime ? euros(l.estime) : '' }}</td>
            <td class="n">{{ l.engage ? euros(l.engage) : '' }}</td>
            <td class="n">{{ l.facture ? euros(l.facture) : '' }}</td>
            <td class="n">{{ l.paye ? euros(l.paye) : '' }}</td>
            <td class="n" :class="{ err: l.reste < 0 }">{{ l.prevu || l.reste ? euros(l.reste) : '' }}</td>
            <td><button v-if="posteBudget(l.poste) && !l.engage && !l.estime && !l.facture" class="btn discret danger" title="Retirer ce poste du budget" @click="retirerPoste(l.poste)">✕</button></td>
          </tr>
          <tr v-if="!budget.lignes.length"><td colspan="8" class="muted small">Aucun poste : ajoutez-en un, ou créez une prestation.</td></tr>
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td class="n">{{ euros(budget.total.prevu) }}</td><td class="n muted">{{ euros(budget.total.estime) }}</td>
            <td class="n">{{ euros(budget.total.engage) }}</td><td class="n">{{ euros(budget.total.facture) }}</td><td class="n">{{ euros(budget.total.paye) }}</td>
            <td class="n" :class="{ err: budget.total.reste < 0 }">{{ euros(budget.total.reste) }}</td><td></td>
          </tr>
        </tfoot>
      </table>
      <div class="ajout-poste">
        <select v-model="nouveauPoste"><option value="">Ajouter un poste au budget…</option><option v-for="x in postesLibres" :key="x">{{ x }}</option></select>
        <button class="btn" :disabled="!nouveauPoste" @click="ajouterPoste">Ajouter</button>
      </div>
      <p class="small muted">Reste = prévu − engagé (ou facturé s'il est plus élevé) − devis en attente.</p>
    </section>

    <section>
      <h3>Prestations</h3>
      <div class="filtres">
        <button v-for="f in FILTRES" :key="f.id" class="btn discret" :class="{ actif: filtre === f.id }" @click="choisirFiltre(f.id)">{{ f.label }}</button>
      </div>
      <p v-if="!items.length" class="muted small">Aucune prestation{{ filtre !== 'toutes' ? ' dans ce filtre' : '' }}.</p>
      <div v-for="p in items" :key="p.id" class="panneau presta" :class="{ annulee: p.annulee }">
        <button class="resume" @click="ouverte = ouverte === p.id ? '' : p.id">
          <span class="statut" :class="etapeInfo(etapePrestation(p)).classe">{{ etapeInfo(etapePrestation(p)).label }}</span>
          <b>{{ nomPrestataire(p.prestataireId) }}</b>
          <span class="muted">{{ p.poste }}<template v-if="p.objet"> · {{ p.objet }}</template></span>
          <span class="muted small">{{ fmtDate(p.du) }}<template v-if="p.au && p.au !== p.du"> → {{ fmtDate(p.au) }}</template></span>
          <span class="montant">
            <template v-if="montantLigne(p)">{{ euros(montantLigne(p).v) }} <span class="small muted">{{ montantLigne(p).l }}</span></template>
            <span v-if="ecartFacture(p)" class="small" :class="ecartFacture(p) > 0 ? 'err' : 'muted'"> (écart {{ ecartFacture(p) > 0 ? '+' : '' }}{{ euros(ecartFacture(p)) }})</span>
          </span>
          <span class="chevron">{{ ouverte === p.id ? '▾' : '▸' }}</span>
        </button>
        <PrestationFiche v-if="ouverte === p.id" :p="p" :projet="projet" :lieu="lieu" @changer="sauver" @supprimer="supprimer(p)" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.prestations { display: flex; flex-direction: column; gap: 16px; }
.barre { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.barre .sep { flex: 1; }
.barre label { display: flex; gap: 6px; align-items: center; }
.barre select { width: auto; }
h3 { margin: 0 0 8px; font-size: 16px; }
.alertes p { margin: 2px 0; }
.coord { display: flex; flex-direction: column; gap: 6px; }
.coord[open] { display: block; }
.coord textarea { margin: 6px 0; }
.err { color: var(--err); }
.propositions { display: flex; flex-direction: column; gap: 6px; }
.propositions p { margin: 0; }
.prop { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.budget { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.budget th { text-align: left; font-size: 12px; color: var(--muted); font-weight: 600; padding: 4px 6px; border-bottom: 1px solid var(--line); }
.budget td { padding: 4px 6px; border-bottom: 1px solid var(--line); }
.budget tfoot td { font-weight: 700; border-bottom: 0; }
.budget .n { text-align: right; white-space: nowrap; }
.budget .nb { width: 110px; text-align: right; }
.ajout-poste { display: flex; gap: 8px; margin-top: 8px; }
.ajout-poste select { width: auto; }
.filtres { display: flex; gap: 4px; margin-bottom: 8px; }
.filtres .actif { background: var(--soft); color: var(--accent); }
.presta { padding: 10px 14px; margin-bottom: 8px; }
.presta.annulee { opacity: 0.6; }
.resume { all: unset; cursor: pointer; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; width: 100%; }
.resume .montant { margin-left: auto; white-space: nowrap; }
.chevron { color: var(--muted); }
.statut.vert { background: #dcefe2; color: #1f6b3a; }
.statut.bleu { background: #dde8f7; color: #1f4f8f; }
.statut.orange { background: #f8e8d2; color: #8a5300; }
</style>
