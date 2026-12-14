<script setup>
import { ref, computed, watch } from 'vue'
import { toast } from '../state.js'
import { structures, personnes } from '../annuaire.js'
import { reference, MODES_LOCATION, parLoueur, trierParFamille, avancementEtape, pointer, toutConforme, ETAPES } from '../materiel.js'
import { ecartsVersMainCourante } from '../materielProjet.js'
import LignePointage from './LignePointage.vue'

// Locations : un écran Livraison et un écran Retour au loueur ; une fiche par loueur (transport, dates, contact)
// et, pour chaque ligne, Bon / Manquant / Problème-abîmé. Bons imprimables.
const props = defineProps({ d: Object, mouv: Array, projet: Object })
const emit = defineEmits(['sauver'])
const sauver = () => emit('sauver')

const ECRANS = ETAPES.filter((e) => e.flux === 'loc')
const etape = ref(ECRANS.some((e) => e.v === localStorage.getItem('rg-materiel-loc')) ? localStorage.getItem('rg-materiel-loc') : 'reception')
watch(etape, (v) => localStorage.setItem('rg-materiel-loc', v))
const libelle = computed(() => ECRANS.find((e) => e.v === etape.value).label)

const groupes = computed(() => parLoueur(props.mouv).map((g) => ({ ...g, lignes: trierParFamille(g.lignes, reference) })))
const nomLoueur = (id) => (id ? structures.trouver(id)?.nom || 'Loueur' : 'Loueur à choisir')
const contact = (id) => {
  const st = structures.trouver(id)
  for (const m of st?.membres || []) {
    const p = personnes.trouver(m.personneId)
    if (p?.telephone || p?.email) return [`${p.prenom || ''} ${p.nom || ''}`.trim(), p.telephone, p.email].filter(Boolean).join(' · ')
  }
  return ''
}
const fiche = (id) => props.d.locations?.[id] || { mode: 'livre', reception: '', retour: '', note: '' }
function regler(id, champ, v) {
  ;(props.d.locations ||= {})[id] = { ...fiche(id), [champ]: v }
  sauver()
}
const date = (s) => (s ? new Date(s + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) : '')
const pt = () => props.d.pointages || {}
const av = (lignes, e = etape.value) => avancementEtape(lignes, pt(), e)
const tous = computed(() => props.mouv.filter((m) => m.origine === 'loc'))

function saisir(m, valeur) {
  pointer(props.d, m, etape.value, valeur)
  sauver()
}
function tout(g) {
  if (toutConforme(props.d, g.lignes, etape.value)) sauver()
}
async function versMainCourante(g) {
  const n = await ecartsVersMainCourante(props.projet, pt(), etape.value, g.lignes)
  if (n) toast(`${n} écart(s) noté(s) dans la main courante`)
}
const imprimer = () => window.print()
</script>

