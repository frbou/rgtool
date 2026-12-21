import { describe, it, expect } from 'vitest'
import {
  totaux, devisTotaux, etapePrestation, montants, ecartFacture, budgetParPoste, aRelancer, aSuivre,
  propositionsMateriel, prochainNumeroBC, nouvellePrestation, nouvelleLigne, htmlBonCommande, feuillesPrestations,
} from './prestations.js'

const p = (o) => nouvellePrestation(o)
const lignes = [nouvelleLigne({ designation: 'Console', qte: 2, pu: 150, taux: 20 }), nouvelleLigne({ designation: 'Livraison', qte: 1, pu: 80.5, taux: 10 })]

describe('prestations', () => {
  it('totaux HT, TVA par ligne, TTC', () => {
    expect(totaux(lignes)).toEqual({ ht: 380.5, tva: 68.05, ttc: 448.55 })
    expect(totaux([])).toEqual({ ht: 0, tva: 0, ttc: 0 })
    expect(devisTotaux({ ht: 100 })).toEqual({ ht: 100, tva: 20, ttc: 120 })
  })

  it('étapes, du devis au paiement', () => {
    expect(etapePrestation(p())).toBe('a_demander')
    expect(etapePrestation(p({ devis: { demandeLe: '2026-12-01' } }))).toBe('devis_demande')
    expect(etapePrestation(p({ devis: { demandeLe: '2026-12-01', ht: 500 } }))).toBe('devis_recu')
    const c = { date: '2026-12-05', lignes }
    expect(etapePrestation(p({ commande: c }))).toBe('commandee')
    expect(etapePrestation(p({ commande: c, execution: { statut: 'reserves' } }))).toBe('realisee')
    expect(etapePrestation(p({ commande: c, facture: { date: '2026-12-20', ht: 400, tva: 80 } }))).toBe('facturee')
    expect(etapePrestation(p({ commande: c, facture: { date: '2026-12-20', ht: 400, tva: 80, statut: 'payee' } }))).toBe('payee')
    expect(etapePrestation(p({ commande: c, annulee: true }))).toBe('annulee')
  })

  it('montants et écart facture − commande', () => {
    const x = p({ devis: { ht: 400 }, commande: { date: '2026-12-05', lignes }, facture: { date: '2026-12-20', ht: 400, tva: 76 } })
    const m = montants(x)
    expect(m.engage.ht).toBe(380.5)
    expect(m.facture.ttc).toBe(476)
    expect(m.paye.ttc).toBe(0)
    expect(ecartFacture(x)).toBe(19.5)
    expect(ecartFacture(p({ commande: { date: '2026-12-05', lignes } }))).toBeNull()
  })

  it('budget par poste : devis en attente, engagé, facturé, payé, reste', () => {
    const items = [
      p({ poste: 'Son', devis: { ht: 1000 } }), // devis seulement → estimé
      p({ poste: 'Son', commande: { date: '2026-12-05', lignes }, facture: { date: '2026-12-20', ht: 380.5, tva: 68.05, statut: 'payee' } }),
      p({ poste: 'Lumière', devis: { ht: 999 }, annulee: true }),
    ]
    const b = budgetParPoste([{ poste: 'Son', prevu: 2000 }, { poste: 'Sécurité', prevu: 500 }], items)
    const son = b.lignes.find((l) => l.poste === 'Son')
    expect(son).toMatchObject({ prevu: 2000, estime: 1000, engage: 380.5, facture: 380.5, paye: 380.5, reste: 619.5 })
    expect(b.lignes.map((l) => l.poste)).toEqual(['Son', 'Sécurité'])
    expect(b.total.prevu).toBe(2500)
    expect(budgetParPoste([], items, 'ttc').lignes[0].engage).toBe(448.55)
  })

  it('à suivre : relances après 7 jours, factures à valider, à payer, en retard', () => {
    expect(aRelancer(p({ devis: { demandeLe: '2026-12-01' } }), '2026-12-08')).toBe(true)
    expect(aRelancer(p({ devis: { demandeLe: '2026-12-02' } }), '2026-12-08')).toBe(false)
    const items = [
      p({ devis: { demandeLe: '2026-11-01' } }),
      p({ commande: { date: '2026-12-01', lignes }, facture: { date: '2026-12-02', ht: 1, tva: 0 } }),
      p({ commande: { date: '2026-12-01', lignes }, facture: { date: '2026-12-02', ht: 1, tva: 0, statut: 'validee', echeance: '2026-12-10' } }),
    ]
    const r = aSuivre(items, '2026-12-21')
    expect([r.relances.length, r.aValider.length, r.aPayer.length, r.enRetard.length]).toEqual([1, 1, 1, 1])
  })

  it('propositions depuis le matériel : une par loueur sans prestation, prix unitaire déduit', () => {
    const locs = [
      { loueurId: 'st_a', lignes: [{ refId: 'r1', qte: 4, prix: 100 }] },
      { loueurId: 'st_b', lignes: [{ refId: 'r2', qte: 1, prix: null }] },
      { loueurId: '', lignes: [{ refId: 'r3', qte: 1 }] },
    ]
    const r = propositionsMateriel(locs, [p({ source: { materiel: 'st_b' } })], (id) => 'Réf ' + id, () => 'Lumière')
    expect(r.map((x) => x.loueurId)).toEqual(['st_a'])
    expect(r[0].prestation.commande.lignes[0]).toMatchObject({ designation: 'Réf r1', qte: 4, pu: 25 })
    expect(r[0].prestation.poste).toBe('Lumière')
  })

  it('numéros de bon de commande par année', () => {
    const c = {}
    expect(prochainNumeroBC(c, 2026)).toBe('BC-2026-001')
    expect(prochainNumeroBC(c, 2026)).toBe('BC-2026-002')
    expect(prochainNumeroBC(c, 2027)).toBe('BC-2027-001')
  })

  it('bon de commande : texte échappé, totaux, TVA par taux ; export Excel', () => {
    const x = p({ objet: 'Son <b>', commande: { numero: 'BC-2026-001', date: '2026-12-05', lignes } })
    const html = htmlBonCommande({ p: x, projet: { nom: 'Fête & co' }, identite: { nom: 'Alex', logo: 'javascript:alert(1)' }, prestataire: { nom: 'Loc' } })
    expect(html).toContain('Son &lt;b&gt;')
    expect(html).toContain('Fête &amp; co')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('TVA 20 %')
    expect(html).toContain('TVA 10 %')
    const f = feuillesPrestations({ projet: { nom: 'P' }, items: [x], budget: [{ poste: 'Son', prevu: 100 }] })
    expect(f.map((s) => s.nom)).toEqual(['Prestations', 'Budget'])
    expect(f[0].lignes.length).toBe(3)
  })
})
