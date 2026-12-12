import { api } from './api.js'
import { creerCollection, nouvelId } from './collection.js'
import { state, isoLocal, ajouterJours } from './state.js'

// Bureau : gestion hors projets (prospection, booking, avant-projets, frais,
// échéances administratives). La to-do et les notes du bureau sont la source
// « general » des tâches et des notes.

// --- Prospection, booking, avant-projets ---
// opportunité : { id, titre, type, etape, organisme, contactId, lieuId, dates,
//   montant, prochaineAction, relance (AAAA-MM-JJ), echanges: [{ id, date, texte }],
//   datesOption: [{ id, debut, fin (AAAA-MM-JJ, inclus), libelle }] (dates pré-positionnées
//   dans le planning général et l'agenda), notes, projetId, cree, maj }
export const opportunites = creerCollection({
  charger: () => api.global('opportunites'),
  enregistrer: (d) => api.saveGlobal('opportunites', d),
  memoriserSuppressions: true, // une option supprimée ici n'est pas recréée par un import de l'iPhone
})
export const TYPES_OPPORTUNITE = ['Prospection', 'Booking', 'Avant-projet']
export const ETAPES = [
  { v: 'a_contacter', label: 'À contacter', couleur: '#7a8793' },
  { v: 'contacte', label: 'Contacté', couleur: '#1f5fa8' },
  { v: 'proposition', label: 'Proposition envoyée', couleur: '#8e44ad' },
  { v: 'negociation', label: 'En négociation', couleur: '#b7791f' },
  { v: 'gagne', label: 'Confirmé', couleur: '#2e7d4f' },
  { v: 'perdu', label: 'Sans suite', couleur: '#a0a4ab' },
]
export const etape = (v) => ETAPES.find((e) => e.v === v) || ETAPES[0]
export const estOuverte = (o) => o.etape !== 'gagne' && o.etape !== 'perdu'

export function opportuniteVide(champs = {}) {
  return {
    id: nouvelId('opp'),
    titre: '',
    type: 'Prospection',
    etape: 'a_contacter',
    organisme: '',
    contactId: '',
    lieuId: '',
    dates: '',
    montant: '',
    prochaineAction: '',
    relance: '',
    echanges: [],
    datesOption: [],
    notes: '',
    projetId: '',
    cree: new Date().toISOString(),
    maj: new Date().toISOString(),
    ...champs,
  }
}

// Relances à faire (opportunités ouvertes avec une date de relance dans les N jours ou dépassée)
export function relancesAFaire(jours = 7) {
  const limite = ajouterJours(isoLocal(), jours)
  return opportunites.etat.doc.items
    .filter((o) => estOuverte(o) && o.relance && o.relance <= limite)
    .sort((a, b) => a.relance.localeCompare(b.relance))
}

// --- Dates en option (pré-positionnées dans le planning) ---
// Une piste montre ses options tant qu'elle est ouverte, ou confirmée sans projet créé.
export const optionsVisibles = (o) => (estOuverte(o) || (o.etape === 'gagne' && !o.projetId)) && (o.datesOption || []).length
export function datesEnOption() {
  const out = []
  for (const o of opportunites.etat.doc.items) {
    if (!optionsVisibles(o)) continue
    for (const d of o.datesOption) if (d.debut) out.push({ o, d, fin: d.fin && d.fin >= d.debut ? d.fin : d.debut })
  }
  return out.sort((a, b) => a.d.debut.localeCompare(b.d.debut))
}
// Ce qui occupe déjà la période : projets (événements hors repas) et autres options
export function occupationsPeriode(debut, fin, sourcesPlanning, exclureOppId) {
  if (!debut) return []
  fin = fin && fin >= debut ? fin : debut
  const out = []
  for (const s of sourcesPlanning || []) {
    if (s.statut === 'Archivé') continue
    const n = (s.doc.items || []).filter((e) => e.debut && e.type !== 'Repas' && e.debut.slice(0, 10) <= fin && e.fin.slice(0, 10) >= debut).length
    if (n) out.push({ genre: 'projet', nom: s.nom, n })
  }
  for (const x of datesEnOption()) {
    if (x.o.id === exclureOppId) continue
    if (x.d.debut <= fin && x.fin >= debut) out.push({ genre: 'option', nom: x.o.titre })
  }
  return out
}

