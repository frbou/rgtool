<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { toast } from '../state.js'
import { notesDe, noteVide, actionsATransferer, marquerTransferees } from '../notes.js'
import { planningDe } from '../planning.js'
import { agenda } from '../agenda.js'
import { taches, chargerTaches, ajouterTache } from '../taches.js'

// Liste + éditeur de notes, pour une ou plusieurs sources (« general » et/ou projets).
const props = defineProps({
  sources: Array, // [{ cle, nom, couleur }]
  cleParDefaut: { type: String, default: 'general' },
  ouvrir: String, // id d'une note à ouvrir (lien depuis une réunion du planning)
})

const charge = ref(false)
watch(
  () => props.sources.map((s) => s.cle).join(','),
  async () => {
    charge.value = false
    await Promise.all(props.sources.map((s) => (notesDe(s.cle).etat.charge ? null : notesDe(s.cle).charger())))
    charge.value = true
  },
  { immediate: true },
)
const plusieurs = computed(() => props.sources.length > 1)
const sourceDe = (cle) => props.sources.find((s) => s.cle === cle)

// --- Liste ---
const recherche = ref('')
const filtre = ref('')
const toutes = computed(() => {
  const out = []
  for (const s of props.sources) {
    if (filtre.value && filtre.value !== s.cle) continue
    for (const n of notesDe(s.cle).etat.doc.items) out.push({ n, s })
  }
  const q = recherche.value.trim().toLowerCase()
  return out
    .filter(({ n }) => !q || `${n.titre}\n${n.contenu}`.toLowerCase().includes(q))
    .sort((a, b) => (b.n.epingle ? 1 : 0) - (a.n.epingle ? 1 : 0) || (b.n.date || '').localeCompare(a.n.date || '') || (b.n.modifie || '').localeCompare(a.n.modifie || ''))
})
const extrait = (n) => (n.contenu || '').replace(/\s+/g, ' ').slice(0, 110)
const fmtDate = (iso) => (iso ? new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

// --- Sélection ---
const choix = ref(null) // { cle, id }
const courante = computed(() => {
  if (!choix.value) return null
  const n = notesDe(choix.value.cle).trouver(choix.value.id)
  return n ? { n, s: sourceDe(choix.value.cle) } : null
})
watch([toutes, () => props.ouvrir, charge], ([l]) => {
  if (!charge.value) return
  if (props.ouvrir && choix.value?.id !== props.ouvrir) {
    const x = l.find((y) => y.n.id === props.ouvrir)
    if (x) return (choix.value = { cle: x.s.cle, id: x.n.id })
  }
  if (!courante.value && l.length) choix.value = { cle: l[0].s.cle, id: l[0].n.id }
})
const zone = ref(null)
async function nouvelle() {
  const cle = filtre.value || props.cleParDefaut
  const n = noteVide({ titre: '' })
  notesDe(cle).etat.doc.items.push(n)
  await notesDe(cle).sauver()
  choix.value = { cle, id: n.id }
  await nextTick()
  document.querySelector('.editeur .titre-note')?.focus()
}

// --- Enregistrement automatique (après une courte pause de frappe) ---
let minuterie = null
let aSauver = null
function modifie() {
  const c = courante.value
  if (!c) return
  c.n.modifie = new Date().toISOString()
  aSauver = c.s.cle
  clearTimeout(minuterie)
  minuterie = setTimeout(vider, 700)
}
function vider() {
  clearTimeout(minuterie)
  if (aSauver) notesDe(aSauver).sauver()
  aSauver = null
}
onBeforeUnmount(vider)
watch(choix, vider)

async function supprimer() {
  const c = courante.value
  if (!c) return
  vider()
  choix.value = null
  await notesDe(c.s.cle).supprimer(c.n.id, `Note « ${c.n.titre || 'Sans titre'} » supprimée`)
}
async function deplacer(vers) {
  const c = courante.value
  if (!c || vers === c.s.cle) return
  vider()
  const copie = JSON.parse(JSON.stringify(c.n))
  if (vers === 'general') copie.evenementId = ''
  notesDe(vers).etat.doc.items.push(copie)
  await notesDe(vers).sauver() // d'abord ajouter, ensuite retirer : jamais de perte
  await notesDe(c.s.cle).supprimer(c.n.id)
  choix.value = { cle: vers, id: copie.id }
  toast(`Note déplacée vers ${sourceDe(vers)?.nom || vers}`)
}

// --- Réunion liée ---
const evenement = computed(() => {
  const c = courante.value
  if (!c?.n.evenementId || c.s.cle === 'general') return null
  const p = planningDe(c.s.cle)
  if (!p.etat.charge) p.charger()
  return p.trouver(c.n.evenementId) || { manquant: true }
})
// Rendez-vous de l'agenda lié
const rdv = computed(() => {
  const c = courante.value
  if (!c?.n.agendaId) return null
  if (!agenda.etat.charge) agenda.charger()
  return agenda.trouver(c.n.agendaId) || { manquant: true }
})

// --- Actions → to-do ---
const actions = computed(() => (courante.value ? actionsATransferer(courante.value.n.contenu) : []))
async function versTodo() {
  const c = courante.value
  if (!c || !actions.value.length) return
  if (!taches.charge || !taches.sources[c.s.cle]) await chargerTaches()
  const liste = actions.value
  for (const a of liste) await ajouterTache(c.s.cle, { titre: a.texte, notes: `Issu de la note « ${c.n.titre || 'Sans titre'} » du ${fmtDate(c.n.date)}` })
  c.n.contenu = marquerTransferees(c.n.contenu, liste)
  modifie()
  vider()
  toast(`${liste.length} tâche(s) ajoutée(s) à la to-do${c.s.cle === 'general' ? ' générale' : ' du projet'}`)
}

function imprimer() {
  vider()
  window.print()
}
</script>

<template>
  <div class="notes">
    <aside class="liste no-print">
      <div class="outils">
        <button class="btn primaire" @click="nouvelle">+ Nouvelle note</button>
        <select v-if="plusieurs" v-model="filtre" aria-label="Filtrer par projet">
          <option value="">Toutes les notes</option>
          <option v-for="s in sources" :key="s.cle" :value="s.cle">{{ s.nom }}</option>
        </select>
      </div>
      <input v-model="recherche" type="search" placeholder="Rechercher dans les notes…" aria-label="Rechercher" />
      <p v-if="plusieurs && !filtre" class="small muted aide">Une nouvelle note va dans « {{ sourceDe(cleParDefaut)?.nom }} » ; filtrez sur un projet pour y écrire directement.</p>
      <div v-if="charge && !toutes.length" class="vide small muted">{{ recherche ? 'Aucune note ne correspond.' : 'Aucune note pour l\'instant.' }}</div>
      <button
        v-for="{ n, s } in toutes"
        :key="s.cle + n.id"
        class="item"
        :class="{ actif: choix && choix.id === n.id && choix.cle === s.cle }"
        @click="choix = { cle: s.cle, id: n.id }"
      >
        <div class="ligne1">
          <b>{{ n.epingle ? '📌 ' : '' }}{{ n.titre || 'Sans titre' }}</b>
          <span class="small muted">{{ fmtDate(n.date) }}</span>
        </div>
        <div class="small muted extrait">{{ n.evenementId || n.agendaId ? '🗓 ' : '' }}{{ extrait(n) || '—' }}</div>
        <span v-if="plusieurs" class="source small" :style="{ '--c': s.couleur || 'var(--muted)' }">{{ s.nom }}</span>
      </button>
    </aside>

    <section v-if="courante" class="panneau editeur">
      <div class="entete-note">
        <input v-model="courante.n.titre" class="titre-note" placeholder="Titre de la note" aria-label="Titre" @input="modifie" />
        <input v-model="courante.n.date" type="date" class="date no-print" aria-label="Date" @change="modifie" />
      </div>
      <div class="meta no-print">
        <label class="epingle"><input v-model="courante.n.epingle" type="checkbox" @change="modifie" /> Épinglée en tête</label>
        <label v-if="plusieurs" class="small">
          Rangée dans
          <select :value="courante.s.cle" @change="deplacer($event.target.value)">
            <option v-for="s in sources" :key="s.cle" :value="s.cle">{{ s.nom }}</option>
          </select>
        </label>
        <span v-else class="small muted">{{ courante.s.nom }}</span>
      </div>
      <div v-if="evenement" class="reunion small no-print">
        <template v-if="evenement.manquant">🗓 Compte rendu d'une réunion supprimée du planning.</template>
        <template v-else>
          🗓 Compte rendu de la réunion « {{ evenement.titre }} » du {{ fmtDate(evenement.debut.slice(0, 10)) }}
          <router-link :to="{ path: `/projets/${courante.s.cle}/planning`, query: { evt: evenement.id } }">Voir dans le planning</router-link>
        </template>
      </div>
      <div v-if="rdv" class="reunion small no-print">
        <template v-if="rdv.manquant">🗓 Compte rendu d'un rendez-vous supprimé de l'agenda.</template>
        <template v-else>
          🗓 Compte rendu du rendez-vous « {{ rdv.titre }} » du {{ fmtDate(rdv.debut.slice(0, 10)) }}
          <router-link :to="{ path: '/agenda', query: { evt: rdv.id } }">Voir dans l'agenda</router-link>
        </template>
      </div>
      <p class="print-only muted">{{ courante.s.nom }} · {{ fmtDate(courante.n.date) }}</p>
      <textarea
        ref="zone"
        v-model="courante.n.contenu"
        class="contenu no-print"
        placeholder="Écrivez ici… Pour une réunion : ordre du jour, décisions, puis une rubrique « Actions » avec une ligne « - » par action."
        @input="modifie"
      ></textarea>
      <div class="print-only texte">{{ courante.n.contenu }}</div>
      <div class="pied no-print">
        <span class="small muted">Enregistrement automatique · modifiée le {{ new Date(courante.n.modifie).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) }}</span>
        <span class="espace"></span>
        <button v-if="actions.length" class="btn" title="Chaque ligne « - » de la rubrique Actions devient une tâche" @click="versTodo">Actions → to-do ({{ actions.length }})</button>
        <button class="btn" @click="imprimer">Imprimer</button>
        <button class="btn discret danger" @click="supprimer">Supprimer</button>
      </div>
    </section>
    <section v-else-if="charge" class="panneau editeur vide-editeur no-print">
      <p class="muted">Choisissez une note ou créez-en une.</p>
    </section>
  </div>
