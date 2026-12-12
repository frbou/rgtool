<script setup>
import { computed, onMounted, ref } from 'vue'
import { isoLocal, ajouterJours, state } from '../state.js'
import { personnes, nomComplet, lieux } from '../annuaire.js'
import { nouvelId } from '../collection.js'
import { TYPES_OPPORTUNITE, ETAPES, occupationsPeriode } from '../bureau.js'
import { agregePlanning, chargerPlanningsAgreges } from '../planning.js'
import ChoixPersonne from './ChoixPersonne.vue'

// Fiche d'une opportunité : suivi des échanges, prochaine action, conversion en projet.
const props = defineProps({ opportunite: Object })
const emit = defineEmits(['enregistrer', 'supprimer', 'creerProjet', 'fermer'])
const o = ref(JSON.parse(JSON.stringify(props.opportunite)))
o.value.datesOption ||= []
onMounted(() => agregePlanning.charge || chargerPlanningsAgreges())

// Dates en option : pré-positionnées dans le planning général et l'agenda (hachurées)
function ajouterDates() {
  const der = o.value.datesOption.at(-1)
  o.value.datesOption.push({ id: nouvelId('opt'), debut: der ? ajouterJours(der.fin || der.debut, 1) : '', fin: '', libelle: '' })
}
const retirerDates = (d) => (o.value.datesOption = o.value.datesOption.filter((x) => x.id !== d.id))
const occupe = (d) => occupationsPeriode(d.debut, d.fin, agregePlanning.sources, o.value.id)
const nouveau = !props.opportunite.titre
const contact = computed(() => (o.value.contactId ? personnes.trouver(o.value.contactId) : null))
const projetLie = computed(() => state.projets.find((p) => p.id === o.value.projetId))

// Échanges (appels, mails, rendez-vous) : du plus récent au plus ancien
const echange = ref('')
function ajouterEchange() {
  if (!echange.value.trim()) return
  o.value.echanges = [{ id: nouvelId('ech'), date: isoLocal(), texte: echange.value.trim() }, ...(o.value.echanges || [])]
  echange.value = ''
  if (o.value.etape === 'a_contacter') o.value.etape = 'contacte'
}
const retirerEchange = (x) => (o.value.echanges = o.value.echanges.filter((y) => y.id !== x.id))
const relanceDans = (n) => (o.value.relance = ajouterJours(isoLocal(), n))

