<script setup>
import { computed, ref, watch } from 'vue'
import { api } from '../api.js'
import { isoLocal, ajouterJours, toast, marquerEcriture, state } from '../state.js'
import { personnes, structures, tousSpectacles, nomComplet, euros, fmtDuree, equipeDe } from '../annuaire.js'
import { planningDe } from '../planning.js'
import { nouvelId } from '../collection.js'
import {
  programmationDe, entreeVide, montants, reprendreAnciensSpectacles, roleAccueilli,
  TYPES_CONTRAT, STATUTS_CONTRAT, CHARGES_FRAIS, SOCIETES_DROITS, TAUX_TVA,
} from '../programmation.js'
import Documents from './Documents.vue'

const props = defineProps({ projet: Object })
const emit = defineEmits(['maj'])
const prog = computed(() => programmationDe(props.projet.id))
const planning = computed(() => planningDe(props.projet.id))
const ouvert = ref(null)

watch(
  () => props.projet.id,
  async () => {
    await Promise.all([
      prog.value.charger(),
      planning.value.charger(),
      personnes.etat.charge ? null : personnes.charger(),
      structures.etat.charge ? null : structures.charger(),
    ])
    if (await reprendreAnciensSpectacles(props.projet, prog.value)) toast('Les spectacles programmés ont été repris dans cet onglet (contrats à compléter).')
  },
  { immediate: true },
)

const items = computed(() => prog.value.etat.doc.items)
const sauver = () => prog.value.sauver()
const spectacleDe = (x) => tousSpectacles.value.find((t) => t.sp.id === x.spectacleId) || { sp: null, st: structures.trouver(x.structureId) }

// --- Ajout d'un spectacle ---
const aAjouter = ref('')
const groupes = computed(() => {
  const m = new Map()
  for (const x of tousSpectacles.value) {
    if (x.sp.statut === 'Archivé') continue
    if (!m.has(x.st.id)) m.set(x.st.id, { st: x.st, sps: [] })
    m.get(x.st.id).sps.push(x.sp)
  }
  return [...m.values()].sort((a, b) => a.st.nom.localeCompare(b.st.nom, 'fr'))
})
async function ajouter() {
  const x = tousSpectacles.value.find((t) => t.sp.id === aAjouter.value)
  aAjouter.value = ''
  if (!x) return
  const e = entreeVide(x.sp, x.st)
  await prog.value.ajouter(e)
  ouvert.value = e.id
  // La compagnie apparaît dans les infos du projet
  if (!(props.projet.structures || []).includes(x.st.id)) {
    try {
      const p = await api.saveProjet({ ...props.projet, structures: [...(props.projet.structures || []), x.st.id] })
      marquerEcriture()
      emit('maj', p)
    } catch {}
  }
}
function retirer(x) {
  if (!confirm('Retirer ce spectacle de la programmation ? Les données du contrat seront supprimées.')) return
  prog.value.supprimer(x.id, 'Spectacle retiré de la programmation')
}

// --- Première représentation et alerte contrat ---
function premiere(x) {
  return planning.value.etat.doc.items
    .filter((e) => e.spectacleId === x.spectacleId && e.type === 'Représentation')
    .map((e) => e.debut)
    .sort()[0]
}
const SIGNES = ['Signé', 'Facturé', 'Payé']
function alerte(x) {
  if (SIGNES.includes(x.statut) || x.statut === 'Annulé') return null
  const d = premiere(x)
  if (!d) return null
  const delai = state.config?.regles?.alerteContratCessionJours ?? 30
  if (d.slice(0, 10) <= ajouterJours(isoLocal(), delai)) return `Contrat non signé, représentation le ${new Date(d).toLocaleDateString('fr-FR')}`
  return null
}

// --- Totaux ---
const totaux = computed(() => {
  const t = { ht: 0, ttc: 0, frais: 0, droits: 0, total: 0, signes: 0 }
  for (const x of items.value) {
    if (x.statut === 'Annulé') continue
    const m = montants(x)
    t.ht += m.ht
    t.ttc += m.ttc
    t.frais += m.frais
    t.droits += m.droits
    t.total += m.total
    if (SIGNES.includes(x.statut)) t.signes++
  }
  return t
})
const actifs = computed(() => items.value.filter((x) => x.statut !== 'Annulé').length)

// --- Personnes accueillies ---
function basculerAccueilli(x, pid) {
  const i = x.accueillis.indexOf(pid)
  if (i >= 0) x.accueillis.splice(i, 1)
  else x.accueillis.push(pid)
  sauver()
}

