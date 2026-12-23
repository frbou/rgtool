<script setup>
import { computed, ref, watch } from 'vue'
import { state, isoLocal, formatPeriode, toast } from '../state.js'
import {
  personnes, equipeDe, nomComplet, etatHabilitation, alerteAdmin, totalCachets, euros, ETATS_CONTRAT, CATEGORIES,
} from '../annuaire.js'
import { nouvelId } from '../collection.js'
import { structures, membresIds, trouverSpectacle, horsRepertoire } from '../annuaire.js'
import { csvCachets, telecharger, nomFichier } from '../exports.js'

const props = defineProps({ projet: Object })
const equipe = computed(() => equipeDe(props.projet.id))
const ouvert = ref(null) // affectation dont les cachets sont dépliés
// Dates vides = dates du projet : affichées en gris, champ ouvert au clic
const datesOuvertes = ref({})
const fmtCourt = (d) => (d ? new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '—')
const ouvrirDate = (a, champ) => (datesOuvertes.value = { ...datesOuvertes.value, [a.id + champ]: true })
// Ce qui manque (contrat, DPAE) et dans combien de jours commence la personne
function attente(a) {
  const x = alerteAdmin(a, props.projet)
  if (!x) return null
  const debut = a.debut || props.projet.debut
  const j = Math.round((new Date(debut + 'T12:00') - new Date(isoLocal() + 'T12:00')) / 86400000)
  const quand = j > 1 ? `J-${j}` : j === 1 ? 'demain' : j === 0 ? "aujourd'hui" : 'déjà commencé'
  return { texte: `${x.manque.join(' + ')} · ${quand}`, retard: x.retard }
}

watch(
  () => props.projet.id,
  async () => {
    await Promise.all([equipe.value.charger(), personnes.etat.charge ? null : personnes.charger()])
  },
  { immediate: true },
)

const personneDe = (id) => personnes.trouver(id)
const ordreCat = (p) => CATEGORIES.indexOf(p?.categorie ?? 'Autre')

const lignes = computed(() =>
  equipe.value.etat.doc.items
    .map((a) => ({ a, p: personneDe(a.personneId) }))
    .sort((x, y) => ordreCat(x.p) - ordreCat(y.p) || (x.p?.nom || '').localeCompare(y.p?.nom || '', 'fr')),
)

// --- Ajout ---
const choix = ref('')
const fonction = ref('')
const disponibles = computed(() => {
  const deja = new Set(equipe.value.etat.doc.items.map((a) => a.personneId))
  // Membres de compagnies hors répertoire : ajoutés avec leur compagnie ou leur spectacle
  return personnes.etat.doc.items
    .filter((p) => !deja.has(p.id) && !horsRepertoire(p))
    .sort((a, b) => nomComplet(a).localeCompare(nomComplet(b), 'fr'))
})
watch(choix, (id) => {
  fonction.value = personneDe(id)?.metiers?.[0] || ''
})
// --- Ajout des membres d'une compagnie / d'un groupe ---
const ROLE_METIER = {
  'Régie générale': 'Régie générale', 'Régie son': 'Régie son', 'Régie lumière': 'Régie lumière',
  'Régie plateau': 'Régie plateau', Artiste: 'Artiste interprète', 'Musicien·ne': 'Artiste interprète',
  'Comédien·ne': 'Artiste interprète', 'Danseur·euse': 'Artiste interprète', Production: 'Chargé·e de production',
}
const compagnieChoisie = ref('')
const compagniesProposees = computed(() => {
  const duProjet = new Set(props.projet.structures || [])
  return [...structures.etat.doc.items].sort((a, b) => (duProjet.has(b.id) - duProjet.has(a.id)) || a.nom.localeCompare(b.nom, 'fr'))
})
const spectaclesProjet = computed(() => (props.projet.spectacles || []).map(trouverSpectacle).filter(Boolean))
function ajouterCompagnie() {
  const choix = compagnieChoisie.value
  compagnieChoisie.value = ''
  let st = structures.trouver(choix)
  let liste = st?.membres || []
  let libelle = st?.nom
  const x = trouverSpectacle(choix)
  if (x) {
    st = x.st
    libelle = x.sp.titre
    // rôle : celui du spectacle, sinon celui dans la compagnie
    liste = (x.sp.distribution || []).map((d) => ({ personneId: d.personneId, role: (st.membres || []).find((m) => m.personneId === d.personneId)?.role || d.role }))
  }
  if (!st) return
  const deja = new Set(equipe.value.etat.doc.items.map((a) => a.personneId))
  let n = 0
  for (const m of liste) {
    if (deja.has(m.personneId) || !personneDe(m.personneId)) continue
    equipe.value.etat.doc.items.push({
      id: nouvelId('aff'), personneId: m.personneId, fonction: ROLE_METIER[m.role] || m.role || '',
      structureId: st.id, debut: '', fin: '', contrat: 'a_faire', dpae: false, dpaeDate: '', cachets: [], notes: '',
    })
    n++
  }
  if (n) equipe.value.sauver()
  toast(n ? `${n} personne(s) de ${libelle} ajoutée(s)` : `Toutes les personnes de ${libelle} sont déjà dans l'équipe`)
}

