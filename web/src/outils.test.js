import { describe, it, expect } from 'vitest'
import { calculSurete, arrondiSurete, debitParHeure, TEMPS_SURETE, categorieTypeL, serviceSSIAP, configSSIAP, conventionMS46Possible, effectifPondere, calculDPS, largeurUP, degagementsCO38, repartirUP, degagementsEtablissement, degagementsBalcon } from './outils.js'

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
    expect([configSSIAP('integre', 'm2'), configSSIAP('adosse', 'm1'), configSSIAP('adosse', ''), configSSIAP('isolable', ''), configSSIAP('', 'm2')]).toEqual(['scene', 'autres', '', 'autres', ''])
    expect(serviceSSIAP(2000).ssi.map((x) => x.qui)).toEqual(['SSIAP 2', 'SSIAP 1'])
    expect([300, 301].map(conventionMS46Possible)).toEqual([true, false])
    // L 14 §2 / §3 : pas de service de représentation, 1 personne désignée hors 1re catégorie
    expect(serviceSSIAP(500, '', 'projection')).toMatchObject({ rep: [], ssi: [{ n: 1 }] })
    expect(serviceSSIAP(2000, '', 'autre').rep).toEqual([])
    expect(serviceSSIAP(5000, '', 'projection').ssi[0].detail).toMatch(/seul à ne pas pouvoir/)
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

describe('dégagements (CO 38)', () => {
  it('largeurs', () => {
    expect([1, 2, 3, 5].map(largeurUP)).toEqual([0.9, 1.4, 1.8, 3])
  })
  it('tranches', () => {
    expect(degagementsCO38(19)).toMatchObject({ nb: 1, up: 1 })
    expect(degagementsCO38(50)).toMatchObject({ nb: 2, accessoire: true })
    expect(degagementsCO38(100)).toMatchObject({ nb: 2, up: 2 })
    expect(degagementsCO38(101)).toMatchObject({ nb: 2, up: 3, repartition: [2, 1] }) // 1,40 + 0,90
    expect(degagementsCO38(300)).toMatchObject({ nb: 2, up: 4, repartition: [2, 2] }) // 2 × 1,40
    expect(degagementsCO38(480)).toMatchObject({ nb: 2, up: 6 })
    expect(degagementsCO38(500)).toMatchObject({ nb: 2, up: 6 })
    expect(degagementsCO38(501)).toMatchObject({ nb: 3, up: 6 })
    expect(degagementsCO38(1200)).toMatchObject({ nb: 4, up: 12, repartition: [3, 3, 3, 3] })
  })
  it('répartition', () => {
    expect(repartirUP(7, 3)).toEqual([3, 2, 2])
  })
  it('plusieurs salles : par salle, par niveau, total', () => {
    const r = degagementsEtablissement([{ nom: 'Grande salle', niveau: 0, effectif: 480 }, { nom: 'Studio', niveau: 1, effectif: 90 }, { nom: 'Foyer', niveau: 0, effectif: 60 }])
    expect(r.total).toBe(630)
    expect(r.niveaux.map((n) => [n.niveau, n.effectif, n.calc.up])).toEqual([[0, 540, 6], [1, 90, 2]])
    expect(r.etablissement).toMatchObject({ nb: 3, up: 7 })
    expect(r.salles[0].plus200).toBe(true)
    // une seule salle : L 23 §2 ne s'applique pas
    expect(degagementsEtablissement([{ nom: 'Grande salle', niveau: 0, effectif: 480 }]).salles[0].plus200).toBe(false)
  })
  it('balcons (L 20 §4)', () => {
    expect(degagementsBalcon(150)).toMatchObject({ nb: 2, repartition: [2, 2] })
    expect(degagementsBalcon(250)).toMatchObject({ nb: 2, repartition: [3, 3] })
    expect(degagementsBalcon(301)).toBeNull()
    const r = degagementsEtablissement([{ nom: 'Parterre', niveau: 0, effectif: 400 }, { nom: 'Balcon', niveau: 1, effectif: 180, balcon: true }])
    expect(r.salles[1].calc.repartition).toEqual([2, 2])
    expect(r.salles[0].plus200).toBe(false) // le balcon n'est pas une autre salle
    expect(r.niveaux[1].calc.repartition).toEqual([2, 2]) // niveau du balcon seul : L 20 §4
  })
})

