<script setup>
import { computed, ref, watch } from 'vue'
import { api } from '../api.js'
import { isoLocal, toast, marquerEcriture, ajouterJours } from '../state.js'
import { personnes, lieux, equipeDe, nomComplet, CATEGORIES, structures } from '../annuaire.js'
import { planningDe } from '../planning.js'
import { logistiqueDe } from '../logistique.js'
import { construireFeuille } from '../feuilles.js'
import { programmationDe, convocables, spectaclesProgrammes } from '../programmation.js'
import FeuilleRoute from './FeuilleRoute.vue'

const props = defineProps({ projet: Object })
const emit = defineEmits(['maj'])

const planning = computed(() => planningDe(props.projet.id))
const equipe = computed(() => equipeDe(props.projet.id))
const logi = computed(() => logistiqueDe(props.projet.id))
const prog = computed(() => programmationDe(props.projet.id))
const pret = ref(false)

const variante = ref('technique')
const du = ref('')
const au = ref('')
const selection = ref([])
const selectionCies = ref([])
const textes = ref({ infosTechniques: '', infosArtistiques: '', notes: '' })
// Une feuille par jour (projets sur plusieurs jours), mémorisé sur ce poste
const parJour = ref(localStorage.getItem('rg-fdr-par-jour') !== 'non')
watch(parJour, (v) => localStorage.setItem('rg-fdr-par-jour', v ? 'oui' : 'non'))
const plusieursJours = computed(() => au.value > du.value)

watch(
  () => props.projet.id,
  async () => {
    pret.value = false
    await Promise.all([
      planning.value.charger(),
      equipe.value.charger(),
      prog.value.charger(),
      structures.etat.charge ? null : structures.charger(),
      logi.value.charger(),
      personnes.etat.charge ? null : personnes.charger(),
      lieux.etat.charge ? null : lieux.charger(),
    ])
    // Période par défaut : dates du projet, sinon étendue du planning
    const dates = planning.value.etat.doc.items.map((e) => e.debut.slice(0, 10)).sort()
    du.value = props.projet.debut || dates[0] || isoLocal()
    au.value = props.projet.fin || dates.at(-1) || du.value
    if (dates.length) {
      if (dates[0] < du.value) du.value = dates[0]
      if (dates.at(-1) > au.value) au.value = dates.at(-1)
    }
    const fr = props.projet.feuilleRoute || {}
    textes.value = { infosTechniques: fr.infosTechniques || '', infosArtistiques: fr.infosArtistiques || '', notes: fr.notes || '' }
    selection.value = convoques.value.map((x) => x.p.id)
    selectionCies.value = compagniesProjet.value.map((c) => c.id)
    pret.value = true
  },
  { immediate: true },
)

// Personnel embauché + personnes accueillies des spectacles programmés
const lignesEquipe = computed(() => convocables(equipe.value.etat.doc.items, prog.value.etat.doc.items))
// Membres convoqués au moins une fois sur la période
const convoques = computed(() => {
  const ids = new Set(
    planning.value.etat.doc.items
      .filter((e) => e.debut.slice(0, 10) >= du.value && e.debut.slice(0, 10) <= au.value)
      .flatMap((e) => e.convoques || []),
  )
  return lignesEquipe.value
    .filter((x) => ids.has(x.p.id))
    .sort((a, b) => CATEGORIES.indexOf(a.p.categorie) - CATEGORIES.indexOf(b.p.categorie) || nomComplet(a.p).localeCompare(nomComplet(b.p), 'fr'))
})

const compagniesProjet = computed(() => {
  const ids = new Set([...(props.projet.structures || []), ...spectaclesProgrammes(prog.value.etat.doc.items).map((x) => x.st.id)])
  return [...ids].map((id) => structures.trouver(id)).filter(Boolean)
})

const projetAffiche = computed(() => ({ ...props.projet, feuilleRoute: { ...(props.projet.feuilleRoute || {}), ...textes.value } }))
const version = computed(() => props.projet.feuilleRoute?.version || { numero: 1, date: '' })

