import { describe, it, expect } from 'vitest'
import {
  CATALOGUE_DEFAUT, FAMILLES, besoins, rapprocher, puissance, listesLocation, lireCSV, devinerColonnes,
  trouverReference, lignesImport, lignesCatalogue, fusionnerInventaire, cumuler,
  lignesAMouvoir, parLoueur, etapesFlux, migrerMateriel, pointer, toutConforme, texteEcart, chargesVehicules, etatPointage, avancementEtape, fusionnerPointages,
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
  it('lit un catalogue de fabricant et repère les doublons', () => {
    const t = 'Nom;Famille;Marque;Modèle;Unité;Poids (kg);Puissance (W);Groupe;Notes\nDécoupe RJ 614SX;Lumière;Robert Juliat;614SX;pièce;;1000;decoupe-1k;halogène\nPC 1 kW;lumiere;;;;12,5;;;\nInconnu;Truc;X;Y;caisse;;;;\n;Son;;;;;;;\n'
    const refs2 = [...CATALOGUE_DEFAUT, { id: 'mat_x', nom: 'Autre nom', marque: 'Robert Juliat', modele: '614 SX' }]
    const l = lignesCatalogue(lireCSV(t), refs2)
    expect(l).toHaveLength(3)
    expect(l[0].ref).toMatchObject({ nom: 'Découpe RJ 614SX', famille: 'Lumière', marque: 'Robert Juliat', watts: 1000, poids: null, groupe: 'decoupe-1k', notes: 'halogène' })
    expect(l[0].doublon?.id).toBe('mat_x') // même marque et modèle, espaces mis à part
    expect(l[1].ref).toMatchObject({ famille: 'Lumière', poids: 12.5 })
    expect(l[1].doublon?.id).toBe('mat_pc1k') // même nom
    expect(l[2].ref).toMatchObject({ famille: FAMILLES[0], unite: 'pièce' })
    expect(l[2].doublon).toBeNull()
    expect(lignesCatalogue(lireCSV('Désignation;Quantité\nPC;2'), [])[0].ref.nom).toBe('PC')
    expect(lignesCatalogue(lireCSV('Truc;Machin\nPC;2'), [])).toEqual([])
  })
  it("fusionne avec l'inventaire existant", () => {
    const f = fusionnerInventaire([{ refId: 'mat_pc1k', qte: 4, note: '' }], [{ refId: 'mat_pc1k', qte: 2 }, { refId: 'mat_vp', qte: 1 }])
    expect(cumuler(f)).toEqual(new Map([['mat_pc1k', 6], ['mat_vp', 1]]))
  })
})

describe('locations et notre matériel', () => {
  const lignes = rapprocher([{ refId: 'mat_pc1k', qte: 12 }, { refId: 'mat_vp', qte: 1 }, { refId: 'mat_sm58', qte: 2 }], [{ refId: 'mat_pc1k', qte: 8 }], refs)
  const dec = { 'mat_pc1k': { source: 'location', loueurId: 'st_x' }, 'mat_vp': { source: 'production' }, 'mat_sm58': { source: 'location' } }
  const mouv = lignesAMouvoir(lignes, dec)
  it('lignes qui bougent, par loueur (sans loueur en dernier), étapes par flux', () => {
    expect(mouv.map((m) => [m.cle, m.qte])).toEqual([['loc:mat_pc1k', 4], ['prod:mat_vp', 1], ['loc:mat_sm58', 2]])
    expect(parLoueur(mouv).map((g) => [g.loueurId, g.lignes.length])).toEqual([['st_x', 1], ['', 1]])
    expect(etapesFlux('loc')).toEqual(['reception', 'rendu'])
    expect(etapesFlux('prod')).toEqual(['depart', 'retour'])
  })
  it('poids par véhicule : notre matériel seulement', () => {
    const t = { 'loc:mat_pc1k': { vehiculeId: 'v1' }, 'prod:mat_vp': { vehiculeId: 'v1' } }
    expect(chargesVehicules(mouv, t, refs)).toEqual({ v1: { poids: 0, sansPoids: 1 } })
  })
  it('pointage : attente, complet, écart, avancement par flux', () => {
    const p = { 'loc:mat_pc1k': { reception: { qte: 3, le: 'x' } }, 'loc:mat_sm58': { reception: { qte: 2, le: 'x' } } }
    expect(etatPointage(mouv[0], p, 'reception')).toMatchObject({ attendu: 4, compte: 3, statut: 'manquant', nb: 1, etat: 'manquant' })
    expect(etatPointage(mouv[0], p, 'rendu').etat).toBe('attente')
    expect(avancementEtape(mouv, p, 'reception')).toEqual({ total: 2, faites: 2, manquants: 1, abimes: 0, ecarts: 1 })
    expect(avancementEtape(mouv, p, 'depart')).toEqual({ total: 1, faites: 0, manquants: 0, abimes: 0, ecarts: 0 })
  })
  it('bon / manquant / abîmé ; au retour, attendu = présent à l\'aller', () => {
    const d = {}
    const m = mouv[0]
    pointer(d, m, 'reception', { statut: 'manquant', nb: 1, note: 'à venir' })
    expect(d.pointages[m.cle].reception).toMatchObject({ qte: 3, statut: 'manquant', nb: 1, note: 'à venir' })
    expect(etatPointage(m, d.pointages, 'rendu').attendu).toBe(3)
    pointer(d, m, 'rendu', { statut: 'abime', nb: 2, note: 'lentille fêlée' })
    expect(etatPointage(m, d.pointages, 'rendu')).toMatchObject({ attendu: 3, compte: 3, statut: 'abime', nb: 2, etat: 'abime' })
    expect(texteEcart('PAR', etatPointage(m, d.pointages, 'rendu'))).toBe('PAR : 2 abîmé(s) / problème (lentille fêlée)')
    pointer(d, m, 'reception', { statut: 'bon' })
    expect(d.pointages[m.cle].reception).toMatchObject({ qte: 4, statut: 'bon', nb: 0, note: '' })
    expect(toutConforme(d, [mouv[2]], 'reception')).toBe(1)
    expect(etatPointage(mouv[2], d.pointages, 'reception').etat).toBe('ok')
  })
  it('migration des étapes de la 1.62', () => {
    const d = {
      decisions: { mat_pc1k: { loueurId: 'st_x' } },
      transport: { 'loc:mat_pc1k': { mode: 'camion', vehiculeId: 'v', colis: '' }, 'prod:mat_vp': { mode: 'camion', vehiculeId: 'v1', colis: 'F1' }, 'cie:mat_table': { mode: 'cie' } },
      pointages: {
        'loc:mat_pc1k': { livraison: { qte: 3, le: 'a' }, retour: { qte: 4, le: 'b' } },
        'prod:mat_vp': { chargement: { qte: 1, le: 'a' }, dechargement: { qte: 1, le: 'b' }, rechargement: { qte: 1, le: 'c' } },
        'cie:mat_table': { dechargement: { qte: 1, le: 'a' } },
      },
    }
    expect(migrerMateriel(d)).toBe(true)
    expect(d.pointages).toEqual({ 'loc:mat_pc1k': { reception: { qte: 3, le: 'a' }, rendu: { qte: 4, le: 'b' } }, 'prod:mat_vp': { depart: { qte: 1, le: 'a' } } })
    expect(d.transport).toEqual({ 'prod:mat_vp': { vehiculeId: 'v1', colis: 'F1' } })
    expect(d.locations).toEqual({ st_x: { mode: 'enlevement' } })
    expect(migrerMateriel(d)).toBe(false)
  })
})