function ajouter() {
  if (!choix.value) return
  equipe.value.ajouter({
    id: nouvelId('aff'),
    personneId: choix.value,
    fonction: fonction.value,
    debut: '',
    fin: '',
    contrat: 'a_faire',
    dpae: false,
    dpaeDate: '',
    cachets: [],
    notes: '',
  })
  choix.value = ''
  fonction.value = ''
}

// --- Modification ---
const maj = (a, champ, valeur) => {
  const patch = { [champ]: valeur }
  if (champ === 'dpae') patch.dpaeDate = valeur ? isoLocal() : ''
  equipe.value.modifier(a.id, patch)
}
function retirer(a, p) {
  equipe.value.supprimer(a.id, `${nomComplet(p)} retiré(e) de l'équipe`)
}

// --- Cachets ---
function ajouterCachet(a, p) {
  const derniere = a.cachets?.at(-1)
  a.cachets ||= []
  a.cachets.push({
    id: nouvelId('cac'),
    date: derniere?.date || a.debut || props.projet.debut || isoLocal(),
    nombre: 1,
    montantBrut: derniere?.montantBrut ?? p?.tarif?.cachetBrut ?? null,
    note: '',
  })
  equipe.value.sauver()
}
function supprimerCachet(a, i) {
  a.cachets.splice(i, 1)
  equipe.value.sauver()
}

// --- Alertes ---
function alertesHab(p) {
  return (p?.habilitations || []).filter((h) => etatHabilitation(h) !== 'ok')
}
const totaux = computed(() => {
  let nombre = 0
  let brut = 0
  for (const { a } of lignes.value) {
    const t = totalCachets(a)
    nombre += t.nombre
    brut += t.brut
  }
  return { nombre, brut }
})
function exporterCachets() {
  const contenu = csvCachets([{ cle: props.projet.id, nom: props.projet.nom, doc: equipe.value.etat.doc }], personnes.etat.doc.items)
  telecharger(`cachets-${nomFichier(props.projet.nom)}.csv`, contenu, 'text/csv')
}
const nbAlertesAdmin = computed(() => lignes.value.filter(({ a }) => alerteAdmin(a, props.projet)).length)
</script>

