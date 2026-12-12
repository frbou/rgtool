import { describe, it, expect, vi } from 'vitest'
vi.mock('./api.js', () => ({ api: {} }))
const { doitRappeler, cleAEnvoyer } = await import('./soutien.js')

describe('doitRappeler', () => {
  it('rappelle après 30 jours sans clé', () => {
    expect(doitRappeler({ actif: false, dernierRappel: '2026-11-01' }, '2026-12-01')).toBe(true)
    expect(doitRappeler({ actif: false, dernierRappel: '2026-11-02' }, '2026-12-01')).toBe(false)
  })
  it('ne rappelle jamais avec une clé active', () => {
    expect(doitRappeler({ actif: true, dernierRappel: '2025-01-01' }, '2026-12-01')).toBe(false)
  })
  it('ne rappelle pas avant le premier enregistrement', () => {
    expect(doitRappeler({ actif: false, dernierRappel: '' }, '2026-12-01')).toBe(false)
  })
})

describe('cleAEnvoyer', () => {
  const local = { actif: true, cle: 'RGS1.x.y', fin: '2027-12-12' }
  it("n'envoie rien si le serveur n'exige pas de clé", () => {
    expect(cleAEnvoyer({ exige: false, etat: 'libre' }, local)).toBe(false)
    expect(cleAEnvoyer(null, local)).toBe(false)
  })
  it('envoie la clé si le serveur ne l’a pas, l’a expirée ou plus ancienne', () => {
    expect(cleAEnvoyer({ exige: true, etat: 'absent' }, local)).toBe(true)
    expect(cleAEnvoyer({ exige: true, etat: 'grace', fin: '2026-01-01' }, local)).toBe(true)
    expect(cleAEnvoyer({ exige: true, etat: 'ok', fin: '2026-12-31' }, local)).toBe(true)
  })
  it('ne renvoie pas une clé déjà connue, ni sans clé active', () => {
    expect(cleAEnvoyer({ exige: true, etat: 'ok', fin: '2027-12-12' }, local)).toBe(false)
    expect(cleAEnvoyer({ exige: true, etat: 'absent' }, { actif: false, cle: '' })).toBe(false)
  })
})
