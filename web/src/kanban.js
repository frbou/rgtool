// Vue en colonnes (kanban) des tâches : une colonne par statut.
// Les tâches faites depuis plus de `joursFaites` jours sont repliées (comptées à part).
export const COLONNES_KANBAN = [
  { v: 'a_faire', label: 'À faire' },
  { v: 'en_cours', label: 'En cours' },
  { v: 'fait', label: 'Fait' },
]

// liste [{ t, s }] → { a_faire, en_cours, fait, anciennes } ; trier(a, b) = ordre des colonnes ouvertes
export function colonnesKanban(liste, { trier, aujourdhui, joursFaites = 14 } = {}) {
  const d = new Date(aujourdhui + 'T12:00')
  d.setDate(d.getDate() - joursFaites)
  const limite = d.toISOString().slice(0, 10)
  const c = { a_faire: [], en_cours: [], fait: [], anciennes: [] }
  for (const x of liste) {
    const st = x.t.statut
    if (st === 'fait') ((x.t.faitLe || '').slice(0, 10) >= limite ? c.fait : c.anciennes).push(x)
    else (st === 'en_cours' ? c.en_cours : c.a_faire).push(x)
  }
  if (trier) {
    c.a_faire.sort(trier)
    c.en_cours.sort(trier)
  }
  const recentes = (a, b) => (b.t.faitLe || '').localeCompare(a.t.faitLe || '')
  c.fait.sort(recentes)
  c.anciennes.sort(recentes)
  return c
}

// Changement de colonne : patch à appliquer à la tâche (null si rien ne change)
export const patchColonne = (t, statut) => (!t || t.statut === statut || !COLONNES_KANBAN.some((c) => c.v === statut) ? null : { statut })
