<script setup>
import { ref, computed, reactive } from 'vue'
import { useRouter } from 'vue-router'
import { toast, formatPeriode } from '../state.js'
import { structures } from '../annuaire.js'
import { chargerCatalogue } from '../materiel.js'
import { nouvelId } from '../collection.js'
import { parc, prets, TYPES_PRET, LIBELLES_ETAT_PRET, etatPret, resumePret, trouverParCode, pretDeLArticle, scannerRetour, maintenant } from '../parc.js'
import ParcArticles from '../components/ParcArticles.vue'
import PretDetail from '../components/PretDetail.vue'
import EtiquettesParc from '../components/EtiquettesParc.vue'

// Répertoire → Mon parc : prêts et locations (sorties / retours au scan), articles étiquetés, étiquettes QR.
const props = defineProps({ onglet: String })
const router = useRouter()
const actif = computed(() => (['articles', 'etiquettes'].includes(props.onglet) ? props.onglet : 'prets'))
chargerCatalogue()
if (!parc.etat.charge) parc.charger()
if (!prets.etat.charge) prets.charger()
if (!structures.etat.charge) structures.charger()

const selection = reactive(new Set())
const aEtiqueter = computed(() => parc.etat.doc.items.filter((a) => selection.has(a.id)).sort((a, b) => a.code.localeCompare(b.code)))

// ---------- Prêts
const ouvert = ref('')
const pretOuvert = computed(() => prets.etat.doc.items.find((p) => p.id === ouvert.value))
const filtre = ref(localStorage.getItem('rg-prets-filtre') || 'encours')
const liste = computed(() =>
  prets.etat.doc.items
    .filter((p) => (filtre.value === 'tous' ? true : filtre.value === 'clos' ? !!p.clos : !p.clos))
    .sort((a, b) => (b.du || b.cree || '').localeCompare(a.du || a.cree || '')),
)
const changerFiltre = (v) => {
  filtre.value = v
  localStorage.setItem('rg-prets-filtre', v)
}
async function nouveauPret() {
  const p = { id: nouvelId('pret'), type: 'pret', emprunteur: { structureId: '', nom: '', contact: '' }, du: new Date().toISOString().slice(0, 10), au: '', cree: maintenant(), clos: '', caution: { statut: 'aucune', montant: null, note: '' }, articles: [], sorties: {}, retours: {}, note: '' }
  prets.etat.doc.items.push(p)
  await prets.sauver()
  ouvert.value = p.id
}
function ouvrirPret(id) {
  router.push('/parc')
  ouvert.value = id
}
async function supprimerPret(p) {
  if (Object.keys(p.sorties || {}).length && !p.clos && !confirm('Ce prêt a du matériel sorti : le supprimer quand même ?')) return
  prets.etat.doc.items = prets.etat.doc.items.filter((x) => x !== p)
  await prets.sauver()
}
const enRetard = (p) => !p.clos && p.au && p.au < new Date().toISOString().slice(0, 10) && resumePret(p).dehors > 0

// Retour rapide à la douchette : l'article rentre dans le prêt où il est sorti
const codeRetour = ref('')
const msgRetour = ref(null)
async function retourRapide() {
  const a = trouverParCode(parc.etat.doc.items, codeRetour.value)
  const p = a && pretDeLArticle(prets.etat.doc.items, a.id)
  if (!a) msgRetour.value = { ok: false, message: `Code inconnu : ${codeRetour.value}` }
  else if (!p) msgRetour.value = { ok: false, message: `${a.code} n'est sorti dans aucun prêt` }
  else {
    msgRetour.value = { ...scannerRetour(p, a, { statut: 'bon' }), message: `${a.code} rentré · ${p.emprunteur?.nom || 'prêt'}` }
    await prets.sauver()
  }
  codeRetour.value = ''
}
const onglets = [
  { v: 'prets', label: 'Prêts et locations' },
  { v: 'articles', label: 'Mon parc' },
  { v: 'etiquettes', label: 'Étiquettes' },
]
const aller = (v) => {
  ouvert.value = ''
  router.push(v === 'prets' ? '/parc' : '/parc/' + v)
}
</script>

