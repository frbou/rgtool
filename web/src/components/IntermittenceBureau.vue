<script setup>
import { computed, onMounted, ref } from 'vue'
import { state, toast, isoLocal, ajouterJours } from '../state.js'
import { personnes, nomComplet } from '../annuaire.js'
import { agregePlanning, chargerPlanningsAgreges, fmtH } from '../planning.js'
import { agregePointage, chargerPointagesAgreges } from '../pointage.js'
import { csv, telecharger } from '../exports.js'
import DisposIphone from './DisposIphone.vue'
import { brutContrat } from '../revenus.js'
import {
  intermittence, reglages, SEUIL, TYPES, typeDe, periodeVide, heuresPeriode, heuresEntre, finDe,
  periodeReference, bilan, parMois, aemManquantes, nonDeclares, projetsRG, ajouterMois,
  PLAFOND_FORMATION, plafondEnseignement, HEURES_PAR_JOUR_MALADIE,
} from '../intermittence.js'

// Mes heures d'intermittent (technicien, annexe 8) : 507 h sur les 12 mois
// qui précèdent la date anniversaire.
onMounted(() => Promise.all([chargerPlanningsAgreges(), chargerPointagesAgreges(), personnes.etat.charge ? null : personnes.charger().catch(() => null)]))

const auj = isoLocal()
const r = computed(() => intermittence.etat.doc.reglages || {})
function regler(champ, v) {
  intermittence.etat.doc.reglages = { ...reglages(), [champ]: v }
  intermittence.sauver()
}

