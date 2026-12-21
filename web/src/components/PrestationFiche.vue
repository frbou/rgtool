<script setup>
import { computed, ref } from 'vue'
import { api } from '../api.js'
import { state, toast, isoLocal } from '../state.js'
import { structures, personnes } from '../annuaire.js'
import { smtp } from '../emails.js'
import {
  POSTES_PRESTATION, TAUX_TVA, EXECUTIONS, STATUTS_FACTURE, nouvelleLigne, totaux, devisTotaux, factureTotaux, montants,
  ecartFacture, estCommandee, etapePrestation, etapeInfo, euros, texteDemandeDevis, texteCommande, htmlBonCommande,
  prochainNumeroBC, centimes,
} from '../prestations.js'

// Fiche d'une prestation : prestataire, objet, lignes, puis les étapes devis → commande → exécution → facture.
// La prestation est modifiée sur place ; « changer » demande l'enregistrement du fichier du projet.
const props = defineProps({ p: Object, projet: Object, lieu: Object })
const emit = defineEmits(['changer', 'supprimer'])
const changer = () => emit('changer')
const identite = computed(() => state.config?.identite || {})

const prestataires = computed(() =>
  [...structures.etat.doc.items].sort(
    (a, b) => !/loueur|prestataire/i.test(a.type || '') - !/loueur|prestataire/i.test(b.type || '') || a.nom.localeCompare(b.nom, 'fr'),
  ),
)
const prestataire = computed(() => structures.trouver(props.p.prestataireId) || null)
const contact = computed(() => {
  for (const m of prestataire.value?.membres || []) {
    const x = personnes.trouver(m.personneId)
    if (x?.email || x?.telephone) return x
  }
  return null
})
const nomContact = computed(() => (contact.value ? [contact.value.prenom, contact.value.nom].filter(Boolean).join(' ') : ''))

const lignes = computed(() => props.p.commande.lignes)
const t = computed(() => totaux(lignes.value))
const m = computed(() => montants(props.p))
const ecart = computed(() => ecartFacture(props.p))
const etape = computed(() => etapeInfo(etapePrestation(props.p)))
const commandee = computed(() => estCommandee(props.p))

function ajouterLigne() {
  props.p.commande.lignes.push(nouvelleLigne())
  changer()
}
function retirerLigne(i) {
  props.p.commande.lignes.splice(i, 1)
  changer()
}
// Montant du devis repris en une ligne de commande
function reprendreDevis() {
  const d = props.p.devis
  props.p.commande.lignes.push(nouvelleLigne({ designation: (props.p.objet || props.p.poste) + (d.numero ? ` (devis n° ${d.numero})` : ''), qte: 1, pu: centimes(d.ht), taux: d.taux ?? 20 }))
  changer()
}

// E-mails : SMTP si réglé, sinon la messagerie de l'ordinateur ; sans adresse, texte copié
async function envoyer(m, quoi) {
  if (!contact.value?.email) {
    await navigator.clipboard.writeText(m.corps)
    toast(`Pas d'e-mail pour ce prestataire (ajoutez un contact à sa fiche) : ${quoi} copié(e)`)
    return false
  }
  const msg = { a: contact.value.email, ...m }
  if (smtp.pret) {
    const r = await api.envoyerEmails([msg])
    if (!r.resultats?.[0]?.ok) throw new Error(r.resultats?.[0]?.erreur || 'Envoi impossible')
    toast(`${quoi[0].toUpperCase() + quoi.slice(1)} envoyé(e) à ${prestataire.value?.nom}`)
  } else await api.ouvrirEmail(msg)
  return true
}
async function demanderDevis() {
  try {
    const corps = texteDemandeDevis({ p: props.p, projet: props.projet, lieu: props.lieu, identite: identite.value })
    if (await envoyer({ sujet: `Demande de devis — ${props.projet.nom} — ${props.p.objet || props.p.poste}`, corps }, 'demande de devis')) {
      props.p.devis.demandeLe ||= isoLocal()
      changer()
    }
  } catch (e) {
    toast(e.message, 'erreur')
  }
}

