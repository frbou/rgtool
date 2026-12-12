<script setup>
import { computed, onMounted, ref } from 'vue'
import DisposIphone from './DisposIphone.vue'
import { isoLocal, toast } from '../state.js'
import { personnes, nomComplet, lieux } from '../annuaire.js'
import { opportunites, opportuniteVide, ETAPES, TYPES_OPPORTUNITE, euros } from '../bureau.js'
import OpportuniteEditeur from './OpportuniteEditeur.vue'
import NouveauProjet from './NouveauProjet.vue'

// Prospection, booking, avant-projets : une colonne par étape (glisser une carte pour la changer d'étape).
const props = defineProps({ ouvrir: String }) // id d'une piste à ouvrir (lien depuis la synthèse)
onMounted(async () => {
  if (!personnes.etat.charge) personnes.charger()
  if (!lieux.etat.charge) lieux.charger()
  if (!opportunites.etat.charge) await opportunites.charger()
  const o = props.ouvrir && opportunites.trouver(props.ouvrir)
  if (o) edition.value = JSON.parse(JSON.stringify(o))
})
const type = ref('')
const recherche = ref('')
const voirSansSuite = ref(false)
const edition = ref(null)
const conversion = ref(null) // opportunité à transformer en projet
const auj = isoLocal()

const filtrees = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  return opportunites.etat.doc.items.filter(
    (o) =>
      (!type.value || o.type === type.value) &&
      (!q || [o.titre, o.organisme, o.notes, o.prochaineAction, o.contactId ? nomComplet(personnes.trouver(o.contactId)) : ''].join(' ').toLowerCase().includes(q)),
  )
})
const colonnes = computed(() =>
  ETAPES.filter((e) => voirSansSuite.value || e.v !== 'perdu').map((e) => {
    const cartes = filtrees.value
      .filter((o) => o.etape === e.v)
      .sort((a, b) => (a.relance || '9999').localeCompare(b.relance || '9999') || b.maj.localeCompare(a.maj))
    return { ...e, cartes, total: cartes.reduce((t, o) => t + (Number(o.montant) || 0), 0) }
  }),
)
const nbSansSuite = computed(() => filtrees.value.filter((o) => o.etape === 'perdu').length)

function nouvelle() {
  edition.value = opportuniteVide({ type: type.value || 'Prospection' })
}
function enregistrer(o) {
  if (opportunites.trouver(o.id)) opportunites.remplacer(o)
  else opportunites.ajouter(o)
  edition.value = null
}
function supprimer(id) {
  opportunites.supprimer(id, `Piste « ${opportunites.trouver(id)?.titre || ''} » supprimée`)
  edition.value = null
}

// Glisser-déposer entre colonnes
const glisse = ref('')
const survol = ref('')
function deposer(etape) {
  const o = opportunites.trouver(glisse.value)
  if (o && o.etape !== etape) opportunites.modifier(o.id, { etape, maj: new Date().toISOString() })
  glisse.value = ''
  survol.value = ''
}

// Conversion en projet
function creerProjet(o) {
  enregistrer(o)
  conversion.value = o
}
function projetCree(p) {
  const o = opportunites.trouver(conversion.value.id)
  if (o) opportunites.modifier(o.id, { projetId: p.id, etape: 'gagne', maj: new Date().toISOString() })
  toast(`Projet « ${p.nom} » créé et relié à la piste`)
}
// Le projet reprend la période couverte par les dates en option
const initialProjet = computed(() => {
  const o = conversion.value
  if (!o) return null
  const d = (o.datesOption || []).filter((x) => x.debut)
  const debut = d.map((x) => x.debut).sort()[0] || ''
  const fin = d.map((x) => (x.fin && x.fin >= x.debut ? x.fin : x.debut)).sort().at(-1) || ''
  return { nom: o.titre, structure: o.organisme, ...(debut ? { debut, fin } : {}) }
})
const resumeDates = (o) => {
  const d = (o.datesOption || []).filter((x) => x.debut).sort((a, b) => a.debut.localeCompare(b.debut))
  if (!d.length) return ''
  const f = (x) => (x.fin && x.fin > x.debut ? `${fmt(x.debut)} → ${fmt(x.fin)}` : fmt(x.debut))
  return f(d[0]) + (d.length > 1 ? ` (+${d.length - 1})` : '')
}
const fmt = (d) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
</script>

