<script setup>
import { computed, ref, watch } from 'vue'
import { formatPeriode, toast } from '../state.js'
import { lieux } from '../annuaire.js'
import { personnes, equipeDe, nomComplet, CATEGORIES, structures } from '../annuaire.js'
import { planningDe, horsTravail, fmtHeureCourt, nomLieuEvenement } from '../planning.js'
import { nouvelId, avecAnnulation } from '../collection.js'
import {
  logistiqueDe, MODES_TRANSPORT, TYPES_CHAMBRE, nuits, personnesTransport, personnesHebergement, chambreDe, POSTES_VHR, libelleCharge,
} from '../logistique.js'
import SelectionMembres from './SelectionMembres.vue'
import { programmationDe, convocables, spectaclesProgrammes } from '../programmation.js'

const props = defineProps({ projet: Object })
const logi = computed(() => logistiqueDe(props.projet.id))
const equipe = computed(() => equipeDe(props.projet.id))
const planning = computed(() => planningDe(props.projet.id))
const prog = computed(() => programmationDe(props.projet.id))

watch(
  () => props.projet.id,
  () =>
    Promise.all([
      logi.value.charger(),
      equipe.value.charger(),
      planning.value.charger(),
      prog.value.charger(),
      personnes.etat.charge ? null : personnes.charger(),
      structures.etat.charge ? null : structures.charger(),
      lieux.etat.charge ? null : lieux.charger(),
    ]),
  { immediate: true },
)

// Personnel embauché + personnes accueillies des spectacles programmés
const lignesEquipe = computed(() => convocables(equipe.value.etat.doc.items, prog.value.etat.doc.items))
const nom = (pid) => nomComplet(personnes.trouver(pid))
const fmtJour = (iso) => (iso ? new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }) : '')
const fmtH = (h) => {
  if (!h) return ''
  const [H, M] = h.split(':')
  return M === '00' ? `${Number(H)} h` : `${Number(H)} h ${M}`
}

// --- Pour qui : tout, l'équipe du projet, ou un spectacle accueilli ---
const pour = ref('tout') // 'tout' | 'equipe' | id de l'entrée de programmation
watch(() => props.projet.id, () => (pour.value = 'tout'))
const programmes = computed(() => spectaclesProgrammes(prog.value.etat.doc.items))
const titreProg = (x) => (x.sp ? `${x.sp.titre} — ${x.st.nom}` : x.st.nom)
const progPar = (id) => programmes.value.find((x) => x.prog.id === id)
const progChoisi = computed(() => (pour.value !== 'tout' && pour.value !== 'equipe' ? progPar(pour.value) : null))
const libellePour = (progId) => (progId ? (progPar(progId) ? titreProg(progPar(progId)) : 'Spectacle retiré') : 'Équipe')
const visible = (x) => pour.value === 'tout' || (pour.value === 'equipe' ? !x.progId : x.progId === pour.value)
const nb = (id) => ['transports', 'hebergements'].reduce((s, l) => s + (logi.value.etat.doc[l] || []).filter((x) => (id ? x.progId === id : !x.progId)).length, 0)

// Personnes proposées dans les fiches : celles du spectacle, sinon tout le monde
const accueillisDe = (progId) => new Set(progPar(progId)?.prog.accueillis || [])
function lignesPour(progId, dejaChoisis = []) {
  if (!progId) return lignesEquipe.value
  const ids = accueillisDe(progId)
  return lignesEquipe.value.filter((x) => ids.has(x.p.id) || dejaChoisis.includes(x.p.id))
}

const transports = computed(() =>
  [...(logi.value.etat.doc.transports || [])].filter(visible).sort((a, b) => `${a.date}${a.heureDepart}`.localeCompare(`${b.date}${b.heureDepart}`)),
)
const hebergements = computed(() => [...(logi.value.etat.doc.hebergements || [])].filter(visible).sort((a, b) => (a.arrivee || '').localeCompare(b.arrivee || '')))

// --- Édition (modales) ---
const edTransport = ref(null)
const edHeb = ref(null)

