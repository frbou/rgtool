import { isoLocal } from './state.js'
import { horsTravail } from './planning.js'
import { personnesHebergement } from './logistique.js'

// Check-list d'avancement d'un projet : où en est la préparation ?
// Chaque étape : { id, label, detail, etat: 'ok' | 'partiel' | 'manque', onglet }
// Les étapes sans objet (pas de spectacle acheté, pas de poste…) ne sont pas listées.
const SIGNES = ['Signé', 'Facturé', 'Payé']

export function etapesProjet({ projet, planning = [], equipe = [], programmation = [], logistique = {}, taches = [] }) {
  const out = []
  const etape = (id, label, etat, detail, onglet) => out.push({ id, label, etat, detail, onglet })
  const ratio = (n, total) => (n === total ? 'ok' : n ? 'partiel' : 'manque')

  // Infos : dates et lieux
  const manque = [!projet.debut || !projet.fin ? 'dates' : '', !(projet.lieux || []).length ? 'lieu' : ''].filter(Boolean)
  etape('infos', 'Dates et lieux', manque.length === 2 ? 'manque' : manque.length ? 'partiel' : 'ok', manque.length ? `${manque.join(' et ')} à renseigner` : `${projet.lieux.length} lieu(x)`, 'infos')

  // Programmation : contrats des spectacles achetés
  const prog = programmation.filter((x) => x.statut !== 'Annulé')
  if (prog.length) {
    const n = prog.filter((x) => SIGNES.includes(x.statut)).length
    etape('programmation', 'Contrats de cession', ratio(n, prog.length), `${n}/${prog.length} signé(s)`, 'programmation')
  }

  // Équipe embauchée : présence, contrats, DPAE
  const embauches = equipe
  if (!embauches.length) etape('equipe', 'Équipe', 'manque', 'personne dans l’équipe', 'equipe')
  else {
    const c = embauches.filter((a) => a.contrat === 'signe').length
    const d = embauches.filter((a) => a.dpae).length
    etape('contrats', 'Contrats', ratio(c, embauches.length), `${c}/${embauches.length} signé(s)`, 'equipe')
    etape('dpae', 'DPAE', ratio(d, embauches.length), `${d}/${embauches.length} faite(s)`, 'equipe')
  }

  // Planning : des événements, et chacun avec quelqu'un (convoqué ou poste prévu)
  const travail = planning.filter((e) => e.debut && !horsTravail(e))
  if (!travail.length) etape('planning', 'Planning', 'manque', 'aucun événement', 'planning')
  else {
    const vides = travail.filter((e) => !(e.convoques || []).length && !(e.postes || []).length).length
    etape('planning', 'Planning', vides ? 'partiel' : 'ok', vides ? `${vides} événement(s) sans personne` : `${travail.length} événement(s)`, 'planning')
  }

  // Postes à pourvoir
  const postes = planning.flatMap((e) => e.postes || [])
  if (postes.length) {
    const libres = postes.filter((p) => !p.personneId).length
    etape('postes', 'Postes', libres ? 'partiel' : 'ok', libres ? `${libres} à pourvoir` : 'tous pourvus', 'affectations')
  }

  // Hébergement des personnes accueillies (membres des compagnies)
  const accueillis = new Set(prog.flatMap((x) => x.accueillis || []))
  if (accueillis.size) {
    const loges = new Set((logistique.hebergements || []).flatMap(personnesHebergement))
    const n = [...accueillis].filter((pid) => loges.has(pid)).length
    etape('hebergement', 'Hébergement', ratio(n, accueillis.size), `${n}/${accueillis.size} accueilli(s) logé(s)`, 'logistique')
  }

  // To-do du projet
  const ouvertes = taches.filter((t) => t.statut !== 'fait')
  if (taches.length) {
    const retard = ouvertes.filter((t) => t.echeance && t.echeance < isoLocal()).length
    etape('taches', 'To-do', !ouvertes.length ? 'ok' : retard ? 'manque' : 'partiel', !ouvertes.length ? 'tout est fait' : `${ouvertes.length} ouverte(s)${retard ? `, ${retard} en retard` : ''}`, 'taches')
  }
  return out
}

export const scoreAvancement = (etapes) => (etapes.length ? Math.round((etapes.reduce((t, e) => t + (e.etat === 'ok' ? 1 : e.etat === 'partiel' ? 0.5 : 0), 0) / etapes.length) * 100) : 0)