import { categorieED, capaciteED, petitOP2, controlesED, degagementsED, exigencesED, dossierSecuriteED } from './outils.js'
describe('ensembles démontables', () => {
  it('catégories (art. 4)', () => {
    expect(categorieED({ type: 'scene', hauteur: 1.19 })).toBe('OP1')
    expect(categorieED({ type: 'scene', hauteur: 1.2 })).toBe('OP2')
    expect(categorieED({ type: 'scene', hauteur: 2 })).toBe('OP3')
    expect(categorieED({ type: 'tribune', hauteur: 3.4 })).toBe('OP2')
    expect(categorieED({ type: 'tribune', hauteur: 3.5 })).toBe('OP3')
    expect(categorieED({ type: 'passerelle', hauteur: 0.8, portee: 3 })).toBe('OP1')
    expect(categorieED({ type: 'passerelle', hauteur: 0.8, portee: 3.1 })).toBe('OP3')
    expect(categorieED({ type: 'os', hauteur: 3.49 })).toBe('OS1')
    expect(categorieED({ type: 'os', hauteur: 6.19 })).toBe('OS2')
    expect(categorieED({ type: 'os', hauteur: 6.2 })).toBe('OS3')
    expect(categorieED({ type: 'os', hauteur: '' })).toBe(null)
  })
  it('capacité (art. 5) et OP2 réduit', () => {
    expect(capaciteED({ sieges: 100, bancsMl: 10.5, deboutM2: 20, personnel: 4 })).toBe(100 + 21 + 60 + 4)
    expect(petitOP2('OP2', 299, 0)).toBe(true)
    expect(petitOP2('OP2', 300, 600)).toBe(false)
    expect(petitOP2('OP2', 800, 499)).toBe(true)
    expect(petitOP2('OP3', 100, 100)).toBe(false)
  })
  it('contrôles (annexe VII)', () => {
    const qui = (cat, p) => Object.fromEntries(controlesED(cat, p).map((c) => [c.id, c.qui]))
    expect(qui('OP1')).toMatchObject({ conception: 'fabricant', verification: null, avantPublic: 'TC', annuel: 'TC' })
    expect(qui('OP2', true)).toMatchObject({ conception: 'CT', verification: 'TC', annuel: 'TC' })
    expect(qui('OP2', false)).toMatchObject({ conception: 'CT', verification: 'OA', annuel: 'OA' })
    expect(qui('OP3')).toMatchObject({ verification: 'OA', annuel: 'OA', modification: 'CT' })
    expect(qui('OS1')).toMatchObject({ conception: 'fabricant', verification: null, modification: 'fabricant' })
    expect(qui('OS2')).toMatchObject({ conception: 'CT', verification: 'TC', annuel: 'TC' })
    expect(qui('OS3')).toMatchObject({ verification: 'OA', annuel: 'OA' })
  })
  it('dégagements (art. 16) et exigences', () => {
    expect(degagementsED(19)).toMatchObject({ nb: 1, up: 1 })
    expect(degagementsED(301, true)).toMatchObject({ nb: 2, up: 3 })
    expect(degagementsED(301, false)).toMatchObject({ nb: 2, up: 4 })
    expect(degagementsED(501)).toMatchObject({ nb: 3 })
    const arts = (e, o) => exigencesED(e, o).map((x) => x.art)
    expect(arts({ type: 'os', hauteur: 7 }, { pleinAir: true })).toContain('art. 32 §2')
    expect(arts({ type: 'os', hauteur: 7 }, { pleinAir: false })).not.toContain('art. 32 §2')
    expect(arts({ type: 'scene', hauteur: 0.4 })).toContain('art. 20')
    expect(arts({ type: 'scene', hauteur: 0.2 })).not.toContain('art. 20')
    expect(dossierSecuriteED(['OP1'], { kVA: 40 }).at(-1)).toMatch(/organisme accrédité/)
  })
})
