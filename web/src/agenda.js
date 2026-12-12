import { reactive } from 'vue'
import { api } from './api.js'
import { creerCollection } from './collection.js'
import { state } from './state.js'

// Agenda personnel (data/agenda.json) : rendez-vous, réunions clients,
// déplacements… avec ou sans projet.
// rendez-vous : { id, type, titre, debut: 'AAAA-MM-JJTHH:MM', fin, journee (journée entière),
//   lieuId (répertoire) | lieuLibre (autre adresse), personnes: [personneId], structureId,
//   avec (interlocuteur en texte libre), projetId (facultatif), notes }
export const agenda = creerCollection({
  charger: () => api.global('agenda'),
  enregistrer: (d) => api.saveGlobal('agenda', d),
})

export const typesAgenda = () => state.config?.listes?.typesAgenda || ['Réunion', 'Rendez-vous client', 'Visite technique', 'Déplacement', 'Administratif', 'Personnel', 'Congés']

const COULEURS = ['#1f5fa8', '#8e44ad', '#16808a', '#b7791f', '#546e7a', '#2e7d4f', '#c2185b', '#6d4c41']
export function couleurAgenda(type) {
  const i = typesAgenda().indexOf(type)
  return COULEURS[(i >= 0 ? i : type.length) % COULEURS.length]
}

// Rendez-vous qui peuvent recevoir un compte rendu
export const avecCompteRendu = (x) => /r[ée]union|rendez-vous|visite/i.test(x?.type || '')

// --- Calendriers en ligne (iCloud…), en lecture seule ---
// Copie locale tenue par le serveur (data/agenda-externe.json) ; etats = dernière tentative.
export const externe = reactive({ charge: false, calendriers: [], items: [], etats: {}, enCours: false })
function appliquer(d) {
  externe.calendriers = d.calendriers || []
  externe.items = d.items || []
  externe.etats = d.etats || {}
  externe.charge = true
}
export async function chargerExterne() {
  appliquer(await api.agendaExterne())
}
export async function synchroniserExterne() {
  externe.enCours = true
  try {
    appliquer(await api.synchroniserAgendaExterne())
  } finally {
    externe.enCours = false
  }
}
export const calendrierDe = (calId) => externe.calendriers.find((c) => c.id === calId)
// Calendriers configurés dans Paramètres (même si pas encore synchronisés)
export const calendriersConfigures = () => (state.config?.calendriersExternes || []).filter((c) => c.url)
