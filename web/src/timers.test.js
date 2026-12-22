import { describe, it, expect } from 'vitest'
import { lireDuree, prochaineHeure, nouveauTimer, restant, ecoule, etatTimer, basculer, reinitialiser, ajouterTemps, aSignaler, formatDuree, formatChrono, timersValides, progression } from './timers.js'

const T0 = new Date(2026, 11, 21, 19, 0, 0).getTime()

describe('timers', () => {
  it('lit les durées', () => {
    expect(lireDuree('5')).toBe(300000)
    expect(lireDuree('1:30')).toBe(90000)
    expect(lireDuree('1:05:00')).toBe(3900000)
    expect(lireDuree('90s')).toBe(90000)
    expect(lireDuree('1h30')).toBe(5400000)
    expect(lireDuree('1 h 30')).toBe(5400000)
    expect(lireDuree('45 min')).toBe(2700000)
    expect(lireDuree('2h')).toBe(7200000)
    expect(lireDuree('1,5')).toBe(90000)
    expect(lireDuree('')).toBe(null)
    expect(lireDuree('abc')).toBe(null)
    expect(lireDuree('1:75')).toBe(null)
  })
  it('heure cible : aujourd’hui ou demain', () => {
    expect(new Date(prochaineHeure('20:30', T0)).getHours()).toBe(20)
    expect(new Date(prochaineHeure('20:30', T0)).getDate()).toBe(21)
    expect(new Date(prochaineHeure('18h00', T0)).getDate()).toBe(22)
    expect(prochaineHeure('25:00', T0)).toBe(null)
  })
  it('compte à rebours : pause, reprise, fin, dépassement', () => {
    let t = nouveauTimer('rebours', 'Entracte', '15', T0)
    expect(t.libelle).toBe('Entracte')
    expect(restant(t, T0 + 60000)).toBe(14 * 60000)
    t = basculer(t, T0 + 60000)
    expect(etatTimer(t, T0 + 600000)).toBe('pause')
    expect(restant(t, T0 + 600000)).toBe(14 * 60000)
    t = basculer(t, T0 + 600000)
    expect(ecoule(t, T0 + 660000)).toBe(120000)
    expect(etatTimer(t, T0 + 600000 + 14 * 60000)).toBe('fini')
    expect(formatDuree(restant(t, T0 + 600000 + 14 * 60000 + 12500))).toBe('−0:12')
    t = ajouterTemps(t, 60000, T0 + 600000)
    expect(t.duree).toBe(16 * 60000)
    t = reinitialiser(t)
    expect(t.depart).toBe(null)
    expect(restant(t, T0 + 9e6)).toBe(16 * 60000)
  })
  it('jusqu’à une heure et chronomètre', () => {
    const h = nouveauTimer('heure', '', '20:30', T0)
    expect(h.libelle).toBe("Jusqu'à 20:30")
    expect(formatDuree(restant(h, T0))).toBe('1:30:00')
    expect(progression(h, T0 + 45 * 60000)).toBe(0.5)
    const c = nouveauTimer('chrono', 'Durée du spectacle', null, T0)
    expect(formatChrono(ecoule(c, T0 + 61900))).toBe('1:01')
    expect(restant(c, T0)).toBe(null)
    expect(nouveauTimer('rebours', 'x', 'zz', T0)).toBe(null)
  })
  it('signale une seule fois', () => {
    const t = nouveauTimer('rebours', 'a', '1', T0)
    let r = aSignaler([t], T0 + 30000)
    expect(r.fini).toEqual([])
    r = aSignaler([t], T0 + 60000)
    expect(r.fini).toEqual([t.id])
    expect(aSignaler(r.timers, T0 + 70000).fini).toEqual([])
  })
  it('formats et relecture', () => {
    expect(formatDuree(999)).toBe('0:01')
    expect(formatDuree(3723000)).toBe('1:02:03')
    expect(timersValides([{ id: 'a', type: 'rebours', duree: 0 }, { id: 'b', type: 'chrono' }, null, { id: 'c', type: 'x' }]).map((t) => t.id)).toEqual(['b'])
  })
})