// --- Période affichée : référence en cours, précédente, ou 12 derniers mois ---
const vue = ref('reference')
const periode = computed(() => {
  const ref0 = periodeReference(auj)
  if (vue.value === 'precedente' && ref0.da) {
    const da = ajouterMois(ref0.da, -12)
    return { du: ajouterMois(da, -12), au: ajouterJours(da, -1), da }
  }
  if (vue.value === 'glissant') return { du: ajouterJours(ajouterMois(auj, -12), 1), au: auj, da: '' }
  return ref0
})
const b = computed(() => bilan(periode.value.du, periode.value.au, auj))
const pct = (h) => Math.min(100, (h / SEUIL) * 100)
const manque = computed(() => Math.max(0, SEUIL - b.value.total))
const joursRestants = computed(() => Math.max(0, Math.round((new Date(periode.value.au + 'T12:00') - new Date(auj + 'T12:00')) / 86400000) + 1))
const rythme = computed(() => (joursRestants.value ? (manque.value / joursRestants.value) * 7 : 0))
const mois = computed(() => parMois(periode.value.du, periode.value.au))
const maxMois = computed(() => Math.max(60, ...mois.value.map((m) => m.heures)))
const libMois = (m) => new Date(m + '-15T12:00').toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')
const fmtDate = (d) => (d ? new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const h1 = (n) => fmtH(Math.round(n * 4) / 4)

// --- Liste ---
const filtre = ref('periode')
const liste = computed(() =>
  intermittence.etat.doc.items
    .filter((x) => filtre.value === 'tout' || heuresEntre(x, periode.value.du, periode.value.au) > 0 || (x.debut <= periode.value.au && finDe(x) >= periode.value.du))
    .sort((a, b2) => (b2.debut || '').localeCompare(a.debut || '')),
)
const nomProjet = (id) => state.projets.find((p) => p.id === id)?.nom || ''
const employeurs = computed(() => [...new Set(intermittence.etat.doc.items.map((x) => x.employeur).filter(Boolean))].sort((a, c) => a.localeCompare(c, 'fr')))

// --- Saisie ---
const n = ref(periodeVide())
function ajouter() {
  const x = n.value
  if (!x.debut) return toast('Indiquez la date de début.', 'erreur')
  if (x.fin && x.fin < x.debut) return toast('La fin est avant le début.', 'erreur')
  if (x.type !== 'maladie' && !(Number(x.heures) > 0)) return toast('Indiquez le nombre d’heures.', 'erreur')
  intermittence.ajouter({ ...x, fin: x.fin || x.debut, employeur: x.employeur.trim(), heures: x.type === 'maladie' ? '' : Number(x.heures) })
  n.value = periodeVide({ type: x.type, fonction: x.fonction })
  toast('Ajouté')
}
function modifier(x, champ, v) {
  if (champ === 'heures') v = v === '' ? '' : Number(v)
  intermittence.modifier(x.id, { [champ]: v })
}
function supprimer(x) {
  intermittence.supprimer(x.id, `« ${x.employeur || typeDe(x.type).label} » du ${fmtDate(x.debut)} supprimé`)
}

// --- Depuis mes projets RG ---
const choisis = computed(() => [...personnes.etat.doc.items].sort((a, c) => (a.nom || '').localeCompare(c.nom || '', 'fr')))
const projetsPeriode = computed(() => projetsRG.value.filter((p) => p.debut <= periode.value.au && p.fin >= periode.value.du))
// Saisir le contrat d'après l'AEM : la ligne liée remplace les heures du planning
function saisirContrat(p) {
  intermittence.ajouter(periodeVide({ employeur: p.employeur, projetId: p.projetId, debut: p.debut, fin: p.fin, heures: p.heures }))
  toast(`Contrat « ${p.nom} » créé : corrigez les heures et le brut d'après l'AEM.`)
}
function delier(x) {
  intermittence.modifier(x.id, { projetId: '' })
}
const ecartProjet = (p) => (p.lie ? Math.round((p.heures - heuresPeriode(p.lie)) * 100) / 100 : 0)

// --- Export ---
function exporter() {
  const l = [['Type', 'Employeur / organisme', 'Fonction', 'Début', 'Fin', 'Heures', 'Heures dans la période', 'Brut', 'AEM reçue', 'Déclaré', 'Projet RG', 'Notes']]
  for (const x of [...liste.value].reverse()) {
    l.push([typeDe(x.type).label, x.employeur, x.fonction, x.debut, finDe(x), heuresPeriode(x), Math.round(heuresEntre(x, periode.value.du, periode.value.au) * 100) / 100, x.brut, x.aem ? 'oui' : 'non', x.declare ? 'oui' : 'non', nomProjet(x.projetId), x.notes])
  }
  l.push(['Total retenu (plafonds appliqués)', '', '', periode.value.du, periode.value.au, '', Math.round(b.value.total * 100) / 100, '', '', '', '', ''])
  telecharger(`intermittence-${periode.value.du}-${periode.value.au}.csv`, csv(l), 'text/csv')
}
const imprimer = () => window.print()
// Brut non saisi : estimation heures × taux horaire de l'employeur pour la fonction
const brutEstime = (x) => {
  if (Number(x.brut) > 0) return ''
  const b = brutContrat(x)
  return b.montant ? '≈ ' + Math.round(b.montant) : ''
}
</script>

<template>
  <div class="intermittence">
    <div class="panneau reglages no-print">
      <label class="champ"><span>Date anniversaire</span><input type="date" :value="r.dateAnniversaire" @change="regler('dateAnniversaire', $event.target.value)" /></label>
      <label class="champ"><span>Moi dans le répertoire <span class="muted">(pour compter mes heures des projets)</span></span>
        <select :value="r.personneId || ''" @change="regler('personneId', $event.target.value)">
          <option value="">—</option>
          <option v-for="p in choisis" :key="p.id" :value="p.id">{{ nomComplet(p) }}</option>
        </select>
      </label>
      <label class="case"><input type="checkbox" :checked="r.plus50ans" @change="regler('plus50ans', $event.target.checked)" /> 50 ans ou plus <span class="small muted">(enseignement plafonné à 120 h au lieu de 70 h)</span></label>
    </div>

    <div class="barre no-print">
      <select v-model="vue" aria-label="Période">
        <option value="reference">{{ r.dateAnniversaire ? 'Période en cours (jusqu’à la date anniversaire)' : '12 derniers mois (première ouverture)' }}</option>
        <option v-if="r.dateAnniversaire" value="precedente">Période précédente</option>
        <option v-if="r.dateAnniversaire" value="glissant">12 derniers mois glissants</option>
      </select>
      <span class="small muted">du {{ fmtDate(periode.du) }} au {{ fmtDate(periode.au) }}</span>
      <span class="espace"></span>
      <DisposIphone />
      <button class="btn" @click="exporter">CSV</button>
      <button class="btn" @click="imprimer">Imprimer</button>
    </div>

    <div class="resume">
      <div class="panneau jauge-bloc">
        <div class="chiffres">
          <b :class="{ ok: b.total >= SEUIL }">{{ h1(b.total) }}</b><span class="muted"> / {{ SEUIL }} h</span>
          <span v-if="b.total >= SEUIL" class="badge ok">Seuil atteint ✓</span>
        </div>
        <div class="jauge" :title="`${h1(b.acquis)} acquises, ${h1(b.prevu)} prévues`">
          <div class="acquis" :style="{ width: pct(b.acquis) + '%' }"></div>
          <div class="prevu" :style="{ width: Math.max(0, pct(b.total) - pct(b.acquis)) + '%' }"></div>
        </div>
        <div class="small legende"><span><i class="pastille acquis"></i>{{ h1(b.acquis) }} acquises</span><span v-if="b.depuisProjets" class="muted">(dont {{ h1(b.depuisProjets) }} d'après le planning de vos projets)</span><span v-if="b.prevu"><i class="pastille prevu"></i>{{ h1(b.prevu) }} prévues</span></div>
        <p v-if="manque && periode.au >= auj" class="small">
          Il manque <b>{{ h1(manque) }}</b> en {{ joursRestants }} jour(s)<template v-if="periode.da"> avant le {{ fmtDate(periode.da) }}</template>, soit environ <b>{{ h1(rythme) }}</b> par semaine.
        </p>
        <p v-else-if="manque" class="small err">Seuil non atteint sur cette période ({{ h1(manque) }} manquantes).</p>
      </div>
      <div class="panneau types small">
        <div v-for="t in TYPES" :key="t.v"><span>{{ t.court }}</span><b>{{ h1(b.parType[t.v].acquis + b.parType[t.v].prevu) }}</b></div>
        <p v-for="p in b.plafonnes" :key="p.type.v" class="muted">{{ p.type.court }} : {{ h1(p.total) }} saisies, {{ h1(p.max) }} retenues au plus{{ p.type.v === 'formation' ? ' (338 h partagées avec l\u2019enseignement)' : '' }}.</p>
      </div>
      <div class="panneau rappels small">
        <p v-if="!aemManquantes.length && !nonDeclares.length" class="muted">Attestations et déclarations à jour.</p>
        <p v-if="aemManquantes.length" class="err">📄 {{ aemManquantes.length }} attestation(s) employeur (AEM) à réclamer.</p>
        <p v-if="nonDeclares.length" class="orange">✎ {{ nonDeclares.length }} contrat(s) d'un mois passé non coché(s) « déclaré ».</p>
      </div>
    </div>

    <div class="panneau mois">
      <div v-for="m in mois" :key="m.mois" class="col" :class="{ futur: m.mois > auj.slice(0, 7) }" :title="`${libMois(m.mois)} : ${h1(m.heures)}`">
        <span class="v small">{{ m.heures ? Math.round(m.heures) : '' }}</span>
        <div class="barre-mois" :style="{ height: (m.heures / maxMois) * 100 + '%' }"></div>
        <span class="small muted">{{ libMois(m.mois) }}</span>
      </div>
    </div>

    <form class="panneau saisie no-print" @submit.prevent="ajouter">
      <select v-model="n.type" aria-label="Type"><option v-for="t in TYPES" :key="t.v" :value="t.v">{{ t.label }}</option></select>
      <input v-model="n.employeur" class="employeur" list="int-employeurs" :placeholder="n.type === 'contrat' ? 'Employeur' : n.type === 'maladie' ? 'Motif (facultatif)' : 'Organisme'" aria-label="Employeur" />
      <input v-if="n.type === 'contrat'" v-model="n.fonction" placeholder="Fonction" aria-label="Fonction" class="fonction" />
      <label class="unite">du <input v-model="n.debut" type="date" aria-label="Début" required /></label>
      <label class="unite">au <input v-model="n.fin" type="date" aria-label="Fin" /></label>
      <label v-if="n.type !== 'maladie'" class="unite"><input v-model="n.heures" type="number" min="0" step="0.25" aria-label="Heures" class="nombre" /> h</label>
      <span v-else class="small muted">{{ HEURES_PAR_JOUR_MALADIE }} h / jour</span>
      <label v-if="n.type === 'contrat'" class="unite"><input v-model="n.brut" type="number" min="0" step="0.01" aria-label="Brut" class="nombre" placeholder="Brut" /> €</label>
      <button class="btn primaire">Ajouter</button>
    </form>
    <datalist id="int-employeurs"><option v-for="e in employeurs" :key="e" :value="e" /></datalist>

    <div v-if="r.personneId || projetsRG.length" class="panneau propositions">
      <p class="small"><b>Mes projets RG</b> <span class="muted">— heures où vous êtes convoqué (pointage s'il existe, sinon planning hors repas), comptées automatiquement</span></p>
      <p v-if="!projetsPeriode.length" class="small muted">Aucun projet sur la période où vous êtes convoqué.</p>
      <div v-for="p in projetsPeriode" :key="p.projetId" class="prop">
        <span>
          <router-link :to="`/projets/${p.projetId}/planning`"><b>{{ p.nom }}</b></router-link>
          <span class="small muted"> {{ fmtDate(p.debut) }}{{ p.fin !== p.debut ? ' → ' + fmtDate(p.fin) : '' }} · {{ p.jours }} j<template v-if="p.statut === 'Option'"> · en option</template></span>
          <div v-if="p.lie" class="small">
            ✓ contrat saisi : {{ h1(heuresPeriode(p.lie)) }} retenues<template v-if="ecartProjet(p)"> · <span class="orange">le planning indique {{ h1(p.heures) }} ({{ ecartProjet(p) > 0 ? '+' : '' }}{{ h1(Math.abs(ecartProjet(p))) }}{{ ecartProjet(p) < 0 ? ' de moins' : '' }})</span></template>
          </div>
          <div v-else class="small muted">compté d'après le planning, en attendant l'AEM</div>
        </span>
        <span :class="{ remplace: p.lie }">{{ h1(p.heures) }}</span>
        <button v-if="!p.lie" class="btn mini no-print" title="Créer la ligne de contrat (heures et brut de l'AEM) : elle remplacera les heures du planning" @click="saisirContrat(p)">Saisir le contrat</button>
        <button v-else-if="ecartProjet(p)" class="btn mini no-print" @click="modifier(p.lie, 'heures', String(p.heures))">Reprendre {{ h1(p.heures) }}</button>
        <span v-else></span>
      </div>
      <p v-if="!r.personneId" class="small orange">Choisissez « Moi dans le répertoire » ci-dessus pour compter vos projets.</p>
    </div>

    <div class="barre no-print">
      <select v-model="filtre" aria-label="Afficher"><option value="periode">Sur la période</option><option value="tout">Tout l'historique</option></select>
    </div>
    <div v-if="intermittence.etat.charge && !liste.length" class="panneau vide"><p>Aucun contrat ni heure {{ filtre === 'periode' ? 'sur cette période' : '' }}. Saisissez vos contrats d'après vos attestations employeur (AEM).</p></div>
    <div v-else class="panneau tableau">
      <table class="liste">
        <thead><tr><th>Type</th><th>Employeur / organisme</th><th>Fonction</th><th>Du</th><th>Au</th><th class="droite">Heures</th><th class="droite">Brut</th><th title="Attestation employeur mensuelle reçue">AEM</th><th title="Déclaré à France Travail">Déclaré</th><th class="no-print"></th></tr></thead>
        <tbody>
          <tr v-for="x in liste" :key="x.id" :class="{ futur: x.debut > auj }">
            <td><select :value="x.type" aria-label="Type" @change="modifier(x, 'type', $event.target.value)"><option v-for="t in TYPES" :key="t.v" :value="t.v">{{ t.court }}</option></select></td>
            <td><input :value="x.employeur" list="int-employeurs" aria-label="Employeur" @change="modifier(x, 'employeur', $event.target.value)" /><div v-if="x.projetId" class="small muted">projet : {{ nomProjet(x.projetId) || 'supprimé' }} <button class="btn discret mini no-print" title="Ne plus lier cette ligne au projet (les heures du planning seront de nouveau comptées)" @click="delier(x)">délier</button></div></td>
            <td><input :value="x.fonction" aria-label="Fonction" @change="modifier(x, 'fonction', $event.target.value)" /></td>
            <td><input type="date" :value="x.debut" aria-label="Début" @change="$event.target.value && modifier(x, 'debut', $event.target.value)" /></td>
            <td><input type="date" :value="x.fin" aria-label="Fin" @change="modifier(x, 'fin', $event.target.value)" /></td>
            <td class="droite nowrap">
              <template v-if="x.type === 'maladie'">{{ h1(heuresPeriode(x)) }}</template>
              <template v-else><input class="nombre" type="number" min="0" step="0.25" :value="x.heures" aria-label="Heures" @change="modifier(x, 'heures', $event.target.value)" /> h</template>
              <div v-if="Math.abs(heuresEntre(x, periode.du, periode.au) - heuresPeriode(x)) > 0.01" class="small muted" title="Au prorata des jours compris dans la période">{{ h1(heuresEntre(x, periode.du, periode.au)) }} dans la période</div>
            </td>
            <td class="droite nowrap"><template v-if="x.type === 'contrat'"><input class="nombre" type="number" min="0" step="0.01" :value="x.brut" :placeholder="brutEstime(x)" :title="brutEstime(x) ? 'Estimé d\'après le taux horaire (Bureau → Revenus)' : ''" aria-label="Brut" @change="modifier(x, 'brut', $event.target.value)" /> €</template></td>
            <td class="centre"><input v-if="x.type === 'contrat'" type="checkbox" :checked="x.aem" aria-label="AEM reçue" :class="{ manque: !x.aem && finDe(x) < auj }" @change="modifier(x, 'aem', $event.target.checked)" /></td>
            <td class="centre"><input v-if="x.type === 'contrat'" type="checkbox" :checked="x.declare" aria-label="Déclaré" @change="modifier(x, 'declare', $event.target.checked)" /></td>
            <td class="no-print actions"><button class="btn discret danger mini" aria-label="Supprimer" @click="supprimer(x)">✕</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="small muted">
      Seuil de {{ SEUIL }} h sur les 12 mois qui précèdent la date anniversaire (techniciens, annexe 8). Heures assimilées retenues : formation suivie et enseignement dispensé ensemble {{ PLAFOND_FORMATION }} h au plus, dont enseignement {{ plafondEnseignement() }} h au plus ; arrêt maladie ou maternité {{ HEURES_PAR_JOUR_MALADIE }} h par jour (à vérifier selon votre cas). Une formation ne compte que si elle n'est pas indemnisée par le chômage (cessation d'inscription) et qu'un contrat se termine après elle.
      Un contrat à cheval sur deux périodes est compté au prorata des jours. Estimation indicative : seul le décompte de France Travail fait foi.
    </p>
  </div>
</template>

<style scoped>
.reglages { display: flex; gap: 14px; align-items: flex-end; flex-wrap: wrap; padding: 10px 14px; margin-bottom: 12px; }
.reglages .champ { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.reglages .champ select, .reglages .champ input { width: auto; min-width: 180px; }
.case { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; padding-bottom: 8px; }
.case input, table.liste input[type='checkbox'] { width: auto; }
.barre { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.barre select { width: auto; }
.espace { flex: 1; }
.resume { display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 10px; margin-bottom: 12px; }
.jauge-bloc { padding: 12px 14px; }
.jauge-bloc p { margin: 8px 0 0; }
.chiffres { display: flex; align-items: baseline; gap: 4px; }
.chiffres b { font-size: 26px; }
.chiffres b.ok { color: var(--ok); }
.badge.ok { margin-left: 10px; font-size: 12px; color: var(--ok); font-weight: 600; }
.jauge { height: 12px; background: var(--soft); border-radius: 99px; overflow: hidden; display: flex; margin: 8px 0 4px; }
.jauge .acquis, .pastille.acquis { background: var(--accent); }
.jauge .prevu, .pastille.prevu { background: repeating-linear-gradient(45deg, var(--accent) 0 3px, transparent 3px 6px); opacity: 0.6; }
.legende { display: flex; gap: 14px; }
.pastille { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 4px; vertical-align: -1px; }
.types, .rappels { padding: 10px 14px; }
.types div { display: flex; justify-content: space-between; padding: 2px 0; }
.types p, .rappels p { margin: 4px 0; }
.err { color: var(--err); }
.orange { color: #b7791f; }
.mois { display: flex; gap: 4px; align-items: stretch; height: 130px; padding: 10px 14px; margin-bottom: 12px; }
.mois .col { flex: 1; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 2px; min-width: 0; }
.mois .barre-mois { width: 70%; background: var(--accent); border-radius: 3px 3px 0 0; min-height: 1px; }
.mois .col.futur .barre-mois { opacity: 0.45; }
.mois .v { font-variant-numeric: tabular-nums; }
.saisie { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 10px 12px; margin-bottom: 12px; }
.saisie > * { width: auto; }
.saisie .employeur { flex: 1; min-width: 160px; }
.saisie input[type='date'] { width: 140px; }
.saisie > select { max-width: 190px; }
.saisie .fonction { width: 160px; }
.unite { display: inline-flex; gap: 4px; align-items: center; white-space: nowrap; }
.nombre { width: 80px; text-align: right; }
.propositions { padding: 8px 14px; margin-bottom: 12px; }
.propositions p { margin: 0 0 6px; }
.prop .remplace { text-decoration: line-through; color: var(--muted); }
.prop { display: grid; grid-template-columns: 1fr auto auto; gap: 12px; align-items: center; padding: 4px 0; border-top: 1px solid var(--line); }
.tableau { padding: 6px 10px; overflow-x: auto; }
table.liste td { padding: 5px 6px 5px 0; vertical-align: middle; }
table.liste td input:not([type='checkbox']), table.liste td select { padding: 4px 6px; font-size: 13px; }
table.liste td:nth-child(4) input, table.liste td:nth-child(5) input { width: 135px; }
table.liste tr.futur { opacity: 0.7; }
.droite { text-align: right; }
.centre { text-align: center; }
.nowrap { white-space: nowrap; }
.mini { padding: 2px 6px; font-size: 12px; }
input.manque { outline: 2px solid var(--err); outline-offset: 1px; }
@media (max-width: 1000px) { .resume { grid-template-columns: 1fr; } }
@media print { table.liste td input, table.liste td select { border: 0; background: none; appearance: none; } }
</style>
