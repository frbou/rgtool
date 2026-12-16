<script setup>
import { computed, onMounted, ref } from 'vue'
import { toast, isoLocal } from '../state.js'
import { chargerEquipesAgregees, agrege } from '../annuaire.js'
import { chargerPlanningsAgreges, fmtH } from '../planning.js'
import { chargerPointagesAgreges } from '../pointage.js'
import { euros } from '../bureau.js'
import { csv, telecharger } from '../exports.js'
import { intermittence, projetsRG, ajouterMois } from '../intermittence.js'
import {
  revenus, reglagesRevenus, recetteVide, revenusMois, CALCULS_AE, tauxHoraire, reglerTaux, supprimerTaux, employeursConnus, COEF_JNI, DIVISEUR_JNI,
  ABATTEMENTS_AE, SMIC_HORAIRE_DEFAUT, JOURS_TRAVAIL_SANS_INDEMNISATION,
} from '../revenus.js'

// Bureau → Revenus : mes salaires d'intermittent, mes recettes d'auto-entreprise,
// les jours non indemnisés et le revenu global du mois.
onMounted(() =>
  Promise.all([
    revenus.charger(), intermittence.etat.charge ? null : intermittence.charger(),
    chargerPlanningsAgreges(), chargerPointagesAgreges(), agrege.charge ? null : chargerEquipesAgregees(),
  ]).catch((e) => toast(e.message, 'erreur')),
)

