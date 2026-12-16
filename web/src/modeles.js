import { api } from './api.js'
import { creerCollection, nouvelId } from './collection.js'
import { ajouterJours } from './state.js'
import { horsTravail } from './planning.js'

// Modèles (global, modeles.json) : journées types et projets types, réutilisables
// à n'importe quelle date. Les dates sont stockées en décalage de jours + heure :
// { dj, h } pour le début, { djFin, hFin } pour la fin (débordement après minuit).
// modèle : { id, type: 'journee' | 'projet', nom, description, cree, avecPersonnes, contenu }
//   journée : contenu = { evenements }
//   projet  : contenu = { infos, jours, evenements, taches, equipe }
export const modeles = creerCollection({
  charger: () => api.global('modeles'),
  enregistrer: (d) => api.saveGlobal('modeles', d),
})

// Nombre de jours de a à b (dates AAAA-MM-JJ)
export const ecartJours = (a, b) => Math.round((Date.UTC(...ymd(b)) - Date.UTC(...ymd(a))) / 86400000)
const ymd = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return [y, m - 1, d]
}

// Événement → forme relative à une date de référence. Sans les personnes, chaque
// convocation d'un membre de l'équipe (sans poste) devient un poste à pourvoir à sa
// fonction (fonctionDe(pid) → '' pour les personnes accueillies, ignorées).
function versRelatif(e, ref, avecPersonnes, fonctionDe = () => '') {
  const { id, debut, fin, convoques, postes, ...reste } = e
  const surPoste = new Set((postes || []).map((p) => p.personneId).filter(Boolean))
  // (repas et autres temps hors travail : pas de poste)
  const postesConvoques = avecPersonnes || horsTravail(e) ? [] : (convoques || []).filter((pid) => !surPoste.has(pid)).map((pid) => fonctionDe(pid)).filter(Boolean).map((fonction) => ({ fonction, personneId: '' }))
  return {
    ...JSON.parse(JSON.stringify(reste)),
    dj: ecartJours(ref, debut.slice(0, 10)),
    h: debut.slice(11, 16),
    djFin: ecartJours(ref, fin.slice(0, 10)),
    hFin: fin.slice(11, 16),
    convoques: avecPersonnes ? [...(convoques || [])] : [],
    postes: [...(postes || []).map((p) => ({ fonction: p.fonction, personneId: avecPersonnes ? p.personneId || '' : '' })), ...postesConvoques],
  }
}
// Forme relative → événement daté (nouveaux identifiants)
function versDate(x, ref) {
  const { dj, h, djFin, hFin, ...reste } = x
  return {
    ...JSON.parse(JSON.stringify(reste)),
    id: nouvelId('evt'),
    debut: `${ajouterJours(ref, dj)}T${h}`,
    fin: `${ajouterJours(ref, djFin)}T${hFin}`,
    postes: (x.postes || []).map((p) => ({ id: nouvelId('pst'), fonction: p.fonction, personneId: p.personneId || '' })),
  }
}
const tri = (a, b) => a.dj - b.dj || a.h.localeCompare(b.h)

// --- Journée type ---
export const evenementsDuJour = (items, jour) => (items || []).filter((e) => e.debut && e.fin && e.debut.slice(0, 10) === jour)

export function modeleJournee(items, jour, { nom, description = '', avecPersonnes = false, fonctionDe }) {
  return {
    id: nouvelId('mdl'),
    type: 'journee',
    nom: nom.trim(),
    description,
    cree: new Date().toISOString(),
    avecPersonnes,
    contenu: { evenements: evenementsDuJour(items, jour).map((e) => versRelatif(e, jour, avecPersonnes, fonctionDe)).sort(tri) },
  }
}

// Événements à ajouter au planning pour appliquer une journée type à `jour`.
// Sans « garder les personnes », convocations et postes nominatifs sont vidés.
export function appliquerJournee(m, jour, { avecPersonnes = true } = {}) {
  return m.contenu.evenements.map((x) => {
    const e = versDate(x, jour)
    if (!avecPersonnes) {
      e.convoques = []
      e.postes = e.postes.map((p) => ({ ...p, personneId: '' }))
    }
    return e
  })
}

