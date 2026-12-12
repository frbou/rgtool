import { computed } from 'vue'
import { api } from './api.js'
import { creerCollection, nouvelId } from './collection.js'
import { state, isoLocal, ajouterJours } from './state.js'
import { horsTravail, heures, agregePlanning } from './planning.js'
import { dureePlage, jourDe, agregePointage } from './pointage.js'
import { lieux } from './annuaire.js'

// Mes heures d'intermittent du spectacle (technicien, annexe 8) : contrats,
// formations, heures d'enseignement, arrêts maladie, comparés au seuil de
// 507 h sur les 12 mois qui précèdent la date anniversaire.
// intermittence.json : { items: [période], reglages: { dateAnniversaire, personneId, plus50ans } }
// période : { id, type, employeur, fonction, projetId, debut, fin (AAAA-MM-JJ, inclus),
//   heures, brut, aem (attestation employeur reçue), declare (déclaré à France Travail), notes }
export const intermittence = creerCollection({
  charger: () => api.global('intermittence'),
  enregistrer: (d) => api.saveGlobal('intermittence', d),
  memoriserSuppressions: true, // une journée pointée sur l'iPhone supprimée ici n'est pas réimportée
})
export const reglages = () => intermittence.etat.doc.reglages || {}

export const SEUIL = 507
export const HEURES_PAR_JOUR_MALADIE = 5
// Plafonds des heures assimilées sur la période de référence (règles 2026, à
// vérifier auprès de France Travail spectacle pour votre situation).
// Formation et enseignement partagent un plafond commun de 338 h (2/3 de 507) ;
// l'enseignement a en plus sa propre limite (70 h, 120 h à 50 ans et plus).
export const PLAFOND_FORMATION = 338
export const plafondEnseignement = () => (reglages().plus50ans ? 120 : 70)

export const TYPES = [
  { v: 'contrat', label: 'Contrat de travail', court: 'Contrat' },
  { v: 'formation', label: 'Formation suivie', court: 'Formation' },
  { v: 'enseignement', label: 'Heures d’enseignement dispensées', court: 'Enseignement' },
  { v: 'maladie', label: 'Arrêt maladie, accident, maternité', court: 'Arrêt' },
]
export const typeDe = (v) => TYPES.find((t) => t.v === v) || TYPES[0]

export function periodeVide(champs = {}) {
  const auj = isoLocal()
  return { id: nouvelId('int'), type: 'contrat', employeur: '', fonction: state.config?.identite?.fonction || '', projetId: '', debut: auj, fin: auj, heures: '', brut: '', aem: false, declare: false, notes: '', ...champs }
}

const jours = (du, au) => Math.round((new Date(au + 'T12:00') - new Date(du + 'T12:00')) / 86400000) + 1
export const finDe = (x) => (x.fin && x.fin >= x.debut ? x.fin : x.debut)
// Heures d'une période entière (arrêt : 5 h par jour indemnisé)
export const heuresPeriode = (x) => (x.type === 'maladie' ? jours(x.debut, finDe(x)) * HEURES_PAR_JOUR_MALADIE : Number(x.heures) || 0)

// Part des heures comprise entre du et au (au prorata des jours si la période déborde)
export function heuresEntre(x, du, au) {
  if (!x.debut) return 0
  const fin = finDe(x)
  const d = x.debut > du ? x.debut : du
  const f = fin < au ? fin : au
  if (d > f) return 0
  return (heuresPeriode(x) * jours(d, f)) / jours(x.debut, fin)
}