</template>

<style scoped>
.notes { display: grid; grid-template-columns: 300px 1fr; gap: 16px; align-items: start; }
.liste { display: flex; flex-direction: column; gap: 6px; position: sticky; top: 0; max-height: calc(100vh - 140px); overflow-y: auto; }
.outils { display: flex; gap: 6px; }
.outils select { flex: 1; min-width: 0; }
.aide { margin: 0 2px 4px; }
.vide { padding: 12px 4px; }
.item { text-align: left; border: 1px solid var(--line); background: var(--panel); border-radius: 8px; padding: 9px 11px; cursor: pointer; font: inherit; color: inherit; display: flex; flex-direction: column; gap: 2px; }
.item:hover { border-color: var(--muted); }
.item.actif { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.ligne1 { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.ligne1 b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ligne1 .small { white-space: nowrap; }
.extrait { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.source { align-self: flex-start; margin-top: 3px; border-left: 3px solid var(--c); padding-left: 6px; color: var(--muted); }
.editeur { padding: 16px 20px; display: flex; flex-direction: column; gap: 10px; min-height: 60vh; }
.entete-note { display: flex; gap: 10px; }
.titre-note { font-size: 19px; font-weight: 700; border-color: transparent; padding-left: 4px; }
.titre-note:hover { border-color: var(--line); }
.date { width: 160px; }
.meta { display: flex; gap: 18px; align-items: center; flex-wrap: wrap; }
.meta select { width: auto; margin-left: 4px; }
.epingle { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; }
.epingle input { width: auto; }
.reunion { background: var(--accent-soft); border-radius: 6px; padding: 7px 10px; }
.reunion a { margin-left: 6px; }
.contenu { flex: 1; min-height: 50vh; resize: vertical; line-height: 1.55; font-size: 14.5px; }
.pied { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.espace { flex: 1; }
.vide-editeur { display: grid; place-items: center; }
.print-only { display: none; }
@media print {
  .notes { display: block; }
  .editeur { border: 0; box-shadow: none; padding: 0; min-height: 0; }
  .titre-note { border: 0; padding: 0; font-size: 20pt; }
  .print-only { display: block; }
  .texte { white-space: pre-wrap; line-height: 1.5; }
}
@media (max-width: 900px) { .notes { grid-template-columns: 1fr; } .liste { position: static; max-height: none; } }
</style>
