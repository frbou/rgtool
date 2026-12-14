<script setup>
import { ref, computed, watch, watchEffect } from 'vue'
import { api } from '../api.js'
import { state, toast, formatPeriode } from '../state.js'
import { lieux, structures, personnes } from '../annuaire.js'
import { programmationDe } from '../programmation.js'
import { smtp, chargerSmtp } from '../emails.js'
import {
  chargerCatalogue, reference, nomRef, materielDe, calculMateriel, puissance, listesLocation, decisionVide, STATUTS,
  avancementEtape, ETAPES, migrerMateriel,
} from '../materiel.js'
import { spectaclesProgrammes } from '../materielProjet.js'
import LocationsMateriel from './LocationsMateriel.vue'
import NotreMateriel from './NotreMateriel.vue'
import InventaireMateriel from './InventaireMateriel.vue'
import RapprochementMateriel from './RapprochementMateriel.vue'

// Onglet Matériel du projet : besoins (fiches techniques des spectacles programmés + ajouts),
// rapprochement avec l'inventaire du lieu, source et statut du manque, listes de location.
const props = defineProps({ projet: Object })
const doc = materielDe(props.projet.id)
const prog = programmationDe(props.projet.id)
chargerCatalogue()
doc.charger()
prog.charger()
if (!lieux.etat.charge) lieux.charger()
if (!structures.etat.charge) structures.charger()
if (!personnes.etat.charge) personnes.charger()
chargerSmtp()

const d = computed(() => doc.etat.doc)
let minuterie = null
const sauver = () => {
  clearTimeout(minuterie)
  minuterie = setTimeout(() => doc.sauver(), 400)
}

// Lieu : celui choisi, sinon le premier lieu du projet
const lieuxProjet = computed(() => (props.projet.lieux || []).map((id) => lieux.trouver(id)).filter(Boolean))
const lieuId = computed({
  get: () => d.value.lieuId || lieuxProjet.value[0]?.id || '',
  set: (v) => {
    d.value.lieuId = v
    sauver()
  },
})
const lieu = computed(() => lieux.trouver(lieuId.value))

// Spectacles programmés (hors contrats annulés)
const spectacles = computed(() => spectaclesProgrammes(prog))
const sansFiche = computed(() => spectacles.value.filter((sp) => !(sp.materiel || []).length))

const calc = computed(() => calculMateriel({ spectacles: spectacles.value, ajouts: d.value.items || [], inventaire: lieu.value?.materiel || [], decisions: d.value.decisions || {} }))
const bes = computed(() => calc.value.bes)
const lignes = computed(() => calc.value.lignes)
const cie = computed(() => calc.value.cie)

// Une décision par ligne en manque (créée avant l'affichage)
watchEffect(() => {
  if (!doc.etat.charge) return
  d.value.decisions ||= {}
  for (const l of lignes.value) if (l.manque && !d.value.decisions[l.refId]) d.value.decisions[l.refId] = decisionVide()
})

// Ajouts du projet (hors fiches techniques)
const ajouts = computed({
  get: () => d.value.items || [],
  set: (v) => {
    d.value.items = v
    sauver()
  },
})
watch(() => JSON.stringify(d.value.items || []), (a, b) => b !== undefined && a !== b && sauver())

// Synthèse
const compte = (e) => lignes.value.filter((l) => l.etat === e).length
const manques = computed(() => lignes.value.filter((l) => l.manque))
const aTraiter = computed(() => manques.value.filter((l) => d.value.decisions?.[l.refId]?.statut !== 'confirme').length)
const watts = computed(() => puissance(bes.value.map((b) => ({ refId: b.refId, qte: b.accueil + b.cie })), reference))
const totalLocation = computed(() =>
  manques.value.reduce((t, l) => {
    const x = d.value.decisions?.[l.refId]
    return t + (x?.source === 'location' && x.prix ? x.prix : 0)
  }, 0),
)

