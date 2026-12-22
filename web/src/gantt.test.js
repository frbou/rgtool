import { describe, it, expect } from 'vitest'
import { barre, patchGlisser, plageGantt, etenduePhase, ecartJours, semaineISO } from './gantt.js'
import { phasesDe, phaseDe, PHASES_DEFAUT } from './phases.js'

describe('Gantt des tâches', () => {
  it('barre = durée finissant à l’échéance, un jour sans durée, point pour un jalon', () => {
    expect(barre({ echeance: '2027-03-10', duree: 3 })).toEqual({ debut: '2027-03-08', fin: '2027-03-10', jalon: false })
    expect(barre({ echeance: '2027-03-10' })).toEqual({ debut: '2027-03-10', fin: '2027-03-10', jalon: false })
    expect(barre({ echeance: '2027-03-10', duree: 4, jalon: true })).toEqual({ debut: '2027-03-10', fin: '2027-03-10', jalon: true })
    expect(barre({ duree: 2 })).toBe(null)
  })
  it('glisser : déplacer, bord droit, bord gauche', () => {
    const t = { echeance: '2027-03-10', duree: 3 }
    expect(patchGlisser(t, 2, 'deplacer')).toEqual({ echeance: '2027-03-12' })
    expect(patchGlisser(t, 2, 'fin')).toEqual({ echeance: '2027-03-12', duree: 5 })
    expect(patchGlisser(t, -5, 'fin')).toEqual({ echeance: '2027-03-08', duree: 1 })
    expect(patchGlisser(t, -2, 'debut')).toEqual({ duree: 5 })
    expect(patchGlisser(t, 5, 'debut')).toEqual({ duree: 1 })
    expect(patchGlisser({ echeance: '2027-03-10' }, -1, 'debut')).toEqual({ duree: 2 })
    expect(patchGlisser({ echeance: '2027-03-10' }, 2, 'fin')).toEqual({ echeance: '2027-03-12', duree: 3 })
    expect(patchGlisser({ echeance: '2027-03-10', jalon: true }, 2, 'fin')).toEqual({ echeance: '2027-03-12' })
    expect(patchGlisser(t, 0, 'deplacer')).toBe(null)
  })
  it('période et étendue', () => {
    const l = [{ echeance: '2027-03-10', duree: 3 }, { echeance: '2027-04-01' }, { titre: 'sans date' }]
    expect(plageGantt(l, { debut: '2027-04-05', aujourdhui: '2027-03-01', marge: 0 })).toEqual({ du: '2027-03-01', au: '2027-04-05' })
    expect(etenduePhase(l)).toEqual({ debut: '2027-03-08', fin: '2027-04-01' })
    expect(ecartJours('2027-02-27', '2027-03-02')).toBe(3)
    expect([semaineISO('2026-12-16'), semaineISO('2026-12-28'), semaineISO('2027-01-03'), semaineISO('2027-01-04'), semaineISO('2021-01-03')]).toEqual([51, 53, 53, 1, 53])
  })
  it('phases : défaut, noms modifiés, phase inconnue → préparation', () => {
    expect(phasesDe({}).map((p) => p.id)).toEqual(PHASES_DEFAUT.map((p) => p.id))
    const c = { phasesProjet: [{ id: 'etude', nom: 'Avant-projet' }, { id: 'com', nom: 'Communication' }] }
    expect(phasesDe(c).map((p) => p.nom)).toEqual(['Avant-projet', 'Préparation', 'Production / exploitation', 'Bilan', 'Communication'])
    expect(phaseDe({ phase: 'com' }, c)).toBe('com')
    expect(phaseDe({ phase: 'xx' }, c)).toBe('preparation')
    expect(phaseDe({}, c)).toBe('preparation')
  })
})

import { reunionsGantt } from './gantt.js'
describe('réunions du planning', () => {
  it('garde les réunions, regroupées par jour et triées', () => {
    const r = reunionsGantt([
      { id: 'a', type: 'Réunion de production', titre: 'Prod', debut: '2027-01-12T14:00', fin: '2027-01-12T15:00' },
      { id: 'b', type: 'Montage', debut: '2027-01-12T09:00' },
      { id: 'c', type: 'Reunion', titre: '', debut: '2027-01-12T10:00' },
      { id: 'd', type: 'Réunion', titre: 'Bilan', debut: '2027-01-05T18:00' },
    ])
    expect(r.map((x) => x.jour)).toEqual(['2027-01-05', '2027-01-12'])
    expect(r[1].items.map((x) => x.id)).toEqual(['c', 'a'])
    expect(r[1].items[0].titre).toBe('Reunion')
    expect(r[1].items[1].fin).toBe('15:00')
  })
})
