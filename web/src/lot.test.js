import { describe, it, expect, vi } from 'vitest'
vi.mock('./api.js', () => ({ api: {} }))
const { state } = await import('./state.js')
const { lotLieu, lotAffecter, lotRemplacer, lotConvoquer } = await import('./lot.js')

state.config = { listes: { typesHorsTravail: ['Repas'] }, regles: {} }
const poste = (fonction, personneId = '') => ({ id: fonction + personneId, fonction, personneId })
const evts = () => [
  { id: 'a', type: 'Montage', lieuId: 'l1', postes: [poste('Régie générale', 'kam'), poste('Régie plateau', 'ana')], convoques: ['kam', 'ana'] },
  { id: 'b', type: 'Représentation', lieuId: 'l1', postes: [], convoques: ['kam', 'ana'] },
  { id: 'r', type: 'Repas', lieuId: '', lieuRepas: 'Catering', postes: [], convoques: ['kam'] },
]

describe('modifications groupées du planning', () => {
  it('lieu : événements de travail seulement', () => {
    const l = evts()
    expect(lotLieu(l, 'l2')).toBe(2)
    expect(l.map((e) => e.lieuId)).toEqual(['l2', 'l2', ''])
  })
  it('affecter une fonction : remplace l’occupant, crée le poste au besoin', () => {
    const l = evts()
    expect(lotAffecter(l.slice(0, 2), 'Régie générale', 'ana')).toBe(2)
    expect(l[0].postes.map((p) => `${p.fonction}=${p.personneId}`)).toEqual(['Régie générale=ana', 'Régie plateau='])
    expect(l[0].convoques).toEqual(['ana']) // kam n'a plus de poste : retiré des convoqués
    expect(l[1].postes.map((p) => `${p.fonction}=${p.personneId}`)).toEqual(['Régie générale=ana'])
    expect(l[1].convoques).toEqual(['kam', 'ana']) // convoqué sans poste : inchangé
  })
  it('remplacer une personne : postes et convoqués, repas compris ; retirer', () => {
    const l = evts()
    expect(lotRemplacer(l, 'kam', 'dom')).toBe(3)
    expect(l[0].postes[0].personneId).toBe('dom')
    expect(l.map((e) => e.convoques.join(','))).toEqual(['ana,dom', 'ana,dom', 'dom'])
    expect(lotRemplacer(l, 'ana', '')).toBe(2)
    expect(l[0].postes[1].personneId).toBe('')
    expect(l[1].convoques).toEqual(['dom'])
  })
  it('convoquer', () => {
    const l = evts()
    expect(lotConvoquer(l, 'ana')).toBe(1)
    expect(l[2].convoques).toEqual(['kam', 'ana'])
  })
})