<template>
  <div class="page-parc">
    <div class="titre no-print">
      <h1>Mon parc</h1>
      <nav class="vues">
        <button v-for="o in onglets" :key="o.v" :class="{ actif: actif === o.v }" @click="aller(o.v)">{{ o.label }}<span v-if="o.v === 'etiquettes' && selection.size" class="compte">{{ selection.size }}</span></button>
      </nav>
    </div>

    <template v-if="actif === 'prets'">
      <PretDetail v-if="pretOuvert" :key="pretOuvert.id" :pret="pretOuvert" @fermer="ouvert = ''" />
      <template v-else>
        <div class="panneau no-print">
          <div class="tete">
            <button class="btn primaire" @click="nouveauPret">＋ Nouveau prêt / location</button>
            <span class="espace"></span>
            <form class="rapide" @submit.prevent="retourRapide">
              <input v-model="codeRetour" placeholder="Retour rapide : scannez un article qui rentre" autocomplete="off" spellcheck="false" />
            </form>
          </div>
          <p v-if="msgRetour" class="small" :class="msgRetour.ok ? 'vert' : 'rouge'">{{ msgRetour.ok ? '✓' : '✕' }} {{ msgRetour.message }}</p>
          <p v-if="!parc.etat.doc.items.length" class="alerte small">Commencez par ajouter votre matériel dans l'onglet <a href="#" @click.prevent="aller('articles')">Mon parc</a> et imprimer ses étiquettes.</p>
        </div>
        <div class="panneau">
          <div class="filtres">
            <button v-for="f in [{ v: 'encours', l: 'En cours' }, { v: 'clos', l: 'Clos' }, { v: 'tous', l: 'Tous' }]" :key="f.v" class="btn discret" :class="{ actif: filtre === f.v }" @click="changerFiltre(f.v)">{{ f.l }}</button>
          </div>
          <p v-if="!liste.length" class="small muted">Aucun prêt {{ filtre === 'clos' ? 'clos' : filtre === 'encours' ? 'en cours' : '' }}.</p>
          <table v-else class="liste">
            <thead><tr><th>Emprunteur·euse</th><th>Type</th><th>Dates</th><th>État</th><th>Matériel</th><th>Caution</th><th></th></tr></thead>
            <tbody>
              <tr v-for="p in liste" :key="p.id" class="cliquable" @click="ouvert = p.id">
                <td><b>{{ p.emprunteur?.nom || 'À préciser' }}</b><div v-if="p.emprunteur?.contact" class="small muted">{{ p.emprunteur.contact }}</div></td>
                <td>{{ TYPES_PRET.find((t) => t.v === p.type)?.label }}</td>
                <td>{{ p.du ? formatPeriode(p.du, p.au || p.du) : '' }}<span v-if="enRetard(p)" class="rouge small"> · en retard</span></td>
                <td><span class="pastille" :class="etatPret(p)">{{ LIBELLES_ETAT_PRET[etatPret(p)] }}</span></td>
                <td class="small">{{ resumePret(p).prevus }} article(s) · {{ resumePret(p).sortis }} sorti(s) · {{ resumePret(p).rendus }} rendu(s)<span v-if="resumePret(p).manquants + resumePret(p).abimes" class="rouge"> · {{ resumePret(p).manquants + resumePret(p).abimes }} écart(s)</span></td>
                <td class="small">{{ p.caution?.statut && p.caution.statut !== 'aucune' ? (p.caution.montant ? p.caution.montant + ' € · ' : '') + p.caution.statut : '' }}</td>
                <td class="act" @click.stop><button class="btn discret mini" aria-label="Supprimer" @click="supprimerPret(p)">✕</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </template>
    <ParcArticles v-else-if="actif === 'articles' && parc.etat.charge" :selection="selection" @etiquettes="aller('etiquettes')" @ouvrir-pret="ouvrirPret" />
    <template v-else-if="actif === 'etiquettes'">
      <p v-if="!aEtiqueter.length" class="panneau small muted no-print">Sélectionnez des articles dans l'onglet <a href="#" @click.prevent="aller('articles')">Mon parc</a> (cases à cocher), puis revenez ici.</p>
      <EtiquettesParc :articles="aEtiqueter" />
    </template>
  </div>
</template>

<style scoped>
.page-parc { display: flex; flex-direction: column; gap: 14px; }
.titre { display: flex; flex-direction: column; gap: 8px; }
.titre h1 { margin: 0; }
.vues { display: flex; gap: 4px; border-bottom: 1px solid var(--line); }
.vues button { background: none; border: 0; border-bottom: 2px solid transparent; padding: 8px 14px; font: inherit; color: var(--muted); cursor: pointer; margin-bottom: -1px; }
.vues button.actif { color: inherit; border-bottom-color: var(--accent); font-weight: 600; }
.vues .compte { margin-left: 6px; font-size: 11px; background: var(--line); border-radius: 9px; padding: 1px 6px; }
.tete { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.espace { flex: 1; }
.rapide input { width: 360px; font-family: ui-monospace, Menlo, monospace; }
.filtres { display: flex; gap: 6px; margin-bottom: 8px; }
.filtres .actif { font-weight: 700; color: var(--accent); }
.cliquable { cursor: pointer; }
.cliquable:hover td { background: var(--soft); }
.pastille { font-size: 12px; padding: 2px 10px; border-radius: 99px; background: var(--soft); white-space: nowrap; }
.pastille.sorti, .pastille.partiel { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.pastille.rendu { background: #e3f3e8; color: #2e7d4f; font-weight: 600; }
.vert { color: #2e7d4f; font-weight: 600; }
.rouge { color: var(--danger, #c0392b); font-weight: 600; }
.act { width: 36px; text-align: right; }
.mini { font-size: 12px; padding: 3px 8px; }
</style>
