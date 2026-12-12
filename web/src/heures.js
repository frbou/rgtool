import { state, isoLocal, ajouterJours } from './state.js'
import { reglesProjet, plusStricte } from './conventions.js'
import { horsTravail, heures } from './planning.js'
import { dureePlage, jourDe } from './pointage.js'

// Calculs communs aux pages « Heures » (suivi de l'équipe) et « Plannings
// individuels » (envoi du planning de la semaine), tous projets confondus.
// Les projets archivés sont ignorés.

export const lundiDe = (iso) => {
  const d = new Date(iso + 'T12:00')
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return isoLocal(d)
}
export const joursEntre = (du, au) => {
  const out = []
  for (let j = du; j <= au; j = ajouterJours(j, 1)) out.push(j)
  return out
}
// Numéro de semaine ISO
export function numeroSemaine(iso) {
  const d = new Date(iso + 'T12:00')
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7))
  const jan4 = new Date(d.getFullYear(), 0, 4, 12)
  return 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7)
}
export const fmtJourLong = (iso) => {
  const s = new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  return s[0].toUpperCase() + s.slice(1)
}
export const fmtJourCourt = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
export const dureeMaxSemaine = () => Number(state.config?.regles?.dureeMaxSemaineHeures) || 48

// Convocations d'une personne sur une période : [{ e, s }] triées.
export function convocations(sourcesPlanning, pid, du, au) {
  const out = []
  for (const s of sourcesPlanning) {
    if (s.statut === 'Archivé') continue
    for (const e of s.doc.items || []) {
      if (!e.debut || !e.fin) continue
      const j = e.debut.slice(0, 10)
      if (j < du || j > au || !(e.convoques || []).includes(pid)) continue
      out.push({ e, s })
    }
  }
  return out.sort((a, b) => a.e.debut.localeCompare(b.e.debut))
}

// Heures prévues (planning, hors repas) et réelles (pointage) par personne et
// par jour, sur une période. Map pid → Map jour → { prevu, reel, pointe, projets:Set }
export function heuresParPersonne(sourcesPlanning, sourcesPointage, du, au) {
  const m = new Map()
  const cellule = (pid, jour) => {
    if (!m.has(pid)) m.set(pid, new Map())
    const p = m.get(pid)
    if (!p.has(jour)) p.set(jour, { prevu: 0, reel: 0, pointe: false, projets: new Set() })
    return p.get(jour)
  }
  for (const s of sourcesPlanning) {
    if (s.statut === 'Archivé') continue
    for (const e of s.doc.items || []) {
      if (!e.debut || !e.fin || e.fin <= e.debut || horsTravail(e)) continue
      const j = e.debut.slice(0, 10)
      if (j < du || j > au) continue
      for (const pid of e.convoques || []) {
        const c = cellule(pid, j)
        c.prevu += heures(e.debut, e.fin)
        c.projets.add(s.nom)
      }
    }
  }
  for (const s of sourcesPointage) {
    if (s.statut === 'Archivé') continue
    for (const x of s.doc.items || []) {
      if (!x.debut || !x.fin) continue
      const j = jourDe(x)
      if (j < du || j > au) continue
      const c = cellule(x.personneId, j)
      c.reel += dureePlage(x)
      c.pointe = true
      c.projets.add(s.nom)
    }
  }
  return m
}
// Heures retenues pour un jour : le réel s'il est pointé, sinon le prévu
export const retenu = (c) => (c ? (c.pointe ? c.reel : c.prevu) : 0)

// Moyenne hebdomadaire des n semaines qui finissent avec la semaine du lundi
// donné (semaines sans heures comptées à 0). parJour : Map jour → cellule.
export function moyenneGlissante(parJour, lundi, n) {
  if (!parJour || !n) return 0
  let total = 0
  for (const j of joursEntre(ajouterJours(lundi, -7 * (n - 1)), ajouterJours(lundi, 6))) total += retenu(parJour.get(j))
  return total / n
}

// --- Amplitude, repos quotidien et pauses, par personne et par jour ---
// Base du jour : les plages pointées s'il y en a, sinon les convocations du
// planning (hors repas). Rattachement au jour de début, comme les contrôles.
// r : règles d'un projet (reglesProjet / plusStricte), sinon les règles générales
export function reglesJournee(r = state.config?.regles || {}) {
  const nb = (v, d) => (v === undefined || v === null || v === '' ? d : Number(v) || 0)
  const repos = Number(r.reposQuotidienHeures) || 11
  return {
    repos,
    reduit: Math.min(Number(r.reposReduitHeures) || 0, repos),
    typesReduit: r.typesReposReduit || [],
    pauseApres: nb(r.pauseApresHeures, 6), // 0 = pas de contrôle
    pauseMin: nb(r.pauseMinutes, 20),
    amplMax: Number(r.amplitudeMaxHeures) || 0, // 0 = 24 h − repos
  }
}

