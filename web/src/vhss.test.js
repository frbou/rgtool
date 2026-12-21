import { describe, it, expect } from 'vitest'
import { ARBRE_VHSS, remplir, contenuPage } from './vhss.js'

describe('procédure VHSS', () => {
  it('tous les choix mènent à un nœud existant, et tout nœud est atteignable', () => {
    const vus = new Set([ARBRE_VHSS.debut])
    const pile = [ARBRE_VHSS.debut]
    while (pile.length) {
      const n = ARBRE_VHSS.noeuds[pile.pop()]
      expect(n).toBeTruthy()
      for (const c of n.choix) if (!vus.has(c.vers)) { vus.add(c.vers); pile.push(c.vers) }
    }
    expect([...vus].sort()).toEqual(Object.keys(ARBRE_VHSS.noeuds).sort())
  })
  it('réglages du projet dans les textes, défauts sinon', () => {
    expect(remplir('Va : {refuge}. Référent : {referent}', { refuge: 'loge 3', referentNom: 'Lou', referentTel: '06 00' })).toBe('Va : loge 3. Référent : Lou, 06 00')
    expect(remplir('{referent}')).toContain('régie')
  })
  it('contenu de la page : arbre rempli, sans accolades', () => {
    const c = contenuPage({ refuge: 'loge 3' })
    expect(JSON.stringify(c)).not.toMatch(/\{(refuge|referent|eas|accueilPsh)\}/)
    expect(c.arbre.noeuds.ecoute.etapes[0]).toContain('loge 3')
  })
})

import { reglagesAffiche, AFFICHE_DEFAUT } from './vhss.js'
describe('affiche', () => {
  it('valeurs par défaut, champs nettoyés', () => {
    expect(reglagesAffiche()).toEqual(AFFICHE_DEFAUT)
    const r = reglagesAffiche({ modele: 'x', couleur: 'red', titre: '  Ok  ', logo: 'javascript:1', etapes: false, format: 'A6' })
    expect(r).toMatchObject({ modele: 'festival', couleur: '#6b2fa0', titre: 'Ok', logo: '', etapes: false, format: 'A6' })
  })
})
