import { describe, it, expect } from 'vitest'
import {
  CATALOGUE_DEFAUT, FAMILLES, besoins, rapprocher, puissance, listesLocation, lireCSV, devinerColonnes,
  trouverReference, lignesImport, fusionnerInventaire, cumuler,
  lignesAMouvoir, modeDe, etapesDe, chargesVehicules, etatPointage, avancementEtape, fusionnerPointages,
} from './materiel.js'

const cat = new Map(CATALOGUE_DEFAUT.map((x) => [x.id, x]))
const refs = (id) => cat.get(id)

describe('catalogue', () => {
  it('identifiants uniques, familles connues', () => {
    expect(new Set(CATALOGUE_DEFAUT.map((x) => x.id)).size).toBe(CATALOGUE_DEFAUT.length)
    expect(CATALOGUE_DEFAUT.every((x) => FAMILLES.includes(x.famille))).toBe(true)
  })
})

describe('besoins et rapprochement', () => {
  it('cumul des spectacles et des ajouts, part de la compagnie à part', () => {
    const b = besoins(
      [
        { titre: 'A', materiel: [{ refId: 'mat_pc1k', qte: 8 }, { refId: 'mat_vp', qte: 1, fournit: 'cie' }] },
        { titre: 'B', materiel: [{ refId: 'mat_pc1k', qte: 4, fournit: 'accueil' }] },
      ],
      [{ refId: 'mat_sm58', qte: 2 }],
    )
    const pc = b.find((x) => x.refId === 'mat_pc1k')
    expect([pc.accueil, pc.cie, pc.origines.length]).toEqual([12, 0, 2])
    expect(b.find((x) => x.refId === 'mat_vp')).toMatchObject({ accueil: 0, cie: 1 })
    expect(b.find((x) => x.refId === 'mat_sm58').accueil).toBe(2)
  })
  const inv = [{ refId: 'mat_pc1k', qte: 8 }, { refId: 'mat_dec-614', qte: 4 }, { refId: 'mat_dec-613', qte: 6 }, { refId: 'mat_sm58', qte: 4 }]
  const bes = [{ refId: 'mat_pc1k', qte: 12 }, { refId: 'mat_dec-614', qte: 6 }, { refId: 'mat_vp', qte: 1 }, { refId: 'mat_sm58', qte: 2 }]
  it("sur place, partiel, manquant ; un équivalent est proposé, pas compté", () => {
    const par = Object.fromEntries(rapprocher(bes, inv, refs).map((x) => [x.refId, x]))
    expect(par['mat_pc1k']).toMatchObject({ surPlace: 8, manque: 4, etat: 'partiel' })
    expect(par['mat_dec-614']).toMatchObject({ surPlace: 4, manque: 2, etat: 'partiel', equivalents: [], propositions: [{ refId: 'mat_dec-613', qte: 2 }] })
    expect(par['mat_vp']).toMatchObject({ surPlace: 0, manque: 1, etat: 'manque' })
    expect(par['mat_sm58'].etat).toBe('ok')
  })
  it('équivalence acceptée : comptée', () => {
    const acc = { 'mat_dec-614': [{ refId: 'mat_dec-613', qte: 2 }] }
    const par = Object.fromEntries(rapprocher(bes, inv, refs, (id) => acc[id]).map((x) => [x.refId, x]))
    expect(par['mat_dec-614']).toMatchObject({ manque: 0, etat: 'equiv', equivalents: [{ refId: 'mat_dec-613', qte: 2 }], propositions: [] })
  })
  it("un équivalent n'est pas proposé s'il sert déjà sa propre référence", () => {
    const l = rapprocher([{ refId: 'mat_dec-614', qte: 4 }, { refId: 'mat_dec-613', qte: 4 }], [{ refId: 'mat_dec-613', qte: 5 }], refs)
    expect(l.map((x) => [x.refId, x.manque, x.propositions])).toEqual([['mat_dec-614', 4, [{ refId: 'mat_dec-613', qte: 1 }]], ['mat_dec-613', 0, []]])
  })
  it('puissance et listes de location', () => {
    expect(puissance([{ refId: 'mat_pc1k', qte: 10 }, { refId: 'mat_dec-2k', qte: 2 }], refs)).toBe(14000)
    const l = rapprocher([{ refId: 'mat_pc1k', qte: 12 }, { refId: 'mat_vp', qte: 1 }], [{ refId: 'mat_pc1k', qte: 8 }], refs)
    const lst = listesLocation(l, { 'mat_pc1k': { source: 'location', loueurId: 'st_x', prix: 40 }, 'mat_vp': { source: 'trouver' } })
    expect(lst).toEqual([{ loueurId: 'st_x', lignes: [{ refId: 'mat_pc1k', qte: 4, prix: 40 }] }])
  })
})