// Pauses : une suite de travail sans interruption d'au moins `pauseMin` minutes
// ne doit pas dépasser `pauseApres` heures ; les pauses saisies au pointage
// (pauseMin d'une plage) comptent, une par tranche de `pauseApres` heures.
// Renvoie la plus longue suite en défaut { debut, travail } ou null.
export function pauseManquante(intervalles, regles = reglesJournee()) {
  const { pauseApres, pauseMin } = regles
  if (!pauseApres || !intervalles.length) return null
  const tri = [...intervalles].sort((a, b) => a.deb - b.deb)
  let pire = null
  let suite = null
  const verifier = () => {
    if (!suite) return
    const pausesNecessaires = Math.ceil(suite.travail / pauseApres - 1e-9) - 1
    const pausesFaites = pauseMin > 0 ? Math.floor(suite.pauses / pauseMin + 1e-9) : Infinity
    if (suite.travail > pauseApres + 1e-9 && pausesFaites < pausesNecessaires && (!pire || suite.travail > pire.travail)) pire = { debut: suite.deb, travail: suite.travail }
  }
  for (const x of tri) {
    const p = (x.pauseMin || 0) / 60
    const t = (x.fin - x.deb) / 3600000 - p
    if (suite && (x.deb - suite.fin) / 60000 < Math.max(pauseMin, 1)) {
      suite.travail += t
      suite.pauses += x.pauseMin || 0
      if (x.fin > suite.fin) suite.fin = x.fin
    } else {
      verifier()
      suite = { deb: x.deb, fin: x.fin, travail: t, pauses: x.pauseMin || 0 }
    }
  }
  verifier()
  return pire
}

// Map pid → Map jour → { debut, fin, amplitude, repos (h depuis la fin de la
// journée précédente, null si plus de 24 h), reposEtat et ampEtat ('ok'|'reduit'|'ko'),
// pause (suite en défaut ou null), pointe }
// reglesDe(cléProjet) : règles du projet (sa convention), par défaut reglesProjet.
export function journeesParPersonne(sourcesPlanning, sourcesPointage, du, au, reglesDe = reglesProjet) {
  const cache = new Map()
  const reglesDuJour = (cles) => {
    const k = [...cles].sort().join('|')
    if (!cache.has(k)) cache.set(k, reglesJournee(cles.size ? plusStricte([...cles].map((c) => reglesDe(c))) : undefined))
    return cache.get(k)
  }
  const depuis = ajouterJours(du, -2) // pour le repos avant le premier jour
  const plan = new Map()
  const pt = new Map()
  const case_ = (m, pid, j, init) => {
    if (!m.has(pid)) m.set(pid, new Map())
    const p = m.get(pid)
    if (!p.has(j)) p.set(j, init())
    return p.get(j)
  }
  for (const s of sourcesPlanning) {
    if (s.statut === 'Archivé') continue
    for (const e of s.doc.items || []) {
      if (!e.debut || !e.fin || e.fin <= e.debut || horsTravail(e)) continue
      const j = e.debut.slice(0, 10)
      if (j < depuis || j > au) continue
      for (const pid of e.convoques || []) {
        const c = case_(plan, pid, j, () => ({ items: [], types: new Set(), cles: new Set() }))
        c.items.push({ deb: new Date(e.debut), fin: new Date(e.fin), pauseMin: 0 })
        c.types.add(e.type)
        c.cles.add(s.cle)
      }
    }
  }
  for (const s of sourcesPointage) {
    if (s.statut === 'Archivé') continue
    for (const x of s.doc.items || []) {
      if (!x.debut || !x.fin || x.fin <= x.debut) continue
      const j = jourDe(x)
      if (j < depuis || j > au) continue
      case_(pt, x.personneId, j, () => []).push({ deb: new Date(x.debut), fin: new Date(x.fin), pauseMin: Number(x.pauseMin) || 0, cle: s.cle })
    }
  }
  const out = new Map()
  for (const pid of new Set([...plan.keys(), ...pt.keys()])) {
    const res = new Map()
    let finPrec = null
    let typesPrec = new Set()
    for (const j of joursEntre(depuis, au)) {
      const pl = plan.get(pid)?.get(j)
      const po = pt.get(pid)?.get(j)
      const items = po?.length ? po : pl?.items || []
      if (!items.length) continue
      const debut = new Date(Math.min(...items.map((x) => x.deb)))
      const fin = new Date(Math.max(...items.map((x) => x.fin)))
      const types = pl?.types || new Set()
      const regles = reglesDuJour(new Set([...(pl?.cles || []), ...(po || []).map((x) => x.cle).filter(Boolean)]))
      let repos = finPrec ? (debut - finPrec) / 3600000 : null
      if (repos != null && repos >= 24) repos = null
      // Repos réduit possible si l'une des deux journées relève d'un type autorisé
      const reduitOk = regles.reduit > 0 && [...types, ...typesPrec].some((t) => regles.typesReduit.includes(t))
      const reposEtat = repos == null || repos >= regles.repos - 1e-9 ? 'ok' : reduitOk && repos >= regles.reduit - 1e-9 ? 'reduit' : 'ko'
      const amplitude = (fin - debut) / 3600000
      // Amplitude au-delà de 24 h − repos : le repos de la journée ne peut pas être respecté
      const reduitJour = regles.reduit > 0 && [...types].some((t) => regles.typesReduit.includes(t))
      const plafond = (h) => Math.min(h, regles.amplMax || Infinity) // amplitude maximale de la convention
      const ampEtat = amplitude <= plafond(24 - regles.repos) + 1e-9 ? 'ok' : reduitJour && amplitude <= plafond(24 - regles.reduit) + 1e-9 ? 'reduit' : 'ko'
      if (j >= du) res.set(j, { debut, fin, amplitude, ampEtat, repos, reposEtat, pause: pauseManquante(items, regles), pointe: !!po?.length })
      if (!finPrec || fin > finPrec) finPrec = fin
      typesPrec = types
    }
    out.set(pid, res)
  }
  return out
}
