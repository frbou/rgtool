import { describe, it, expect, vi } from 'vitest'
vi.mock('./api.js', () => ({ api: {} }))
const { state } = await import('./state.js')
const { besoinsPeriode, profilsCorrespondants, postesPour, datesDepuisPostes, etatDispo, resumeReponse, texteMail, affectationsPersonne, empreinteAffectations, texteConfirmation, ciblesAffectation, affectationsDeLaDemande, prioritaires, texteDeclin } = await import('./disponibilites.js')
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
    const pl = p.find((x) => x.p.id === 'lea').postes
    expect(pl.map((y) => y.jour)).toEqual(['2027-03-02']) // le 3 : déjà convoquée sur Projet B
    expect(datesDepuisPostes(pl)).toEqual([{ jour: '2027-03-02', lignes: ['Régie lumière · 9 h – 18 h'] }])
  })
  it('ajout à la main avec d’autres fonctions : un poste par jour et fonction', () => {
    expect(postesPour('sam', ['Régie lumière', 'Machiniste'], b, sources).map((y) => `${y.jour} ${y.fonction}`)).toEqual(['2027-03-02 Machiniste', '2027-03-02 Régie lumière', '2027-03-03 Régie lumière'])
  })
  it('besoin variable dans la journée : 2 régisseurs son l’après-midi, 1 le soir → deux postes', () => {
    const src = [{ cle: 'p', nom: 'P', statut: 'En cours', doc: { items: [
      evt('a', '2026-12-30T14:00', '2026-12-30T16:00', [libre('1', 'Régie son'), libre('2', 'Régie son')]),
      evt('s', '2026-12-30T21:15', '2026-12-30T22:30', [libre('3', 'Régie son')]),
    ] } }]
    const pl = postesPour('tom', ['Régie son'], besoinsPeriode(src, '2026-12-30', '2026-12-30'), src)
    expect(pl.map((y) => [y.debut.slice(11), y.fin.slice(11), y.nb])).toEqual([['14:00', '22:30', 1], ['14:00', '16:00', 1]])
    expect(datesDepuisPostes([pl[1]])[0].lignes).toEqual(['Régie son · 14 h – 16 h'])
  })
  it('convoqué·e sans poste sur l’événement : postes quand même proposés ; sur un poste : non', () => {
    const src = [{ cle: 'p', nom: 'P', statut: 'En cours', doc: { items: [
      evt('a', '2026-12-30T14:00', '2026-12-30T16:00', [libre('1', 'Régie son'), libre('2', 'Régie son')], ['sacha']),
      evt('s', '2026-12-30T21:15', '2026-12-30T22:30', [libre('3', 'Régie son')], ['sacha']),
    ] } }]
    const b = besoinsPeriode(src, '2026-12-30', '2026-12-30')
    expect(postesPour('sacha', ['Régie son'], b, src).map((y) => y.fin.slice(11))).toEqual(['22:30', '16:00'])
    src[0].doc.items[1].postes[0].personneId = 'sacha'
    const b2 = besoinsPeriode(src, '2026-12-30', '2026-12-30')
    expect(postesPour('sacha', ['Régie son'], b2, src).map((y) => `${y.debut.slice(11)}-${y.fin.slice(11)} ${y.nb}`)).toEqual(['14:00-16:00 2'])
  })
  it('même besoin toute la journée : un seul poste « 2 × »', () => {
    const src = [{ cle: 'p', nom: 'P', statut: 'En cours', doc: { items: [
      evt('a', '2026-12-30T14:00', '2026-12-30T16:00', [libre('1', 'Régie son'), libre('2', 'Régie son')]),
      evt('s', '2026-12-30T21:00', '2026-12-30T23:00', [libre('3', 'Régie son'), libre('4', 'Régie son')]),
    ] } }]
    const pl = postesPour('tom', ['Régie son'], besoinsPeriode(src, '2026-12-30', '2026-12-30'), src)
    expect(pl.map((y) => [y.debut.slice(11), y.fin.slice(11), y.nb])).toEqual([['14:00', '23:00', 2]])
  })
  it('plusieurs événements le même jour : début du premier, fin du dernier', () => {
    const src = [{ cle: 'p', nom: 'P', statut: 'En cours', doc: { items: [
      evt('m', '2027-03-02T09:00', '2027-03-02T13:00', [libre('1', 'Machiniste')]),
      evt('d', '2027-03-02T22:30', '2027-03-03T01:30', [libre('2', 'Machiniste')]),
    ] } }]
    const pl = postesPour('tom', ['Machiniste'], besoinsPeriode(src, '2027-03-01', '2027-03-05'), src)
    expect(datesDepuisPostes(pl)[0].lignes).toEqual(['Machiniste · 9 h – 1 h 30 (+1)'])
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

it('liens en lettres et chiffres seulement (pas de - ou _ coupé par les messageries)', async () => {
  const { nouveauLienDispo, lienFragile } = await import('./relais.js')
  for (let i = 0; i < 200; i++) {
    const l = nouveauLienDispo()
    expect(l.id + l.k).toMatch(/^[A-Za-z0-9]{64}$/)
    expect(lienFragile(l)).toBe(false)
  }
  expect(lienFragile({ id: 'h7W4KPDRcrO5FBsgdG8noAS-2OkxpmAe', k: 'f03fbe8OcustUsdsK0w24aX4yXfYfKt-' })).toBe(true)
})

describe('confirmation après affectation', () => {
  const src = [{ cle: 'p', nom: 'Jour de l’an', statut: 'Confirmé', doc: { items: [
    evt('a', '2026-12-30T14:00', '2026-12-30T16:00', [{ id: '1', fonction: 'Régie son', personneId: 'sacha' }, libre('2', 'Régie son')]),
    evt('s', '2026-12-30T21:15', '2026-12-30T22:30', [{ id: '3', fonction: 'Régie son', personneId: 'sacha' }]),
    { id: 'r', type: 'Repas', debut: '2026-12-30T19:00', fin: '2026-12-30T20:00', postes: [{ id: '4', fonction: 'Régie son', personneId: 'sacha' }] },
    evt('z', '2027-02-01T14:00', '2027-02-01T16:00', [{ id: '5', fonction: 'Régie son', personneId: 'sacha' }]), // hors période
  ] } }]
  const l = affectationsPersonne(src, 'sacha', '2026-12-29', '2027-01-10')
  it('postes tenus, par jour : début du premier, fin du dernier, hors repas', () => {
    expect(l.map((x) => [x.jour, x.fonction, x.debut.slice(11), x.fin.slice(11)])).toEqual([['2026-12-30', 'Régie son', '14:00', '22:30']])
  })
  it('empreinte : change si un horaire change', () => {
    const avant = empreinteAffectations(l)
    src[0].doc.items[1].fin = '2026-12-30T23:00'
    expect(empreinteAffectations(affectationsPersonne(src, 'sacha', '2026-12-29', '2027-01-10'))).not.toBe(avant)
  })
  it('texte tutoyé avec date, poste, horaires, projet et lieu', () => {
    const t = texteConfirmation({ prenom: 'Sacha', affectations: l, nomLieu: () => 'Grande salle', identite: { nom: 'Alex' } })
    expect(t).toContain("C'est confirmé, je compte sur toi")
    expect(t).toContain('– mercredi 30 décembre : Régie son · 14 h – 22 h 30 · Jour de l’an — Grande salle')
  })
})

describe('affecter sur toute la plage', () => {
  const src = () => [{ cle: 'p', nom: 'Jour de l’an', statut: 'Confirmé', doc: { items: [
    evt('a', '2026-12-30T14:00', '2026-12-30T16:00', [libre('1', 'Régie son'), libre('2', 'Régie son')], ['sacha']),
    evt('s', '2026-12-30T21:15', '2026-12-30T22:30', [libre('3', 'Régie son')], ['sacha']),
    evt('m', '2026-12-31T10:00', '2026-12-31T12:00', [libre('4', 'Régie son')]),
    evt('n', '2026-12-31T15:00', '2026-12-31T17:00', [libre('5', 'Régie son')]),
  ] } }]
  const x = (postes, jours) => ({ pid: 'sacha', postes, reponse: { jours } })
  const p30 = { jour: '2026-12-30', fonction: 'Régie son', projet: 'Jour de l’an', projetId: 'p', debut: '2026-12-30T14:00', fin: '2026-12-30T22:30' }
  const p30am = { ...p30, fin: '2026-12-30T16:00' }
  const p31 = { jour: '2026-12-31', fonction: 'Régie son', projet: 'Jour de l’an', projetId: 'p', debut: '2026-12-31T10:00', fin: '2026-12-31T17:00' }
  it('tous les événements du poste proposé, aux dates dispo seulement', () => {
    expect(ciblesAffectation(src(), x([p30, p31], { '2026-12-30': 'oui', '2026-12-31': 'non' })).map((c) => c.eId)).toEqual(['a', 's'])
    expect(ciblesAffectation(src(), x([p30, p31], { '2026-12-30': 'oui', '2026-12-31': 'oui' })).map((c) => c.eId)).toEqual(['a', 's', 'm', 'n'])
  })
  it('poste de l’après-midi seulement : pas le soir', () => {
    expect(ciblesAffectation(src(), x([p30am], { '2026-12-30': 'oui' })).map((c) => c.eId)).toEqual(['a'])
  })
  it('déjà sur un poste de l’événement : pas deux fois ; plus de poste libre : rien', () => {
    const s = src()
    s[0].doc.items[0].postes[0].personneId = 'sacha'
    s[0].doc.items[1].postes[0].personneId = 'autre'
    expect(ciblesAffectation(s, x([p30], { '2026-12-30': 'oui' }))).toEqual([])
  })
})

it('confirmation : seulement les dates et fonctions proposées dans la demande', () => {
  const src = [{ cle: 'p', nom: 'P', statut: 'Confirmé', doc: { items: [
    evt('a', '2026-12-30T14:00', '2026-12-30T16:00', [{ id: '1', fonction: 'Régie son', personneId: 'sacha' }]),
    evt('b', '2026-12-29T22:00', '2026-12-29T22:30', [{ id: '2', fonction: 'Régie son', personneId: 'sacha' }]), // proposé en Machiniste
    evt('c', '2027-01-01T13:00', '2027-01-01T23:00', [{ id: '3', fonction: 'Régie son', personneId: 'sacha' }]), // non proposé
  ] } }]
  const d = { du: '2026-12-14', au: '2027-01-10' }
  const x = { pid: 'sacha', postes: [{ jour: '2026-12-29', fonction: 'Machiniste' }, { jour: '2026-12-30', fonction: 'Régie son' }] }
  expect(affectationsDeLaDemande(src, d, x).map((a) => a.jour)).toEqual(['2026-12-30'])
})

describe('décliner', () => {
  it('prioritaire jusqu’à la demande suivante qui le ou la sollicite', () => {
    const d1 = { cree: '2026-12-01T10:00', personnes: [{ pid: 'sacha', decline: { le: '2026-12-05T10:00' } }, { pid: 'alex' }] }
    expect([...prioritaires([d1]).keys()]).toEqual(['sacha'])
    const d2 = { cree: '2026-12-10T10:00', personnes: [{ pid: 'alex' }] }
    expect([...prioritaires([d1, d2]).keys()]).toEqual(['sacha'])
    const d3 = { cree: '2026-12-12T10:00', personnes: [{ pid: 'sacha' }] }
    expect(prioritaires([d1, d2, d3]).size).toBe(0)
  })
  it('texte tutoyé : pas retenu, priorité', () => {
    const t = texteDeclin({ prenom: 'Sacha', du: '2026-12-29', au: '2026-12-30', identite: { nom: 'Alex' } })
    expect(t).toContain('je ne peux pas te retenir cette fois-ci')
    expect(t).toContain('Je te mets en priorité sur mes prochaines demandes.')
    expect(t.split('\n')[0]).toBe('Bonjour Sacha,')
  })
})