const mois = ref(isoLocal().slice(0, 7))
const decaler = (n) => (mois.value = ajouterMois(mois.value + '-01', n).slice(0, 7))
const libMois = (m) => {
  const s = new Date(m + '-15T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
  return s[0].toUpperCase() + s.slice(1)
}
const court = (m) => new Date(m + '-15T12:00').toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')
const fmtDate = (d) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
const h1 = (n) => fmtH(Math.round(n * 4) / 4)
const pret = computed(() => revenus.etat.charge && intermittence.etat.charge)

const r = computed(() => (pret.value ? revenusMois(mois.value) : null))
const reg = computed(() => reglagesRevenus())
function regler(champ, v) {
  // reglagesRevenus() reprend l'ancien tauxNet et le retire
  revenus.etat.doc.reglages = { ...reglagesRevenus(), [champ]: champ === 'calculAE' ? v : v === '' ? '' : Number(v) }
  revenus.sauver()
}
const aLHeure = computed(() => reg.value.calculAE === 'heures')

// Année du mois affiché, mois par mois
const annee = computed(() => {
  if (!pret.value) return []
  const y = mois.value.slice(0, 4)
  return Array.from({ length: 12 }, (_, i) => revenusMois(`${y}-${String(i + 1).padStart(2, '0')}`))
})
const totalAnnee = computed(() => annee.value.reduce((t, x) => ({ heures: t.heures + x.heures, brut: t.brut + x.brut, jni: t.jni + x.jni, allocations: t.allocations + x.allocations, ca: t.ca + x.ca, total: t.total + x.total }), { heures: 0, brut: 0, jni: 0, allocations: 0, ca: 0, total: 0 }))

// --- Auto-entreprise ---
const n = ref(recetteVide())
function ajouterRecette() {
  const x = n.value
  if (!x.date) return toast('Indiquez la date.', 'erreur')
  if (!(Number(x.montant) > 0)) return toast('Indiquez le montant encaissé.', 'erreur')
  revenus.ajouter({ ...x, montant: Number(x.montant), heures: Number(x.heures) > 0 ? Number(x.heures) : '', client: x.client.trim(), libelle: x.libelle.trim() })
  mois.value = x.date.slice(0, 7)
  n.value = recetteVide({ date: x.date })
  toast('Recette ajoutée')
}
function modifierRecette(x, champ, v) {
  revenus.modifier(x.id, { [champ]: champ === 'montant' || champ === 'heures' ? (v === '' ? '' : Number(v)) : v })
}
const supprimerRecette = (x) => revenus.supprimer(x.id, `Recette « ${x.libelle || x.client || euros(x.montant)} » supprimée`)
const clients = computed(() => [...new Set((revenus.etat.doc.items || []).map((x) => x.client).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')))

// --- Taux horaires par employeur et par fonction ---
const employeurs = computed(() => (pret.value ? employeursConnus(projetsRG.value) : []))
const nouveau = ref({ employeur: '', fonction: '', taux: '' })
async function ajouterTaux() {
  const x = nouveau.value
  if (!x.employeur.trim() || !x.fonction.trim() || !(Number(x.taux) > 0)) return toast('Employeur, fonction et taux horaire brut.', 'erreur')
  await reglerTaux(x.employeur, x.fonction, x.taux)
  nouveau.value = { employeur: x.employeur, fonction: '', taux: '' }
}

function exporter() {
  const l = [['Mois', 'Heures', 'Salaires bruts', 'Jours non indemnisés', 'Jours indemnisables', 'Allocations estimées', 'Auto-entreprise (CA)', 'Revenu global']]
  for (const x of annee.value) l.push([x.mois, Math.round(x.heures * 100) / 100, Math.round(x.brut * 100) / 100, x.jni, x.joursIndemnisables, Math.round(x.allocations * 100) / 100, Math.round(x.ca * 100) / 100, Math.round(x.total * 100) / 100])
  telecharger(`revenus-${mois.value.slice(0, 4)}.csv`, csv(l), 'text/csv')
}
</script>

<template>
  <div v-if="r" class="revenus">
    <div class="barre">
      <button class="btn" aria-label="Mois précédent" @click="decaler(-1)">◀</button>
      <input v-model="mois" type="month" aria-label="Mois" />
      <button class="btn" aria-label="Mois suivant" @click="decaler(1)">▶</button>
      <b class="titre-mois">{{ libMois(mois) }}</b>
      <span class="espace"></span>
      <button class="btn" @click="exporter">CSV de l'année</button>
    </div>

    <div class="cartes">
      <div class="panneau chiffre">
        <span class="small muted">Salaires d'intermittent</span>
        <b>{{ euros(r.brut) }}<span v-if="r.estime" class="small muted" title="Au moins un montant calculé d'après le taux horaire"> ≈</span></b>
        <span class="small muted">brut · {{ h1(r.heures) }}<template v-if="r.salairesNet !== null"> · net ≈ {{ euros(r.salairesNet) }}</template></span>
      </div>
      <div class="panneau chiffre">
        <span class="small muted">Jours non indemnisés</span>
        <b>{{ r.jni }} <span class="small muted">/ {{ r.nbJours }} j</span></b>
        <span class="small muted">{{ r.joursIndemnisables }} jour(s) indemnisable(s)<template v-if="r.heuresAE"> · dont {{ r.jni - r.jniSalaires }} j dus à l'auto-entreprise (≈ {{ h1(r.heuresAE) }})</template></span>
      </div>
      <div class="panneau chiffre">
        <span class="small muted">Allocations estimées</span>
        <b v-if="r.aj">{{ euros(r.allocations) }}</b><b v-else class="muted">—</b>
        <span class="small muted"><template v-if="r.aj">{{ r.joursIndemnisables }} j × {{ euros(r.aj) }}</template><template v-else>indiquez votre allocation journalière ci-dessous</template></span>
      </div>
      <div class="panneau chiffre">
        <span class="small muted">Auto-entreprise</span>
        <b>{{ euros(r.ca) }}</b>
        <span class="small muted">encaissé<template v-if="r.aeNet !== null"> · après cotisations ≈ {{ euros(r.aeNet) }}</template></span>
      </div>
      <div class="panneau chiffre global">
        <span class="small muted">Revenu global du mois</span>
        <b>{{ euros(r.total) }}</b>
        <span class="small muted">{{ r.totalNet ? 'salaires nets' : 'salaires bruts' }} + allocations + auto-entreprise{{ r.aeNet !== null ? ' (après cotisations)' : '' }}</span>
      </div>
    </div>
    <p v-if="r.sansTaux" class="small err">Des heures n'ont ni brut saisi ni taux horaire pour leur employeur et leur fonction : leur salaire compte pour 0 €. Renseignez le taux dans « Taux horaires » plus bas.</p>

    <div class="deux">
      <section>
        <h2>Salaires d'intermittent</h2>
        <div class="panneau tableau">
          <p v-if="!r.lignes.length" class="small muted pad">Aucun contrat ni heure de projet ce mois-ci (onglet Intermittence).</p>
          <table v-else class="liste">
            <thead><tr><th>Employeur</th><th>Fonction</th><th>Dates</th><th class="droite">Heures</th><th class="droite">Brut</th></tr></thead>
            <tbody>
              <tr v-for="(l, i) in r.lignes" :key="i">
                <td>{{ l.employeur || '—' }}<div v-if="l.virtuel" class="small muted">d'après le planning du projet</div></td>
                <td>{{ l.fonction }}</td>
                <td class="nowrap small">{{ l.debut === l.fin ? fmtDate(l.debut) : `${fmtDate(l.debut)} → ${fmtDate(l.fin)}` }}</td>
                <td class="droite">{{ h1(l.heures) }}</td>
                <td class="droite nowrap">
                  <template v-if="l.sansTaux"><span class="err" title="Ni brut saisi ni taux horaire">taux ?</span></template>
                  <template v-else>{{ l.estime ? '≈ ' : '' }}{{ euros(l.brut) }}</template>
                </td>
              </tr>
            </tbody>
            <tfoot><tr><th colspan="3">Total</th><th class="droite">{{ h1(r.heures) }}</th><th class="droite nowrap">{{ euros(r.brut) }}</th></tr></tfoot>
          </table>
          <p class="small muted pad">Brut de l'AEM s'il est saisi, sinon heures × taux horaire (≈). Un contrat à cheval sur deux mois est réparti au prorata des jours. Jours non indemnisés = (heures salariées + heures de l'auto-entreprise) × {{ COEF_JNI }} ÷ {{ DIVISEUR_JNI }}, arrondi à l'entier inférieur ; à partir de {{ JOURS_TRAVAIL_SANS_INDEMNISATION }} jours de travail (heures ÷ 8), aucun jour indemnisable (annexe 8, art. 30). Heures de l'auto-entreprise = {{ aLHeure ? 'heures facturées (facturation à l\'heure), sinon chiffre d\'affaires après abattement ÷ SMIC' : 'chiffre d\'affaires après abattement ÷ SMIC horaire brut' }}. Hors franchises, délai d'attente et plafond de cumul : à vérifier sur votre actualisation France Travail.</p>
        </div>

        <h2>Sur l'année {{ mois.slice(0, 4) }}</h2>
        <div class="panneau tableau">
          <table class="liste annee">
            <thead><tr><th>Mois</th><th class="droite">Heures</th><th class="droite">Brut</th><th class="droite" title="Jours non indemnisés">JNI</th><th class="droite">Allocations</th><th class="droite">Auto-entr.</th><th class="droite">Global</th></tr></thead>
            <tbody>
              <tr v-for="x in annee" :key="x.mois" :class="{ courant: x.mois === mois }" @click="mois = x.mois">
                <td>{{ court(x.mois) }}</td><td class="droite">{{ x.heures ? h1(x.heures) : '' }}</td><td class="droite">{{ x.brut ? euros(x.brut) : '' }}</td><td class="droite">{{ x.jni || '' }}</td>
                <td class="droite">{{ x.allocations ? euros(x.allocations) : '' }}</td><td class="droite">{{ x.ca ? euros(x.ca) : '' }}</td><td class="droite"><b>{{ x.total ? euros(x.total) : '' }}</b></td>
              </tr>
            </tbody>
            <tfoot><tr><th>Total</th><th class="droite">{{ h1(totalAnnee.heures) }}</th><th class="droite">{{ euros(totalAnnee.brut) }}</th><th class="droite">{{ totalAnnee.jni }}</th><th class="droite">{{ euros(totalAnnee.allocations) }}</th><th class="droite">{{ euros(totalAnnee.ca) }}</th><th class="droite">{{ euros(totalAnnee.total) }}</th></tr></tfoot>
          </table>
        </div>
      </section>

      <section>
        <h2>Auto-entreprise</h2>
        <div class="panneau">
          <form class="saisie" @submit.prevent="ajouterRecette">
            <input v-model="n.date" type="date" aria-label="Date d'encaissement" />
            <input v-model="n.client" list="rev-clients" placeholder="Client" aria-label="Client" />
            <input v-model="n.libelle" placeholder="Prestation" aria-label="Prestation" class="large" />
            <label class="unite"><input v-model="n.montant" type="number" min="0" step="0.01" placeholder="Montant" aria-label="Montant encaissé" class="nombre" /> €</label>
            <label v-if="aLHeure" class="unite"><input v-model="n.heures" type="number" min="0" step="0.25" placeholder="Heures" aria-label="Heures facturées" class="nombre court" /> h</label>
            <button class="btn primaire">Ajouter</button>
          </form>
          <datalist id="rev-clients"><option v-for="c in clients" :key="c" :value="c" /></datalist>
          <p v-if="!r.recettes.length" class="small muted">Aucune recette encaissée en {{ libMois(mois).toLowerCase() }}.</p>
          <table v-else class="liste recettes">
            <thead><tr><th class="c-date">Date</th><th class="c-texte">Client</th><th class="c-texte">Prestation</th><th class="droite">{{ aLHeure ? 'Montant · heures' : 'Montant' }}</th><th></th></tr></thead>
            <tbody>
              <tr v-for="x in r.recettes" :key="x.id">
                <td><input type="date" :value="x.date" aria-label="Date" @change="modifierRecette(x, 'date', $event.target.value)" /></td>
                <td><input :value="x.client" list="rev-clients" aria-label="Client" @change="modifierRecette(x, 'client', $event.target.value)" /></td>
                <td><input :value="x.libelle" aria-label="Prestation" @change="modifierRecette(x, 'libelle', $event.target.value)" /></td>
                <td class="droite nowrap"><input class="nombre" type="number" min="0" step="0.01" :value="x.montant" aria-label="Montant" @change="modifierRecette(x, 'montant', $event.target.value)" /> €<div v-if="aLHeure" class="ligne-heures"><input class="nombre court" :class="{ manque: !(Number(x.heures) > 0) }" type="number" min="0" step="0.25" :value="x.heures" placeholder="—" aria-label="Heures facturées" @change="modifierRecette(x, 'heures', $event.target.value)" /> h</div></td>
                <td class="actions"><button class="btn discret mini danger" title="Supprimer" @click="supprimerRecette(x)">✕</button></td>
              </tr>
            </tbody>
          </table>
          <p v-if="r.recettes.length" class="small muted">
            <template v-if="aLHeure">Facturation à l'heure : {{ h1(r.heuresAE) }} retenue(s) pour France Travail ce mois.<template v-if="r.recettesSansHeures"> {{ r.recettesSansHeures }} recette(s) sans heures indiquées, comptée(s) au chiffre d'affaires ÷ SMIC.</template></template>
            <template v-else>Chiffre d'affaires après abattement ÷ SMIC : ≈ {{ h1(r.heuresAE) }} retenue(s) ce mois.</template>
          </p>
        </div>

        <h2>Taux horaires bruts par employeur</h2>
        <div class="panneau">
          <p class="small muted">Salaire brut horaire selon la fonction : il sert à estimer le brut des contrats sans AEM et des heures de vos projets RG. ✕ retire un taux ou un employeur de cette liste (vos contrats ne sont pas touchés).</p>
          <div v-for="e in employeurs" :key="e.nom" class="employeur">
            <h3 class="tete-employeur">{{ e.nom }}<button class="btn discret mini danger" :title="`Retirer ${e.nom} et ses taux`" :aria-label="`Retirer ${e.nom}`" @click="supprimerTaux(e.nom)">✕</button></h3>
            <div v-for="f in e.fonctions" :key="f" class="taux">
              <span class="fonction">{{ f }}</span>
              <label class="unite"><input class="nombre" type="number" min="0" step="0.01" :value="tauxHoraire(e.nom, f) || ''" placeholder="—" :aria-label="`Taux horaire brut ${e.nom} ${f}`" @change="reglerTaux(e.nom, f, $event.target.value)" /> € / h</label>
              <button class="btn discret mini danger" :title="`Supprimer le taux ${f}`" :aria-label="`Supprimer le taux ${f}`" @click="supprimerTaux(e.nom, f)">✕</button>
            </div>
            <p v-if="!e.fonctions.length" class="small muted">Aucune fonction : ajoutez-en une ci-dessous.</p>
          </div>
          <form class="saisie" @submit.prevent="ajouterTaux">
            <input v-model="nouveau.employeur" list="rev-employeurs" placeholder="Employeur" aria-label="Employeur" class="large" />
            <input v-model="nouveau.fonction" list="rev-fonctions" placeholder="Fonction" aria-label="Fonction" class="large" />
            <label class="unite"><input v-model="nouveau.taux" class="nombre" type="number" min="0" step="0.01" placeholder="Taux" aria-label="Taux horaire brut" /> € / h</label>
            <button class="btn">Ajouter</button>
          </form>
          <datalist id="rev-employeurs"><option v-for="e in employeurs" :key="e.nom" :value="e.nom" /></datalist>
          <datalist id="rev-fonctions"><option v-for="f in [...new Set(employeurs.flatMap((e) => e.fonctions))]" :key="f" :value="f" /></datalist>
        </div>

        <h2>Réglages</h2>
        <div class="panneau reglages">
          <label class="champ"><span>Allocation journalière (€, ARE)</span><input class="nombre" type="number" min="0" step="0.01" :value="reg.aj" placeholder="—" @change="regler('aj', $event.target.value)" /></label>
          <label class="champ"><span>Cotisations salariales (%)</span><input class="nombre" type="number" min="0" max="100" step="0.1" :value="reg.cotisationsSalariales" placeholder="—" @change="regler('cotisationsSalariales', $event.target.value)" /></label>
          <label class="champ"><span>Cotisations auto-entreprise (%)</span><input class="nombre" type="number" min="0" max="100" step="0.1" :value="reg.tauxCotisations" placeholder="—" @change="regler('tauxCotisations', $event.target.value)" /></label>
          <label class="champ"><span>Heures de l'auto-entreprise pour France Travail</span>
            <select :value="reg.calculAE || 'ca'" @change="regler('calculAE', $event.target.value)">
              <option v-for="c in CALCULS_AE" :key="c.v" :value="c.v">{{ c.label }}</option>
            </select>
          </label>
          <label class="champ"><span>Activité de l'auto-entreprise</span>
            <select :value="reg.abattementAE === undefined || reg.abattementAE === '' ? 34 : reg.abattementAE" @change="regler('abattementAE', $event.target.value)">
              <option v-for="a in ABATTEMENTS_AE" :key="a.v" :value="a.v">{{ a.label }}</option>
            </select>
          </label>
          <label class="champ"><span>SMIC horaire brut (€)</span><input class="nombre" type="number" min="0" step="0.01" :value="reg.smicHoraire" :placeholder="String(SMIC_HORAIRE_DEFAUT)" @change="regler('smicHoraire', $event.target.value)" /></label>
          <p class="small muted">Net = brut − cotisations (environ 22 à 25 % pour un intermittent technicien : voir votre bulletin). Vides : le revenu global compte les salaires en brut, et l'auto-entreprise au chiffre d'affaires encaissé.</p>
        </div>
      </section>
    </div>
  </div>
  <p v-else class="muted">Chargement…</p>
</template>

<style scoped>
.nombre.manque { border-color: var(--warn, #b7791f); }
.barre { display: flex; gap: 8px; align-items: center; margin-bottom: 12px; }
.barre input[type='month'] { width: auto; }
.titre-mois { font-size: 16px; margin-left: 6px; }
.espace { flex: 1; }
.cartes { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 8px; }
.chiffre { padding: 12px 14px; display: flex; flex-direction: column; gap: 2px; }
.chiffre b { font-size: 21px; }
.chiffre.global { border-color: var(--accent); }
.err { color: var(--err); }
.deux { display: grid; grid-template-columns: 1.15fr 1fr; gap: 18px; align-items: start; margin-top: 10px; }
h2 { margin: 6px 0 8px; font-size: 15px; }
h3 { font-size: 13.5px; margin: 8px 0 4px; }
.panneau { padding: 10px 14px; margin-bottom: 14px; }
.tableau { padding: 0; overflow-x: auto; }
.pad { padding: 8px 14px; margin: 0; }
.droite { text-align: right; }
.nowrap { white-space: nowrap; }
.nombre { width: 90px; text-align: right; }
.nombre.court { width: 64px; }
.ligne-heures { margin-top: 4px; }
.recettes { table-layout: fixed; }
.recettes th, .recettes td { padding: 6px 4px; }
.recettes .c-date { width: 128px; }
.recettes th:nth-child(4) { width: 112px; }
.recettes th:last-child { width: 34px; }
.recettes td input { width: 100%; min-width: 0; }
.recettes td input.nombre { width: 78px; }
.recettes td input.nombre.court { width: 60px; }
.unite { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.saisie { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-bottom: 8px; }
.saisie input { width: auto; }
.saisie .large { flex: 1; min-width: 120px; }
.annee tbody tr { cursor: pointer; }
.annee tr.courant td { background: var(--soft); font-weight: 600; }
.employeur + .employeur { border-top: 1px solid var(--line); margin-top: 6px; }
.taux { display: flex; align-items: center; gap: 10px; padding: 3px 0; }
.taux .fonction { flex: 1; }
.tete-employeur { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.reglages { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; align-items: end; }
.reglages p { grid-column: 1 / -1; margin: 0; }
.reglages .nombre { width: 100%; }
@media (max-width: 1100px) { .cartes { grid-template-columns: repeat(2, 1fr); } .deux { grid-template-columns: 1fr; } }
</style>