// --- Notes de frais ---
// frais : { id, date, categorie, libelle, montant (TTC), tva, km, paiement,
//   projetId, justificatif (nom du fichier dans bureau/frais), statut, notes }
export const frais = creerCollection({
  charger: () => api.global('frais'),
  enregistrer: (d) => api.saveGlobal('frais', d),
})
export const CATEGORIE_KM = 'Indemnités kilométriques'
export const categoriesFrais = () => state.config?.bureau?.categoriesFrais || [CATEGORIE_KM, 'Repas', 'Hébergement', 'Autre']
export const tauxKm = () => Number(state.config?.bureau?.tauxKm) || 0.636
export const PAIEMENTS = ['Carte personnelle', 'Espèces', 'Carte professionnelle', 'Virement', 'Autre']
export const STATUTS_FRAIS = [
  { v: 'a_rembourser', label: 'À rembourser' },
  { v: 'demande', label: 'Demandé' },
  { v: 'rembourse', label: 'Remboursé' },
]
export function fraisVide(champs = {}) {
  return { id: nouvelId('frs'), date: isoLocal(), categorie: 'Repas', libelle: '', montant: '', tva: '', km: '', paiement: 'Carte personnelle', projetId: '', justificatif: '', statut: 'a_rembourser', notes: '', ...champs }
}
export const montantFrais = (f) => (f.categorie === CATEGORIE_KM ? Math.round((Number(f.km) || 0) * tauxKm() * 100) / 100 : Number(f.montant) || 0)
export const euros = (n) => (Number(n) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })

// --- Échéances administratives ---
// échéance : { id, titre, categorie, date, recurrence ('', 'mensuelle', 'trimestrielle', 'annuelle'),
//   notes, faite (non récurrente), historique: [AAAA-MM-JJ fait le] }
export const echeances = creerCollection({
  charger: () => api.global('echeances'),
  enregistrer: (d) => api.saveGlobal('echeances', d),
})
export const CATEGORIES_ECHEANCE = ['Social (URSSAF, Audiens, AFDAS…)', 'Fiscal (TVA, impôts)', 'Assurance', 'Banque', 'Licence, agréments', 'Abonnement', 'Comptabilité', 'Autre']
export const RECURRENCES = [
  { v: '', label: 'Une fois' },
  { v: 'mensuelle', label: 'Tous les mois' },
  { v: 'trimestrielle', label: 'Tous les trimestres' },
  { v: 'annuelle', label: 'Tous les ans' },
]
export function echeanceVide(champs = {}) {
  return { id: nouvelId('ech'), titre: '', categorie: 'Autre', date: isoLocal(), recurrence: '', notes: '', faite: false, historique: [], ...champs }
}
// Date suivante d'une échéance récurrente (fin de mois conservée : 31 janv. → 28/29 févr.)
export function prochaineDate(date, recurrence) {
  const mois = { mensuelle: 1, trimestrielle: 3, annuelle: 12 }[recurrence]
  if (!mois) return date
  const [y, m, d] = date.split('-').map(Number)
  const cible = new Date(Date.UTC(y, m - 1 + mois, 1))
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate()
  cible.setUTCDate(Math.min(d, dernier))
  return cible.toISOString().slice(0, 10)
}
// Marque une échéance comme faite : la récurrente passe à la date suivante
export function marquerFaite(e) {
  e.historique = [...(e.historique || []), isoLocal()]
  if (e.recurrence) e.date = prochaineDate(e.date, e.recurrence)
  else e.faite = true
}
export function echeancesProches(jours = 14) {
  const limite = ajouterJours(isoLocal(), jours)
  return echeances.etat.doc.items.filter((e) => !e.faite && e.date && e.date <= limite).sort((a, b) => a.date.localeCompare(b.date))
}
