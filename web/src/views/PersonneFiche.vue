<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { state, toast, formatPeriode } from '../state.js'
import {
  personnes, personneVide, nomComplet, etatHabilitation, CATEGORIES, STATUTS_PERSONNE,
  agrege, chargerEquipesAgregees, totalCachets, euros, lieux, structures, structuresDe, NIVEAUX, niveauMetier, horsRepertoire, fonctionsMembre } from '../annuaire.js'
import { nouvelId } from '../collection.js'
import { garderModifications } from '../garde.js'
import BarreEnregistrer from '../components/BarreEnregistrer.vue'
import { agregePlanning, chargerPlanningsAgreges } from '../planning.js'
import { ics, telecharger, nomFichier } from '../exports.js'

const props = defineProps({ id: String })
const router = useRouter()
const estNouveau = computed(() => props.id === 'nouveau')

const original = ref(null)
const f = ref(null)
const introuvable = ref(false)

async function charger() {
  introuvable.value = false
  if (!personnes.etat.charge) await personnes.charger()
  let p
  if (estNouveau.value) p = personneVide()
  else {
    p = personnes.trouver(props.id)
    if (!p) {
      introuvable.value = true
      return
    }
    p = { ...personneVide(), ...JSON.parse(JSON.stringify(p)) }
  }
  original.value = JSON.parse(JSON.stringify(p))
  f.value = p
  chargerEquipesAgregees()
}
watch(() => props.id, charger, { immediate: true })

const modifie = computed(() => f.value && JSON.stringify(f.value) !== JSON.stringify(original.value))

async function enregistrer() {
  if (!f.value.nom.trim() && !f.value.prenom.trim()) {
    toast('Indiquez au moins un nom ou un prénom.', 'erreur')
    return
  }
  const p = JSON.parse(JSON.stringify(f.value))
  if (estNouveau.value) p.id = nouvelId('per')
  await personnes.remplacer(p)
  original.value = JSON.parse(JSON.stringify(p))
  f.value = JSON.parse(JSON.stringify(p))
  toast('Fiche enregistrée')
  if (estNouveau.value) router.replace(`/annuaire/${p.id}`)
}
function annuler() {
  f.value = JSON.parse(JSON.stringify(original.value))
}
// Membre de compagnie hors répertoire → fiche ordinaire du répertoire
async function versRepertoire() {
  delete f.value.compagnie
  await enregistrer()
}
const compagnieRattachee = computed(() => (horsRepertoire(original.value) ? structures.trouver(original.value.compagnie) : null))
garderModifications(modifie, enregistrer)

function basculerMetier(m) {
  const i = f.value.metiers.indexOf(m)
  if (i >= 0) {
    f.value.metiers.splice(i, 1)
    if (f.value.niveaux) delete f.value.niveaux[m]
  } else f.value.metiers.push(m)
}
// Niveau par métier : confirmé (par défaut) ou occasionnel
function changerNiveau(m, v) {
  f.value.niveaux ||= {}
  if (v === 'occasionnel') f.value.niveaux[m] = 'occasionnel'
  else delete f.value.niveaux[m]
}
function ajouterHabilitation() {
  f.value.habilitations.push({ type: state.config.listes.habilitations[0] || '', detail: '', obtention: '', expiration: '' })
}

// Affectations de cette personne sur tous les projets
const affectations = computed(() => {
  const out = []
  for (const s of agrege.equipes) {
    for (const a of s.doc.items || []) {
      if (a.personneId === props.id) out.push({ a, s })
    }
  }
  return out.sort((x, y) => (y.a.debut || y.s.debut || '').localeCompare(x.a.debut || x.s.debut || ''))
})

async function supprimer() {
  if (affectations.value.length) {
    toast("Cette personne est affectée à des projets : retirez-la d'abord des équipes.", 'erreur')
    return
  }
  if (compagnies.value.length) {
    toast(`Cette personne est membre de ${compagnies.value.length} compagnie(s) ou groupe(s) : retirez-la d'abord.`, 'erreur')
    return
  }
  if (lieuxContact.value.length) {
    toast(`Cette personne est contact de ${lieuxContact.value.length} lieu(x) : retirez-la d'abord.`, 'erreur')
    return
  }
  if (!confirm(`Supprimer définitivement la fiche de ${nomComplet(original.value)} ?`)) return
  original.value = f.value // évite l'avertissement « non enregistré »
  await personnes.supprimer(props.id, 'Fiche supprimée')
  router.push('/annuaire')
}

if (!lieux.etat.charge) lieux.charger()
if (!structures.etat.charge) structures.charger()
const compagnies = computed(() => structuresDe(props.id).map((st) => ({ st, role: fonctionsMembre(st.membres.find((m) => m.personneId === props.id)).join(' · ') })))

const lieuxContact = computed(() =>
  lieux.etat.doc.items.flatMap((l) => (l.contacts || []).filter((c) => c.personneId === props.id).map((c) => ({ l, fonction: c.fonction }))),
)