function nouveauTransport() {
  edTransport.value = { id: '', progId: progChoisi.value?.prog.id || '', date: props.projet.debut || '', heureDepart: '08:00', depart: '', arrivee: '', heureArrivee: '', mode: 'Camion', vehicule: '', reference: '', conducteurId: '', passagers: [], notes: '' }
}
function nouvelHebergement() {
  edHeb.value = { id: '', progId: progChoisi.value?.prog.id || '', nom: '', adresse: '', telephone: '', arrivee: props.projet.debut || '', depart: props.projet.fin || '', reference: '', petitDejeuner: '', chambres: [], notes: '' }
}
const copie = (x) => JSON.parse(JSON.stringify(x))

function enregistrer(liste, objet, prefixe) {
  const l = logi.value.etat.doc[liste]
  if (!objet.id) {
    objet.id = nouvelId(prefixe)
    l.push(objet)
  } else {
    const i = l.findIndex((x) => x.id === objet.id)
    l.splice(i, 1, objet)
  }
  logi.value.sauver()
}
function supprimer(liste, id, libelle) {
  const doc = logi.value
  const l = () => doc.etat.doc[liste]
  const t = libelle.replace(/^(ce|cet|cette) /, '')
  avecAnnulation(l, doc.sauver, `${t[0].toUpperCase() + t.slice(1)} supprimé`, () => {
    const i = l().findIndex((x) => x.id === id)
    if (i >= 0) l().splice(i, 1)
    return doc.sauver()
  })
}
function validerTransport() {
  const t = edTransport.value
  if (!t.date) return toast('La date est obligatoire.', 'erreur')
  enregistrer('transports', copie(t), 'trp')
  edTransport.value = null
}
function validerHeb() {
  const h = edHeb.value
  if (!h.nom.trim()) return toast("Le nom de l'hébergement est obligatoire.", 'erreur')
  if (h.arrivee && h.depart && h.depart < h.arrivee) return toast("La date de départ est avant l'arrivée.", 'erreur')
  enregistrer('hebergements', copie(h), 'heb')
  edHeb.value = null
}
function ajouterChambre() {
  edHeb.value.chambres.push({ id: nouvelId('ch'), type: 'Single', occupants: [] })
}
// Une personne ne peut être que dans une chambre de l'hébergement
const dejaLoges = (h, chambre) => (h.chambres || []).filter((c) => c !== chambre).flatMap((c) => c.occupants)
function remplirSingles() {
  // Personnes du spectacle rattaché, sinon le personnel embauché
  const loges = new Set(personnesHebergement(edHeb.value))
  const candidats = edHeb.value.progId ? lignesPour(edHeb.value.progId) : lignesEquipe.value.filter((x) => !x.accueilli)
  for (const x of candidats) {
    if (!loges.has(x.p.id)) edHeb.value.chambres.push({ id: nouvelId('ch'), type: 'Single', occupants: [x.p.id] })
  }
}

// --- Restauration : repas du planning, avec couverts et régimes ---
// Repas visibles : ceux du spectacle (ou de ses convives), ceux de l'équipe, ou tous
function repasVisible(e) {
  if (pour.value === 'tout') return true
  const embauches = new Set(equipe.value.etat.doc.items.map((a) => a.personneId))
  if (pour.value === 'equipe') return (e.convoques || []).some((id) => embauches.has(id)) || (!e.spectacleId && !(e.convoques || []).length)
  const x = progChoisi.value
  const ids = accueillisDe(pour.value)
  return (x?.sp && e.spectacleId === x.sp.id) || (x && e.structureId === x.st.id) || (e.convoques || []).some((id) => ids.has(id))
}
const repas = computed(() =>
  planning.value.etat.doc.items
    .filter((e) => horsTravail(e) && e.debut && repasVisible(e))
    .sort((a, b) => a.debut.localeCompare(b.debut))
    .map((e) => {
      const ids = pour.value !== 'tout' && pour.value !== 'equipe' ? accueillisDe(pour.value) : null
      const convives = (e.convoques || []).filter((id) => !ids || ids.has(id)).map((id) => personnes.trouver(id)).filter(Boolean)
      const regimes = {}
      for (const p of convives) if (p.regimeAlimentaire) regimes[p.regimeAlimentaire] = (regimes[p.regimeAlimentaire] || 0) + 1
      return { e, couverts: convives.length, regimes }
    }),
)
const totalCouverts = computed(() => repas.value.reduce((s, r) => s + r.couverts, 0))
const nomLieu = (id) => (id ? lieux.trouver(id)?.nom || '' : '')

