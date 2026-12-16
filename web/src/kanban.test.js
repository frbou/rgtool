import { describe, it, expect } from 'vitest'
import { colonnesKanban, patchColonne } from './kanban.js'

const x = (id, statut, extra = {}) => ({ t: { id, statut, ...extra }, s: { cle: 'general' } })

describe('kanban des tâches', () => {
  it('répartit par statut, faites récentes seulement, tri appliqué', () => {
    const l = [
      x('a', 'a_faire', { echeance: '2026-12-20' }),
      x('b', 'a_faire', { echeance: '2026-12-10' }),
      x('c', 'en_cours'),
      x('d', 'fait', { faitLe: '2026-12-15T10:00:00Z' }),
      x('e', 'fait', { faitLe: '2026-11-01T10:00:00Z' }),
      x('f', undefined),
    ]
    const trier = (p, q) => (p.t.echeance || '9').localeCompare(q.t.echeance || '9')
    const c = colonnesKanban(l, { trier, aujourdhui: '2026-12-16' })
    expect(c.a_faire.map((y) => y.t.id)).toEqual(['b', 'a', 'f'])
    expect(c.en_cours.map((y) => y.t.id)).toEqual(['c'])
    expect(c.fait.map((y) => y.t.id)).toEqual(['d'])
    expect(c.anciennes.map((y) => y.t.id)).toEqual(['e'])
  })
  it('patch de changement de colonne', () => {
    expect(patchColonne({ statut: 'a_faire' }, 'en_cours')).toEqual({ statut: 'en_cours' })
    expect(patchColonne({ statut: 'fait' }, 'fait')).toBe(null)
    expect(patchColonne({ statut: 'fait' }, 'autre')).toBe(null)
  })
})
