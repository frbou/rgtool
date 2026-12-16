import { describe, it, expect, vi } from 'vitest'
vi.mock('./api.js', () => ({ api: {} }))
vi.mock('./collection.js', () => ({ creerCollection: () => ({ etat: { doc: { items: [], reglages: {} } } }), nouvelId: () => 'x' }))
vi.mock('./state.js', () => ({ state: {}, isoLocal: () => '2026-12-16', ajouterJours: (d) => d, toast: () => {} }))
vi.mock('./annuaire.js', () => ({ agrege: {} }))
vi.mock('./intermittence.js', () => ({ employeurDuProjet: () => '', intermittence: { etat: { doc: {} } }, reglages: () => ({}), elementsComptes: () => [], heuresEntre: () => 0, heuresPeriode: () => 0, finDe: () => '', ajouterMois: (d) => d }))
import { heuresAutoEntreprise, heuresAE } from './revenus.js'

describe("heures de l'auto-entreprise", () => {
  const recettes = [{ montant: 1000, heures: 20 }, { montant: 500 }]
  it("au chiffre d'affaires : CA après abattement ÷ SMIC", () => {
    const r = { abattementAE: 34, smicHoraire: 12 }
    expect(heuresAutoEntreprise(recettes, r).heures).toBeCloseTo((1500 * 0.66) / 12)
    expect(heuresAutoEntreprise(recettes, r).mode).toBe('ca')
  })
  it("à l'heure : heures facturées telles quelles, recette sans heures au CA", () => {
    const r = { abattementAE: 34, smicHoraire: 12, calculAE: 'heures' }
    const h = heuresAutoEntreprise(recettes, r)
    expect(h.heures).toBeCloseTo(20 + heuresAE(500, r))
    expect(h.sansHeures).toBe(1)
    expect(heuresAutoEntreprise([{ montant: 800, heures: 16 }], r)).toEqual({ heures: 16, mode: 'heures', sansHeures: 0 })
  })
})