// --- Date anniversaire et période de référence ---
export function ajouterMois(iso, n) {
  const [y, m, d] = iso.split('-').map(Number)
  const c = new Date(Date.UTC(y, m - 1 + n, 1))
  const dernier = new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, 0)).getUTCDate()
  c.setUTCDate(Math.min(d, dernier))
  return c.toISOString().slice(0, 10)
}
// Prochaine date anniversaire (aujourd'hui compris) à partir de celle saisie
export function prochaineAnniversaire(da, auj = isoLocal()) {
  if (!da) return ''
  let n = 0
  while (ajouterMois(da, 12 * n) < auj) n++
  while (n > 0 && ajouterMois(da, 12 * (n - 1)) >= auj) n--
  return ajouterMois(da, 12 * n)
}
// Période de référence : les 12 mois qui précèdent la date anniversaire ;
// sans date anniversaire (première ouverture de droits), les 12 derniers mois.
export function periodeReference(auj = isoLocal()) {
  const da = prochaineAnniversaire(reglages().dateAnniversaire, auj)
  if (da) return { du: ajouterMois(da, -12), au: ajouterJours(da, -1), da }
  return { du: ajouterJours(ajouterMois(auj, -12), 1), au: auj, da: '' }
}

// Bilan d'une période : heures acquises (jusqu'à aujourd'hui) et prévues (après),
// par type, plafonds des heures assimilées appliqués.
export function bilan(du, au, auj = isoLocal()) {
  const brut = { acquis: {}, prevu: {} }
  for (const t of TYPES) brut.acquis[t.v] = brut.prevu[t.v] = 0
  let depuisProjets = 0
  for (const x of elementsComptes()) {
    const t = typeDe(x.type).v
    if (x.virtuel) depuisProjets += heuresEntre(x, du, au)
    brut.acquis[t] += heuresEntre(x, du, au < auj ? au : auj)
    if (au > auj) brut.prevu[t] += heuresEntre(x, ajouterJours(auj, 1), au)
  }
  let acquis = 0, prevu = 0
  const parType = {}
  const plafonnes = []
  // Retenu dans la limite max : les heures acquises d'abord, puis les prévues
  const retenir = (t, max) => {
    const a = brut.acquis[t.v], p = brut.prevu[t.v]
    const ra = Math.min(a, max)
    const rp = Math.min(p, max - ra)
    if (a + p > max + 1e-9) plafonnes.push({ type: t, total: a + p, max })
    parType[t.v] = { acquis: ra, prevu: rp }
    acquis += ra
    prevu += rp
    return ra + rp
  }
  // L'enseignement d'abord (sa limite propre), puis la formation dans ce qui reste des 338 h
  const ens = retenir(typeDe('enseignement'), Math.min(plafondEnseignement(), PLAFOND_FORMATION))
  retenir(typeDe('formation'), PLAFOND_FORMATION - ens)
  for (const t of TYPES) if (t.v !== 'enseignement' && t.v !== 'formation') retenir(t, Infinity)
  return { acquis, prevu, total: acquis + prevu, parType, plafonnes, depuisProjets }
}

// Heures par mois sur la période (contrats et assimilées, sans plafond)
export function parMois(du, au) {
  const out = []
  for (let m = du.slice(0, 7) + '-01'; m <= au; m = ajouterMois(m, 1)) {
    const debut = m < du ? du : m
    const finMois = ajouterJours(ajouterMois(m, 1), -1)
    const fin = finMois > au ? au : finMois
    let h = 0
    for (const x of elementsComptes()) h += heuresEntre(x, debut, fin)
    out.push({ mois: m.slice(0, 7), heures: h })
  }
  return out
}

