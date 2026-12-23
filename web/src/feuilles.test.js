import { describe, it, expect, vi } from 'vitest'
vi.mock('./api.js', () => ({ api: {} }))
const { state } = await import('./state.js')
const { construireFeuille, fonctionsTenues, spectaclesDesCompagnies, enteteSpectacles } = await import('./feuilles.js')
const { structures } = await import('./annuaire.js')

state.config = { listes: { typesHorsTravail: ['Repas'] }, regles: {} }
const p = (id, categorie = 'Technique') => ({ id, prenom: id, nom: 'X', categorie, telephone: '06 00 00 00 0' + id.length })
const ana = p('ana'), ben = p('ben'), cyr = p('cyr'), dom = p('dom')
// Équipe du projet : fonction de l'affectation (identique sur tout le projet)
const equipe = [
  { a: { id: 'a1', fonction: 'Régie générale' }, p: ana },
  { a: { id: 'a2', fonction: 'Régie générale' }, p: ben },
  { a: { id: 'a3', fonction: 'Régie lumière' }, p: cyr },
  { a: { id: 'a4', fonction: 'Régie plateau' }, p: dom },
]
const poste = (fonction, personneId) => ({ id: fonction + personneId, fonction, personneId })
const evt = (id, debut, postes, type = 'Montage') => ({ id, type, titre: type, debut, fin: debut.slice(0, 11) + '23:00', public: 'tous', postes, convoques: postes.map((x) => x.personneId) })
// J1 : ben RG, ana au plateau ; J2 : ana RG, dom au plateau, ben absent
const evenements = [
  evt('e1', '2027-01-24T10:00', [poste('Régie générale', 'ben'), poste('Régie lumière', 'cyr'), poste('Régie plateau', 'ana')]),
  evt('r1', '2027-01-24T13:00', [poste('Régie générale', 'ben'), poste('Régie plateau', 'ana')], 'Repas'),
  evt('e2', '2027-01-26T08:00', [poste('Régie générale', 'ana'), poste('Régie lumière', 'cyr'), poste('Régie plateau', 'dom')]),
]
const base = { projet: { nom: 'P', lieux: [] }, evenements, equipe, logistique: {} }
const feuille = (du, au, extra = {}) => construireFeuille({ ...base, du, au, variante: 'technique', ...extra })
const lignes = (f) => f.equipe.map((x) => `${x.p.id} ${x.fonction}`)

describe('feuilles de route et changements dans l’équipe', () => {
  it('fonctions tenues sur les postes, repas exclus', () => {
    expect(fonctionsTenues(evenements, 'ana')).toEqual(['Régie plateau', 'Régie générale'])
  })
  it('équipe du jour : seulement les présents, avec la fonction tenue ce jour-là', () => {
    expect(lignes(feuille('2027-01-24', '2027-01-24'))).toEqual(['ben Régie générale', 'ana Régie plateau', 'cyr Régie lumière'])
    expect(lignes(feuille('2027-01-26', '2027-01-26'))).toEqual(['ana Régie générale', 'cyr Régie lumière', 'dom Régie plateau'])
  })
  it('sur toute la période : fonctions successives', () => {
    expect(lignes(feuille('2027-01-24', '2027-01-26'))).toContain('ana Régie plateau / Régie générale')
  })
  it('feuille nominative : fonction du jour et téléphones réservés à la régie générale du jour', () => {
    const j1 = feuille('2027-01-24', '2027-01-24', { variante: 'nominative', personne: ana })
    expect([j1.fonction, j1.telEquipe]).toEqual(['Régie plateau', false])
    const j2 = feuille('2027-01-26', '2027-01-26', { variante: 'nominative', personne: ana })
    expect([j2.fonction, j2.telEquipe]).toEqual(['Régie générale', true])
  })
  it('sans aucune convocation sur la période : toute l’équipe, fonction de l’affectation', () => {
    const f = construireFeuille({ ...base, evenements: [], du: '2027-01-24', au: '2027-01-24', variante: 'technique' })
    expect(f.equipe.length).toBe(4)
    expect(f.equipe[0].fonction).toBe('Régie générale')
  })
})

describe('spectacle et compagnie en tête des feuilles', () => {
  structures.etat.doc.items = [
    { id: 'c1', nom: 'Compagnie du Fil tendu', spectacles: [{ id: 's1', titre: 'Ciel d’été' }] },
    { id: 'c2', nom: 'Opéra', spectacles: [{ id: 's2', titre: 'Ciné concert' }, { id: 's3', titre: 'Gala' }] },
  ]
  it('compagnie liée au projet : son seul spectacle, ou celui dont le titre est dans le nom du projet', () => {
    expect(spectaclesDesCompagnies({ nom: 'Théâtre des Tilleuls 24-26/01 Ciel d’Été', structures: ['c1'] }).map((x) => x.sp.id)).toEqual(['s1'])
    expect(spectaclesDesCompagnies({ nom: 'Opéra — gala de fin', structures: ['c2'] }).map((x) => x.sp.id)).toEqual(['s3'])
    expect(spectaclesDesCompagnies({ nom: 'Autre', structures: ['c2'] })).toEqual([])
  })
  it('en-tête : « Spectacle — Compagnie », sinon le nom des compagnies', () => {
    const sp = spectaclesDesCompagnies({ nom: 'x', structures: ['c1'] })
    expect(enteteSpectacles(sp)).toEqual(['« Ciel d’été » — Compagnie du Fil tendu'])
    expect(enteteSpectacles([], ['c2'])).toEqual(['Opéra'])
    const f = construireFeuille({ ...base, projet: { nom: 'Tilleuls Ciel d’été', lieux: [], structures: ['c1'] }, du: '2027-01-24', au: '2027-01-24', variante: 'technique' })
    expect(f.entete).toEqual(['« Ciel d’été » — Compagnie du Fil tendu'])
  })
})