// Engagement direct : l'organisateur embauche lui-même les personnes
const ROLE_METIER = {
  'Régie générale': 'Régie générale', 'Régie son': 'Régie son', 'Régie lumière': 'Régie lumière',
  'Régie plateau': 'Régie plateau', Artiste: 'Artiste interprète', 'Musicien·ne': 'Artiste interprète',
  'Comédien·ne': 'Artiste interprète', 'Danseur·euse': 'Artiste interprète',
}
async function embaucher(x) {
  const eq = equipeDe(props.projet.id)
  await eq.charger()
  const deja = new Set(eq.etat.doc.items.map((a) => a.personneId))
  const { sp, st } = spectacleDe(x)
  let n = 0
  for (const pid of x.accueillis) {
    if (deja.has(pid)) continue
    const role = roleAccueilli(pid, sp, st)
    eq.etat.doc.items.push({
      id: nouvelId('aff'), personneId: pid, fonction: ROLE_METIER[role] || role, structureId: st?.id || '',
      debut: '', fin: '', contrat: 'a_faire', dpae: false, dpaeDate: '', cachets: [], notes: '',
    })
    n++
  }
  if (n) await eq.sauver()
  x.accueillis = []
  await sauver()
  toast(n ? `${n} personne(s) ajoutée(s) à l'équipe embauchée (contrats et DPAE à suivre dans l'onglet Équipe)` : 'Ces personnes sont déjà dans l\'équipe embauchée')
}
</script>

