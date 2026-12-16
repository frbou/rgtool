import { describe, it, expect } from 'vitest'
import { prochaineJournee, journeeCible, toucheJour, journeesAVenir, listeJournees, finPeriode } from './journeeTelephone.js'

const src = (cle, statut, ...debuts) => ({ cle, statut, doc: { items: debuts.map((d, i) => ({ id: 'e' + i, debut: d, fin: d.slice(0, 11) + '23:00' })) } })
describe('journée du téléphone', () => {
  it('prochaine journée des projets en cours ou à venir', () => {
    const s = [
      src('a', 'Confirmé', '2027-01-10T09:00', '2027-01-20T09:00'),
      src('b', 'En cours', '2027-01-15T14:00', '2027-01-15T08:00'),
      src('c', 'Archivé', '2027-01-12T09:00'),
      src('d', 'Option', '2027-01-11T09:00'),
      src('e', 'Terminé', '2027-01-13T09:00'),
    ]
    expect(prochaineJournee(s, '2027-01-11')).toEqual({ projetId: 'b', jour: '2027-01-15' })
    expect(prochaineJournee(s, '2027-01-10')).toEqual({ projetId: 'a', jour: '2027-01-10' }) // aujourd'hui compris
    expect(prochaineJournee(s, '2027-01-21')).toBe(null)
    // deux projets le même jour : celui qui commence le plus tôt
    expect(prochaineJournee([src('x', 'Confirmé', '2027-02-01T10:00'), src('y', 'Confirmé', '2027-02-01T07:30')], '2027-01-01').projetId).toBe('y')
  })
  it('journée choisie dans Jour J prioritaire tant qu\'elle n\'est pas passée', () => {
    const s = [src('a', 'Confirmé', '2027-01-10T09:00'), src('b', 'Confirmé', '2027-01-15T09:00')]
    expect(journeeCible(s, '2027-01-09', { projetId: 'b', jour: '2027-01-15' })).toMatchObject({ projetId: 'b', jour: '2027-01-15', manuelle: true })
    expect(journeeCible(s, '2027-01-16', { projetId: 'b', jour: '2027-01-15' })).toBe(null)
    expect(journeeCible(s, '2027-01-09', { projetId: 'a', jour: '2027-01-08' })).toEqual({ projetId: 'a', jour: '2027-01-10' })
  })
  it('événement qui déborde après minuit', () => {
    expect(toucheJour('2027-01-11', '2027-01-10T22:00', '2027-01-11T01:00')).toBe(true)
    expect(toucheJour('2027-01-11', '2027-01-10T20:00', '2027-01-10T23:00')).toBe(false)
  })
  it('liste des prochaines journées', () => {
    const s = [src('a', 'Confirmé', '2027-01-10T09:00', '2027-01-10T08:00', '2027-01-12T09:00'), src('b', 'En cours', '2027-01-10T07:00', '2027-01-11T09:00'), src('c', 'Option', '2027-01-10T06:00')]
    expect(journeesAVenir(s, '2027-01-10')).toEqual([{ projetId: 'b', jour: '2027-01-10' }, { projetId: 'a', jour: '2027-01-10' }, { projetId: 'b', jour: '2027-01-11' }, { projetId: 'a', jour: '2027-01-12' }])
    expect(journeesAVenir(s, '2027-01-11', 1)).toEqual([{ projetId: 'b', jour: '2027-01-11' }])
    expect(journeesAVenir(s, '2026-12-11').map((x) => x.jour)).toEqual(['2027-01-10', '2027-01-10']) // 31 jours : jusqu'au 10 janvier
    expect(finPeriode('2027-01-31', 31)).toBe('2027-03-02')
    // journée choisie dans Jour J ajoutée même au-delà de la période, et proposée par défaut
    const r = listeJournees(s, '2027-01-10', { projetId: 'a', jour: '2027-01-12' }, 2)
    expect(r.liste.map((x) => x.jour)).toEqual(['2027-01-10', '2027-01-10', '2027-01-11', '2027-01-12'])
    expect(r.defaut).toEqual({ projetId: 'a', jour: '2027-01-12' })
  })
})
