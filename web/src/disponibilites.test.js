import { describe, it, expect, vi } from 'vitest'
vi.mock('./api.js', () => ({ api: {} }))
const { state } = await import('./state.js')
const { besoinsPeriode, profilsCorrespondants, datesPour, etatDispo, resumeReponse, texteMail } = await import('./disponibilites.js')
const { candidats } = await import('./postes.js')
const { personnes } = await import('./annuaire.js')

state.config = { listes: { typesHorsTravail: ['Repas'] }, regles: {} }
const evt = (id, debut, fin, postes, convoques = []) => ({ id, type: 'Montage', titre: 'Montage', debut, fin, postes, convoques })
const libre = (id, fonction) => ({ id, fonction, personneId: '' })
const sources = [
  { cle: 'p1', nom: 'Projet A', statut: 'En cours', doc: { items: [
    evt('e1', '2027-03-02T09:00', '2027-03-02T18:00', [libre('a', 'Régie lumière'), libre('b', 'Régie lumière'), libre('c', 'Machiniste')]),
    evt('e2', '2027-03-03T09:00', '2027-03-03T18:00', [libre('d', 'Régie lumière')]),
    evt('e3', '2027-03-20T09:00', '2027-03-20T18:00', [libre('e', 'Régie lumière')]), // hors période
    { id: 'r', type: 'Repas', debut: '2027-03-02T12:00', fin: '2027-03-02T13:00', postes: [libre('f', 'Régie lumière')] },
  ] } },
  { cle: 'p2', nom: 'Projet B', statut: 'En cours', doc: { items: [evt('x', '2027-03-03T10:00', '2027-03-03T12:00', [], ['lea'])] } },
  { cle: 'p3', nom: 'Vieux', statut: 'Archivé', doc: { items: [evt('y', '2027-03-02T09:00', '2027-03-02T18:00', [libre('z', 'Régie lumière')])] } },
]
const lea = { id: 'lea', prenom: 'Léa', nom: 'R', statut: 'Intermittent·e', metiers: ['Régie lumière'] }
const tom = { id: 'tom', prenom: 'Tom', nom: 'M', statut: 'Intermittent·e', metiers: ['Machiniste', 'Son'] }
const sam = { id: 'sam', prenom: 'Sam', nom: 'P', statut: 'Salarié·e permanent·e', metiers: ['Régie lumière'] }

describe('besoins et profils', () => {
  const b = besoinsPeriode(sources, '2027-03-01', '2027-03-10')
  it('postes libres des projets actifs sur la période, hors repas', () => {
    expect(b.map((x) => x.poste.id)).toEqual(['c', 'a', 'b', 'd']) // par heure puis par fonction
  })
  it('intermittent·es au métier correspondant, dates où ils sont libres, permanents exclus', () => {
    const p = profilsCorrespondants([lea, tom, sam], b, sources)
    expect(p.map((x) => x.p.id)).toEqual(['lea', 'tom'])
    const dl = p.find((x) => x.p.id === 'lea').dates
    expect(dl.map((j) => j.jour)).toEqual(['2027-03-02']) // le 3 : déjà convoquée sur Projet B
    expect(dl[0].lignes[0]).toMatch(/^2 × Régie lumière · Montage 9 h–18 h · Projet A/)
  })
  it('ajout à la main avec d’autres fonctions', () => {
    expect(datesPour('sam', ['Régie lumière', 'Machiniste'], b, sources).map((j) => j.lignes.length)).toEqual([2, 1])
  })
})

describe('réponses', () => {
  const dem = [
    { cree: '2027-02-01', personnes: [{ pid: 'lea', envoye: 'x', dates: [{ jour: '2027-03-02' }, { jour: '2027-03-03' }], reponse: { jours: { '2027-03-02': 'oui' } } }] },
    { cree: '2027-02-10', personnes: [{ pid: 'lea', envoye: 'x', dates: [{ jour: '2027-03-03' }], reponse: { jours: { '2027-03-03': 'non' } } }] },
    { cree: '2027-02-11', close: true, personnes: [{ pid: 'tom', envoye: 'x', dates: [{ jour: '2027-03-02' }], reponse: null }] },
  ]
  it('la demande la plus récente qui contient le jour fait foi', () => {
    expect(etatDispo(dem, 'lea', '2027-03-02')).toBe('oui')
    expect(etatDispo(dem, 'lea', '2027-03-03')).toBe('non')
    expect(etatDispo(dem, 'lea', '2027-03-09')).toBe(null)
    expect(etatDispo(dem, 'tom', '2027-03-02')).toBe(null) // demande close sans réponse
  })
  it('résumé', () => expect(resumeReponse(dem[0].personnes[0])).toEqual({ oui: 1, non: 0, sans: 1 }))
  it('candidats : disponible en tête, pas dispo en bas', () => {
    personnes.etat.doc = { items: [lea, sam] }
    const e = sources[0].doc.items[0]
    const l = candidats(e.postes[0], e, { projetId: 'p1', sources, equipeItems: [], dispo: (pid) => ({ sam: 'oui', lea: 'non' })[pid] })
    expect(l.map((c) => c.p.id)).toEqual(['sam', 'lea'])
    expect(l[1].badges.some((x) => x.t === '✕ pas dispo')).toBe(true)
  })
})

it('texte de l’e-mail', () => {
  const t = texteMail({ prenom: 'Léa', message: 'Coucou', dates: [{ jour: '2027-03-02', lignes: ['Régie lumière'] }], lien: 'https://x/?d=1#k=2', limite: '2027-02-20', identite: { nom: 'Alex', telephone: '06' } })
  expect(t).toMatch(/^Bonjour Léa,\n\nCoucou\n\n– mardi 2 mars : Régie lumière/)
  expect(t).toContain('https://x/?d=1#k=2')
  expect(t).toMatch(/Alex\n06$/)
})