<template>
  <div class="equipe">
    <form class="panneau ajout" @submit.prevent="ajouter">
      <select v-model="choix" aria-label="Personne à ajouter">
        <option value="">Ajouter une personne du répertoire…</option>
        <option v-for="p in disponibles" :key="p.id" :value="p.id">{{ nomComplet(p) }}{{ p.metiers?.length ? ' — ' + p.metiers[0] : '' }}</option>
      </select>
      <input v-model="fonction" list="liste-metiers" placeholder="Fonction sur ce projet" aria-label="Fonction" />
      <datalist id="liste-metiers"><option v-for="m in state.config.listes.metiers" :key="m" :value="m" /></datalist>
      <button class="btn primaire" :disabled="!choix">Ajouter</button>

      <router-link to="/annuaire/nouveau" class="btn">Nouvelle fiche</router-link>
      <button type="button" class="btn" title="Tableau des cachets pour Excel ou Numbers" @click="exporterCachets">Cachets (CSV)</button>
    </form>

    <p class="small muted rappel">Personnel que vous salariez (contrat, DPAE, cachets). Les artistes et techniciens des spectacles achetés restent salariés par leur compagnie : ils se gèrent dans l'onglet <router-link :to="`/projets/${projet.id}/programmation`">Programmation</router-link>.</p>

    <div v-if="nbAlertesAdmin" class="bandeau">
      {{ nbAlertesAdmin }} personne(s) avec contrat ou DPAE en attente à moins de {{ state.config.regles.alerteAdministratifJours }} jours de la première convocation.
    </div>

    <div v-if="equipe.etat.charge && !lignes.length" class="panneau vide">
      <p>Personne dans l'équipe pour l'instant.</p>
      <p class="small">Ajoutez des personnes depuis le répertoire avec le menu ci-dessus.</p>
    </div>

    <div v-else class="panneau tableau">
      <table class="liste">
        <thead>
          <tr>
            <th>Nom</th><th>Fonction</th><th>Du</th><th>Au</th><th>Contrat</th><th>DPAE</th><th class="droite">Cachets</th><th></th>
          </tr>
        </thead>
        <tbody>
          <template v-for="{ a, p } in lignes" :key="a.id">
            <tr :class="{ deplie: ouvert === a.id }">
              <td class="nom">
                <router-link v-if="p" :to="`/annuaire/${p.id}`"><b>{{ nomComplet(p) }}</b></router-link>
                <b v-else class="muted">Personne supprimée</b>
                <div class="small muted">{{ p?.categorie }}<template v-if="a.structureId"> · {{ structures.trouver(a.structureId)?.nom }}</template><template v-if="p?.telephone"> · {{ p.telephone }}</template></div>
                <div v-if="alertesHab(p).length" class="alerte-hab" :title="alertesHab(p).map((h) => h.type + ' : ' + h.expiration).join('\n')">
                  ⚠ {{ alertesHab(p).length }} habilitation(s) {{ alertesHab(p).some((h) => etatHabilitation(h) === 'expiree') ? 'expirée(s)' : 'à renouveler' }}
                </div>
              </td>
              <td><input :value="a.fonction" list="liste-metiers" aria-label="Fonction" @change="maj(a, 'fonction', $event.target.value)" /></td>
              <td>
                <input v-if="a.debut || datesOuvertes[a.id + 'debut']" type="date" :value="a.debut || projet.debut" aria-label="Début" @change="maj(a, 'debut', $event.target.value)" />
                <button v-else class="date-projet" title="Dates du projet. Cliquer pour une date particulière à cette personne." @click="ouvrirDate(a, 'debut')">{{ fmtCourt(projet.debut) }} <span>projet</span></button>
              </td>
              <td>
                <input v-if="a.fin || datesOuvertes[a.id + 'fin']" type="date" :value="a.fin || projet.fin" :min="a.debut || undefined" aria-label="Fin" @change="maj(a, 'fin', $event.target.value)" />
                <button v-else class="date-projet" title="Dates du projet. Cliquer pour une date particulière à cette personne." @click="ouvrirDate(a, 'fin')">{{ fmtCourt(projet.fin) }} <span>projet</span></button>
                <button v-if="a.debut || a.fin" class="btn discret mini" title="Revenir aux dates du projet" @click="maj(a, 'debut', ''); maj(a, 'fin', ''); datesOuvertes = {}">↺ dates du projet</button>
              </td>
              <td>
                <select :value="a.contrat" aria-label="Contrat" :class="'ct-' + a.contrat" @change="maj(a, 'contrat', $event.target.value)">
                  <option v-for="e in ETATS_CONTRAT" :key="e.v" :value="e.v">{{ e.label }}</option>
                </select>
              </td>
              <td class="dpae">
                <label :title="a.dpaeDate ? 'Faite le ' + new Date(a.dpaeDate + 'T12:00').toLocaleDateString('fr-FR') : 'À faire'">
                  <input type="checkbox" :checked="a.dpae" aria-label="DPAE faite" @change="maj(a, 'dpae', $event.target.checked)" />
                </label>
                <div v-if="attente(a)" class="attente" :class="{ retard: attente(a).retard }" title="Contrat signé et DPAE faite attendus avant la première convocation">⚠ {{ attente(a).texte }}</div>
              </td>
              <td class="droite nowrap">
                <button class="btn discret cachets" @click="ouvert = ouvert === a.id ? null : a.id">
                  {{ totalCachets(a).nombre }} · {{ euros(totalCachets(a).brut) }} {{ ouvert === a.id ? '▾' : '▸' }}
                </button>
              </td>
              <td class="actions"><button class="btn discret danger" aria-label="Retirer de l'équipe" @click="retirer(a, p)">✕</button></td>
            </tr>
            <tr v-if="ouvert === a.id" class="detail">
              <td colspan="8">
                <div class="cachets-bloc">
                  <table class="liste mini">
                    <thead><tr><th>Date</th><th>Nombre</th><th>Brut unitaire (€)</th><th class="droite">Total brut</th><th>Note</th><th></th></tr></thead>
                    <tbody>
                      <tr v-for="(c, i) in a.cachets || []" :key="c.id">
                        <td><input v-model="c.date" type="date" aria-label="Date" @change="equipe.sauver()" /></td>
                        <td><input v-model.number="c.nombre" type="number" min="0" step="1" class="court" aria-label="Nombre" @change="equipe.sauver()" /></td>
                        <td><input v-model.number="c.montantBrut" type="number" min="0" step="0.01" class="moyen" aria-label="Montant brut" @change="equipe.sauver()" /></td>
                        <td class="droite">{{ euros((Number(c.nombre) || 0) * (Number(c.montantBrut) || 0)) }}</td>
                        <td><input v-model="c.note" placeholder="Représentation, répétition…" aria-label="Note" @change="equipe.sauver()" /></td>
                        <td><button class="btn discret danger" aria-label="Supprimer le cachet" @click="supprimerCachet(a, i)">✕</button></td>
                      </tr>
                    </tbody>
                  </table>
                  <div class="pied">
                    <button class="btn" @click="ajouterCachet(a, p)">+ Cachet</button>
                    <span class="small muted">Période : {{ formatPeriode(a.debut || projet.debut, a.fin || projet.fin) }}</span>
                  </div>
                  <label class="champ notes">
                    <span>Notes</span>
                    <textarea :value="a.notes" rows="2" @change="maj(a, 'notes', $event.target.value)"></textarea>
                  </label>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
        <tfoot>
          <tr>
            <td colspan="6" class="muted small">{{ lignes.length }} personne(s)</td>
            <td class="droite nowrap"><b>{{ totaux.nombre }} · {{ euros(totaux.brut) }}</b></td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    </div>
    <p class="small muted">Les dates en pointillés sont celles du projet : cliquez pour donner une date particulière à une personne. Les montants sont des bruts indicatifs pour le suivi, pas un calcul de paie.</p>
  </div>
