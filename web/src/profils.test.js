import { describe, it, expect, vi } from 'vitest'
vi.mock('./annuaire.js', () => ({ NON_ERP: 'aucun' }))
import { PROFILS_DEFAUT, publicAttendu, lieuConvient, tachesAAjouter, tachesDepuisTexte, tachesEnTexte } from './profils.js'

const pr = (id) => PROFILS_DEFAUT.find((p) => p.id === id)
const salle = { id: 'l1', nom: 'Salle des fêtes', erp: { type: 'L', typesAnnexes: ['N'] } }
const gymnase = { id: 'l2', nom: 'Gymnase', erp: { type: 'X' } }
const sansErp = { id: 'l3', nom: 'Grange' }
const grange = { id: 'l4', nom: 'Grange', erp: { type: 'aucun' } }
const prePrive = { id: 'l5', nom: 'Pré', pleinAir: true, domainePublic: false, erp: { type: 'PA' } }
const place = { id: 'l6', nom: 'Place du marché', pleinAir: true, domainePublic: true, erp: { type: 'PA' } }

describe("types d'événement", () => {
  it('lieu compatible avec le type, ses types annexes compris ; pas un ERP = jamais', () => {
    expect(lieuConvient(pr('spectacle'), salle)).toBe(true)
    expect(lieuConvient(pr('repas'), salle)).toBe(true) // type annexe N
    expect(lieuConvient(pr('salon'), salle)).toBe(false)
    expect(lieuConvient(pr('spectacle'), sansErp)).toBe(null)
    expect(lieuConvient(pr('spectacle'), grange)).toBe(false)
    expect(lieuConvient(null, grange)).toBe(false)
  })
  it('tâches du profil et GN 6, échéances avant le début, une seule fois', () => {
    const p = { debut: '2027-03-20' }
    const t = tachesAAjouter(p, pr('repas'), [gymnase, sansErp])
    expect(t.map((x) => x.cle)).toEqual(['profil:repas:buvette', 'gn6:repas:l2'])
    expect(t[0].echeance).toBe('2027-03-05') // 15 jours avant
    expect(t[1].echeance).toBe('2027-01-19') // 2 mois (60 jours) avant
    expect(t[1].titre).toContain('GN 6')
    expect(tachesAAjouter({ ...p, tachesAuto: t.map((x) => x.cle) }, pr('repas'), [gymnase])).toEqual([])
  })
  it("lieu qui n'est pas un ERP → GN 6, même sans type d'événement", () => {
    const t = tachesAAjouter({}, null, [grange])
    expect(t.map((x) => x.cle)).toEqual(['gn6:l4'])
    expect(t[0].notes).toContain("n'est pas un établissement recevant du public")
  })
  it('espace public seulement pour un lieu en plein air sur le domaine public', () => {
    expect(tachesAAjouter({}, pr('spectacle'), [prePrive])).toEqual([])
    expect(tachesAAjouter({}, null, [place]).map((x) => x.cle)).toEqual(['public:l6'])
  })
  it('déclaration de la manifestation au-delà de 1 500 personnes attendues', () => {
    const p = { jauges: { l4: 2000 } }
    expect(publicAttendu(p, [grange, salle])).toBe(2000)
    expect(tachesAAjouter(p, pr('spectacle'), [grange]).map((x) => x.cle)).toEqual(['gn6:l4', 'declaration'])
    expect(tachesAAjouter({ jauges: { l4: 1500 } }, pr('spectacle'), [grange]).map((x) => x.cle)).toEqual(['gn6:l4'])
    expect(publicAttendu({}, [{ ...salle, jauge: 3000 }])).toBe(0) // salle ERP : sa jauge ne compte pas
    expect(publicAttendu({}, [{ ...prePrive, jauge: 1800 }])).toBe(1800)
  })
  it('tâches éditées en texte', () => {
    const t = tachesDepuisTexte('15 ; Buvette\nSACEM\n30 | Arrêté de circulation', [{ id: 'buvette', titre: 'Buvette', notes: 'n' }])
    expect(t.map((x) => [x.id, x.jours, x.notes])).toEqual([['buvette', 15, 'n'], [t[1].id, 0, ''], [t[2].id, 30, '']])
    expect(tachesEnTexte(t)).toBe('15 ; Buvette\n0 ; SACEM\n30 ; Arrêté de circulation')
  })
})
