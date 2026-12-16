// Bilan d'un projet (onglet Bilan, phase Bilan) : fonctions pures.

// Heures prévues (planning) et réelles (pointage) par personne ; l'écart ne compare que les jours pointés
// prevus : [{ pid, jour, h }] (valeurs de prevuParJour) ; reels : [{ pid, jour, h }] (plages pointées, durée nette)
export function bilanHeures(prevus, reels) {
  const m = new Map()
  const l = (pid) => m.get(pid) || m.set(pid, { pid, prevu: 0, prevuPointe: 0, reel: 0, jours: 0 }).get(pid)
  const pointes = new Set(reels.map((x) => x.pid + '|' + x.jour))
  for (const x of prevus) {
    l(x.pid).prevu += x.h
    if (pointes.has(x.pid + '|' + x.jour)) l(x.pid).prevuPointe += x.h
  }
  const jours = new Set()
  for (const x of reels) {
    l(x.pid).reel += x.h
    if (!jours.has(x.pid + '|' + x.jour)) l(x.pid).jours++
    jours.add(x.pid + '|' + x.jour)
  }
  const lignes = [...m.values()].map((x) => ({ ...x, ecart: x.reel - x.prevuPointe }))
  const total = lignes.reduce((t, x) => ({ prevu: t.prevu + x.prevu, prevuPointe: t.prevuPointe + x.prevuPointe, reel: t.reel + x.reel }), { prevu: 0, prevuPointe: 0, reel: 0 })
  return { lignes, total: { ...total, ecart: total.reel - total.prevuPointe } }
}

// Tâches par phase : total, faites, ouvertes, en retard (ouvertes après l'échéance, ou faites après)
// taches : [{ t }] ; phase(t) → id
export function bilanTaches(taches, phase, aujourdhui) {
  const parPhase = {}
  const ouvertes = []
  const retards = []
  for (const x of taches) {
    const t = x.t
    const p = (parPhase[phase(t)] ||= { total: 0, faites: 0, retard: 0 })
    p.total++
    const fait = t.statut === 'fait'
    const faitLe = (t.faitLe || '').slice(0, 10)
    const enRetard = t.echeance && (fait ? faitLe > t.echeance : t.echeance < aujourdhui)
    if (fait) p.faites++
    else ouvertes.push(x)
    if (enRetard) {
      p.retard++
      retards.push({ ...x, jours: Math.round((new Date((fait ? faitLe : aujourdhui) + 'T12:00') - new Date(t.echeance + 'T12:00')) / 86400000) })
    }
  }
  return { parPhase, ouvertes, retards: retards.sort((a, b) => b.jours - a.jours) }
}

// Matériel pointé manquant ou abîmé : pointages { cle: { etape: { statut, nb, note, le } } }
export function ecartsMateriel(pointages, nomDe = (refId) => refId) {
  const out = []
  for (const [cle, etapes] of Object.entries(pointages || {})) {
    for (const [etape, p] of Object.entries(etapes || {})) {
      if (p?.statut === 'manquant' || p?.statut === 'abime') out.push({ cle, nom: nomDe(cle.split(':').slice(1).join(':')), etape, statut: p.statut, nb: p.nb || 1, note: p.note || '', le: p.le || '' })
    }
  }
  return out.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
}

// Messages de la main courante à retenir
export const incidents = (messages) => (messages || []).filter((m) => m.severite === 'incident' || m.severite === 'urgent').sort((a, b) => (a.quand || '').localeCompare(b.quand || ''))

const h1 = (h) => {
  const m = Math.round(h * 60)
  return `${Math.floor(m / 60)} h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`
}
// Trame de la note de bilan (retour d'expérience), avec les chiffres du projet
export function trameBilan({ projet, heures, taches, materiel, incidents: inc }) {
  const l = [`Bilan — ${projet.nom}`, '']
  l.push('## Chiffres', `- Heures : ${h1(heures.total.prevu)} prévues, ${h1(heures.total.reel)} pointées (écart sur les jours pointés ${heures.total.ecart >= 0 ? '+' : '−'}${h1(Math.abs(heures.total.ecart))})`)
  l.push(`- Tâches : ${taches.ouvertes.length} non faite(s), ${taches.retards.length} en retard`)
  l.push(`- Main courante : ${inc.length} incident(s) ou urgence(s)`)
  l.push(`- Matériel : ${materiel.filter((x) => x.statut === 'manquant').length} manquant(s), ${materiel.filter((x) => x.statut === 'abime').length} abîmé(s)`)
  l.push('', '## Ce qui a bien marché', '- ', '', '## À améliorer', '- ', '', '## Pour la prochaine fois', '- ')
  return l.join('\n')
}
