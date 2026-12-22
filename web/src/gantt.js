// Gantt de la to-do d'un projet : une tâche = barre de `duree` jours finissant à son échéance
// (sans durée : un jour) ; un jalon (`t.jalon`) est un point ◆ à son échéance. Dates 'AAAA-MM-JJ', calculs en jours calendaires.
const jour = (s) => new Date(s + 'T12:00')
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const plusJours = (s, n) => {
  const d = jour(s)
  d.setDate(d.getDate() + n)
  return iso(d)
}
export const ecartJours = (a, b) => Math.round((jour(b) - jour(a)) / 86400000)
export const dureeDe = (t) => Math.max(0, Math.round(Number(t?.duree) || 0))
export const estJalon = (t) => !!t?.jalon

// { debut, fin, jalon } ou null si la tâche n'a pas d'échéance
export function barre(t) {
  if (!t?.echeance) return null
  if (estJalon(t)) return { debut: t.echeance, fin: t.echeance, jalon: true }
  const d = dureeDe(t) || 1
  return { debut: plusJours(t.echeance, -(d - 1)), fin: t.echeance, jalon: false }
}

// Patch après un glisser de `dj` jours : mode 'deplacer' (toute la barre), 'fin' (bord droit), 'debut' (bord gauche)
export function patchGlisser(t, dj, mode) {
  if (!dj || !t?.echeance) return null
  if (estJalon(t)) return { echeance: plusJours(t.echeance, dj) }
  const d = dureeDe(t) || 1
  if (mode === 'fin') {
    const nd = Math.max(1, d + dj)
    return { echeance: plusJours(t.echeance, nd - d), duree: nd }
  }
  if (mode === 'debut') {
    const nd = Math.max(1, d - dj)
    return nd === d ? null : { duree: nd }
  }
  return { echeance: plusJours(t.echeance, dj) }
}

// Période affichée : toutes les barres, le projet, et aujourd'hui, avec une marge
export function plageGantt(taches, { debut, fin, aujourdhui, marge = 3, autres = [] } = {}) {
  const dates = autres.filter(Boolean)
  for (const t of taches) {
    const b = barre(t)
    if (b) dates.push(b.debut, b.fin)
  }
  if (debut) dates.push(debut)
  if (fin) dates.push(fin)
  if (aujourdhui) dates.push(aujourdhui)
  if (!dates.length) return null
  dates.sort()
  return { du: plusJours(dates[0], -marge), au: plusJours(dates[dates.length - 1], marge) }
}

// Numéro de semaine ISO (lundi → dimanche, semaine 1 = celle du premier jeudi)
export function semaineISO(s) {
  const d = jour(s)
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)) // jeudi de la semaine
  const j1 = new Date(d.getFullYear(), 0, 4, 12)
  return 1 + Math.round((d - j1) / 86400000 / 7 - (3 - ((j1.getDay() + 6) % 7)) / 7)
}

// Étendue d'une phase d'après ses tâches
export function etenduePhase(taches) {
  const bs = taches.map(barre).filter(Boolean)
  if (!bs.length) return null
  return { debut: bs.map((b) => b.debut).sort()[0], fin: bs.map((b) => b.fin).sort().at(-1) }
}

// Réunions du planning du projet (type contenant « réunion », comme notes.js estReunion), regroupées par jour :
// [{ jour, items: [{ id, heure, fin, titre, type }] }] dans l'ordre chronologique
export function reunionsGantt(evenements) {
  const parJour = new Map()
  for (const e of evenements || []) {
    if (!/r[ée]union/i.test(e?.type || '') || typeof e.debut !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(e.debut)) continue
    const jour = e.debut.slice(0, 10)
    if (!parJour.has(jour)) parJour.set(jour, [])
    parJour.get(jour).push({ id: e.id, heure: e.debut.slice(11, 16), fin: typeof e.fin === 'string' ? e.fin.slice(11, 16) : '', titre: e.titre || e.type, type: e.type })
  }
  return [...parJour.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([jour, items]) => ({ jour, items: items.sort((a, b) => a.heure.localeCompare(b.heure)) }))
}