</template>

<style scoped>
.ajout { display: flex; gap: 8px; align-items: center; padding: 12px 14px; margin-bottom: 14px; flex-wrap: wrap; }
.ajout select { flex: 2; min-width: 220px; }
.ajout input { flex: 1; min-width: 180px; }
.ajout .choix-cie { flex: 1; min-width: 200px; }
.rappel { margin: -4px 4px 14px; }
.bandeau { background: #fbf0dc; color: #7a5413; border-radius: 8px; padding: 10px 14px; margin-bottom: 14px; font-size: 13.5px; }
@media (prefers-color-scheme: dark) { .rappel { margin: -4px 4px 14px; }
.bandeau { background: #3a2f1a; color: #e6c27a; } }
.tableau { padding: 6px 12px; overflow-x: auto; }
table.liste td { vertical-align: middle; padding: 6px 6px 6px 0; }
table.liste th { padding: 6px 6px 6px 0; }
.nom { min-width: 170px; }
.nom a { text-decoration: none; }
.droite { text-align: right; }
.nowrap { white-space: nowrap; }
td input[type='date'] { width: 140px; }
td input[aria-label='Fonction'] { min-width: 180px; }
td select { width: 105px; }
.ct-a_faire { color: var(--err); }
.ct-envoye { color: var(--warn); }
.ct-signe { color: var(--ok); }
.dpae { white-space: nowrap; }
.dpae input { width: auto; }
.attente { font-size: 11.5px; color: var(--warn); margin-top: 2px; white-space: nowrap; }
.attente.retard { color: var(--err); font-weight: 600; }
.date-projet { background: none; border: 1px dashed var(--line); border-radius: 6px; padding: 6px 10px; font: inherit; color: var(--muted); cursor: pointer; white-space: nowrap; width: 100%; text-align: left; }
.date-projet span { font-size: 11px; opacity: 0.8; }
.date-projet:hover { border-color: var(--muted); color: var(--ink); }
.mini { padding: 2px 6px; font-size: 12px; }
.alerte-hab { font-size: 11.5px; color: var(--warn); margin-top: 2px; cursor: help; }
.cachets { font-size: 13px; }
tr.deplie td { border-bottom-color: transparent; }
tr.detail > td { background: var(--soft); border-radius: 6px; padding: 10px 14px; }
.cachets-bloc .pied { display: flex; gap: 12px; align-items: center; margin-top: 8px; }
table.mini td, table.mini th { border: 0; padding: 3px 6px 3px 0; }
.court { width: 70px; }
.moyen { width: 110px; }
.notes { margin-top: 10px; }
tfoot td { border-bottom: 0; padding-top: 10px; }
</style>