describe('import CSV', () => {
  it('lit point-virgule, guillemets, et devine les colonnes', () => {
    const t = '﻿Désignation;Qté;Remarque\n"PC 1 kW";12;"dont 2 HS"\nDécoupe 614 SX;6;\nMicro SM58;4;\n'
    const l = lireCSV(t)
    expect(l[1]).toEqual(['PC 1 kW', '12', 'dont 2 HS'])
    const c = devinerColonnes(l)
    expect(c).toEqual({ qte: 1, des: 0, entete: true })
    const imp = lignesImport(l, c, CATALOGUE_DEFAUT)
    expect(imp.map((x) => [x.qte, x.refId])).toEqual([[12, 'mat_pc1k'], [6, 'mat_dec-614'], [4, 'mat_sm58']])
  })
  it('trouve une référence par nom exact ou contenu', () => {
    expect(trouverReference('pc 1kw', CATALOGUE_DEFAUT)).toBeNull()
    expect(trouverReference('PC 1 kW', CATALOGUE_DEFAUT).id).toBe('mat_pc1k')
    expect(trouverReference('Praticable 2 × 1 m Samia', CATALOGUE_DEFAUT).id).toBe('mat_praticable')
  })
  it("fusionne avec l'inventaire existant", () => {
    const f = fusionnerInventaire([{ refId: 'mat_pc1k', qte: 4, note: '' }], [{ refId: 'mat_pc1k', qte: 2 }, { refId: 'mat_vp', qte: 1 }])
    expect(cumuler(f)).toEqual(new Map([['mat_pc1k', 6], ['mat_vp', 1]]))
  })
})

describe('transport et pointage', () => {
  const lignes = rapprocher([{ refId: 'mat_pc1k', qte: 12 }, { refId: 'mat_vp', qte: 1 }, { refId: 'mat_sm58', qte: 2 }], [{ refId: 'mat_pc1k', qte: 8 }], refs)
  const dec = { 'mat_pc1k': { source: 'location', loueurId: 'st_x' }, 'mat_vp': { source: 'production' }, 'mat_sm58': { source: 'trouver' } }
  const mouv = lignesAMouvoir(lignes, [{ refId: 'mat_table', qte: 1 }], dec)
  it('lignes qui bougent et mode par défaut', () => {
    expect(mouv.map((m) => [m.cle, m.qte, modeDe(m)])).toEqual([['loc:mat_pc1k', 4, 'livraison'], ['prod:mat_vp', 1, 'camion'], ['cie:mat_table', 1, 'cie']])
    expect(etapesDe('livraison')).toEqual(['livraison', 'retour'])
  })
  it('poids par véhicule', () => {
    const t = { 'loc:mat_pc1k': { mode: 'camion', vehiculeId: 'v1' }, 'prod:mat_vp': { mode: 'camion', vehiculeId: 'v1' } }
    expect(chargesVehicules(mouv, t, refs)).toEqual({ v1: { poids: 28, sansPoids: 1 } })
  })
  it('pointage : attente, complet, écart, avancement', () => {
    const p = { 'loc:mat_pc1k': { livraison: { qte: 3, le: 'x' } }, 'cie:mat_table': { dechargement: { qte: 1, le: 'x' } } }
    expect(etatPointage(mouv[0], p, 'livraison')).toMatchObject({ attendu: 4, compte: 3, etat: 'ecart' })
    expect(etatPointage(mouv[0], p, 'retour').etat).toBe('attente')
    expect(avancementEtape(mouv, {}, p, 'dechargement')).toEqual({ total: 2, faites: 1, ecarts: 0 })
    expect(avancementEtape(mouv, {}, p, 'livraison')).toEqual({ total: 1, faites: 1, ecarts: 1 })
  })
})

describe('pointages du téléphone', () => {
  it('le plus récent gagne, entrées invalides ignorées', () => {
    const loc = { 'loc:mat_pc1k': { livraison: { qte: 3, le: '2026-12-13T09:00', note: '' } } }
    const n = fusionnerPointages(loc, {
      'loc:mat_pc1k': { livraison: { qte: 4, le: '2026-12-13T09:05', note: 'ok' }, inconnue: { qte: 1, le: 'x' } },
      'cie:mat_table': { dechargement: { qte: 1, le: '2026-12-13T08:00' } },
      'pirate': { livraison: { qte: 1, le: 'x' } },
    })
    expect(n).toBe(2)
    expect(loc['loc:mat_pc1k'].livraison).toEqual({ qte: 4, le: '2026-12-13T09:05', note: 'ok' })
    expect(fusionnerPointages(loc, { 'loc:mat_pc1k': { livraison: { qte: 1, le: '2026-12-13T08:00' } } })).toBe(0)
  })
})
