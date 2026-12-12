import { describe, it, expect, vi } from 'vitest'
vi.mock('./api.js', () => ({ api: {} }))
const { state } = await import('./state.js')
const { plusStricte, conventionDuProjet, CONVENTIONS_PROPOSEES } = await import('./conventions.js')
const { journeesParPersonne } = await import('./heures.js')

const fpt = CONVENTIONS_PROPOSEES.find((c) => c.id === 'fpt').regles
const ccneac = CONVENTIONS_PROPOSEES.find((c) => c.id === 'idcc1285').regles

describe('conventionDuProjet', () => {
  const lieux = { l1: { id: 'l1', convention: 'fpt' }, l2: { id: 'l2' } }
  const trouver = (id) => lieux[id]
  it('prend celle du projet en priorité', () => {
    expect(conventionDuProjet({ convention: 'idcc1285', lieux: ['l1'] }, trouver)).toMatchObject({ origine: 'projet', convention: { id: 'idcc1285' } })
  })
  it('sinon celle du premier lieu qui en a une', () => {
    expect(conventionDuProjet({ convention: '', lieux: ['l2', 'l1'] }, trouver)).toMatchObject({ origine: 'lieu', convention: { id: 'fpt' } })
  })
  it('sinon aucune (règles générales)', () => {
    expect(conventionDuProjet({ lieux: ['l2'] }, trouver).convention).toBe(null)
  })
})

describe('plusStricte', () => {
  it('retient le repos le plus long, la durée la plus courte, sans dérogation si l’une n’en a pas', () => {
    const r = plusStricte([ccneac, fpt])
    expect(r.reposQuotidienHeures).toBe(11)
    expect(r.dureeMaxDerogationHeures).toBe(0)
    expect(r.reposReduitHeures).toBe(0)
    expect(r.amplitudeMaxHeures).toBe(12)
    expect(r.typesDureeDerogation).toEqual([])
  })
  it('une seule règle : inchangée', () => {
    expect(plusStricte([ccneac])).toBe(ccneac)
  })
})

describe('journeesParPersonne selon la convention du projet', () => {
  state.config = { regles: { reposQuotidienHeures: 11 }, listes: { typesHorsTravail: ['Repas'] } }
  const plan = [{ cle: 'p', statut: 'En cours', doc: { items: [
    { debut: '2027-01-15T08:00', fin: '2027-01-15T12:00', type: 'Montage', convoques: ['a'] },
    { debut: '2027-01-15T14:00', fin: '2027-01-15T20:30', type: 'Montage', convoques: ['a'] },
  ] } }]
  it('amplitude de 12 h 30 : correcte en général, hors limite en fonction publique (12 h)', () => {
    expect(journeesParPersonne(plan, [], '2027-01-15', '2027-01-15', () => ({ reposQuotidienHeures: 11 })).get('a').get('2027-01-15').ampEtat).toBe('ok')
    expect(journeesParPersonne(plan, [], '2027-01-15', '2027-01-15', () => fpt).get('a').get('2027-01-15').ampEtat).toBe('ko')
  })
})

describe('calculerControles selon la convention du projet', async () => {
  const { calculerControles } = await import('./planning.js')
  const src = (cle, items) => ({ cle, statut: 'En cours', doc: { items } })
  const e = (id, debut, fin, type = 'Montage') => ({ id, debut, fin, type, convoques: ['a'] })
  const jour11h = [e('1', '2027-01-15T08:00', '2027-01-15T13:00'), e('2', '2027-01-15T14:00', '2027-01-15T20:00')]
  it('11 h de montage : dépassement en général, admis jusqu’à 12 h en CCNEAC', () => {
    expect(calculerControles([src('p', jour11h)], { regles: () => ({ dureeMaxJourHeures: 10 }) }).duree.length).toBe(1)
    const c = calculerControles([src('p', jour11h)], { regles: () => ccneac })
    expect(c.duree.length).toBe(0)
    expect(c.dureeDerogation.length).toBe(1)
  })
  it('deux projets le même jour (CCNEAC + fonction publique) : la règle la plus stricte', () => {
    const c = calculerControles([src('cc', [jour11h[0]]), src('fp', [jour11h[1]])], { regles: (s) => (s.cle === 'cc' ? ccneac : fpt) })
    expect(c.duree.length).toBe(1)
  })
})