import { demarrerShow, arreterShow, showEnCours, dureeShow, entreeJournal, noter, journalParJour, journalValide, detailEvenement } from './timers.js'
describe('show et journal', () => {
  it('show start / stop', () => {
    let s = demarrerShow(T0)
    expect(showEnCours(s)).toBe(true)
    expect(formatChrono(dureeShow(s, T0 + 3723400))).toBe('1:02:03')
    s = arreterShow(s, T0 + 5400000)
    expect(showEnCours(s)).toBe(false)
    expect(dureeShow(s, T0 + 9e6)).toBe(5400000)
    expect(arreterShow(s, T0 + 9e6).fin).toBe(T0 + 5400000)
  })
  it('journal par jour, dans l’ordre', () => {
    const t = nouveauTimer('rebours', 'Entracte', '20', T0)
    let j = []
    j = noter(j, entreeJournal('pause', t, T0 + 7 * 60000))
    j = noter(j, entreeJournal('ajout', t, T0))
    j = noter(j, entreeJournal('show-stop', null, T0 + 86400000, 5400000))
    const g = journalParJour(j)
    expect(g.map((x) => x.jour)).toEqual(['2026-12-21', '2026-12-22'])
    expect(g[0].entrees.map((e) => e.type)).toEqual(['ajout', 'pause'])
    expect(g[0].entrees[0].detail).toBe('compte à rebours de 20:00')
    expect(g[0].entrees[1].detail).toBe('reste 13:00')
    expect(g[1].entrees[0]).toMatchObject({ libelle: 'Show', detail: 'durée 1:30:00' })
    expect(detailEvenement('fin', t, T0 + 21 * 60000)).toBe('20:00 écoulées')
    expect(journalValide([{ quand: 1, type: 'x' }, { quand: 2, type: 'pause' }]).length).toBe(1)
  })
})

import { fusionnerEtat, etatPartage } from './timers.js'
describe('synchronisation', () => {
  it('fusionne timers, suppressions, show et journal', () => {
    const a = nouveauTimer('rebours', 'Entracte', '20', T0)
    const b = nouveauTimer('chrono', 'Spectacle', null, T0 + 1000)
    const pause = basculer(a, T0 + 60000) // pause sur RG
    const plus = ajouterTemps(a, 60000, T0 + 30000) // +1 plus ancien sur le téléphone
    const rg = { timers: [pause, b], show: demarrerShow(T0), journal: [entreeJournal('pause', pause, T0 + 60000)] }
    const tel = { timers: [plus], supprimes: { [b.id]: T0 + 90000 }, show: arreterShow(demarrerShow(T0), T0 + 120000), journal: [entreeJournal('suppression', b, T0 + 90000)] }
    const f = fusionnerEtat(rg, tel, T0 + 200000)
    expect(f.timers.map((t) => t.id)).toEqual([a.id])
    expect(f.timers[0].depart).toBe(null) // la pause, plus récente, gagne
    expect(f.show.fin).toBe(T0 + 120000)
    expect(f.journal.map((e) => e.type)).toEqual(['pause', 'suppression'])
    // même fin notée des deux côtés : une seule entrée
    const fin1 = entreeJournal('fin', a, T0 + 1)
    const fin2 = entreeJournal('fin', a, T0 + 2)
    expect(fusionnerEtat({ journal: [fin1] }, { journal: [fin2] }).journal.length).toBe(1)
    // journal effacé d'un côté : les entrées antérieures disparaissent partout
    expect(fusionnerEtat({ journal: [fin1], efface: T0 + 5 }, { journal: [fin2] }).journal.length).toBe(0)
    expect(etatPartage(null)).toMatchObject({ timers: [], journal: [], show: null })
  })
})