describe('pointages du téléphone', () => {
  it('le plus récent gagne, anciennes étapes converties, entrées invalides ignorées', () => {
    const d = { pointages: { 'loc:mat_pc1k': { reception: { qte: 3, le: '2026-12-13T09:00', note: '' } } } }
    const n = fusionnerPointages(d, { pointages: {
      'loc:mat_pc1k': { reception: { qte: 4, le: '2026-12-13T09:05', note: 'ok' }, inconnue: { qte: 1, le: 'x' } },
      'prod:mat_vp': { chargement: { qte: 1, le: '2026-12-13T08:00' } },
      'cie:mat_table': { dechargement: { qte: 1, le: '2026-12-13T08:00' } },
      'pirate': { reception: { qte: 1, le: 'x' } },
    } })
    expect(n).toBe(2)
    expect(d.pointages['loc:mat_pc1k'].reception).toEqual({ qte: 4, le: '2026-12-13T09:05', note: 'ok' })
    expect(d.pointages['prod:mat_vp'].depart.qte).toBe(1)
    expect(fusionnerPointages(d, { pointages: { 'loc:mat_pc1k': { reception: { qte: 1, le: '2026-12-13T08:00' } } } })).toBe(0)
  })
  it('annulations : saisie erronée effacée, pas de retour d\'un pointage plus ancien', () => {
    const m = { cle: 'loc:mat_pc1k', qte: 4 }
    const d = {}
    pointer(d, m, 'reception', { statut: 'manquant', nb: 1 })
    pointer(d, m, 'reception', null)
    expect(d.pointages).toEqual({})
    const k = 'loc:mat_pc1k|reception'
    expect(d.annules[k]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)
    // le téléphone renvoie un pointage antérieur à l'annulation : ignoré ; postérieur : gardé
    expect(fusionnerPointages(d, { pointages: { 'loc:mat_pc1k': { reception: { qte: 3, le: '2000-01-01T00:00' } } } })).toBe(0)
    expect(fusionnerPointages(d, { pointages: { 'loc:mat_pc1k': { reception: { qte: 4, le: '2999-01-01T00:00' } } } })).toBe(1)
    // annulation faite sur le téléphone
    const d2 = { pointages: { 'prod:mat_vp': { depart: { qte: 1, le: '2026-12-13T08:00' } } } }
    expect(fusionnerPointages(d2, { annules: { 'prod:mat_vp|depart': '2026-12-13T08:30', 'pirate|x': 'y' } })).toBe(1)
    expect(d2.pointages).toEqual({})
    expect(d2.annules).toEqual({ 'prod:mat_vp|depart': '2026-12-13T08:30' })
  })
})

import { doublonReference } from './materiel.js'
describe('ajout au catalogue', () => {
  it('repère une référence déjà présente', () => {
    const items = [{ id: 'a', nom: 'Découpe 614 SX', marque: 'Robert Juliat', modele: '614SX' }]
    expect(doublonReference(items, { nom: 'découpe  614 sx' })?.id).toBe('a')
    expect(doublonReference(items, { nom: 'Autre', marque: 'robert juliat', modele: '614 SX' })?.id).toBe('a')
    expect(doublonReference(items, { nom: 'Découpe 613', marque: 'Robert Juliat', modele: '613SX' })).toBe(null)
  })
})
