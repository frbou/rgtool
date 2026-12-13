import { describe, it, expect } from 'vitest'
import { calculSurete, arrondiSurete, debitParHeure, TEMPS_SURETE, categorieTypeL, serviceSSIAP, effectifPondere, calculDPS } from './outils.js'

describe('sûreté', () => {
  it('durée, files, effectif (palpation + sac, moyen 18 s)', () => {
    const t = TEMPS_SURETE.both.avg
    expect(debitParHeure(t)).toBe(200)
    expect(arrondiSurete('D', calculSurete('D', { E: 5000, F: 8 }, t))).toBe(187.5) // 5000 × 18 / 480
    expect(arrondiSurete('F', calculSurete('F', { E: 5000, D: 60 }, t))).toBe(25) // 25 files pile
    expect(arrondiSurete('F', calculSurete('F', { E: 5001, D: 60 }, t))).toBe(26) // une file de plus
    expect(arrondiSurete('E', calculSurete('E', { F: 8, D: 30 }, t))).toBe(800)
  })
  it('valeur manquante : pas de résultat', () => {
    expect(calculSurete('D', { E: 5000 }, 18)).toBeNull()
    expect(calculSurete('E', { F: 0, D: 30 }, 18)).toBeNull()
  })
})

describe('SSIAP (type L)', () => {
  it('catégories', () => {
    expect([50, 51, 300, 301, 700, 701, 1500, 1501].map(categorieTypeL)).toEqual([5, 4, 4, 3, 3, 2, 2, 1])
  })
  it('1re catégorie : agents de représentation au-delà de 6 000', () => {
    expect(serviceSSIAP(2000).rep).toEqual([{ n: 1, qui: 'SSIAP 1', detail: 'Agent de représentation' }])
    expect(serviceSSIAP(5000).rep[1].n).toBe(2)
    expect(serviceSSIAP(9000).rep[1].n).toBe(3)
    expect(serviceSSIAP(9001).rep[1].n).toBe(4)
  })
  it('2e à 4e : configuration à choisir, puis composition', () => {
    expect(serviceSSIAP(500).choix).toBe(true)
    expect(serviceSSIAP(1000, 'scene').ssi.map((x) => x.n)).toEqual([1, 2])
    expect(serviceSSIAP(500, 'scene').ssi.map((x) => x.n)).toEqual([2])
    expect(serviceSSIAP(500, 'autres').rep).toEqual([])
    expect(serviceSSIAP(40).horsChamp).toBe(true)
  })
})

describe('DPS (RNMSC)', () => {
  it('effectif pondéré au-delà de 100 000', () => {
    expect(effectifPondere(80000)).toBe(80000)
    expect(effectifPondere(150000)).toBe(125000)
  })
  it('seuils et nombre pair', () => {
    expect(calculDPS({ p1: 500, p2: 0.25, e1: 0.25, e2: 0.25 }).niveau).toBe(1) // RIS 0,375 → PAPS
    expect(calculDPS({ p1: 2000, p2: 0.25, e1: 0.25, e2: 0.25 }).intervenants).toBe(4) // RIS 1,5 → 4
    expect(calculDPS({ p1: 7000, p2: 0.25, e1: 0.25, e2: 0.25 }).intervenants).toBe(6) // RIS 5,25 → 6 → pair
  })
  it('exemples', () => {
    const a = calculDPS({ p1: 1000, p2: 0.35, e1: 0.3, e2: 0.3 }) // i 0,95 → RIS 0,95 → PAPS
    expect([a.niveau, a.intervenants]).toEqual([1, 2])
    const b = calculDPS({ p1: 5000, p2: 0.4, e1: 0.3, e2: 0.3 }) // RIS 5 → 6
    expect([b.niveau, b.intervenants]).toEqual([2, 6])
    const c = calculDPS({ p1: 20000, p2: 0.4, e1: 0.35, e2: 0.35 }) // RIS 22 → 22, ME
    expect([c.niveau, c.intervenants, c.alertes.length]).toEqual([3, 22, 2])
    expect(calculDPS({ p1: 100, p2: 0.25, e1: 0.25, e2: 0.25 }).niveau).toBe(0) // RIS 0,075
  })
})