// --- Projet type ---
// Référence : début du projet, sinon premier événement.
export function referenceProjet(projet, planning) {
  if (projet.debut) return projet.debut
  const premiers = (planning || []).filter((e) => e.debut).map((e) => e.debut.slice(0, 10)).sort()
  return premiers[0] || ''
}

export function modeleProjet(projet, { planning, taches, equipe }, { nom, description = '', avecPersonnes = false, fonctionDe }) {
  const ref = referenceProjet(projet, planning)
  const finRef = projet.fin || [...(planning || []).filter((e) => e.fin).map((e) => e.fin.slice(0, 10))].sort().at(-1) || ref
  return {
    id: nouvelId('mdl'),
    type: 'projet',
    nom: nom.trim(),
    description,
    cree: new Date().toISOString(),
    avecPersonnes,
    contenu: {
      infos: JSON.parse(JSON.stringify({
        structure: projet.structure || '',
        couleur: projet.couleur || '',
        lieux: projet.lieux || [],
        contacts: projet.contacts || [],
        feuilleRoute: projet.feuilleRoute || undefined,
      })),
      jours: ref ? ecartJours(ref, finRef) + 1 : 1,
      evenements: ref ? (planning || []).filter((e) => e.debut && e.fin).map((e) => versRelatif(e, ref, avecPersonnes, fonctionDe)).sort(tri) : [],
      // Tâches remises « à faire », échéance en jours avant/après le début
      taches: (taches || []).map((t) => ({
        titre: t.titre,
        notes: t.notes || '',
        priorite: t.priorite ?? 2,
        ...(t.phase ? { phase: t.phase } : {}),
        ...(Number(t.duree) > 0 ? { duree: Number(t.duree) } : {}),
        ...(t.jalon ? { jalon: true } : {}),
        responsable: avecPersonnes ? t.responsable || '' : '',
        dj: t.echeance && ref ? ecartJours(ref, t.echeance.slice(0, 10)) : null,
      })),
      // Équipe : fonctions (et personnes si demandé) ; contrats, DPAE et cachets repartent de zéro
      equipe: avecPersonnes ? (equipe || []).map((a) => ({ personneId: a.personneId, fonction: a.fonction || '' })) : [],
    },
  }
}

// Documents d'un nouveau projet créé depuis un modèle, à partir de `debut`
export function depuisModeleProjet(m, debut, { avecPersonnes = true } = {}) {
  const c = m.contenu
  const evenements = c.evenements.map((x) => {
    const e = versDate(x, debut)
    if (!avecPersonnes) {
      e.convoques = []
      e.postes = e.postes.map((p) => ({ ...p, personneId: '' }))
    }
    return e
  })
  const taches = c.taches.map((t) => ({
    id: nouvelId('tch'),
    titre: t.titre,
    notes: t.notes,
    statut: 'a_faire',
    priorite: t.priorite,
    ...(t.phase ? { phase: t.phase } : {}),
    ...(t.duree ? { duree: t.duree } : {}),
    ...(t.jalon ? { jalon: true } : {}),
    echeance: t.dj === null || t.dj === undefined ? '' : ajouterJours(debut, t.dj),
    responsable: avecPersonnes ? t.responsable : '',
    cree: new Date().toISOString(),
    faitLe: '',
  }))
  const equipe = avecPersonnes
    ? c.equipe.map((a) => ({ id: nouvelId('aff'), personneId: a.personneId, fonction: a.fonction, debut: '', fin: '', contrat: 'a_faire', dpae: false, dpaeDate: '', cachets: [], notes: '' }))
    : []
  return { infos: c.infos, fin: ajouterJours(debut, Math.max(1, c.jours) - 1), evenements, taches, equipe }
}

export const resumeModele = (m) =>
  m.type === 'journee'
    ? `${m.contenu.evenements.length} événement(s)`
    : `${m.contenu.jours} jour(s) · ${m.contenu.evenements.length} événement(s) · ${m.contenu.taches.length} tâche(s)${m.contenu.equipe.length ? ` · ${m.contenu.equipe.length} personne(s)` : ''}`

// Fonction d'une personne dans l'équipe embauchée (sinon son premier métier) ; '' hors équipe
export function fonctionsEquipe(equipeItems, trouverPersonne) {
  const m = new Map((equipeItems || []).map((a) => [a.personneId, a.fonction || trouverPersonne(a.personneId)?.metiers?.[0] || 'Tech.']))
  return (pid) => m.get(pid) || ''
}
