import { state, isoLocal, ajouterJours } from './state.js'
import { personnes, nomComplet, etatHabilitation, structuresDe, niveauMetier, horsRepertoire } from './annuaire.js'
import { horsTravail, serviceDuMetier } from './planning.js'
import { nouvelId } from './collection.js'

// Postes non nominatifs d'un événement du planning : on prépare l'événement
// avec des fonctions (« 2 × Régie lumière »), puis on affecte des personnes.
// événement.postes : [{ id, fonction, personneId ('' = à pourvoir) }]
// Une personne affectée est aussi ajoutée aux convoqués de l'événement.

export const nouveauPoste = (fonction) => ({ id: nouvelId('pst'), fonction, personneId: '' })
export const postesLibres = (e) => (e.postes || []).filter((p) => !p.personneId)
export const joursAlertePostes = () => Number(state.config?.regles?.alertePostesJours) || 14

// Affecte (ou retire, pid = '') une personne sur un poste, en tenant les convoqués à jour.
export function affecter(e, poste, pid) {
  const avant = poste.personneId
  poste.personneId = pid
  e.convoques ||= []
  if (avant && avant !== pid && !(e.postes || []).some((p) => p.personneId === avant)) {
    e.convoques = e.convoques.filter((x) => x !== avant)
  }
  if (pid && !e.convoques.includes(pid)) e.convoques.push(pid)
}

// Convocations d'une personne sur tous les projets actifs (pour la disponibilité)
function occupations(sources, pid) {
  const out = []
  for (const s of sources) {
    if (s.statut === 'Archivé') continue
    for (const e of s.doc.items || []) {
      if (e.debut && e.fin && (e.convoques || []).includes(pid)) out.push({ e, s })
    }
  }
  return out
}

// Candidats pour un poste, classés : compétence (métier exact, puis même
// service), présence dans l'équipe du projet, disponibilité, habilitations.
// → [{ p, score, badges: [{ t, genre: 'ok'|'moyen'|'info'|'alerte' }], conflit }]
// dispo(pid, jour) : réponse à une demande de disponibilité ('oui' | 'non' | 'attente' | null)
export function candidats(poste, e, { projetId, sources, equipeItems, dispo }) {
  const service = serviceDuMetier(poste.fonction)
  const dejaSurEvt = new Set((e.postes || []).filter((p) => p.id !== poste.id).map((p) => p.personneId).filter(Boolean))
  const dansEquipe = new Map((equipeItems || []).map((a) => [a.personneId, a]))
  const out = []
  for (const p of personnes.etat.doc.items) {
    if (dejaSurEvt.has(p.id)) continue
    if (horsRepertoire(p) && !dansEquipe.has(p.id)) continue // membre de compagnie hors répertoire
    const metiers = p.metiers || []
    const exact = metiers.includes(poste.fonction) || dansEquipe.get(p.id)?.fonction === poste.fonction
    const metiersService = service ? metiers.filter((m) => serviceDuMetier(m) === service) : []
    const memeService = !exact && metiersService.length > 0
    // Niveau (fiche de l'annuaire) : confirmé par défaut, ou occasionnel
    const occasionnel = exact
      ? metiers.includes(poste.fonction) && niveauMetier(p, poste.fonction) === 'occasionnel'
      : metiersService.every((m) => niveauMetier(p, m) === 'occasionnel')
    if (!exact && !memeService && p.categorie !== 'Technique') continue
    const badges = []
    let score = 0
    if (exact) {
      score += occasionnel ? 25 : 50
      badges.push({ t: '✓ ' + poste.fonction + (occasionnel ? ' (occasionnel)' : ''), genre: 'ok' })
    } else if (memeService) {
      score += occasionnel ? 12 : 20
      badges.push({ t: '≈ ' + service + (occasionnel ? ' (occasionnel)' : ''), genre: 'moyen' })
    }
    if ((e.convoques || []).includes(p.id)) {
      score += 10
      badges.push({ t: 'déjà convoqué', genre: 'info' })
    }
    if (dansEquipe.has(p.id)) {
      score += 15
      badges.push({ t: "dans l'équipe", genre: 'info' })
    }
    // Disponibilité : chevauchement avec une autre convocation (hors repas du même projet)
    let conflit = null
    for (const o of occupations(sources, p.id)) {
      if (o.s.cle === projetId && o.e.id === e.id) continue
      if (o.e.debut < e.fin && e.debut < o.e.fin && !(o.s.cle === projetId && horsTravail(o.e))) {
        conflit = o
        break
      }
    }
    if (conflit) {
      score -= 100
      badges.push({ t: `⚠ pris : ${conflit.e.titre || conflit.e.type}${conflit.s.cle !== projetId ? ' (' + conflit.s.nom + ')' : ''}`, genre: 'alerte' })
    }
    const rep = dispo?.(p.id, e.debut.slice(0, 10))
    if (rep === 'oui') {
      score += 40
      badges.push({ t: '✓ dispo', genre: 'ok' })
    } else if (rep === 'non') {
      score -= 60
      badges.push({ t: '✕ pas dispo', genre: 'alerte' })
    } else if (rep === 'attente') badges.push({ t: 'dispo demandée', genre: 'info' })
    const cies = structuresDe(p.id)
    if (cies.length && !dansEquipe.has(p.id)) {
      score -= 10
      badges.push({ t: 'membre de ' + cies.map((s) => s.nom).join(', '), genre: 'moyen' })
    }
    const habs = (p.habilitations || []).filter((h) => etatHabilitation(h) === 'expiree')
    if (habs.length) {
      score -= 5
      badges.push({ t: '⚠ ' + habs.map((h) => h.type).join(', ') + ' expirée', genre: 'alerte' })
    }
    out.push({ p, score, badges, conflit, competent: exact || memeService })
  }
  return out.sort((a, b) => b.score - a.score || nomComplet(a.p).localeCompare(nomComplet(b.p), 'fr'))
}

// Postes à pourvoir sur les projets actifs, pour les événements des N prochains jours (rappel)
export function postesARappeler(sources) {
  const auj = isoLocal()
  const limite = ajouterJours(auj, joursAlertePostes())
  const out = []
  for (const s of sources) {
    if (s.statut === 'Archivé' || s.statut === 'Terminé') continue
    for (const e of s.doc.items || []) {
      const j = e.debut?.slice(0, 10)
      if (!j || j < auj || j > limite) continue
      const libres = postesLibres(e)
      if (libres.length) out.push({ s, e, libres, jour: j })
    }
  }
  return out.sort((a, b) => a.e.debut.localeCompare(b.e.debut))
}