// --- Rappels ---
// Contrats terminés depuis plus de 15 jours sans attestation employeur (AEM),
// ou mois écoulés non déclarés à France Travail.
export const aemManquantes = computed(() => {
  const limite = ajouterJours(isoLocal(), -15)
  return intermittence.etat.doc.items.filter((x) => x.type === 'contrat' && !x.aem && x.debut && finDe(x) <= limite)
})
export const nonDeclares = computed(() => {
  const auj = isoLocal()
  const moisCourant = auj.slice(0, 7)
  return intermittence.etat.doc.items.filter((x) => x.type === 'contrat' && !x.declare && x.debut && x.debut.slice(0, 7) < moisCourant)
})
// Date anniversaire dans moins de 90 jours et seuil pas atteint (heures prévues comprises)
export const alerteSeuil = computed(() => {
  if (!intermittence.etat.charge || !reglages().dateAnniversaire) return null
  const p = periodeReference()
  const restant = Math.round((new Date(p.da + 'T12:00') - new Date(isoLocal() + 'T12:00')) / 86400000)
  if (restant > 90) return null
  const b = bilan(p.du, p.au)
  return b.total >= SEUIL ? null : { da: p.da, restant, manque: SEUIL - b.total }
})

// Employeur d'un projet : la structure de l'onglet Infos, sinon le premier lieu
// du projet (une salle qui embauche), sinon le nom du projet.
export function employeurDuProjet(p) {
  if (!p) return ''
  return (p.structure || '').trim() || lieux.trouver((p.lieux || [])[0])?.nom || p.nom || ''
}

// --- Heures de mes projets RG (si je suis dans l'annuaire et convoqué) ---
// Comptées automatiquement, jour par jour (pointage s'il existe pour le jour,
// sinon planning hors repas), tant qu'aucune ligne saisie n'est liée au projet.
// Une ligne liée (projetId, d'après l'AEM) remplace les heures du projet.
export function heuresProjets(sourcesPlanning, sourcesPointage, pid) {
  if (!pid) return []
  const parProjet = new Map()
  const cell = (s, j) => {
    if (!parProjet.has(s.cle)) parProjet.set(s.cle, { s, jours: new Map() })
    const p = parProjet.get(s.cle).jours
    if (!p.has(j)) p.set(j, { prevu: 0, reel: 0, pointe: false })
    return p.get(j)
  }
  for (const s of sourcesPlanning) {
    for (const e of s.doc.items || []) {
      if (!e.debut || !e.fin || e.fin <= e.debut || horsTravail(e) || !(e.convoques || []).includes(pid)) continue
      cell(s, e.debut.slice(0, 10)).prevu += heures(e.debut, e.fin)
    }
  }
  for (const s of sourcesPointage) {
    for (const x of s.doc.items || []) {
      if (x.personneId !== pid || !x.debut || !x.fin) continue
      const c = cell(s, jourDe(x))
      c.reel += dureePlage(x)
      c.pointe = true
    }
  }
  const out = []
  for (const [cle, { s, jours: js }] of parProjet) {
    const parJour = [...js].map(([j, c]) => ({ j, h: c.pointe ? c.reel : c.prevu })).filter((x) => x.h > 0).sort((a, b) => a.j.localeCompare(b.j))
    if (!parJour.length) continue
    const projet = state.projets.find((p) => p.id === cle)
    const total = parJour.reduce((t, x) => t + x.h, 0)
    out.push({
      projetId: cle, nom: s.nom, statut: s.statut, employeur: employeurDuProjet(projet) || s.nom,
      debut: parJour[0].j, fin: parJour[parJour.length - 1].j, heures: Math.round(total * 100) / 100, jours: parJour.length, parJour,
      lie: intermittence.etat.doc.items.find((x) => x.projetId === cle) || null,
    })
  }
  return out.sort((a, b) => b.debut.localeCompare(a.debut))
}
export const projetsRG = computed(() => heuresProjets(agregePlanning.sources, agregePointage.sources, reglages().personneId))
// Lignes saisies + heures des projets non liés (une période virtuelle par jour)
export function elementsComptes() {
  const out = [...intermittence.etat.doc.items]
  for (const p of projetsRG.value) {
    if (p.lie) continue
    for (const x of p.parJour) out.push({ id: `${p.projetId}:${x.j}`, type: 'contrat', debut: x.j, fin: x.j, heures: x.h, projetId: p.projetId, virtuel: true })
  }
  return out
}
