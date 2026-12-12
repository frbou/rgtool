import { describe, it, expect, beforeEach } from 'vitest'
import { state } from './state.js'
import { pauseManquante, journeesParPersonne, heuresParPersonne, moyenneGlissante, retenu } from './heures.js'
import { seuilJourRouge, niveauDuree } from './planning.js'

const REGLES = { reposQuotidienHeures: 11, dureeMaxJourHeures: 10, reposReduitHeures: 0, typesReposReduit: [], dureeMaxDerogationHeures: 0, pauseApresHeures: 6, pauseMinutes: 20 }
beforeEach(() => {
  state.config = { regles: { ...REGLES }, listes: { typesHorsTravail: ['Repas'] } }
})

const d = (h, m = 0, jour = 15) => new Date(2027, 0, jour, h, m)
const plage = (h1, m1, h2, m2, pauseMin = 0) => ({ deb: d(h1, m1), fin: d(h2, m2), pauseMin })
const evt = (type, debut, fin, convoques = ['p1']) => ({ id: debut, type, titre: type, debut, fin, convoques })
const source = (items) => [{ nom: 'Projet', statut: 'En cours', doc: { items } }]

describe('pauseManquante', () => {
  it('accepte deux demi-journées séparées par une pause', () => {
    expect(pauseManquante([plage(9, 0, 13, 0), plage(14, 0, 18, 0)])).toBeNull()
  })
  it('accepte 6 h pile, signale au-delà', () => {
    expect(pauseManquante([plage(9, 0, 15, 0)])).toBeNull()
    expect(pauseManquante([plage(9, 0, 16, 0)]).travail).toBe(7)
  })
  it('ne compte pas une interruption de moins de 20 min', () => {
    expect(pauseManquante([plage(9, 0, 13, 0), plage(13, 10, 17, 0)])).not.toBeNull()
  })
  it('enchaîne deux événements contigus', () => {
    expect(pauseManquante([plage(8, 0, 12, 0), plage(12, 0, 15, 0)]).travail).toBe(7)
  })
  it('compte la pause saisie au pointage, une par tranche de 6 h', () => {
    expect(pauseManquante([plage(9, 0, 16, 0, 30)])).toBeNull()
    expect(pauseManquante([plage(8, 0, 22, 0, 20)])).not.toBeNull()
    expect(pauseManquante([plage(8, 0, 22, 0, 40)])).toBeNull()
  })
  it('se désactive avec pauseApres = 0', () => {
    expect(pauseManquante([plage(8, 0, 20, 0)], { pauseApres: 0, pauseMin: 20 })).toBeNull()
  })
})

describe('journeesParPersonne', () => {
  it('calcule amplitude et repos depuis la veille', () => {
    const plan = source([evt('Montage', '2027-01-14T14:00', '2027-01-14T23:00'), evt('Montage', '2027-01-15T08:00', '2027-01-15T12:00'), evt('Repas', '2027-01-15T12:00', '2027-01-15T13:00'), evt('Réglages', '2027-01-15T13:00', '2027-01-15T18:00')])
    const j = journeesParPersonne(plan, [], '2027-01-15', '2027-01-15').get('p1').get('2027-01-15')
    expect(j.amplitude).toBe(10)
    expect(j.repos).toBe(9)
    expect(j.reposEtat).toBe('ko')
    expect(j.ampEtat).toBe('ok')
    expect(j.pause).toBeNull() // le repas coupe la journée
  })
  it('accepte le repos réduit pour les types autorisés', () => {
    Object.assign(state.config.regles, { reposReduitHeures: 9, typesReposReduit: ['Montage'] })
    const plan = source([evt('Montage', '2027-01-14T14:00', '2027-01-14T23:00'), evt('Montage', '2027-01-15T08:00', '2027-01-15T12:00')])
    expect(journeesParPersonne(plan, [], '2027-01-15', '2027-01-15').get('p1').get('2027-01-15').reposEtat).toBe('reduit')
  })
  it("signale une amplitude au-delà de 24 h − repos", () => {
    const plan = source([evt('Montage', '2027-01-15T08:00', '2027-01-15T12:00'), evt('Représentation', '2027-01-15T20:00', '2027-01-16T00:30')])
    const j = journeesParPersonne(plan, [], '2027-01-15', '2027-01-15').get('p1').get('2027-01-15')
    expect(j.amplitude).toBe(16.5)
    expect(j.ampEtat).toBe('ko')
  })
  it('prend le pointage à la place du planning', () => {
    const plan = source([evt('Montage', '2027-01-15T08:00', '2027-01-15T12:00')])
    const pt = [{ statut: 'En cours', doc: { items: [{ personneId: 'p1', debut: '2027-01-15T09:00', fin: '2027-01-15T17:00', pauseMin: 0 }] } }]
    const j = journeesParPersonne(plan, pt, '2027-01-15', '2027-01-15').get('p1').get('2027-01-15')
    expect(j.pointe).toBe(true)
    expect(j.amplitude).toBe(8)
    expect(j.pause.travail).toBe(8)
  })
  it('ignore les projets archivés', () => {
    const plan = [{ nom: 'Vieux', statut: 'Archivé', doc: { items: [evt('Montage', '2027-01-15T08:00', '2027-01-15T12:00')] } }]
    expect(journeesParPersonne(plan, [], '2027-01-15', '2027-01-15').size).toBe(0)
  })
})

describe('heures et moyenne hebdomadaire', () => {
  it('retient le réel pointé, sinon le prévu', () => {
    expect(retenu({ prevu: 8, reel: 9, pointe: true })).toBe(9)
    expect(retenu({ prevu: 8, reel: 0, pointe: false })).toBe(8)
    expect(retenu(undefined)).toBe(0)
  })
  it('fait la moyenne sur n semaines, semaines vides à 0', () => {
    // 2 semaines de 48 h (6 × 8 h) sur les 12 finissant la semaine du 11/01/2027
    const items = []
    for (const lundi of ['2027-01-04', '2027-01-11']) for (let i = 0; i < 6; i++) {
      const j = new Date(lundi + 'T12:00'); j.setDate(j.getDate() + i)
      const iso = j.toISOString().slice(0, 10)
      items.push(evt('Montage', `${iso}T08:00`, `${iso}T16:00`))
    }
    const parJour = heuresParPersonne(source(items), [], '2026-10-26', '2027-01-17').get('p1')
    expect(moyenneGlissante(parJour, '2027-01-11', 12)).toBe(8)
    expect(moyenneGlissante(parJour, '2027-01-11', 2)).toBe(48)
  })
})

describe('durée quotidienne', () => {
  it('orange au-delà de 10 h, rouge au-delà de 12 h', () => {
    expect(seuilJourRouge()).toBe(12)
    expect(niveauDuree(10.5)).toBe('orange')
    expect(niveauDuree(12)).toBe('orange')
    expect(niveauDuree(12.5)).toBe('rouge')
  })
  it('suit la durée portée réglée dans Paramètres', () => {
    state.config.regles.dureeMaxDerogationHeures = 13
    expect(niveauDuree(12.5)).toBe('orange')
  })
})
