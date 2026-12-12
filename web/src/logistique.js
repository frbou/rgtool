import { api } from './api.js'
import { creerDocument } from './collection.js'

// logistique.json (onglet VHR : voyages, hébergement, restauration) : { transports: [...], hebergements: [...] }
// Chaque voyage / hébergement a un progId : '' = équipe du projet, sinon l'entrée
// de programmation (spectacle accueilli) à laquelle il est rattaché.
// transport : { id, progId, date, heureDepart, depart, arrivee, heureArrivee, mode, vehicule, reference, conducteurId, passagers: [personneId], notes }
// hébergement : { id, progId, nom, adresse, telephone, arrivee, depart, reference, petitDejeuner, chambres: [{ id, type, occupants: [personneId] }], notes }
// Les repas sont des événements « Repas » du planning.

const docs = {}
export function logistiqueDe(projetId) {
  docs[projetId] ||= creerDocument({
    charger: () => api.fichier(projetId, 'logistique'),
    enregistrer: (d) => api.saveFichier(projetId, 'logistique', d),
    defaut: () => ({ transports: [], hebergements: [] }),
  })
  return docs[projetId]
}

export const MODES_TRANSPORT = ['Camion', 'Utilitaire', 'Voiture', 'Minibus', 'Train', 'Avion', 'Autre']
export const TYPES_CHAMBRE = ['Single', 'Double', 'Twin', 'Triple', 'Autre']

// Prise en charge des frais annexes (programmation) : libellés pour l'affichage
export const POSTES_VHR = [['transport', 'Voyage'], ['hebergement', 'Hébergement'], ['repas', 'Restauration']]
export function libelleCharge(charge) {
  if (!charge) return 'non précisé'
  if (charge === 'Compagnie') return 'à la charge de la compagnie'
  if (charge.includes('défraiement')) return "défraiement par l'organisateur"
  return "pris en charge par l'organisateur"
}

export function nuits(h) {
  if (!h.arrivee || !h.depart) return 0
  return Math.max(0, Math.round((new Date(h.depart + 'T12:00') - new Date(h.arrivee + 'T12:00')) / 86400000))
}

// Personnes concernées par un transport ou un hébergement
export const personnesTransport = (t) => [...new Set([t.conducteurId, ...(t.passagers || [])].filter(Boolean))]
export const personnesHebergement = (h) => [...new Set((h.chambres || []).flatMap((c) => c.occupants || []))]
export const chambreDe = (h, pid) => (h.chambres || []).find((c) => (c.occupants || []).includes(pid))
