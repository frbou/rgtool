import { api } from './api.js'
import { creerCollection } from './collection.js'
import { state } from './state.js'

// Main courante d'un projet (projets/<id>/journal.json) : messages horodatés
// pendant le déroulement.
// message : { id, quand: 'AAAA-MM-JJTHH:MM', service, severite, texte, cree }
const journaux = {}
export function journalDe(projetId) {
  journaux[projetId] ||= creerCollection({
    charger: () => api.fichier(projetId, 'journal'),
    enregistrer: (d) => api.saveFichier(projetId, 'journal', d),
    memoriserSuppressions: true, // ne pas réimporter depuis l'iPhone ce qui a été supprimé ici
  })
  return journaux[projetId]
}

export const SEVERITES = [
  { v: 'info', label: 'Info', couleur: '#546e7a' },
  { v: 'suivre', label: 'À suivre', couleur: '#1f5fa8' },
  { v: 'incident', label: 'Incident', couleur: '#b7791f' },
  { v: 'urgent', label: 'Urgent', couleur: '#c0392b' },
]
export const severite = (v) => SEVERITES.find((s) => s.v === v) || SEVERITES[0]

// Services : « Général », ceux des Paramètres, puis accueil du public et sécurité
export function servicesJournal() {
  const noms = (state.config?.listes?.services || []).map((s) => s.nom)
  return ['Général', ...noms.filter((n) => n !== 'Général'), ...['Accueil public', 'Sécurité'].filter((n) => !noms.includes(n))]
}

// Icône d'un service, d'après son nom
const ICONES = [
  [/g[ée]n[ée]ral|r[ée]gie g/i, '📋'],
  [/direction tech/i, '🛠️'],
  [/plateau|machin|cintr/i, '🪜'],
  [/lumi[èe]re|[ée]clair/i, '💡'],
  [/son|audio/i, '🔊'],
  [/vid[ée]o/i, '🎥'],
  [/habill|costum|maquill|coiff/i, '👗'],
  [/artist|com[ée]dien|musicien|danse/i, '🎭'],
  [/prod/i, '📁'],
  [/transport|chauff|camion/i, '🚚'],
  [/accueil|public|billet/i, '🎟️'],
  [/s[ée]curit|secours|ssiap/i, '🚨'],
  [/catering|repas|restau/i, '🍽️'],
]
export function iconeService(nom) {
  return ICONES.find(([re]) => re.test(nom || ''))?.[1] || '📝'
}
