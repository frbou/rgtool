<script setup>
import { ref, computed, nextTick, onMounted } from 'vue'
import { state, toast, formatPeriode } from '../state.js'
import { structures } from '../annuaire.js'
import { nomRef, reference } from '../materiel.js'
import {
  parc, prets, TYPES_PRET, STATUTS_CAUTION, STATUTS_RETOUR, LIBELLES_ETAT_PRET, trouverParCode, scannerSortie, scannerRetour,
  annulerScan, etatPret, resumePret, sortiesEnCours, maintenant,
} from '../parc.js'

// Un prêt ou une location : emprunteur, dates, caution ; écrans Sortie et Retour avec champ de scan
// (douchette USB : elle tape le code puis Entrée) ; état au retour Bon / Manquant / Abîmé ; bons imprimables.
const props = defineProps({ pret: Object })
const emit = defineEmits(['fermer'])
const p = computed(() => props.pret)
if (!props.pret.emprunteur) props.pret.emprunteur = { structureId: '', nom: '', contact: '' }
if (!props.pret.caution) props.pret.caution = { statut: 'aucune', montant: null, note: '' }
let minuterie = null
const sauver = () => {
  clearTimeout(minuterie)
  minuterie = setTimeout(() => prets.sauver(), 300)
}

const articles = computed(() => parc.etat.doc.items)
const article = (id) => articles.value.find((a) => a.id === id)
const nom = (a) => (a ? a.nom || nomRef(a.refId) : 'Article supprimé')
const structuresTriees = computed(() => [...structures.etat.doc.items].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')))
function choisirStructure(id) {
  const st = structures.trouver(id)
  p.value.emprunteur = { ...(p.value.emprunteur || {}), structureId: id, nom: st?.nom || p.value.emprunteur?.nom || '' }
  sauver()
}

// ---------- Écran : sortie ou retour
const ecran = ref(Object.keys(p.value.sorties || {}).length ? 'retour' : 'sortie')
const champ = ref(null)
const code = ref('')
const dernier = ref(null) // { ok, message }
const focus = () => nextTick(() => champ.value?.focus())
onMounted(focus)
function scanner() {
  const a = trouverParCode(articles.value, code.value)
  const r = ecran.value === 'sortie' ? scannerSortie(p.value, a, prets.etat.doc.items) : scannerRetour(p.value, a, { statut: 'bon' })
  dernier.value = { ...r, code: code.value.trim() }
  code.value = ''
  if (r.ok) sauver()
  focus()
}

// ---------- Lignes
const lignes = computed(() =>
  (p.value.articles || [])
    .map((x) => ({ ...x, a: article(x.articleId), sortie: p.value.sorties?.[x.articleId], retour: p.value.retours?.[x.articleId] }))
    .sort((x, y) => (x.a?.code || '').localeCompare(y.a?.code || '')),
)
const dehors = computed(() => sortiesEnCours(prets.etat.doc.items))
const resume = computed(() => resumePret(p.value))
const etat = computed(() => etatPret(p.value))

// Ajouter sans scanner (préparation) : articles au dépôt, pas hors service
const aAjouter = ref('')
const disponibles = computed(() =>
  articles.value.filter((a) => a.etat !== 'hs' && !dehors.value.has(a.id) && !(p.value.articles || []).some((x) => x.articleId === a.id)).sort((a, b) => a.code.localeCompare(b.code)),
)
function ajouter() {
  const a = article(aAjouter.value)
  if (!a) return
  ;(p.value.articles ||= []).push({ articleId: a.id, qte: a.lot ? a.qte : 1 })
  aAjouter.value = ''
  sauver()
}
function retirer(l) {
  p.value.articles = p.value.articles.filter((x) => x.articleId !== l.articleId)
  sauver()
}
function sortir(l) {
  const r = scannerSortie(p.value, l.a, prets.etat.doc.items, l.qte)
  if (!r.ok) return toast(r.message, 'erreur')
  sauver()
}
function rendre(l, statut) {
  const r = scannerRetour(p.value, l.a, { statut, nb: statut === 'bon' ? 0 : l.retour?.nb || (l.a?.lot ? 1 : 1) })
  if (!r.ok) return toast(r.message, 'erreur')
  // Abîmé au retour → l'article passe « à réparer »
  if (statut === 'abime' && l.a && l.a.etat === 'ok') {
    l.a.etat = 'reparer'
    parc.sauver()
  }
  sauver()
}
function detailRetour(l, champ, v) {
  scannerRetour(p.value, l.a, { statut: l.retour.statut, nb: champ === 'nb' ? Number(v) : l.retour.nb, note: champ === 'note' ? v : l.retour.note })
  sauver()
}
function annuler(l, quoi) {
  annulerScan(p.value, quoi, l.articleId)
  sauver()
}
function qteLot(l, v) {
  const x = p.value.articles.find((y) => y.articleId === l.articleId)
  x.qte = Math.max(1, Math.min(l.a?.qte || 1, Math.round(Number(v)) || 1))
  sauver()
}

function clore() {
  if (resume.value.dehors && !confirm(`${resume.value.dehors} article(s) ne sont pas rentrés (ou manquants) : clore quand même ?`)) return
  p.value.clos = maintenant()
  sauver()
}
function rouvrir() {
  p.value.clos = ''
  sauver()
}
const identite = computed(() => state.config?.identite || {})
const libelleType = computed(() => TYPES_PRET.find((t) => t.v === p.value.type)?.label || 'Prêt')
const imprimer = () => window.print()
</script>

<template>
  <div class="pret">
    <div class="panneau entete">
      <div class="tete">
        <button class="btn discret no-print" @click="emit('fermer')">← Prêts</button>
        <h2>{{ libelleType }} — {{ p.emprunteur?.nom || 'Emprunteur à préciser' }}</h2>
        <span class="pastille" :class="etat">{{ LIBELLES_ETAT_PRET[etat] }}</span>
        <span class="espace"></span>
        <button v-if="!p.clos && etat === 'rendu'" class="btn primaire no-print" @click="clore">Clore</button>
        <button v-else-if="!p.clos" class="btn discret no-print" @click="clore">Clore</button>
        <button v-else class="btn discret no-print" @click="rouvrir">Rouvrir</button>
        <button class="btn no-print" @click="imprimer">Imprimer le bon de {{ ecran === 'sortie' ? 'sortie' : 'retour' }}</button>
      </div>
      <div class="champs no-print">
        <label>Type <select v-model="p.type" @change="sauver"><option v-for="t in TYPES_PRET" :key="t.v" :value="t.v">{{ t.label }}</option></select></label>
        <label>Structure (répertoire)
          <select :value="p.emprunteur?.structureId || ''" @change="choisirStructure($event.target.value)">
            <option value="">—</option>
            <option v-for="s in structuresTriees" :key="s.id" :value="s.id">{{ s.nom }}</option>
          </select>
        </label>
        <label class="large">Emprunteur·euse <input v-model="p.emprunteur.nom" placeholder="compagnie, association, personne…" @input="sauver" /></label>
        <label class="large">Contact <input v-model="p.emprunteur.contact" placeholder="nom, téléphone" @input="sauver" /></label>
        <label>Sortie prévue <input v-model="p.du" type="date" @change="sauver" /></label>
        <label>Retour prévu <input v-model="p.au" type="date" @change="sauver" /></label>
      </div>
      <div class="champs no-print">
        <label>Caution <select v-model="p.caution.statut" @change="sauver"><option v-for="c in STATUTS_CAUTION" :key="c.v" :value="c.v">{{ c.label }}</option></select></label>
        <label v-if="p.caution.statut !== 'aucune'">Montant (€) <input v-model.number="p.caution.montant" type="number" min="0" class="num" @input="sauver" /></label>
        <label v-if="p.caution.statut !== 'aucune'" class="large">Forme, remarque <input v-model="p.caution.note" placeholder="chèque n°…, retenue de …" @input="sauver" /></label>
        <label class="large">Note <input v-model="p.note" @input="sauver" /></label>
      </div>
      <div class="imprime print-only">
        <p><b>{{ identite.nom }}</b><template v-if="identite.telephone"> · {{ identite.telephone }}</template><template v-if="identite.email"> · {{ identite.email }}</template></p>
        <p><b>Bon de {{ ecran === 'sortie' ? 'sortie' : 'retour' }}</b> — {{ libelleType.toLowerCase() }} à <b>{{ p.emprunteur?.nom || '……………' }}</b><template v-if="p.emprunteur?.contact"> ({{ p.emprunteur.contact }})</template></p>
        <p>Du {{ p.du ? formatPeriode(p.du, p.au || p.du) : '……… au ………' }}<template v-if="p.caution?.statut && p.caution.statut !== 'aucune'"> · Caution : {{ p.caution.montant ? p.caution.montant + ' €' : '……… €' }} ({{ STATUTS_CAUTION.find((c) => c.v === p.caution.statut)?.label.toLowerCase() }}{{ p.caution.note ? ', ' + p.caution.note : '' }})</template></p>
      </div>
    </div>

    <div class="panneau">
      <div class="ecrans no-print">
        <button :class="{ actif: ecran === 'sortie' }" @click="ecran = 'sortie'; focus()">Sortie <span class="small muted">{{ resume.sortis }}/{{ resume.prevus }}</span></button>
        <button :class="{ actif: ecran === 'retour' }" @click="ecran = 'retour'; focus()">Retour <span class="small" :class="resume.manquants + resume.abimes ? 'rouge' : 'muted'">{{ resume.rendus }}/{{ resume.sortis }}<template v-if="resume.manquants + resume.abimes"> · {{ resume.manquants + resume.abimes }} écart(s)</template></span></button>
      </div>
      <form v-if="!p.clos" class="scan no-print" @submit.prevent="scanner">
        <span class="ico">▦</span>
        <input ref="champ" v-model="code" :placeholder="ecran === 'sortie' ? 'Scannez (douchette) ou tapez un code pour le sortir…' : 'Scannez ou tapez un code pour le rentrer…'" autocomplete="off" spellcheck="false" />
        <button class="btn primaire" type="submit">{{ ecran === 'sortie' ? 'Sortir' : 'Rentrer' }}</button>
        <span v-if="dernier" class="dernier" :class="dernier.ok ? 'vert' : 'rouge'">{{ dernier.ok ? '✓' : '✕' }} {{ dernier.message }}</span>
      </form>

      <table class="liste">
        <thead><tr><th>Code</th><th>Matériel</th><th class="n">Qté</th><th>{{ ecran === 'sortie' ? 'Sortie' : 'Retour' }}</th><th v-if="ecran === 'retour'">Détail</th><th class="no-print"></th></tr></thead>
        <tbody>
          <tr v-for="l in lignes" :key="l.articleId" :class="ecran === 'retour' && l.retour ? 'r-' + l.retour.statut : ''">
            <td class="code">{{ l.a?.code || '—' }}</td>
            <td>{{ nom(l.a) }} <span class="small muted">· {{ reference(l.a?.refId)?.famille }}</span><span v-if="l.a?.etat === 'reparer'" class="small orange"> · à réparer</span></td>
            <td class="n">
              <input v-if="l.a?.lot && ecran === 'sortie' && !l.sortie" :value="l.qte" type="number" min="1" :max="l.a.qte" class="num-mini no-print" @change="qteLot(l, $event.target.value)" />
              <template v-else>{{ l.sortie?.qte ?? l.qte }}</template>
            </td>
            <template v-if="ecran === 'sortie'">
              <td>
                <span v-if="l.sortie" class="vert">✓ sorti <span class="small muted">{{ l.sortie.le.slice(8, 10) }}/{{ l.sortie.le.slice(5, 7) }} {{ l.sortie.le.slice(11) }}</span></span>
                <button v-else-if="!p.clos" class="btn discret mini no-print" @click="sortir(l)">Sortir</button>
                <span class="print-only">{{ l.sortie ? '' : '☐' }}</span>
              </td>
              <td class="act no-print">
                <button v-if="l.sortie && !p.clos" class="btn discret mini" title="Annuler la sortie" @click="annuler(l, 'sortie')">↺</button>
                <button v-else-if="!p.clos" class="btn discret mini" title="Retirer du prêt" @click="retirer(l)">✕</button>
              </td>
            </template>
            <template v-else>
              <td>
                <div v-if="l.sortie" class="choix no-print">
                  <button v-for="s in STATUTS_RETOUR" :key="s.v" type="button" :class="['s-' + s.v, { actif: l.retour?.statut === s.v }]" :disabled="!!p.clos" @click="rendre(l, s.v)">{{ s.court }}</button>
                </div>
                <span v-else class="muted small">pas sorti</span>
                <span class="print-only">{{ l.retour ? STATUTS_RETOUR.find((s) => s.v === l.retour.statut).label : l.sortie ? '☐ Bon  ☐ Manquant  ☐ Abîmé' : '' }}</span>
              </td>
              <td>
                <div v-if="l.retour && l.retour.statut !== 'bon'" class="detail no-print">
                  <label v-if="l.a?.lot" class="nb"><input :value="l.retour.nb" type="number" min="1" :max="l.sortie.qte" @change="detailRetour(l, 'nb', $event.target.value)" /> {{ l.retour.statut === 'manquant' ? 'manquant(s)' : 'abîmé(s)' }}</label>
                  <input :value="l.retour.note" class="note" :placeholder="l.retour.statut === 'abime' ? 'quel problème ?' : 'perdu, à venir…'" @change="detailRetour(l, 'note', $event.target.value.trim())" />
                </div>
                <span class="print-only small">{{ l.retour?.note }}</span>
              </td>
              <td class="act no-print"><button v-if="l.retour && !p.clos" class="btn discret mini" title="Annuler le retour" @click="annuler(l, 'retour')">↺</button></td>
            </template>
          </tr>
        </tbody>
      </table>
      <p v-if="!lignes.length" class="small muted">Aucun article : scannez-les à la sortie, ou ajoutez-les ci-dessous pour préparer le prêt.</p>
      <div v-if="!p.clos && ecran === 'sortie'" class="ajout no-print">
        <select v-model="aAjouter"><option value="">Ajouter un article au dépôt…</option><option v-for="a in disponibles" :key="a.id" :value="a.id">{{ a.code }} · {{ nom(a) }}{{ a.lot ? ' (lot de ' + a.qte + ')' : '' }}</option></select>
        <button class="btn" :disabled="!aAjouter" @click="ajouter">Ajouter</button>
      </div>
      <div class="signatures print-only">
        <span>{{ ecran === 'sortie' ? 'Remis' : 'Rendu' }} le ……… · Pour {{ identite.nom || '………' }} : ………</span>
        <span>L'emprunteur·euse (nom, signature) : ………</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pret { display: flex; flex-direction: column; gap: 14px; }
.tete { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.tete h2 { margin: 0; }
.espace { flex: 1; }
.pastille { font-size: 12px; padding: 2px 10px; border-radius: 99px; background: var(--soft); }
.pastille.sorti, .pastille.partiel { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.pastille.rendu { background: #e3f3e8; color: #2e7d4f; font-weight: 600; }
.champs { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 8px; }
.champs label { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--muted); }
.champs select, .champs input { width: auto; font-size: 13px; padding: 4px 6px; }
.champs .large { flex: 1; min-width: 200px; }
.champs .large input { width: 100%; }
.num { width: 90px; }
.num-mini { width: 60px; padding: 2px 4px; font-size: 13px; text-align: right; }
.ecrans { display: flex; gap: 6px; margin-bottom: 12px; }
.ecrans button { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 8px 18px; border: 1px solid var(--line); border-radius: 8px; background: none; cursor: pointer; font: inherit; color: inherit; font-weight: 600; }
.ecrans button.actif { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.scan { display: flex; gap: 8px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; }
.scan .ico { font-size: 22px; }
.scan input { flex: 1; min-width: 280px; font-size: 16px; padding: 8px 10px; font-family: ui-monospace, Menlo, monospace; }
.dernier { flex-basis: 100%; font-weight: 600; }
.code { font-family: ui-monospace, Menlo, monospace; font-weight: 700; white-space: nowrap; }
.n { text-align: right; width: 70px; }
.act { width: 40px; text-align: right; }
.mini { font-size: 12px; padding: 3px 8px; }
.vert { color: #2e7d4f; font-weight: 600; }
.rouge { color: var(--danger, #c0392b); font-weight: 600; }
.orange { color: #c77700; font-weight: 600; }
.choix { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.choix button { border: 0; border-right: 1px solid var(--line); background: none; padding: 5px 10px; font: inherit; font-size: 13px; color: var(--muted); cursor: pointer; }
.choix button:last-child { border-right: 0; }
.choix button.actif { color: #fff; font-weight: 600; }
.choix .s-bon.actif { background: #2e7d4f; }
.choix .s-manquant.actif { background: var(--danger, #c0392b); }
.choix .s-abime.actif { background: #c77700; }
.detail { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.nb { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; white-space: nowrap; }
.nb input { width: 56px; padding: 3px 6px; text-align: right; }
.note { flex: 1; min-width: 160px; padding: 4px 8px; font-size: 13px; }
tr.r-manquant td:first-child { box-shadow: inset 3px 0 0 var(--danger, #c0392b); }
tr.r-abime td:first-child { box-shadow: inset 3px 0 0 #c77700; }
.ajout { display: flex; gap: 8px; margin-top: 10px; }
.ajout select { width: auto; max-width: 420px; }
.signatures { display: none; justify-content: space-between; margin-top: 24px; font-size: 13px; }
.print-only { display: none; }
@media print {
  .print-only { display: inline; }
  .imprime.print-only { display: block; }
  .imprime p { margin: 0 0 4px; }
  .signatures { display: flex; }
}
</style>