// Bon de commande : numéro (compteur global par année), date, impression, envoi
async function numeroter() {
  if (props.p.commande.numero) return
  const c = await api.global('compteurs')
  const n = prochainNumeroBC(c, (props.p.commande.date || isoLocal()).slice(0, 4))
  await api.saveGlobal('compteurs', c)
  props.p.commande.numero = n
}
async function commander() {
  if (!lignes.value.some((l) => l.designation)) return toast('Ajoutez au moins une ligne à la commande', 'erreur')
  try {
    props.p.commande.date ||= isoLocal()
    await numeroter()
    changer()
    toast(`Commande ${props.p.commande.numero} enregistrée`)
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
function annulerCommande() {
  if (!confirm('Revenir avant la commande ? Le numéro est gardé.')) return
  props.p.commande.date = ''
  props.p.commande.envoyeeLe = ''
  changer()
}
function imprimerBC() {
  const html = htmlBonCommande({ p: props.p, projet: props.projet, identite: identite.value, prestataire: prestataire.value || {}, contact: nomContact.value, lieu: props.lieu })
  const f = document.createElement('iframe')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  f.srcdoc = html
  f.onload = () => {
    f.contentWindow.focus()
    f.contentWindow.print()
    setTimeout(() => f.remove(), 60000)
  }
  document.body.appendChild(f)
}
async function envoyerCommande() {
  try {
    const corps = texteCommande({ p: props.p, projet: props.projet, identite: identite.value })
    if (await envoyer({ sujet: `Commande ${props.p.commande.numero} — ${props.projet.nom}`, corps }, 'commande')) {
      props.p.commande.envoyeeLe = isoLocal()
      changer()
    }
  } catch (e) {
    toast(e.message, 'erreur')
  }
}

// Exécution
function executer(statut) {
  props.p.execution.statut = statut
  props.p.execution.le = isoLocal()
  changer()
}

// Facture
function factureDepuisCommande() {
  props.p.facture.ht = t.value.ht
  props.p.facture.tva = t.value.tva
  changer()
}
function statutFacture(s) {
  props.p.facture.statut = s
  if (s === 'payee') props.p.facture.payeeLe ||= isoLocal()
  else props.p.facture.payeeLe = ''
  changer()
}

// Pièces jointes : rangées dans les documents privés du projet
const envoi = ref('')
async function joindre(cible, ev) {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  envoi.value = cible
  try {
    const info = await api.envoyerDocument('projets', props.projet.id, f)
    props.p[cible].document = info.nom || f.name
    changer()
    toast(`${info.nom || f.name} rangé dans les documents du projet`)
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    envoi.value = ''
  }
}
const urlDoc = (nom) => api.urlDocument('projets', props.projet.id, nom)
</script>

<template>
  <div class="fiche">
    <div class="grille">
      <label class="champ"><span>Prestataire</span>
        <select v-model="p.prestataireId" @change="changer">
          <option value="">— choisir —</option>
          <option v-for="s in prestataires" :key="s.id" :value="s.id">{{ s.nom }}{{ s.type ? ' · ' + s.type : '' }}</option>
        </select>
      </label>
      <label class="champ"><span>Poste</span>
        <select v-model="p.poste" @change="changer"><option v-for="x in POSTES_PRESTATION" :key="x">{{ x }}</option></select>
      </label>
      <label class="champ"><span>Objet</span><input v-model="p.objet" placeholder="Ex. : sonorisation de la grande salle" @change="changer" /></label>
      <label class="champ"><span>Du</span><input v-model="p.du" type="date" @change="changer" /></label>
      <label class="champ"><span>Au</span><input v-model="p.au" type="date" @change="changer" /></label>
      <label class="champ large"><span>Précisions (reprises dans la demande de devis)</span><textarea v-model="p.note" rows="2" @change="changer"></textarea></label>
    </div>
    <p v-if="!structures.etat.doc.items.length || !p.prestataireId" class="small muted">
      Le prestataire est une fiche de Répertoire → <router-link to="/compagnies">Compagnies et groupes</router-link> (type « Loueur / prestataire ») ; l'e-mail de son premier contact sert aux envois.
    </p>
    <p v-else class="small muted">Contact : {{ nomContact || 'aucun' }}<template v-if="contact?.email"> · {{ contact.email }}</template><template v-if="contact?.telephone"> · {{ contact.telephone }}</template></p>

    <h4>Lignes <span class="small muted">(demande de devis, puis commande)</span></h4>
    <table class="lignes">
      <thead><tr><th>Désignation</th><th class="n">Qté</th><th class="n">PU HT</th><th class="n">TVA</th><th class="n">Total HT</th><th></th></tr></thead>
      <tbody>
        <tr v-for="(l, i) in lignes" :key="l.id">
          <td><input v-model="l.designation" :disabled="commandee" @change="changer" /></td>
          <td class="n"><input v-model.number="l.qte" type="number" min="0" step="any" class="nb" :disabled="commandee" @change="changer" /></td>
          <td class="n"><input v-model.number="l.pu" type="number" min="0" step="0.01" class="nb" :disabled="commandee" @change="changer" /></td>
          <td class="n"><select v-model.number="l.taux" :disabled="commandee" @change="changer"><option v-for="x in TAUX_TVA" :key="x" :value="x">{{ x }} %</option></select></td>
          <td class="n">{{ euros((l.qte || 0) * (l.pu || 0)) }}</td>
          <td><button v-if="!commandee" class="btn discret danger" title="Retirer la ligne" @click="retirerLigne(i)">✕</button></td>
        </tr>
      </tbody>
      <tfoot><tr><td colspan="4" class="n">Total HT {{ euros(t.ht) }} · TVA {{ euros(t.tva) }} · <b>TTC {{ euros(t.ttc) }}</b></td><td colspan="2"></td></tr></tfoot>
    </table>
    <div v-if="!commandee" class="actions-l">
      <button class="btn discret ajout" @click="ajouterLigne">＋ Ligne</button>
      <button v-if="p.devis.ht && !lignes.length" class="btn discret" @click="reprendreDevis">Reprendre le montant du devis</button>
    </div>

    <div class="etapes">
      <section class="etape">
        <h4>1. Devis</h4>
        <div class="grille petite">
          <label class="champ"><span>Demandé le</span><input v-model="p.devis.demandeLe" type="date" @change="changer" /></label>
          <label class="champ"><span>Reçu le</span><input v-model="p.devis.recuLe" type="date" @change="changer" /></label>
          <label class="champ"><span>N°</span><input v-model="p.devis.numero" @change="changer" /></label>
          <label class="champ"><span>Montant HT</span><input v-model.number="p.devis.ht" type="number" min="0" step="0.01" @change="changer" /></label>
          <label class="champ"><span>TVA</span><select v-model.number="p.devis.taux" @change="changer"><option v-for="x in TAUX_TVA" :key="x" :value="x">{{ x }} %</option></select></label>
          <label class="champ"><span>Valable jusqu'au</span><input v-model="p.devis.validite" type="date" @change="changer" /></label>
        </div>
        <p v-if="p.devis.ht" class="small">TTC {{ euros(devisTotaux(p.devis).ttc) }}</p>
        <div class="actions-l">
          <button class="btn" :disabled="!p.prestataireId" @click="demanderDevis">✉︎ Demander un devis</button>
          <a v-if="p.devis.document" class="btn discret" :href="urlDoc(p.devis.document)" target="_blank">📄 {{ p.devis.document }}</a>
          <label class="btn discret">{{ envoi === 'devis' ? 'Envoi…' : p.devis.document ? 'Remplacer le PDF' : '📎 Joindre le devis' }}<input type="file" accept=".pdf,image/*" hidden @change="joindre('devis', $event)" /></label>
        </div>
      </section>

      <section class="etape">
        <h4>2. Commande</h4>
        <div class="grille petite">
          <label class="champ"><span>Bon de commande n°</span><input v-model="p.commande.numero" placeholder="attribué à la commande" @change="changer" /></label>
          <label class="champ"><span>Date</span><input v-model="p.commande.date" type="date" @change="changer" /></label>
          <label class="champ"><span>Envoyée le</span><input v-model="p.commande.envoyeeLe" type="date" @change="changer" /></label>
          <label class="champ large"><span>Conditions (livraison, paiement…)</span><textarea v-model="p.commande.conditions" rows="2" placeholder="Ex. : livraison le 12/03 à 9 h, quai B ; paiement à 30 jours" @change="changer"></textarea></label>
        </div>
        <p v-if="commandee" class="small">Engagé : <b>{{ euros(m.engage.ht) }} HT</b> · {{ euros(m.engage.ttc) }} TTC</p>
        <div class="actions-l">
          <button v-if="!commandee" class="btn primaire" :disabled="!lignes.length" @click="commander">Valider la commande</button>
          <template v-else>
            <button class="btn" @click="imprimerBC">⎙ Bon de commande (PDF)</button>
            <button class="btn" @click="envoyerCommande">✉︎ Envoyer la commande</button>
            <button class="btn discret" @click="annulerCommande">Modifier les lignes</button>
          </template>
        </div>
      </section>

      <section class="etape">
        <h4>3. Exécution</h4>
        <div class="choix">
          <button v-for="x in EXECUTIONS" :key="x.id" class="btn" :class="{ primaire: p.execution.statut === x.id }" :disabled="!commandee" @click="executer(x.id)">{{ x.label }}</button>
        </div>
        <label class="champ"><span>Remarques (retard, manque, réserve…)</span><textarea v-model="p.execution.note" rows="2" @change="changer"></textarea></label>
        <p v-if="p.execution.le && p.execution.statut !== 'a_venir'" class="small muted">Noté le {{ p.execution.le.split('-').reverse().join('/') }}</p>
      </section>

      <section class="etape">
        <h4>4. Facture</h4>
        <div class="grille petite">
          <label class="champ"><span>N°</span><input v-model="p.facture.numero" @change="changer" /></label>
          <label class="champ"><span>Date</span><input v-model="p.facture.date" type="date" @change="changer" /></label>
          <label class="champ"><span>Échéance</span><input v-model="p.facture.echeance" type="date" @change="changer" /></label>
          <label class="champ"><span>Montant HT</span><input v-model.number="p.facture.ht" type="number" min="0" step="0.01" @change="changer" /></label>
          <label class="champ"><span>TVA (montant)</span><input v-model.number="p.facture.tva" type="number" min="0" step="0.01" @change="changer" /></label>
        </div>
        <p class="small">
          TTC {{ euros(factureTotaux(p.facture).ttc) }}
          <button v-if="commandee" class="btn discret" @click="factureDepuisCommande">= montants de la commande</button>
        </p>
        <p v-if="ecart !== null && ecart !== 0" class="small" :class="ecart > 0 ? 'err' : ''">
          Écart avec la commande : {{ ecart > 0 ? '+' : '' }}{{ euros(ecart) }} HT
        </p>
        <div class="choix">
          <button v-for="x in STATUTS_FACTURE" :key="x.id" class="btn" :class="{ primaire: (p.facture.statut || 'recue') === x.id }" :disabled="!p.facture.date && p.facture.ht == null" @click="statutFacture(x.id)">{{ x.label }}</button>
          <input v-if="p.facture.statut === 'payee'" v-model="p.facture.payeeLe" type="date" title="Payée le" class="date-paye" @change="changer" />
        </div>
        <div class="actions-l">
          <a v-if="p.facture.document" class="btn discret" :href="urlDoc(p.facture.document)" target="_blank">📄 {{ p.facture.document }}</a>
          <label class="btn discret">{{ envoi === 'facture' ? 'Envoi…' : p.facture.document ? 'Remplacer le PDF' : '📎 Joindre la facture' }}<input type="file" accept=".pdf,image/*" hidden @change="joindre('facture', $event)" /></label>
        </div>
      </section>
    </div>

    <div class="pied">
      <span class="statut" :class="etape.classe">{{ etape.label }}</span>
      <label class="small"><input v-model="p.annulee" type="checkbox" @change="changer" /> Prestation annulée (hors budget)</label>
      <button class="btn discret danger" @click="emit('supprimer')">Supprimer</button>
    </div>
  </div>
</template>

<style scoped>
.fiche { display: flex; flex-direction: column; gap: 10px; }
h4 { margin: 8px 0 4px; font-size: 14px; }
.lignes { width: 100%; border-collapse: collapse; font-size: 13px; }
.lignes th { text-align: left; font-size: 11.5px; color: var(--muted); font-weight: 600; padding: 4px; }
.lignes td { padding: 3px 4px; }
.lignes .n { text-align: right; white-space: nowrap; }
.lignes .nb { width: 90px; text-align: right; }
.lignes tfoot td { padding-top: 6px; }
.actions-l { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.etapes { display: grid; grid-template-columns: repeat(auto-fit, minmax(330px, 1fr)); gap: 12px; margin-top: 6px; }
.etape { border: 1px solid var(--line); border-radius: var(--radius); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
.etape h4 { margin: 0; }
.grille.petite { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }
.choix { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.date-paye { width: auto; }
.pied { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; border-top: 1px solid var(--line); padding-top: 8px; }
.pied label { display: flex; gap: 6px; align-items: center; }
.pied input[type='checkbox'] { width: auto; }
.err { color: var(--err); }
.statut.vert { background: #dcefe2; color: #1f6b3a; }
.statut.bleu { background: #dde8f7; color: #1f4f8f; }
.statut.orange { background: #f8e8d2; color: #8a5300; }
</style>