<template>
  <div class="opportunites">
    <div class="barre">
      <button class="btn primaire" @click="nouvelle">+ Nouvelle piste</button>
      <div class="bascule">
        <button :class="{ actif: !type }" @click="type = ''">Tout</button>
        <button v-for="t in TYPES_OPPORTUNITE" :key="t" :class="{ actif: type === t }" @click="type = t">{{ t }}</button>
      </div>
      <input v-model="recherche" type="search" placeholder="Rechercher…" aria-label="Rechercher" class="recherche" />
      <label v-if="nbSansSuite || voirSansSuite" class="case small"><input v-model="voirSansSuite" type="checkbox" /> Sans suite ({{ nbSansSuite }})</label>
      <span class="espace-iphone"></span>
      <DisposIphone />
    </div>

    <div v-if="opportunites.etat.charge && !opportunites.etat.doc.items.length" class="panneau vide">
      <p>Aucune piste pour l'instant.</p>
      <p class="small">Notez ici vos prospections, propositions de booking et avant-projets : contact, échanges, relances. Une piste confirmée devient un projet en un clic.</p>
      <button class="btn primaire" @click="nouvelle">+ Nouvelle piste</button>
    </div>

    <div v-else class="colonnes">
      <section
        v-for="c in colonnes"
        :key="c.v"
        class="colonne"
        :class="{ survol: survol === c.v }"
        @dragover.prevent="survol = c.v"
        @dragleave="survol === c.v && (survol = '')"
        @drop.prevent="deposer(c.v)"
      >
        <header :style="{ '--c': c.couleur }">
          <b>{{ c.label }}</b> <span class="muted small">{{ c.cartes.length }}</span>
          <div v-if="c.total" class="small muted">{{ euros(c.total) }}</div>
        </header>
        <article
          v-for="o in c.cartes"
          :key="o.id"
          class="carte"
          draggable="true"
          @dragstart="glisse = o.id"
          @dragend="glisse = ''; survol = ''"
          @click="edition = JSON.parse(JSON.stringify(o))"
        >
          <div class="haut"><span class="type small">{{ o.type }}</span><span v-if="o.projetId" class="small lie" title="Projet créé">📁</span></div>
          <b class="titre">{{ o.titre }}</b>
          <div v-if="o.organisme || o.contactId" class="small muted">{{ [o.organisme, o.contactId ? nomComplet(personnes.trouver(o.contactId)) : ''].filter(Boolean).join(' · ') }}</div>
          <div v-if="resumeDates(o)" class="small dates">▨ {{ resumeDates(o) }}</div>
          <div v-if="o.prochaineAction" class="small action">→ {{ o.prochaineAction }}</div>
          <div class="bas small">
            <span v-if="o.relance" class="relance" :class="{ retard: o.relance < auj, jour: o.relance === auj }">⏰ {{ o.relance === auj ? "aujourd'hui" : fmt(o.relance) }}</span>
            <span v-if="o.montant" class="muted">{{ euros(o.montant) }}</span>
          </div>
        </article>
        <p v-if="!c.cartes.length" class="small muted vide-col">—</p>
      </section>
    </div>

    <OpportuniteEditeur v-if="edition" :key="edition.id" :opportunite="edition" @enregistrer="enregistrer" @supprimer="supprimer" @creer-projet="creerProjet" @fermer="edition = null" />
    <NouveauProjet v-if="conversion" :initial="initialProjet" @cree="projetCree" @fermer="conversion = null" />
  </div>
</template>

<style scoped>
.barre { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
.bascule { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.bascule button { border: 0; background: var(--panel); color: var(--ink); padding: 7px 12px; font: inherit; cursor: pointer; }
.bascule button + button { border-left: 1px solid var(--line); }
.bascule button.actif { background: var(--ink); color: var(--bg); }
.recherche { width: 220px; margin-left: auto; }
.case { display: inline-flex; gap: 6px; align-items: center; }
.case input { width: auto; }
.colonnes { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(220px, 1fr); gap: 10px; overflow-x: auto; padding-bottom: 8px; align-items: start; }
.colonne { background: var(--soft); border-radius: 10px; padding: 8px; min-height: 120px; border: 2px dashed transparent; }
.colonne.survol { border-color: var(--accent); }
.colonne header { border-top: 3px solid var(--c); padding: 6px 4px 8px; }
.carte { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; margin-bottom: 8px; cursor: pointer; display: flex; flex-direction: column; gap: 3px; }
.carte:hover { border-color: var(--accent); }
.haut { display: flex; justify-content: space-between; }
.type { text-transform: uppercase; letter-spacing: 0.04em; font-size: 10.5px; color: var(--muted); font-weight: 700; }
.titre { line-height: 1.25; }
.action { color: var(--ink); }
.dates { color: var(--accent); font-weight: 600; }
.bas { display: flex; justify-content: space-between; gap: 6px; margin-top: 2px; }
.relance { font-weight: 600; }
.relance.retard { color: var(--err); }
.relance.jour { color: var(--warn); }
.vide-col { text-align: center; }
.espace-iphone { flex: 1; }
</style>