<template>
  <div class="locations">
    <p v-if="!groupes.length" class="panneau small muted">Aucune location : dans l'onglet Besoins, choisissez « Location » comme source d'un manque et le loueur.</p>
    <template v-else>
      <div class="barre no-print">
        <div class="ecrans">
          <button v-for="x in ECRANS" :key="x.v" :class="{ actif: etape === x.v }" @click="etape = x.v">
            {{ x.label }}
            <span class="small" :class="av(tous, x.v).ecarts ? 'rouge' : av(tous, x.v).faites === av(tous, x.v).total ? 'vert' : 'muted'">{{ av(tous, x.v).faites }}/{{ av(tous, x.v).total }}<template v-if="av(tous, x.v).ecarts"> · {{ av(tous, x.v).ecarts }} écart(s)</template></span>
          </button>
        </div>
        <span class="espace"></span>
        <button class="btn" @click="imprimer">Imprimer les bons de {{ libelle.toLowerCase() }}</button>
      </div>

      <section v-for="g in groupes" :key="g.loueurId" class="panneau loueur">
        <div class="tete">
          <h3>{{ libelle }} — {{ nomLoueur(g.loueurId) }}</h3>
          <span v-if="contact(g.loueurId)" class="small muted">{{ contact(g.loueurId) }}</span>
          <span class="espace"></span>
          <span class="small muted print-only">{{ projet.nom }}</span>
        </div>
        <p v-if="!g.loueurId" class="alerte small no-print">Choisissez le loueur de ces lignes dans l'onglet Besoins.</p>
        <div class="reglages">
          <label>Transport
            <select :value="fiche(g.loueurId).mode" @change="regler(g.loueurId, 'mode', $event.target.value)">
              <option v-for="x in MODES_LOCATION" :key="x.v" :value="x.v">{{ x.label }}</option>
            </select>
          </label>
          <label v-if="etape === 'reception'">{{ fiche(g.loueurId).mode === 'enlevement' ? 'Enlèvement' : 'Livraison' }} le
            <input type="date" :value="fiche(g.loueurId).reception" @change="regler(g.loueurId, 'reception', $event.target.value)" />
          </label>
          <label v-else>Retour le
            <input type="date" :value="fiche(g.loueurId).retour" @change="regler(g.loueurId, 'retour', $event.target.value)" />
          </label>
          <label class="large">Note
            <input :value="fiche(g.loueurId).note" placeholder="horaires, quai, n° de commande…" @change="regler(g.loueurId, 'note', $event.target.value.trim())" />
          </label>
        </div>
        <p class="print-only small">{{ etape === 'reception' ? (fiche(g.loueurId).mode === 'enlevement' ? 'Enlèvement' : 'Livraison') + ' le ' + (date(fiche(g.loueurId).reception) || '………') : 'Retour le ' + (date(fiche(g.loueurId).retour) || '………') }}<template v-if="fiche(g.loueurId).note"> · {{ fiche(g.loueurId).note }}</template></p>

        <table class="liste">
          <thead><tr><th>Matériel</th><th class="n">{{ etape === 'rendu' ? 'À rendre' : 'Attendu' }}</th><th>État</th><th>Détail</th><th class="no-print"></th></tr></thead>
          <tbody>
            <LignePointage v-for="m in g.lignes" :key="m.cle" :m="m" :pointages="pt()" :etape="etape" @pointer="saisir(m, $event)" />
          </tbody>
        </table>
        <div class="pied no-print">
          <button v-if="av(g.lignes).faites < av(g.lignes).total" class="btn discret" @click="tout(g)">Tout le reste est bon ({{ av(g.lignes).total - av(g.lignes).faites }})</button>
          <span class="small muted">{{ av(g.lignes).faites }}/{{ av(g.lignes).total }} pointée(s)<template v-if="av(g.lignes).manquants"> · {{ av(g.lignes).manquants }} manquant(s)</template><template v-if="av(g.lignes).abimes"> · {{ av(g.lignes).abimes }} abîmé(s)</template></span>
          <span class="espace"></span>
          <button v-if="av(g.lignes).ecarts" class="btn discret" @click="versMainCourante(g)">Écarts → main courante</button>
        </div>
        <div class="signatures print-only"><span>{{ etape === 'reception' ? 'Reçu' : 'Rendu' }} le ……… par ………</span><span>Signature du loueur ………</span></div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.locations { display: flex; flex-direction: column; gap: 14px; }
.barre, .tete, .pied { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.tete { margin-bottom: 8px; }
.tete h3 { margin: 0; }
.espace { flex: 1; }
.ecrans { display: flex; gap: 6px; }
.ecrans button { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 8px 16px; border: 1px solid var(--line); border-radius: 8px; background: var(--card, none); cursor: pointer; font: inherit; color: inherit; font-weight: 600; }
.ecrans button.actif { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.reglages { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.reglages label { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--muted); }
.reglages select, .reglages input { width: auto; font-size: 13px; padding: 4px 6px; }
.reglages .large { flex: 1; min-width: 200px; }
.reglages .large input { width: 100%; }
.n { text-align: right; width: 80px; white-space: nowrap; }
.pied { margin-top: 8px; }
.vert { color: #2e7d4f; font-weight: 600; }
.rouge { color: var(--danger, #c0392b); font-weight: 600; }
.loueur { break-inside: avoid; }
.signatures { display: none; justify-content: space-between; margin-top: 18px; font-size: 13px; }
.print-only { display: none; }
@media print {
  .print-only { display: block; }
  span.print-only { display: inline; }
  .signatures { display: flex; }
  .reglages { display: none; }
}
</style>