// Feuilles de la période ; en mode « par jour », chaque feuille est déclinée
// pour chaque jour de la période où elle a au moins un événement.
const feuilles = computed(() => {
  const toutes = feuillesPeriode(du.value, au.value)
  if (!parJour.value || !plusieursJours.value) return toutes.map((x) => ({ ...x, du: du.value, au: au.value }))
  const out = []
  for (let j = du.value, n = 0; j <= au.value && n < 366; j = ajouterJours(j, 1), n++) {
    for (const x of feuillesPeriode(j, j)) if (x.f.jours.length) out.push({ ...x, dest: x.cle, cle: x.cle + '/' + j, du: j, au: j })
  }
  // Regroupées par destinataire, dans l'ordre des jours
  const ordre = toutes.map((x) => x.cle)
  return out.sort((a, b) => ordre.indexOf(a.dest) - ordre.indexOf(b.dest) || a.du.localeCompare(b.du))
})

function feuillesPeriode(du, au) {
  if (!pret.value) return []
  const base = {
    projet: projetAffiche.value,
    du,
    au,
    evenements: planning.value.etat.doc.items,
    equipe: lignesEquipe.value,
    programmation: prog.value.etat.doc.items,
    logistique: logi.value.etat.doc,
  }
  if (variante.value === 'compagnie')
    return compagniesProjet.value
      .filter((c) => selectionCies.value.includes(c.id))
      .map((c) => ({ cle: c.id, f: construireFeuille({ ...base, variante: 'compagnie', structure: c }) }))
  if (variante.value !== 'nominative') return [{ cle: variante.value, f: construireFeuille({ ...base, variante: variante.value }) }]
  return convoques.value
    .filter((x) => selection.value.includes(x.p.id))
    .map((x) => ({ cle: x.p.id, f: construireFeuille({ ...base, variante: 'nominative', personne: x.p }) }))
}

// --- Textes et version, enregistrés dans projet.json ---
const textesModifies = computed(() => {
  const fr = props.projet.feuilleRoute || {}
  return ['infosTechniques', 'infosArtistiques', 'notes'].some((k) => (fr[k] || '') !== textes.value[k])
})
async function sauverProjet(feuilleRoute, message) {
  try {
    const p = await api.saveProjet({ ...props.projet, feuilleRoute })
    marquerEcriture()
    emit('maj', p)
    toast(message)
  } catch (e) {
    toast(e.status === 409 ? 'Projet modifié ailleurs : rechargez la page.' : e.message, 'erreur')
  }
}
const enregistrerTextes = () => sauverProjet({ ...(props.projet.feuilleRoute || {}), ...textes.value }, 'Textes enregistrés')
const nouvelleVersion = () =>
  sauverProjet(
    { ...(props.projet.feuilleRoute || {}), ...textes.value, version: { numero: (version.value.numero || 1) + (version.value.date ? 1 : 0), date: new Date().toISOString() } },
    'Nouvelle version datée',
  )

function imprimer() {
  if (!feuilles.value.length) return toast('Aucune feuille à imprimer.', 'erreur')
  window.print()
}
</script>