// --- Récapitulatif par personne ---
const recap = computed(() =>
  lignesEquipe.value
    .filter((x) => pour.value === 'tout' || (pour.value === 'equipe' ? !x.accueilli : accueillisDe(pour.value).has(x.p.id)))
    .map(({ a, p }) => {
    const jours = new Set(
      planning.value.etat.doc.items.filter((e) => (e.convoques || []).includes(p.id) && !horsTravail(e)).map((e) => e.debut.slice(0, 10)),
    )
    // tous les voyages / hébergements, quel que soit le rattachement
    const trs = (logi.value.etat.doc.transports || []).filter((t) => personnesTransport(t).includes(p.id)).sort((x, y) => (x.date || '').localeCompare(y.date || ''))
    const hebs = (logi.value.etat.doc.hebergements || []).filter((h) => personnesHebergement(h).includes(p.id))
    const n = hebs.reduce((s, h) => s + nuits(h), 0)
    return { a, p, jours: jours.size, transports: trs, hebergements: hebs, nuits: n, regime: p.regimeAlimentaire }
  }),
)
</script>

<template>
  <div class="logistique">
    <div class="pour no-print">
      <button :class="{ actif: pour === 'tout' }" @click="pour = 'tout'">Tout</button>
      <button :class="{ actif: pour === 'equipe' }" @click="pour = 'equipe'">Équipe <span class="n">{{ nb('') || '' }}</span></button>
      <button v-for="x in programmes" :key="x.prog.id" :class="{ actif: pour === x.prog.id }" @click="pour = x.prog.id">
        {{ x.sp?.titre || x.st.nom }} <span class="small muted">{{ x.sp ? x.st.nom : '' }}</span> <span class="n">{{ nb(x.prog.id) || '' }}</span>
      </button>
    </div>
    <p v-if="!programmes.length" class="small muted rappel">Les spectacles de l'onglet <router-link :to="`/projets/${projet.id}/programmation`">Programmation</router-link> apparaîtront ici pour gérer leurs VHR séparément.</p>

    <!-- Spectacle choisi : prise en charge prévue au contrat et besoins de la compagnie -->
    <section v-if="progChoisi" class="panneau contrat">
      <h2>{{ titreProg(progChoisi) }}</h2>
      <div class="postes">
        <div v-for="[k, lib] in POSTES_VHR" :key="k">
          <span class="lbl">{{ lib }}</span>
          <span :class="{ cie: progChoisi.prog.frais?.[k]?.charge === 'Compagnie' }">{{ libelleCharge(progChoisi.prog.frais?.[k]?.charge) }}</span>
        </div>
      </div>
      <p class="small muted">{{ (progChoisi.prog.accueillis || []).length }} personne(s) accueillie(s). Prise en charge réglée dans l'onglet <router-link :to="`/projets/${projet.id}/programmation`">Programmation</router-link>. Tout ce qui est saisi ici figure sur la feuille de route de la compagnie.</p>
    </section>

    <!-- Voyages -->
    <section class="panneau">
      <div class="titre-bloc">
        <h2>Voyages</h2>
        <button class="btn" @click="nouveauTransport">+ Voyage</button>
      </div>
      <p v-if="!transports.length" class="muted small">Camion décor, voitures, trains… avec conducteur et passagers.</p>
      <table v-else class="liste">
        <thead><tr><th>Départ</th><th>Trajet</th><th>Mode</th><th>Conducteur</th><th>Passagers</th><th></th></tr></thead>
        <tbody>
          <tr v-for="t in transports" :key="t.id" class="cliquable" @click="edTransport = copie(t)">
            <td class="nowrap"><b>{{ fmtJour(t.date) }}</b><div class="small muted">{{ fmtH(t.heureDepart) }}</div><div v-if="pour === 'tout'" class="etiquette">{{ libellePour(t.progId) }}</div></td>
            <td>{{ t.depart || '?' }} → {{ t.arrivee || '?' }}<div v-if="t.heureArrivee" class="small muted">arrivée {{ fmtH(t.heureArrivee) }}</div></td>
            <td>{{ t.mode }}<div class="small muted">{{ [t.vehicule, t.reference].filter(Boolean).join(' · ') }}</div></td>
            <td>{{ t.conducteurId ? nom(t.conducteurId) : '—' }}</td>
            <td class="small">{{ (t.passagers || []).map(nom).join(', ') || '—' }}</td>
            <td class="actions"><button class="btn discret danger" aria-label="Supprimer" @click.stop="supprimer('transports', t.id, 'ce voyage')">✕</button></td>
          </tr>
        </tbody>
      </table>
    </section>

    <!-- Hébergements -->
    <section class="panneau">
      <div class="titre-bloc">
        <h2>Hébergements</h2>
        <button class="btn" @click="nouvelHebergement">+ Hébergement</button>
      </div>
      <p v-if="!hebergements.length" class="muted small">Hôtels, gîtes, logements chez l'habitant, avec la répartition des chambres.</p>
      <div class="cartes">
        <div v-for="h in hebergements" :key="h.id" class="carte" @click="edHeb = copie(h)">
          <div class="haut">
            <h3>{{ h.nom }}</h3>
            <span v-if="pour === 'tout'" class="etiquette">{{ libellePour(h.progId) }}</span>
            <button class="btn discret danger" aria-label="Supprimer" @click.stop="supprimer('hebergements', h.id, 'cet hébergement')">✕</button>
          </div>
          <div class="small muted">{{ h.adresse }}</div>
          <div class="small">{{ formatPeriode(h.arrivee, h.depart) }} · {{ nuits(h) }} nuit(s)<template v-if="h.reference"> · résa {{ h.reference }}</template></div>
          <ul class="chambres small">
            <li v-for="c in h.chambres" :key="c.id"><span class="type">{{ c.type }}</span> {{ c.occupants.map(nom).join(', ') || '— libre —' }}</li>
          </ul>
        </div>
      </div>
    </section>

    <!-- Restauration -->
    <section class="panneau">
      <div class="titre-bloc">
        <h2>Restauration</h2>
        <router-link :to="`/projets/${projet.id}/planning`" class="btn">+ Repas au planning</router-link>
      </div>
      <div v-if="progChoisi?.st.accueil?.catering" class="catering small"><b>Catering demandé par {{ progChoisi.st.nom }} :</b> <span class="pre">{{ progChoisi.st.accueil.catering }}</span></div>
      <p v-if="!repas.length" class="muted small">Repas et catering : créez des événements de type Repas dans le planning, avec les convives ; ils apparaissent ici avec le nombre de couverts et les régimes.</p>
      <table v-else class="liste">
        <thead><tr><th>Quand</th><th>Repas</th><th>Où</th><th>Couverts</th></tr></thead>
        <tbody>
          <tr v-for="r in repas" :key="r.e.id">
            <td class="nowrap"><b>{{ fmtJour(r.e.debut.slice(0, 10)) }}</b><div class="small muted">{{ fmtHeureCourt(r.e.debut) }}</div></td>
            <td>{{ r.e.titre || r.e.type }}<div v-if="r.e.notes" class="small muted">{{ r.e.notes }}</div></td>
            <td>{{ nomLieuEvenement(r.e) || '—' }}</td>
            <td><b>{{ r.couverts }}</b><span v-if="Object.keys(r.regimes).length" class="small muted"> dont {{ Object.entries(r.regimes).map(([k, n]) => n + ' ' + k).join(', ') }}</span></td>
          </tr>
        </tbody>
        <tfoot><tr><td colspan="3" class="muted small">{{ repas.length }} repas</td><td><b>{{ totalCouverts }}</b> couverts</td></tr></tfoot>
      </table>
    </section>

    <!-- Récapitulatif -->
    <section class="panneau">
      <h2>Récapitulatif par personne</h2>
      <p v-if="!recap.length" class="muted small">L'équipe du projet est vide.</p>
      <table v-else class="liste">
        <thead><tr><th>Nom</th><th>Jours convoqués</th><th>Voyages</th><th>Hébergement</th><th>Régime alimentaire</th></tr></thead>
        <tbody>
          <tr v-for="r in recap" :key="r.a.id">
            <td><b>{{ nomComplet(r.p) }}</b><div class="small muted">{{ r.a.fonction }}<template v-if="r.a.accueilli"> · {{ structures.trouver(r.a.structureId)?.nom }} (accueilli)</template></div></td>
            <td>{{ r.jours || '—' }}</td>
            <td class="small">{{ r.transports.map((t) => fmtJour(t.date) + ' ' + (t.arrivee || '')).join(' · ') || '—' }}</td>
            <td class="small">
              <template v-if="r.hebergements.length">{{ r.hebergements.map((h) => h.nom).join(', ') }} · {{ r.nuits }} nuit(s)</template>
              <span v-else-if="r.jours > 1" class="attention">aucun</span>
              <template v-else>—</template>
            </td>
            <td class="small">{{ r.regime || '—' }}</td>
          </tr>
        </tbody>
      </table>
      <p class="small muted">« aucun » en orange : convoqué(e) plusieurs jours sans hébergement — à vérifier si la personne n'habite pas sur place. Les repas se créent dans le planning (type Repas).</p>
    </section>

    <!-- Modale transport -->
    <div v-if="edTransport" class="voile" @mousedown.self="edTransport = null">
      <form class="modale large" @submit.prevent="validerTransport">
        <h2>{{ edTransport.id ? 'Modifier le voyage' : 'Nouveau voyage' }}</h2>
        <div class="grille">
          <label class="champ large">
            <span>Pour</span>
            <select v-model="edTransport.progId">
              <option value="">Équipe du projet</option>
              <option v-for="x in programmes" :key="x.prog.id" :value="x.prog.id">{{ titreProg(x) }}</option>
            </select>
          </label>
          <label class="champ"><span>Date</span><input v-model="edTransport.date" type="date" required /></label>
          <label class="champ"><span>Heure de départ</span><input v-model="edTransport.heureDepart" type="time" /></label>
          <label class="champ"><span>Départ de</span><input v-model="edTransport.depart" placeholder="Ex. Dépôt, gare Part-Dieu" /></label>
          <label class="champ"><span>Arrivée à</span><input v-model="edTransport.arrivee" placeholder="Ex. Théâtre" /></label>
          <label class="champ"><span>Heure d'arrivée (prévue)</span><input v-model="edTransport.heureArrivee" type="time" /></label>
          <label class="champ">
            <span>Mode</span>
            <select v-model="edTransport.mode"><option v-for="m in MODES_TRANSPORT" :key="m">{{ m }}</option></select>
          </label>
          <label class="champ"><span>Véhicule</span><input v-model="edTransport.vehicule" placeholder="Ex. 20 m³, immatriculation, loueur" /></label>
          <label class="champ"><span>Référence</span><input v-model="edTransport.reference" placeholder="N° de billet, de réservation…" /></label>
          <label class="champ">
            <span>Conducteur</span>
            <select v-model="edTransport.conducteurId">
              <option value="">—</option>
              <option v-for="x in lignesPour(edTransport.progId, [edTransport.conducteurId])" :key="x.p.id" :value="x.p.id">{{ nomComplet(x.p) }}</option>
            </select>
          </label>
        </div>
        <div class="bloc-sel">
          <span class="lbl">Passagers ({{ edTransport.passagers.length }})</span>
          <SelectionMembres v-model="edTransport.passagers" :equipe="lignesPour(edTransport.progId, edTransport.passagers)" :desactives="edTransport.conducteurId ? [edTransport.conducteurId] : []" />
        </div>
        <label class="champ"><span>Notes</span><textarea v-model="edTransport.notes" rows="2"></textarea></label>
        <div class="actions">
          <button type="button" class="btn" @click="edTransport = null">Annuler</button>
          <button class="btn primaire">Enregistrer</button>
        </div>
      </form>
    </div>

    <!-- Modale hébergement -->
    <div v-if="edHeb" class="voile" @mousedown.self="edHeb = null">
      <form class="modale large" @submit.prevent="validerHeb">
        <h2>{{ edHeb.id ? "Modifier l'hébergement" : 'Nouvel hébergement' }}</h2>
        <div class="grille">
          <label class="champ large">
            <span>Pour</span>
            <select v-model="edHeb.progId">
              <option value="">Équipe du projet</option>
              <option v-for="x in programmes" :key="x.prog.id" :value="x.prog.id">{{ titreProg(x) }}</option>
            </select>
          </label>
          <label class="champ large"><span>Nom</span><input v-model="edHeb.nom" required placeholder="Ex. Hôtel du Parc" /></label>
          <label class="champ large"><span>Adresse</span><input v-model="edHeb.adresse" /></label>
          <label class="champ"><span>Téléphone</span><input v-model="edHeb.telephone" type="tel" /></label>
          <label class="champ"><span>Arrivée</span><input v-model="edHeb.arrivee" type="date" /></label>
          <label class="champ"><span>Départ</span><input v-model="edHeb.depart" type="date" :min="edHeb.arrivee || undefined" /></label>
          <label class="champ"><span>Référence de réservation</span><input v-model="edHeb.reference" /></label>
          <label class="champ large"><span>Petit-déjeuner, horaires, accès</span><input v-model="edHeb.petitDejeuner" placeholder="Ex. petit-déjeuner 7 h – 10 h, code porte 1234" /></label>
        </div>
        <div class="bloc-sel">
          <div class="titre-bloc">
            <span class="lbl">Chambres ({{ edHeb.chambres.length }})</span>
            <span>
              <button type="button" class="btn mini" @click="remplirSingles">Une single par personne non logée</button>
              <button type="button" class="btn mini" @click="ajouterChambre">+ Chambre</button>
            </span>
          </div>
          <div v-for="(c, i) in edHeb.chambres" :key="c.id" class="chambre">
            <div class="chambre-haut">
              <select v-model="c.type" aria-label="Type de chambre"><option v-for="t in TYPES_CHAMBRE" :key="t">{{ t }}</option></select>
              <span class="small muted">Chambre {{ i + 1 }}</span>
              <button type="button" class="btn discret danger mini" @click="edHeb.chambres.splice(i, 1)">Retirer</button>
            </div>
            <SelectionMembres v-model="c.occupants" :equipe="lignesPour(edHeb.progId, c.occupants)" :desactives="dejaLoges(edHeb, c)" />
          </div>
        </div>
        <label class="champ"><span>Notes</span><textarea v-model="edHeb.notes" rows="2"></textarea></label>
        <div class="actions">
          <button type="button" class="btn" @click="edHeb = null">Annuler</button>
          <button class="btn primaire">Enregistrer</button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.pour { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
.pour button { border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 99px; padding: 6px 14px; font: inherit; cursor: pointer; }
.pour button.actif { background: var(--ink); color: var(--bg); border-color: var(--ink); }
.pour button.actif .muted { color: inherit; opacity: 0.7; }
.pour .n { font-size: 11px; font-weight: 700; opacity: 0.7; margin-left: 2px; }
.rappel { margin: -6px 4px 14px; }
.contrat { margin-bottom: 14px; }
.contrat h2 { margin-bottom: 10px; }
.postes { display: flex; flex-wrap: wrap; gap: 10px 28px; margin-bottom: 8px; }
.postes > div { display: flex; flex-direction: column; gap: 2px; }
.postes .lbl { font-size: 12px; font-weight: 600; color: var(--muted); }
.postes .cie { color: var(--warn); font-weight: 600; }
.etiquette { display: inline-block; font-size: 11px; background: var(--soft); color: var(--muted); border-radius: 99px; padding: 1px 8px; margin-top: 3px; font-weight: 500; }
.catering { background: var(--soft); border-radius: 6px; padding: 8px 12px; margin-bottom: 10px; }
.pre { white-space: pre-wrap; }
.titre-bloc { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px; }
.titre-bloc h2 { margin: 0; }
.cliquable { cursor: pointer; }
.cliquable:hover td { background: var(--soft); }
.nowrap { white-space: nowrap; }
.cartes { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.carte { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; cursor: pointer; }
.carte:hover { border-color: var(--muted); }
.carte .haut { display: flex; justify-content: space-between; align-items: center; }
.carte h3 { margin: 0; }
.chambres { margin: 8px 0 0; padding: 0; list-style: none; }
.chambres li { padding: 3px 0; border-top: 1px solid var(--line); }
.type { display: inline-block; min-width: 50px; color: var(--muted); }
.attention { color: var(--warn); font-weight: 600; }
.modale.large { width: min(760px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; }
.bloc-sel { border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; margin: 16px 0 12px; }
.lbl { font-size: 12.5px; font-weight: 600; color: var(--muted); display: block; margin-bottom: 4px; }
.chambre { border-top: 1px solid var(--line); padding: 8px 0; }
.chambre-haut { display: flex; align-items: center; gap: 10px; margin-bottom: 4px; }
.chambre-haut select { width: 110px; }
.chambre-haut .muted { flex: 1; }
.mini { font-size: 12px; padding: 3px 8px; }
</style>