function enregistrer() {
  if (!o.value.titre.trim()) return
  o.value.titre = o.value.titre.trim()
  o.value.maj = new Date().toISOString()
  emit('enregistrer', o.value)
}
const fmt = (d) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')" @keydown.esc="emit('fermer')">
    <form class="modale large" @submit.prevent="enregistrer">
      <h2>{{ nouveau ? 'Nouvelle piste' : o.titre }}</h2>
      <div class="grille">
        <label class="champ large"><span>Intitulé</span><input v-model="o.titre" required autofocus placeholder="Ex. Saison 2027 — Théâtre de la Croix-Rousse" /></label>
        <label class="champ"><span>Type</span><select v-model="o.type"><option v-for="t in TYPES_OPPORTUNITE" :key="t">{{ t }}</option></select></label>
        <label class="champ"><span>Étape</span><select v-model="o.etape"><option v-for="e in ETAPES" :key="e.v" :value="e.v">{{ e.label }}</option></select></label>
        <label class="champ"><span>Organisme (client, lieu, compagnie…)</span><input v-model="o.organisme" /></label>
        <div class="champ">
          <span>Contact</span>
          <div v-if="contact" class="contact">
            <router-link :to="`/annuaire/${contact.id}`">{{ nomComplet(contact) }}</router-link>
            <span class="small muted">{{ [contact.telephone, contact.email].filter(Boolean).join(' · ') }}</span>
            <button type="button" class="btn discret mini" aria-label="Retirer le contact" @click="o.contactId = ''">✕</button>
          </div>
          <ChoixPersonne v-else categorie="Production" libelle="Choisir dans le répertoire…" @choisir="o.contactId = $event" />
        </div>
        <label class="champ"><span>Lieu</span>
          <select v-model="o.lieuId"><option value="">—</option><option v-for="l in lieux.etat.doc.items" :key="l.id" :value="l.id">{{ l.nom }}</option></select>
        </label>
        <label class="champ"><span>Dates (en clair)</span><input v-model="o.dates" placeholder="Ex. mars 2027, 3 dates" /></label>
        <label class="champ"><span>Montant estimé (€ HT)</span><input v-model="o.montant" type="number" min="0" step="50" /></label>
        <label class="champ large"><span>Prochaine action</span><input v-model="o.prochaineAction" placeholder="Ex. rappeler après leur CA, envoyer le devis" /></label>
        <div class="champ">
          <span>Relance le</span>
          <input v-model="o.relance" type="date" />
          <span class="raccourcis small">
            <button type="button" class="btn discret mini" @click="relanceDans(7)">+1 sem.</button>
            <button type="button" class="btn discret mini" @click="relanceDans(14)">+2 sem.</button>
            <button type="button" class="btn discret mini" @click="relanceDans(30)">+1 mois</button>
          </span>
        </div>
      </div>

      <h3>Dates en option <span class="small muted">— visibles, hachurées, dans le planning général et l'agenda</span></h3>
      <div v-for="d in o.datesOption" :key="d.id" class="option">
        <div class="ligne-option">
          <input v-model="d.debut" type="date" aria-label="Du" />
          <span>→</span>
          <input v-model="d.fin" type="date" :min="d.debut || undefined" aria-label="Au (facultatif)" />
          <input v-model="d.libelle" class="libelle" placeholder="Ex. montage + 2 représentations" aria-label="Libellé" />
          <button type="button" class="btn discret mini" aria-label="Retirer ces dates" @click="retirerDates(d)">✕</button>
        </div>
        <div v-for="(x, i) in occupe(d)" :key="i" class="small conflit">⚠ {{ x.genre === 'projet' ? `Déjà pris : ${x.nom} (${x.n} événement(s))` : `Autre option : ${x.nom}` }}</div>
      </div>
      <button type="button" class="btn small" @click="ajouterDates">+ Ajouter des dates</button>
      <div class="ajout-echange">
        <input v-model="echange" placeholder="Ex. appel avec la directrice : intéressée, attend le budget" @keydown.enter.prevent="ajouterEchange" />
        <button type="button" class="btn" :disabled="!echange.trim()" @click="ajouterEchange">Noter</button>
      </div>
      <div v-for="x in o.echanges" :key="x.id" class="echange">
        <span class="small muted date">{{ fmt(x.date) }}</span>
        <span class="txt">{{ x.texte }}</span>
        <button type="button" class="btn discret mini" aria-label="Retirer" @click="retirerEchange(x)">✕</button>
      </div>
      <p v-if="!o.echanges?.length" class="small muted">Aucun échange noté.</p>

      <label class="champ large notes"><span>Notes</span><textarea v-model="o.notes" rows="3"></textarea></label>

      <div class="actions">
        <button v-if="!nouveau" type="button" class="btn discret danger" @click="emit('supprimer', o.id)">Supprimer</button>
        <span class="espace"></span>
        <router-link v-if="projetLie" :to="`/projets/${projetLie.id}`" class="btn">Ouvrir le projet</router-link>
        <button v-else type="button" class="btn" title="Créer le projet à partir de cette piste (étape « Confirmé »)" :disabled="!o.titre.trim()" @click="emit('creerProjet', o)">Créer le projet</button>
        <button type="button" class="btn" @click="emit('fermer')">Annuler</button>
        <button class="btn primaire" :disabled="!o.titre.trim()">Enregistrer</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.modale.large { width: min(760px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; }
h3 { margin: 18px 0 8px; font-size: 14px; }
.contact { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding-top: 6px; }
.raccourcis { display: flex; gap: 4px; margin-top: 2px; }
.mini { padding: 2px 6px; font-size: 12px; }
.ajout-echange { display: flex; gap: 8px; margin-bottom: 8px; }
.echange { display: flex; gap: 10px; align-items: baseline; padding: 5px 0; border-top: 1px solid var(--line); }
.echange .date { white-space: nowrap; min-width: 90px; }
.echange .txt { flex: 1; white-space: pre-wrap; }
.notes { margin-top: 14px; }
.ligne-option { display: flex; gap: 6px; align-items: center; margin-bottom: 4px; }
.ligne-option input[type='date'] { width: 150px; }
.ligne-option .libelle { flex: 1; }
.conflit { color: var(--warn); margin: 0 0 4px 4px; font-weight: 600; }
.actions { align-items: center; }
.espace { flex: 1; }
</style>