async function exporterAgenda() {
  await chargerPlanningsAgreges()
  const evts = agregePlanning.sources
    .filter((s) => s.statut !== 'Archivé')
    .flatMap((s) => (s.doc.items || []).filter((e) => (e.convoques || []).includes(props.id)).map((e) => ({ e, projet: s })))
  if (!evts.length) return toast("Aucune convocation à exporter pour cette personne.", 'erreur')
  const nom = nomComplet(original.value)
  telecharger(`agenda-${nomFichier(nom)}.ics`, ics(`RG — ${nom}`, evts, personnes.etat.doc.items), 'text/calendar')
  toast(`${evts.length} convocation(s) exportée(s)`)
}

const LIBELLES_ETAT = { expiree: 'Expirée', bientot: 'À renouveler', ok: '' }
</script>

<template>
  <div v-if="introuvable" class="panneau vide">
    <p>Cette fiche n'existe pas (ou plus).</p>
    <router-link to="/annuaire" class="btn">Retour au répertoire</router-link>
  </div>

  <form v-else-if="f" @submit.prevent="enregistrer">
    <div class="entete">
      <div>
        <router-link v-if="compagnieRattachee" :to="`/compagnies/${compagnieRattachee.id}`" class="small muted retour">← {{ compagnieRattachee.nom }}</router-link>
        <router-link v-else to="/annuaire" class="small muted retour">← Répertoire</router-link>
        <h1>{{ estNouveau ? 'Nouvelle personne' : nomComplet(original) }}</h1>
        <p v-if="original && horsRepertoire(original)" class="small muted hors-rep">
          Membre de {{ compagnieRattachee?.nom || 'sa compagnie' }}, hors répertoire : cette fiche n'apparaît que dans la compagnie.
          <button type="button" class="btn discret mini" @click="versRepertoire">Ajouter au répertoire</button>
        </p>
      </div>
      <div v-if="!estNouveau" class="outils">
        <button type="button" class="btn" title="Fichier .ics à importer dans Calendrier, Google Agenda, Outlook…" @click="exporterAgenda">Agenda (.ics)</button>
        <button type="button" class="btn danger" @click="supprimer">Supprimer</button>
      </div>
    </div>

    <section class="panneau">
      <h2>Identité</h2>
      <div class="grille">
        <label class="champ"><span>Prénom</span><input v-model="f.prenom" autofocus /></label>
        <label class="champ"><span>Nom</span><input v-model="f.nom" /></label>
        <label class="champ">
          <span>Catégorie</span>
          <select v-model="f.categorie"><option v-for="c in CATEGORIES" :key="c">{{ c }}</option></select>
        </label>
        <label class="champ">
          <span>Statut</span>
          <select v-model="f.statut"><option v-for="s in STATUTS_PERSONNE" :key="s">{{ s }}</option></select>
        </label>
        <label class="champ"><span>Téléphone</span><input v-model="f.telephone" type="tel" /></label>
        <label class="champ"><span>E-mail</span><input v-model="f.email" type="email" /></label>
        <label class="champ"><span>Ville</span><input v-model="f.ville" /></label>
      </div>
      <div class="champ metiers">
        <span>Métiers</span>
        <div class="puces">
          <button
            v-for="m in state.config.listes.metiers"
            :key="m"
            type="button"
            class="puce"
            :class="{ choisie: f.metiers.includes(m) }"
            @click="basculerMetier(m)"
          >{{ m }}</button>
        </div>
        <div v-if="f.metiers.length" class="niveaux">
          <span class="small muted">Niveau (utilisé pour classer les techniciens dans les Affectations) :</span>
          <div v-for="m in f.metiers" :key="m" class="niveau">
            <span>{{ m }}</span>
            <div class="bascule-niveau" role="group" :aria-label="'Niveau en ' + m">
              <button v-for="n in NIVEAUX" :key="n.v" type="button" :class="{ actif: niveauMetier(f, m) === n.v }" @click="changerNiveau(m, n.v)">{{ n.label }}</button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="panneau">
      <div class="titre-bloc">
        <h2>Habilitations et formations</h2>
        <button type="button" class="btn" @click="ajouterHabilitation">+ Ajouter</button>
      </div>
      <p v-if="!f.habilitations.length" class="muted small">Aucune habilitation renseignée. Les dates d'expiration déclenchent des alertes {{ state.config.regles.alerteHabilitationJours }} jours avant.</p>
      <table v-else class="liste edit">
        <thead><tr><th>Type</th><th>Précision (niveau, n°…)</th><th>Obtenue le</th><th>Expire le</th><th></th><th></th></tr></thead>
        <tbody>
          <tr v-for="(h, i) in f.habilitations" :key="i">
            <td>
              <select v-model="h.type" aria-label="Type">
                <option v-for="t in state.config.listes.habilitations" :key="t">{{ t }}</option>
                <option v-if="h.type && !state.config.listes.habilitations.includes(h.type)">{{ h.type }}</option>
              </select>
            </td>
            <td><input v-model="h.detail" aria-label="Précision" placeholder="Ex. B1V-BR-BC / H0V" /></td>
            <td><input v-model="h.obtention" type="date" aria-label="Obtenue le" /></td>
            <td><input v-model="h.expiration" type="date" aria-label="Expire le" /></td>
            <td><span v-if="etatHabilitation(h) !== 'ok'" class="etat" :class="etatHabilitation(h)">{{ LIBELLES_ETAT[etatHabilitation(h)] }}</span></td>
            <td><button type="button" class="btn discret danger" aria-label="Supprimer" @click="f.habilitations.splice(i, 1)">✕</button></td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="panneau">
      <h2>Infos pratiques</h2>
      <div class="grille">
        <label class="champ"><span>Cachet brut habituel (€)</span><input v-model.number="f.tarif.cachetBrut" type="number" min="0" step="0.01" /></label>
        <label class="champ"><span>Tarif journalier HT (€, prestataire)</span><input v-model.number="f.tarif.journalierHT" type="number" min="0" step="0.01" /></label>
        <label class="champ"><span>Régime alimentaire</span><input v-model="f.regimeAlimentaire" placeholder="Ex. végétarien" /></label>
        <label class="champ"><span>Contact d'urgence</span><input v-model="f.urgence.nom" placeholder="Nom, lien" /></label>
        <label class="champ"><span>Téléphone d'urgence</span><input v-model="f.urgence.telephone" type="tel" /></label>
        <label class="champ large"><span>Notes</span><textarea v-model="f.notes" rows="3"></textarea></label>
      </div>
    </section>

    <section v-if="compagnies.length" class="panneau">
      <h2>Compagnies et groupes</h2>
      <ul class="lieux-contact">
        <li v-for="x in compagnies" :key="x.st.id"><router-link :to="`/compagnies/${x.st.id}`">{{ x.st.nom }}</router-link> <span class="muted small">{{ x.role }}</span></li>
      </ul>
    </section>

    <section v-if="lieuxContact.length" class="panneau">
      <h2>Contact dans les lieux</h2>
      <ul class="lieux-contact">
        <li v-for="x in lieuxContact" :key="x.l.id"><router-link :to="`/lieux/${x.l.id}`">{{ x.l.nom }}</router-link> <span class="muted small">{{ x.fonction }}</span></li>
      </ul>
    </section>

    <section v-if="!estNouveau" class="panneau">
      <h2>Projets</h2>
      <p v-if="!affectations.length" class="muted small">Pas encore affecté(e) à un projet. Les affectations se font dans l'onglet Équipe d'un projet.</p>
      <table v-else class="liste">
        <thead><tr><th>Projet</th><th>Fonction</th><th>Période</th><th>Cachets</th></tr></thead>
        <tbody>
          <tr v-for="{ a, s } in affectations" :key="s.cle + a.id">
            <td><span class="pt" :style="{ background: s.couleur }"></span><router-link :to="`/projets/${s.cle}/equipe`">{{ s.nom }}</router-link> <span class="small muted">{{ s.statut }}</span></td>
            <td>{{ a.fonction }}</td>
            <td class="small">{{ formatPeriode(a.debut || s.debut, a.fin || s.fin) }}</td>
            <td class="small">{{ totalCachets(a).nombre }} · {{ euros(totalCachets(a).brut) }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <BarreEnregistrer :visible="modifie || estNouveau" @annuler="estNouveau ? router.push('/annuaire') : annuler()" />
  </form>
</template>

<style scoped>
.hors-rep { margin: 4px 0 0; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.entete { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 16px; }
.outils { display: flex; gap: 8px; }
.retour { text-decoration: none; display: inline-block; margin-bottom: 4px; }
.metiers { margin-top: 14px; }
.niveaux { margin-top: 10px; display: flex; flex-direction: column; gap: 4px; }
.niveau { display: flex; justify-content: space-between; align-items: center; gap: 10px; max-width: 460px; padding: 3px 0; border-top: 1px solid var(--line); }
.bascule-niveau { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.bascule-niveau button { border: 0; background: var(--panel); color: var(--muted); padding: 3px 10px; font: inherit; font-size: 12.5px; cursor: pointer; }
.bascule-niveau button + button { border-left: 1px solid var(--line); }
.bascule-niveau button.actif { background: var(--ink); color: var(--bg); }
.puces { display: flex; flex-wrap: wrap; gap: 6px; }
.puce { border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 99px; padding: 4px 12px; font: inherit; font-size: 13px; cursor: pointer; }
.puce.choisie { background: var(--accent); border-color: var(--accent); color: #fff; }
.titre-bloc { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.titre-bloc h2 { margin: 0; }
table.edit td, table.edit th { border: 0; padding: 4px 6px 4px 0; }
.etat { font-size: 11.5px; font-weight: 600; padding: 2px 8px; border-radius: 99px; white-space: nowrap; }
.etat.expiree { background: #fbe4e1; color: var(--err); }
.etat.bientot { background: #fbf0dc; color: var(--warn); }
.lieux-contact { margin: 0; padding-left: 18px; }
.pt { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
</style>
