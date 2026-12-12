import { api } from './api.js'
import { creerCollection, nouvelId } from './collection.js'
import { personnes, structures, trouverSpectacle, nomComplet, CATEGORIES } from './annuaire.js'

// Programmation d'un projet : les spectacles achetés et leur contrat.
// La compagnie reste l'employeur de ses membres (contrat de cession) :
// ce sont des « personnes accueillies », pas du personnel embauché.
//
// entrée : { id 'prg_…', spectacleId, structureId, typeContrat, statut, reference, dateSignature,
//   interlocuteurId, representations, montantHT, tauxTVA,
//   coRealisation: { partCompagnie, minimumGaranti }, apport,
//   frais: { transport: { charge, montant }, hebergement: {…}, repas: {…} },
//   droits: { societe, charge, taux, montant },
//   facture: { recue, date, payee, datePaiement },
//   accueillis: [personneId], supplementaires, notes }

const collections = {}
export function programmationDe(projetId) {
  collections[projetId] ||= creerCollection({
    charger: () => api.fichier(projetId, 'programmation'),
    enregistrer: (d) => api.saveFichier(projetId, 'programmation', d),
  })
  return collections[projetId]
}

export const TYPES_CONTRAT = ['Cession', 'Coréalisation', 'Coproduction', 'Engagement direct', 'Autre']
export const STATUTS_CONTRAT = ['Option', 'En négociation', 'Contrat envoyé', 'Signé', 'Facturé', 'Payé', 'Annulé']
export const CHARGES_FRAIS = ['Compagnie', 'Organisateur (pris en charge)', 'Organisateur (défraiement)']
export const SOCIETES_DROITS = ['Aucune', 'SACD', 'SACEM', 'ADAGP', 'Autre']
export const TAUX_TVA = [5.5, 20, 0]

export function entreeVide(spectacle, structure) {
  return {
    id: nouvelId('prg'),
    spectacleId: spectacle?.id || '',
    structureId: structure?.id || '',
    typeContrat: 'Cession',
    statut: 'En négociation',
    reference: '',
    dateSignature: '',
    interlocuteurId: (structure?.membres || []).find((m) => m.contact)?.personneId || '',
    representations: 1,
    montantHT: null,
    tauxTVA: 5.5,
    coRealisation: { partCompagnie: null, minimumGaranti: null },
    apport: null,
    frais: {
      transport: { charge: 'Compagnie', montant: null },
      hebergement: { charge: 'Organisateur (pris en charge)', montant: null },
      repas: { charge: 'Organisateur (pris en charge)', montant: null },
    },
    droits: { societe: 'Aucune', charge: 'Organisateur', taux: null, montant: null },
    facture: { recue: false, date: '', payee: false, datePaiement: '' },
    accueillis: (spectacle?.distribution || []).map((d) => d.personneId),
    supplementaires: 0,
    notes: '',
  }
}

// Montants d'une entrée
export function montants(x) {
  const ht = Number(x.montantHT) || 0
  const tva = ht * ((Number(x.tauxTVA) || 0) / 100)
  const frais = ['transport', 'hebergement', 'repas'].reduce((s, k) => s + (x.frais?.[k]?.charge?.startsWith('Organisateur') ? Number(x.frais[k].montant) || 0 : 0), 0)
  const droits = x.droits?.charge === 'Organisateur' ? Number(x.droits?.montant) || 0 : 0
  return { ht, tva, ttc: ht + tva, frais, droits, total: ht + tva + frais + droits }
}

// Spectacles programmés d'un projet (avec leur compagnie et l'entrée de programmation)
export function spectaclesProgrammes(items) {
  return (items || [])
    .filter((x) => x.statut !== 'Annulé')
    .map((prog) => ({ prog, ...(trouverSpectacle(prog.spectacleId) || { sp: null, st: structures.trouver(prog.structureId) }) }))
    .filter((x) => x.st)
}

// Rôle d'une personne accueillie : dans le spectacle, sinon dans la compagnie
export function roleAccueilli(pid, sp, st) {
  return (sp?.distribution || []).find((d) => d.personneId === pid)?.role || (st?.membres || []).find((m) => m.personneId === pid)?.role || ''
}

// Personnes pouvant être convoquées sur un projet :
//  - le personnel embauché (onglet Équipe), groupé par catégorie ;
//  - les personnes accueillies des spectacles programmés, groupées par compagnie.
// Chaque ligne : { a, p, groupe, accueilli }. Pour un accueilli, « a » est une
// affectation fictive (fonction = rôle, structureId) : pas de contrat ni de cachet.
export function convocables(equipeItems, progItems) {
  const out = []
  const vus = new Set()
  for (const a of equipeItems || []) {
    const p = personnes.trouver(a.personneId)
    if (!p || vus.has(p.id)) continue
    vus.add(p.id)
    out.push({ a, p, groupe: p.categorie || 'Autre', accueilli: false })
  }
  for (const { prog, sp, st } of spectaclesProgrammes(progItems)) {
    for (const pid of prog.accueillis || []) {
      const p = personnes.trouver(pid)
      if (!p || vus.has(pid)) continue
      vus.add(pid)
      out.push({
        a: { id: 'acc_' + prog.id + '_' + pid, personneId: pid, fonction: roleAccueilli(pid, sp, st), structureId: st.id, accueilli: true },
        p,
        groupe: st.nom,
        accueilli: true,
      })
    }
  }
  const ordre = (x) => (x.accueilli ? CATEGORIES.length + 1 : CATEGORIES.indexOf(x.groupe))
  return out.sort((x, y) => ordre(x) - ordre(y) || x.groupe.localeCompare(y.groupe, 'fr') || nomComplet(x.p).localeCompare(nomComplet(y.p), 'fr'))
}

// Reprise des spectacles « programmés » des versions 1.3 (projet.spectacles)
export async function reprendreAnciensSpectacles(projet, prog) {
  if (prog.etat.doc.items.length || !(projet.spectacles || []).length) return false
  for (const id of projet.spectacles) {
    const x = trouverSpectacle(id)
    if (x) prog.etat.doc.items.push(entreeVide(x.sp, x.st))
  }
  await prog.sauver()
  return true
}