<template>
  <div class="fdr">
    <div class="panneau reglages no-print">
      <div class="ligne">
        <div class="variantes">
          <button :class="{ actif: variante === 'technique' }" @click="variante = 'technique'">Technique</button>
          <button :class="{ actif: variante === 'artistique' }" @click="variante = 'artistique'">Artistique</button>
          <button :class="{ actif: variante === 'nominative' }" @click="variante = 'nominative'">Nominatives</button>
          <button :class="{ actif: variante === 'compagnie' }" @click="variante = 'compagnie'">Par compagnie</button>
        </div>
        <label class="periode">Du <input v-model="du" type="date" /> au <input v-model="au" type="date" :min="du" /></label>
        <label v-if="plusieursJours" class="par-jour"><input v-model="parJour" type="checkbox" /> Une feuille par jour</label>
        <span class="espace"></span>
        <span class="small muted">Version {{ version.numero }}<template v-if="version.date"> du {{ new Date(version.date).toLocaleDateString('fr-FR') }}</template></span>
        <button class="btn" title="Incrémente le numéro et date la feuille d'aujourd'hui" @click="nouvelleVersion">Nouvelle version</button>
        <button class="btn primaire" @click="imprimer">Imprimer / PDF</button>
      </div>

      <div v-if="variante === 'nominative'" class="selection">
        <span class="lbl">Une feuille par personne ({{ selection.length }}/{{ convoques.length }})</span>
        <button class="btn discret mini" @click="selection = convoques.map((x) => x.p.id)">Tous</button>
        <button class="btn discret mini" @click="selection = []">Aucun</button>
        <div class="noms">
          <label v-for="x in convoques" :key="x.p.id" class="nom" :class="{ coche: selection.includes(x.p.id) }">
            <input v-model="selection" type="checkbox" :value="x.p.id" /> {{ nomComplet(x.p) }}
          </label>
        </div>
        <p v-if="!convoques.length" class="small muted">Personne n'est convoqué sur cette période (onglet Planning).</p>
      </div>

      <div v-if="variante === 'compagnie'" class="selection">
        <span class="lbl">Une feuille par compagnie / groupe ({{ selectionCies.length }}/{{ compagniesProjet.length }})</span>
        <div class="noms">
          <label v-for="c in compagniesProjet" :key="c.id" class="nom" :class="{ coche: selectionCies.includes(c.id) }">
            <input v-model="selectionCies" type="checkbox" :value="c.id" /> {{ c.nom }}
          </label>
        </div>
        <p v-if="!compagniesProjet.length" class="small muted">Aucune compagnie liée au projet : ajoutez-en dans l'onglet Infos.</p>
      </div>

      <details class="textes">
        <summary>Textes libres des feuilles <span v-if="textesModifies" class="modif">non enregistrés</span></summary>
        <div class="grille">
          <label class="champ large"><span>Informations générales (toutes les feuilles)</span><textarea v-model="textes.notes" rows="2" placeholder="Ex. port du badge obligatoire, parking réservé…"></textarea></label>
          <label class="champ"><span>Infos techniques</span><textarea v-model="textes.infosTechniques" rows="5" placeholder="Pré-implantation, matériel fourni, fournisseurs…"></textarea></label>
          <label class="champ"><span>Infos artistiques</span><textarea v-model="textes.infosArtistiques" rows="5" placeholder="Loges, costumes, maquillage, échauffement…"></textarea></label>
        </div>
        <div class="actions"><button class="btn primaire" :disabled="!textesModifies" @click="enregistrerTextes">Enregistrer les textes</button></div>
      </details>
    </div>

    <p v-if="pret && feuilles.length && feuilles.some((x) => !x.f.entete.length)" class="panneau aide-spectacle no-print">
      Ni spectacle ni compagnie sur ces feuilles : programmez le spectacle dans l'onglet <b>Programmation</b> (ou liez la compagnie dans <b>Infos</b>), son titre et sa compagnie s'afficheront sous le nom du projet.
    </p>
    <p v-if="pret && !feuilles.length" class="panneau vide no-print">Aucune feuille à afficher : cochez au moins une personne, ou vérifiez la période.</p>
    <div class="apercu">
      <FeuilleRoute v-for="x in feuilles" :key="x.cle" :f="x.f" :projet="projetAffiche" :du="x.du" :au="x.au" :version="version" />
    </div>
  </div>
</template>

<style scoped>
.reglages { margin-bottom: 18px; }
.ligne { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.variantes { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.variantes button { border: 0; background: var(--panel); color: var(--ink); padding: 7px 14px; font: inherit; cursor: pointer; }
.variantes button + button { border-left: 1px solid var(--line); }
.variantes button.actif { background: var(--ink); color: var(--bg); }
.periode { display: flex; align-items: center; gap: 6px; color: var(--muted); font-size: 13px; }
.periode input { width: 150px; }
.espace { flex: 1; }
.par-jour { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; cursor: pointer; }
.par-jour input { width: auto; margin: 0; }
.selection { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 10px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.lbl { font-size: 12.5px; font-weight: 600; color: var(--muted); }
.mini { font-size: 12px; padding: 3px 8px; }
.noms { display: flex; flex-wrap: wrap; gap: 6px; width: 100%; }
.nom { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 99px; padding: 3px 10px 3px 6px; cursor: pointer; font-size: 13px; }
.nom input { width: auto; margin: 0; }
.nom.coche { border-color: var(--accent); background: var(--accent-soft); }
.textes { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 10px; }
.textes summary { cursor: pointer; font-weight: 600; font-size: 13.5px; }
.textes .grille { margin-top: 10px; }
.modif { color: var(--warn); font-weight: 500; font-size: 12px; margin-left: 6px; }
.aide-spectacle { margin-bottom: 14px; font-size: 13.5px; color: var(--muted); }
.apercu { background: var(--soft); border-radius: 8px; padding: 20px 0; }
</style>