<template>
  <div class="programmation">
    <div class="resume">
      <div class="panneau chiffre"><b>{{ actifs }}</b><span>spectacle(s) programmé(s)</span></div>
      <div class="panneau chiffre"><b>{{ totaux.signes }}/{{ actifs }}</b><span>contrat(s) signé(s)</span></div>
      <div class="panneau chiffre"><b>{{ euros(totaux.ht) }}</b><span>cessions HT · {{ euros(totaux.ttc) }} TTC</span></div>
      <div class="panneau chiffre"><b>{{ euros(totaux.total) }}</b><span>coût total TTC (frais {{ euros(totaux.frais) }}, droits {{ euros(totaux.droits) }})</span></div>
    </div>

    <div class="panneau ajout">
      <select v-model="aAjouter" aria-label="Programmer un spectacle" @change="ajouter">
        <option value="">{{ groupes.length ? '+ Programmer un spectacle…' : 'Aucun spectacle : créez-en dans une fiche compagnie' }}</option>
        <optgroup v-for="g in groupes" :key="g.st.id" :label="g.st.nom">
          <option v-for="sp in g.sps" :key="sp.id" :value="sp.id">{{ sp.titre }}{{ sp.duree ? ' (' + fmtDuree(sp.duree) + ')' : '' }}</option>
        </optgroup>
      </select>
      <router-link to="/compagnies" class="btn">Compagnies et spectacles</router-link>
      <span class="small muted aide">Un spectacle acheté (cession) reste employé par sa compagnie : ses membres sont des personnes <b>accueillies</b>, convocables et logées, mais sans contrat de travail ni DPAE de votre part.</span>
    </div>

    <p v-if="prog.etat.charge && !items.length" class="panneau vide">Aucun spectacle programmé sur ce projet.</p>

    <div v-for="x in items" :key="x.id" class="panneau entree" :class="{ annule: x.statut === 'Annulé' }">
      <div class="entete" @click="ouvert = ouvert === x.id ? null : x.id">
        <div class="titre">
          <b>{{ spectacleDe(x).sp?.titre || 'Spectacle supprimé' }}</b>
          <span class="muted"> — {{ spectacleDe(x).st?.nom }}</span>
          <div class="small muted">
            {{ x.typeContrat }} · {{ x.representations || 1 }} représentation(s)
            <template v-if="premiere(x)"> · 1re le {{ new Date(premiere(x)).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) }}</template>
            · {{ (x.accueillis || []).length + (Number(x.supplementaires) || 0) }} personne(s) accueillie(s)
          </div>
          <div v-if="alerte(x)" class="alerte">⚠ {{ alerte(x) }}</div>
        </div>
        <span class="statut-c" :class="'s-' + x.statut.replace(/\s/g, '')">{{ x.statut }}</span>
        <span class="montant">{{ montants(x).ht ? euros(montants(x).ttc) + ' TTC' : '—' }}</span>
        <span class="chevron">{{ ouvert === x.id ? '▾' : '▸' }}</span>
      </div>

      <div v-if="ouvert === x.id" class="detail" @change="sauver">
        <h3>Contrat</h3>
        <div class="grille">
          <label class="champ"><span>Type de contrat</span><select v-model="x.typeContrat"><option v-for="t in TYPES_CONTRAT" :key="t">{{ t }}</option></select></label>
          <label class="champ"><span>Statut</span><select v-model="x.statut"><option v-for="s in STATUTS_CONTRAT" :key="s">{{ s }}</option></select></label>
          <label class="champ"><span>Référence</span><input v-model="x.reference" placeholder="N° de contrat" /></label>
          <label class="champ"><span>Signé le</span><input v-model="x.dateSignature" type="date" /></label>
          <label class="champ">
            <span>Interlocuteur (compagnie)</span>
            <select v-model="x.interlocuteurId">
              <option value="">—</option>
              <option v-for="m in spectacleDe(x).st?.membres || []" :key="m.personneId" :value="m.personneId">{{ nomComplet(personnes.trouver(m.personneId)) }} ({{ m.role }})</option>
            </select>
          </label>
          <label class="champ"><span>Représentations</span><input v-model.number="x.representations" type="number" min="1" /></label>
        </div>

        <h3>Conditions financières</h3>
        <div class="grille">
          <template v-if="x.typeContrat === 'Coréalisation'">
            <label class="champ"><span>Part de recette compagnie (%)</span><input v-model.number="x.coRealisation.partCompagnie" type="number" min="0" max="100" /></label>
            <label class="champ"><span>Minimum garanti HT (€)</span><input v-model.number="x.coRealisation.minimumGaranti" type="number" min="0" step="0.01" /></label>
          </template>
          <label v-else-if="x.typeContrat === 'Coproduction'" class="champ"><span>Apport en coproduction HT (€)</span><input v-model.number="x.apport" type="number" min="0" step="0.01" /></label>
          <label v-if="x.typeContrat !== 'Engagement direct'" class="champ"><span>{{ x.typeContrat === 'Cession' ? 'Prix de cession HT (total, €)' : 'Montant HT (€)' }}</span><input v-model.number="x.montantHT" type="number" min="0" step="0.01" /></label>
          <label v-if="x.typeContrat !== 'Engagement direct'" class="champ">
            <span>TVA</span>
            <select v-model.number="x.tauxTVA"><option v-for="t in TAUX_TVA" :key="t" :value="t">{{ String(t).replace('.', ',') }} %</option></select>
          </label>
          <div v-if="x.typeContrat !== 'Engagement direct'" class="champ calc"><span>Total TTC</span><b>{{ euros(montants(x).ttc) }}</b></div>
        </div>
        <p v-if="x.typeContrat === 'Engagement direct'" class="small muted">Engagement direct : c'est vous qui salariez. Les rémunérations se suivent en cachets dans l'onglet Équipe.</p>

        <h3>Frais annexes</h3>
        <table class="frais">
          <tbody>
            <tr v-for="[k, lib] in [['transport', 'Voyage'], ['hebergement', 'Hébergement'], ['repas', 'Restauration']]" :key="k">
              <td>{{ lib }}</td>
              <td><select v-model="x.frais[k].charge" :aria-label="lib"><option v-for="c in CHARGES_FRAIS" :key="c">{{ c }}</option></select></td>
              <td>
                <input v-if="x.frais[k].charge.startsWith('Organisateur')" v-model.number="x.frais[k].montant" type="number" min="0" step="0.01" placeholder="Montant estimé (€)" :aria-label="'Montant ' + lib" />
              </td>
            </tr>
          </tbody>
        </table>

        <h3>Droits d'auteur</h3>
        <div class="grille">
          <label class="champ"><span>Société</span><select v-model="x.droits.societe"><option v-for="s in SOCIETES_DROITS" :key="s">{{ s }}</option></select></label>
          <template v-if="x.droits.societe !== 'Aucune'">
            <label class="champ"><span>À la charge de</span><select v-model="x.droits.charge"><option>Organisateur</option><option>Compagnie</option></select></label>
            <label class="champ"><span>Taux (% de la recette)</span><input v-model.number="x.droits.taux" type="number" min="0" step="0.1" /></label>
            <label class="champ"><span>Montant estimé (€)</span><input v-model.number="x.droits.montant" type="number" min="0" step="0.01" /></label>
          </template>
        </div>

        <h3>Facturation</h3>
        <div class="grille">
          <label class="case"><input v-model="x.facture.recue" type="checkbox" /> Facture reçue</label>
          <label class="champ"><span>Date de facture</span><input v-model="x.facture.date" type="date" /></label>
          <label class="case"><input v-model="x.facture.payee" type="checkbox" /> Payée</label>
          <label class="champ"><span>Date de paiement</span><input v-model="x.facture.datePaiement" type="date" /></label>
        </div>

        <h3>Personnes accueillies ({{ x.accueillis.length }}<template v-if="x.supplementaires"> + {{ x.supplementaires }}</template>)</h3>
        <p class="small muted">Membres de la compagnie présents sur le projet : ils sont convocables dans le planning, logeables dans l'onglet VHR et reçoivent les feuilles de route, sans contrat de travail de votre part.</p>
        <div class="membres">
          <label v-for="m in spectacleDe(x).st?.membres || []" :key="m.personneId" class="membre" :class="{ coche: x.accueillis.includes(m.personneId) }" @change.stop>
            <input type="checkbox" :checked="x.accueillis.includes(m.personneId)" @change="basculerAccueilli(x, m.personneId)" />
            {{ nomComplet(personnes.trouver(m.personneId)) }} <span class="muted small">{{ roleAccueilli(m.personneId, spectacleDe(x).sp, spectacleDe(x).st) }}</span>
          </label>
        </div>
        <label class="champ supp"><span>Personnes supplémentaires non nommées</span><input v-model.number="x.supplementaires" type="number" min="0" /></label>
        <button v-if="x.typeContrat === 'Engagement direct' && x.accueillis.length" type="button" class="btn" @click="embaucher(x)">Embaucher ces personnes (ajout à l'équipe)</button>

        <label class="champ notes"><span>Notes</span><textarea v-model="x.notes" rows="2"></textarea></label>

        <h3>Documents du contrat</h3>
        <Documents portee="contrats" :id="x.id" />

        <div class="pied">
          <button type="button" class="btn discret danger" @click="retirer(x)">Retirer de la programmation</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.resume { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 14px; }
.chiffre { display: flex; flex-direction: column; padding: 12px 16px; }
.chiffre b { font-size: 20px; }
.chiffre span { color: var(--muted); font-size: 12.5px; }
.ajout { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; padding: 12px 14px; }
.ajout select { width: auto; min-width: 300px; }
.aide { flex-basis: 100%; }
.entree { padding: 0; }
.entree.annule { opacity: 0.55; }
.entete { display: flex; align-items: center; gap: 14px; padding: 12px 16px; cursor: pointer; }
.entete:hover { background: var(--soft); }
.titre { flex: 1; min-width: 0; }
.alerte { color: var(--err); font-size: 12.5px; font-weight: 600; margin-top: 2px; }
.statut-c { font-size: 11.5px; font-weight: 600; padding: 2px 9px; border-radius: 99px; background: var(--soft); color: var(--muted); white-space: nowrap; }
.s-Signé, .s-Facturé { background: #e2f4e8; color: var(--ok); }
.s-Payé { background: #e3f0ff; color: #1f5fa8; }
.s-Contratenvoyé { background: #fbf0dc; color: var(--warn); }
.montant { font-weight: 600; white-space: nowrap; min-width: 110px; text-align: right; }
.chevron { color: var(--muted); }
.detail { border-top: 1px solid var(--line); padding: 4px 16px 16px; }
.detail h3 { margin: 16px 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); }
.calc b { font-size: 16px; padding-top: 6px; }
.case { display: flex; align-items: center; gap: 6px; padding-top: 20px; }
.case input { width: auto; }
.frais { border-collapse: collapse; }
.frais td { padding: 3px 10px 3px 0; }
.frais select { width: 260px; }
.frais input { width: 180px; }
.membres { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.membre { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 99px; padding: 3px 10px 3px 6px; cursor: pointer; font-size: 13px; }
.membre input { width: auto; margin: 0; }
.membre.coche { border-color: var(--accent); background: var(--accent-soft); }
.supp { max-width: 280px; margin-bottom: 10px; }
.notes { margin-top: 12px; }
.pied { margin-top: 14px; }
@media (max-width: 900px) { .resume { grid-template-columns: 1fr 1fr; } }
</style>
