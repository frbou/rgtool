import { api } from './api.js'
import { creerCollection, nouvelId } from './collection.js'
import { isoLocal } from './state.js'

// Notes : générales (data/notes.json) ou par projet (projets/<id>/notes.json).
// note : { id, titre, date: 'AAAA-MM-JJ', contenu (texte libre), epingle,
//   evenementId (compte rendu d'une réunion du planning), agendaId (compte rendu
//   d'un rendez-vous de l'agenda), cree, modifie }

export const notesGenerales = creerCollection({
  charger: () => api.global('notes'),
  enregistrer: (d) => api.saveGlobal('notes', d),
})
const parProjet = {}
export function notesDe(cle) {
  if (cle === 'general') return notesGenerales
  parProjet[cle] ||= creerCollection({
    charger: () => api.fichier(cle, 'notes'),
    enregistrer: (d) => api.saveFichier(cle, 'notes', d),
  })
  return parProjet[cle]
}

export function noteVide(champs = {}) {
  const maintenant = new Date().toISOString()
  return { id: nouvelId('note'), titre: '', date: isoLocal(), contenu: '', epingle: false, evenementId: '', agendaId: '', cree: maintenant, modifie: maintenant, ...champs }
}

// Réunion : type d'événement contenant « réunion » (Réunion, Réunion de production…)
export const estReunion = (e) => /r[ée]union/i.test(e?.type || '')

// Trame d'un compte rendu de réunion
export function trameReunion(e, { lieu = '', participants = [] } = {}) {
  const jour = new Date(e.debut.slice(0, 10) + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return [
    `${e.titre || e.type} — ${jour}, ${e.debut.slice(11, 16).replace(':', ' h ')}`,
    lieu ? `Lieu : ${lieu}` : '',
    participants.length ? `Participants : ${participants.join(', ')}` : 'Participants : ',
    '',
    'Ordre du jour',
    '- ',
    '',
    'Échanges et décisions',
    '- ',
    '',
    'Actions (qui, quoi, pour quand)',
    '- ',
  ]
    .filter((l, i) => l !== '' || i > 2)
    .join('\n')
}

// Lignes « - … » de la rubrique Actions pas encore envoyées dans la to-do
// (une ligne envoyée est marquée « - ✓ … »).
export function actionsATransferer(contenu) {
  const lignes = (contenu || '').split('\n')
  const out = []
  let dansActions = false
  lignes.forEach((l, i) => {
    const t = l.trim()
    if (/^actions?\b/i.test(t)) return (dansActions = true)
    if (dansActions && t && !t.startsWith('-')) dansActions = false
    const m = dansActions && t.match(/^-\s*(.*)$/)
    if (m && m[1].trim() && !m[1].startsWith('✓')) out.push({ i, texte: m[1].trim() })
  })
  return out
}
export function marquerTransferees(contenu, actions) {
  const lignes = contenu.split('\n')
  for (const a of actions) lignes[a.i] = lignes[a.i].replace(/^(\s*-\s*)/, '$1✓ ')
  return lignes.join('\n')
}
