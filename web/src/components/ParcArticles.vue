<script setup>
import { ref, computed } from 'vue'
import { toast } from '../state.js'
import { catalogue, reference, nomRef, FAMILLES } from '../materiel.js'
import { parc, prets, creerArticles, renumeroter, normaliserPrefixe, sortiesEnCours, ETATS_ARTICLE } from '../parc.js'

// Mon parc : articles étiquetés (une pièce = un code ; un lot = un code et une quantité), état, emplacement,
// où ils sont (dépôt ou prêt en cours). Sélection → étiquettes.
const props = defineProps({ selection: Object })
const emit = defineEmits(['etiquettes', 'ouvrirPret'])

const doc = computed(() => parc.etat.doc)
let minuterie = null
const sauver = () => {
  clearTimeout(minuterie)
  minuterie = setTimeout(() => parc.sauver(), 400)
}

// ---------- Ajout
const refs = computed(() => FAMILLES.map((f) => ({ f, l: catalogue.etat.doc.items.filter((x) => x.famille === f).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')) })).filter((g) => g.l.length))
const nouveau = ref({ refId: '', nombre: 1, lot: false, qte: 10, nom: '', emplacement: '' })
async function ajouter() {
  const n = nouveau.value
  if (!n.refId) return toast('Choisissez une référence du catalogue', 'erreur')
  const crees = creerArticles(doc.value, n)
  for (const a of crees) props.selection.add(a.id)
  await parc.sauver()
  toast(`${crees.length} article(s) créé(s) : ${crees[0].code}${crees.length > 1 ? ' → ' + crees.at(-1).code : ''} (sélectionnés pour les étiquettes)`)
  nouveau.value = { ...n, nom: '', nombre: 1 }
}
const prefixe = computed({
  get: () => doc.value.prefixe || 'M',
  set: (v) => {
    doc.value.prefixe = normaliserPrefixe(v)
    sauver()
  },
})

// ---------- Liste
const recherche = ref('')
const famille = ref('')
const dehors = computed(() => sortiesEnCours(prets.etat.doc.items))
const pretDe = (a) => prets.etat.doc.items.find((p) => p.id === dehors.value.get(a.id))
const nom = (a) => a.nom || nomRef(a.refId)
const liste = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  return doc.value.items
    .filter((a) => (!famille.value || reference(a.refId)?.famille === famille.value) && (!q || [a.code, nom(a), a.serie, a.emplacement, a.note].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => a.code.localeCompare(b.code))
})
const toutCoche = computed(() => liste.value.length && liste.value.every((a) => props.selection.has(a.id)))
function toutCocher() {
  const v = !toutCoche.value
  for (const a of liste.value) v ? props.selection.add(a.id) : props.selection.delete(a.id)
}
function basculer(a) {
  props.selection.has(a.id) ? props.selection.delete(a.id) : props.selection.add(a.id)
}
async function renumeroterParc() {
  const n = doc.value.items.length
  if (!n) return
  if (!confirm(`Renuméroter les ${n} article(s) à partir de ${prefixe.value}0001 ?\n\nLes étiquettes déjà collées ne correspondront plus : réimprimez-les toutes. Les prêts sont conservés.`)) return
  const avant = doc.value.items.map((a) => [a, a.code])
  const k = renumeroter(doc.value)
  try {
    await parc.sauver()
    toast(k ? `${k} code(s) changé(s) : réimprimez les étiquettes.` : 'Les codes se suivaient déjà.', 'ok')
  } catch (e) {
    for (const [a, c] of avant) a.code = c
    toast(e.message, 'erreur')
  }
}
async function supprimer(a) {
  const dansPret = prets.etat.doc.items.some((p) => (p.articles || []).some((x) => x.articleId === a.id))
  if (dansPret && !confirm(`${a.code} figure dans des prêts : le supprimer quand même ? (les prêts afficheront « article supprimé »)`)) return
  doc.value.items = doc.value.items.filter((x) => x !== a)
  props.selection.delete(a.id)
  await parc.sauver()
}
</script>

<template>
  <div class="parc">
    <div class="panneau ajout no-print">
      <h3>Ajouter du matériel à mon parc</h3>
      <div class="ligne">
        <label class="large">Référence
          <select v-model="nouveau.refId">
            <option value="">— choisir dans le catalogue</option>
            <optgroup v-for="g in refs" :key="g.f" :label="g.f"><option v-for="x in g.l" :key="x.id" :value="x.id">{{ x.nom }}</option></optgroup>
          </select>
        </label>
        <label class="case"><input v-model="nouveau.lot" type="checkbox" /> Lot (câbles, petits accessoires)</label>
        <label v-if="nouveau.lot">Pièces dans le lot <input v-model.number="nouveau.qte" type="number" min="1" class="num" /></label>
        <label v-else>Nombre de pièces <input v-model.number="nouveau.nombre" type="number" min="1" max="500" class="num" /></label>
        <label>Libellé (facultatif) <input v-model="nouveau.nom" :placeholder="nouveau.refId ? nomRef(nouveau.refId) : ''" /></label>
        <label>Emplacement <input v-model="nouveau.emplacement" placeholder="dépôt, étagère…" /></label>
        <button class="btn primaire" @click="ajouter">Créer {{ nouveau.lot ? 'le lot' : nouveau.nombre > 1 ? nouveau.nombre + ' articles' : "l'article" }}</button>
      </div>
      <p class="small muted">Chaque pièce reçoit un code ({{ prefixe }}0001, {{ prefixe }}0002…) à coller en étiquette QR. Un lot a un seul code et une quantité.
        Préfixe des codes : <input v-model.lazy="prefixe" class="prefixe" maxlength="4" title="1 à 4 lettres" />
        <button v-if="doc.items.length" type="button" class="btn discret mini" title="Codes à la suite à partir de 0001 (étiquettes à réimprimer)" @click="renumeroterParc">Renuméroter à partir de {{ prefixe }}0001</button></p>
      <p v-if="!catalogue.etat.doc.items.length" class="alerte small">Le catalogue est vide : Répertoire → Matériel.</p>
    </div>

    <div class="panneau">
      <div class="tete">
        <h3>Mon parc <span class="muted small">{{ doc.items.length }} article(s) · {{ dehors.size }} sorti(s)</span></h3>
        <span class="espace"></span>
        <input v-model="recherche" placeholder="Rechercher (code, nom, n° de série…)" class="recherche" />
        <select v-model="famille"><option value="">Toutes familles</option><option v-for="f in FAMILLES" :key="f" :value="f">{{ f }}</option></select>
        <button class="btn" :disabled="!selection.size" @click="emit('etiquettes')">🏷 Étiquettes ({{ selection.size }})</button>
      </div>
      <p v-if="!doc.items.length" class="small muted">Aucun article : ajoutez votre matériel ci-dessus.</p>
      <table v-else class="liste">
        <thead><tr><th class="c"><input type="checkbox" :checked="toutCoche" @change="toutCocher" /></th><th>Code</th><th>Matériel</th><th>N° de série</th><th>État</th><th>Emplacement</th><th>Où</th><th>Note</th><th></th></tr></thead>
        <tbody>
          <tr v-for="a in liste" :key="a.id" :class="{ hs: a.etat === 'hs' }">
            <td class="c"><input type="checkbox" :checked="selection.has(a.id)" @change="basculer(a)" /></td>
            <td class="code">{{ a.code }}</td>
            <td>{{ nom(a) }}<span v-if="a.lot" class="small muted"> · lot de <input v-model.number="a.qte" type="number" min="1" class="num-mini" @input="sauver" /></span><div class="small muted">{{ reference(a.refId)?.famille }}</div></td>
            <td><input v-model="a.serie" class="serie" @input="sauver" /></td>
            <td><select v-model="a.etat" :class="'etat-' + a.etat" @change="sauver"><option v-for="e in ETATS_ARTICLE" :key="e.v" :value="e.v">{{ e.label }}</option></select></td>
            <td><input v-model="a.emplacement" class="empl" @input="sauver" /></td>
            <td class="small">
              <a v-if="pretDe(a)" href="#" class="sorti" @click.prevent="emit('ouvrirPret', pretDe(a).id)">Sorti · {{ pretDe(a).emprunteur?.nom || 'prêt' }}</a>
              <span v-else class="muted">Au dépôt</span>
            </td>
            <td><input v-model="a.note" @input="sauver" /></td>
            <td class="act"><button class="btn discret mini" aria-label="Supprimer" @click="supprimer(a)">✕</button></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.parc { display: flex; flex-direction: column; gap: 14px; }
.ajout h3 { margin: 0 0 10px; }
.ligne { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }
.ligne label { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--muted); }
.ligne label.case { flex-direction: row; align-items: center; gap: 6px; font-size: 13px; color: inherit; padding-bottom: 8px; }
.ligne label.case input { width: auto; }
.ligne .large { flex: 1; min-width: 240px; }
.num { width: 80px; }
.num-mini { width: 56px; padding: 2px 4px; font-size: 12px; }
.prefixe { width: 60px; padding: 2px 6px; text-transform: uppercase; }
.tete { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
.tete h3 { margin: 0; }
.espace { flex: 1; }
.recherche { width: 260px; }
.tete select { width: auto; }
.c { width: 28px; }
.c input { width: auto; }
.code { font-family: ui-monospace, Menlo, monospace; font-weight: 700; white-space: nowrap; }
.serie { width: 120px; }
.empl { width: 130px; }
td select { width: auto; padding: 3px 6px; font-size: 13px; }
td input { padding: 3px 6px; font-size: 13px; }
.etat-reparer { color: #c77700; font-weight: 600; }
.etat-hs { color: var(--danger, #c0392b); font-weight: 600; }
tr.hs td { opacity: 0.7; }
.sorti { color: var(--accent); font-weight: 600; }
.act { width: 36px; text-align: right; }
.mini { font-size: 12px; padding: 3px 8px; }
</style>