// Listes de location, par loueur
const loueurs = computed(() =>
  structures.etat.doc.items.filter((s) => /loueur|prestataire/i.test(s.type || '')).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
)
const locations = computed(() => listesLocation(lignes.value, d.value.decisions || {}))
const nomLoueur = (id) => structures.trouver(id)?.nom || 'Loueur à choisir'
const emailLoueur = (id) => {
  const st = structures.trouver(id)
  for (const m of st?.membres || []) {
    const p = personnes.trouver(m.personneId)
    if (p?.email) return p.email
  }
  return ''
}
const identite = computed(() => state.config?.identite || {})
function texteLocation(loc) {
  const l = lieu.value
  return [
    'Bonjour,',
    '',
    `Pour le projet « ${props.projet.nom} » (${formatPeriode(props.projet.debut, props.projet.fin)})${l ? `, à ${l.nom}${l.ville ? ' (' + l.ville + ')' : ''}` : ''}, je souhaiterais un devis pour la location de :`,
    '',
    ...loc.lignes.map((x) => `- ${x.qte} × ${nomRef(x.refId)}`),
    '',
    'Merci de me préciser les disponibilités, les conditions de livraison et de retour.',
    '',
    'Bien cordialement,',
    identite.value.nom || '',
    identite.value.telephone || '',
  ].join('\n')
}
const sujetLocation = () => `Demande de devis location — ${props.projet.nom}`
async function copier(loc) {
  await navigator.clipboard.writeText(texteLocation(loc))
  toast('Liste copiée')
}
async function demanderDevis(loc) {
  const m = { a: emailLoueur(loc.loueurId), sujet: sujetLocation(), corps: texteLocation(loc) }
  try {
    if (!m.a) {
      await navigator.clipboard.writeText(m.corps)
      toast("Pas d'e-mail pour ce loueur (ajoutez un contact à sa fiche) : texte copié", 'ok')
      return
    }
    if (smtp.pret) {
      const r = await api.envoyerEmails([m])
      if (!r.resultats?.[0]?.ok) throw new Error(r.resultats?.[0]?.erreur || 'Envoi impossible')
      toast(`Demande envoyée à ${nomLoueur(loc.loueurId)}`)
    } else await api.ouvrirEmail(m)
    // lignes passées « Demandé »
    for (const x of loc.lignes) if (d.value.decisions[x.refId]?.statut === 'a_traiter') d.value.decisions[x.refId].statut = 'demande'
    sauver()
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
const imprimer = () => window.print()
// Équivalences : proposées par RG, acceptées (ou non) après accord avec la compagnie
function accepter(refId, p) {
  const x = (d.value.decisions[refId] ||= decisionVide())
  x.equivalents = [...(x.equivalents || []).filter((e) => e.refId !== p.refId), { refId: p.refId, qte: p.qte + ((x.equivalents || []).find((e) => e.refId === p.refId)?.qte || 0) }]
  sauver()
}
function retirerEquivalent(refId, eqId) {
  const x = d.value.decisions[refId]
  if (!x) return
  x.equivalents = (x.equivalents || []).filter((e) => e.refId !== eqId)
  sauver()
}
const nbPropositions = computed(() => lignes.value.filter((l) => l.propositions.length).length)
// Sous-onglets : besoins / locations (réception, retour) / notre matériel (chargement, retour)
const VUES = [{ v: 'besoins', label: 'Besoins' }, { v: 'locations', label: 'Locations', flux: 'loc' }, { v: 'notre', label: 'Notre matériel', flux: 'prod' }]
const vue = ref(VUES.some((x) => x.v === localStorage.getItem('rg-materiel-vue')) ? localStorage.getItem('rg-materiel-vue') : 'besoins')
watch(vue, (v) => localStorage.setItem('rg-materiel-vue', v))
const mouv = computed(() => calc.value.mouv)
// Ancien format (1.62 : étapes communes, matériel des compagnies pointé) converti à l'ouverture
watch(() => doc.etat.charge, (ok) => { if (ok && migrerMateriel(d.value)) doc.sauver() }, { immediate: true })
const nbLignes = (flux) => mouv.value.filter((m) => m.origine === flux).length
const ecarts = (flux) => ETAPES.filter((e) => e.flux === flux).reduce((t, e) => t + avancementEtape(mouv.value, d.value.pointages || {}, e.v).ecarts, 0)
const libelleStatut = (v) => STATUTS.find((s) => s.v === v)?.label || v
</script>

<template>
  <div class="materiel-projet">
    <nav class="vues no-print">
      <button v-for="x in VUES" :key="x.v" :class="{ actif: vue === x.v }" @click="vue = x.v">
        {{ x.label }}<template v-if="x.flux"><span v-if="ecarts(x.flux)" class="compte rouge" title="écarts">{{ ecarts(x.flux) }}</span><span v-else-if="nbLignes(x.flux)" class="compte">{{ nbLignes(x.flux) }}</span></template>
      </button>
    </nav>
    <LocationsMateriel v-if="vue === 'locations' && doc.etat.charge" :d="d" :mouv="mouv" :projet="projet" @sauver="sauver" />
    <NotreMateriel v-else-if="vue === 'notre' && doc.etat.charge" :d="d" :mouv="mouv" :projet="projet" @sauver="sauver" />
    <template v-else>
    <div class="panneau">
      <div class="tete">
        <h2>Matériel</h2>
        <label v-if="lieuxProjet.length > 1" class="choix-lieu">Lieu
          <select v-model="lieuId"><option v-for="l in lieuxProjet" :key="l.id" :value="l.id">{{ l.nom }}</option></select>
        </label>
        <span v-else-if="lieu" class="muted">Lieu : <router-link :to="`/lieux/${lieu.id}`">{{ lieu.nom }}</router-link></span>
        <span class="espace"></span>
        <button class="btn no-print" @click="imprimer">Imprimer</button>
      </div>
      <p v-if="!lieuxProjet.length" class="alerte small">Aucun lieu dans le projet (onglet Infos) : tout le matériel apparaît manquant.</p>
      <p v-else-if="lieu && !(lieu.materiel || []).length" class="alerte small">
        {{ lieu.nom }} n'a pas d'inventaire : <router-link :to="`/lieux/${lieu.id}`">remplissez-le ou importez sa liste</router-link> pour savoir ce qui est sur place.
      </p>
      <p v-if="!spectacles.length" class="small muted">Aucun spectacle programmé : ajoutez du matériel ci-dessous, ou programmez un spectacle (onglet Programmation) dont la fiche technique matériel est remplie.</p>
      <p v-for="sp in sansFiche" :key="sp.id" class="small muted">« {{ sp.titre }} » n'a pas de fiche technique matériel (Répertoire → Compagnies et groupes → le spectacle).</p>

      <div v-if="lignes.length || cie.length" class="resume">
        <span class="etat ok">✓ {{ compte('ok') }} sur place</span>
        <span v-if="compte('equiv')" class="etat equiv">≈ {{ compte('equiv') }} équivalent(s) accepté(s)</span>
        <span v-if="nbPropositions" class="etat propose">{{ nbPropositions }} équivalence(s) possible(s) à valider</span>
        <span class="etat partiel">⚠ {{ compte('partiel') }} partiel(s)</span>
        <span class="etat manque">✕ {{ compte('manque') }} manquant(s)</span>
        <span v-if="manques.length" class="muted">· {{ aTraiter }} manque(s) non confirmé(s)</span>
        <span v-if="watts" class="muted">· puissance : {{ (watts / 1000).toLocaleString('fr-FR') }} kW</span>
        <span v-if="totalLocation" class="muted">· location : {{ totalLocation.toLocaleString('fr-FR') }} € HT</span>
      </div>
      <RapprochementMateriel v-if="doc.etat.charge" :lignes="lignes" :cie="cie" :decisions="d.decisions || {}" :loueurs="loueurs" @changer="sauver" @accepter="accepter" @retirer="retirerEquivalent" />
      <p v-if="manques.length && !loueurs.length" class="small muted no-print">Pour choisir un loueur, créez sa fiche dans Répertoire → Compagnies et groupes, type « Loueur / prestataire ».</p>
    </div>

    <div v-if="locations.length" class="panneau">
      <h3>Demandes de location</h3>
      <div v-for="loc in locations" :key="loc.loueurId" class="location">
        <div class="tete">
          <b>{{ nomLoueur(loc.loueurId) }}</b>
          <span class="small muted">{{ loc.lignes.length }} référence(s) · {{ [...new Set(loc.lignes.map((x) => libelleStatut(d.decisions[x.refId]?.statut)))].join(', ') }}</span>
          <span class="espace"></span>
          <button class="btn discret no-print" @click="copier(loc)">Copier</button>
          <button v-if="loc.loueurId" class="btn no-print" @click="demanderDevis(loc)">✉︎ Demander un devis</button>
        </div>
        <ul class="small">
          <li v-for="x in loc.lignes" :key="x.refId">{{ x.qte }} × {{ nomRef(x.refId) }}<span v-if="x.prix" class="muted"> — {{ x.prix.toLocaleString('fr-FR') }} € HT</span></li>
        </ul>
      </div>
    </div>

    <div class="panneau no-print">
      <h3>Ajouts du projet</h3>
      <p class="small muted">Matériel demandé en plus des fiches techniques (accueil, réception, conférence…). Compté dans les besoins ci-dessus.</p>
      <InventaireMateriel v-if="doc.etat.charge" v-model="ajouts" vide="Aucun ajout." />
    </div>
    </template>
  </div>
</template>

<style scoped>
.materiel-projet { display: flex; flex-direction: column; gap: 14px; }
.tete { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
.tete h2 { margin: 0; }
.espace { flex: 1; }
.choix-lieu { display: flex; gap: 6px; align-items: center; font-weight: 600; font-size: 13px; }
.choix-lieu select { width: auto; }
.resume { display: flex; gap: 14px; flex-wrap: wrap; align-items: center; margin: 8px 0 12px; font-size: 13.5px; font-weight: 600; }
.etat.ok { color: #2e7d4f; }
.etat.equiv { color: #2e6f9e; }
.etat.propose { color: #b7791f; font-weight: 500; }
.etat.partiel { color: #b7791f; }
.etat.manque { color: var(--danger, #c0392b); }
.location { border-top: 1px solid var(--line); padding-top: 10px; margin-top: 10px; }
.location ul { margin: 4px 0 0; padding-left: 20px; }
h3 { margin: 0 0 6px; }
.vues { display: flex; gap: 4px; border-bottom: 1px solid var(--line); }
.vues button { background: none; border: 0; border-bottom: 2px solid transparent; padding: 8px 14px; font: inherit; color: var(--muted); cursor: pointer; margin-bottom: -1px; }
.vues button.actif { color: inherit; border-bottom-color: var(--accent); font-weight: 600; }
.vues .compte { margin-left: 6px; font-size: 11px; background: var(--line); border-radius: 9px; padding: 1px 6px; }
.vues .compte.rouge { background: var(--danger, #c0392b); color: #fff; }
</style>
