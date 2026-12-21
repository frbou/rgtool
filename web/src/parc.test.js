import { describe, it, expect, vi } from 'vitest'
vi.mock('./api.js', () => ({ api: {} }))
const { prochainCode, renumeroter, creerArticles, lireCode, trouverParCode, sortiesEnCours, etatPret, resumePret, scannerSortie, scannerRetour, annulerScan, pretDeLArticle, fusionnerScans } = await import('./parc.js')

describe('articles et codes', () => {
  it('codes uniques, préfixe, pièces et lot', () => {
    const doc = { items: [{ id: 'x', code: 'M0002' }], prefixe: 'm-1', suivant: 1 }
    const a = creerArticles(doc, { refId: 'mat_par', nombre: 3 })
    expect(a.map((x) => x.code)).toEqual(['M0003', 'M0004', 'M0005'])
    const l = creerArticles(doc, { refId: 'mat_xlr', lot: true, qte: 20, nombre: 5 })
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({ code: 'M0006', lot: true, qte: 20 })
    expect(prochainCode(doc).code).toBe('M0007')
  })
  it('parc vidé : repart à 0001 ; renumérotation', () => {
    expect(prochainCode({ items: [], prefixe: 'M', suivant: 40 }).code).toBe('M0001')
    const doc = { items: [{ code: 'M0013' }, { code: 'M0020' }, { code: 'M0014' }], prefixe: 'M', suivant: 21 }
    expect(renumeroter(doc)).toBe(3)
    expect(doc.items.map((x) => x.code)).toEqual(['M0001', 'M0003', 'M0002'])
    expect(prochainCode(doc).code).toBe('M0004')
  })
  it('lecture du code (douchette, caméra, adresse)', () => {
    expect(lireCode(' m0012 ')).toBe('M0012')
    expect(lireCode('https://x.fr/?c=AB0042')).toBe('AB0042')
    expect(trouverParCode([{ code: 'M0001' }], 'm0001')).toEqual({ code: 'M0001' })
    expect(trouverParCode([{ code: 'M0001' }], 'M0009')).toBe(null)
  })
})

describe('prêts : sortie, retour, état', () => {
  const art = (id, o = {}) => ({ id, code: id.toUpperCase(), lot: false, qte: 1, etat: 'ok', ...o })
  const A = art('m0001'), B = art('m0002'), L = art('m0003', { lot: true, qte: 20 }), HS = art('m0004', { etat: 'hs' })
  it('sortie, refus, ajout, retour, états', () => {
    const p1 = { id: 'p1', articles: [{ articleId: 'm0001', qte: 1 }, { articleId: 'm0003', qte: 10 }] }
    const p2 = { id: 'p2', articles: [] }
    const tous = [p1, p2]
    expect(etatPret(p1)).toBe('prepare')
    expect(scannerSortie(p1, A, tous).ok).toBe(true)
    expect(scannerSortie(p1, L, tous)).toMatchObject({ ok: true })
    expect(p1.sorties.m0003.qte).toBe(10)
    expect(scannerSortie(p2, A, tous)).toMatchObject({ ok: false })
    expect(scannerSortie(p2, HS, tous).ok).toBe(false)
    expect(scannerSortie(p2, B, tous)).toMatchObject({ ok: true, ajoute: true })
    expect(etatPret(p1)).toBe('sorti')
    expect(sortiesEnCours(tous)).toEqual(new Map([['m0001', 'p1'], ['m0003', 'p1'], ['m0002', 'p2']]))
    expect(scannerRetour(p2, A).ok).toBe(false)
    expect(pretDeLArticle(tous, 'm0001')).toBe(p1)
    scannerRetour(p1, A)
    expect(etatPret(p1)).toBe('partiel')
    scannerRetour(p1, L, { statut: 'manquant', nb: 2, note: 'perdus' })
    expect(p1.retours.m0003).toMatchObject({ qte: 8, statut: 'manquant', nb: 2, note: 'perdus' })
    expect(etatPret(p1)).toBe('rendu')
    expect(resumePret(p1)).toEqual({ prevus: 2, sortis: 2, rendus: 2, manquants: 1, abimes: 0, dehors: 1 })
    expect(sortiesEnCours(tous).get('m0003')).toBe('p1') // un manquant reste dehors
    scannerRetour(p1, L, { statut: 'abime', nb: 1 })
    expect(p1.retours.m0003).toMatchObject({ qte: 10, statut: 'abime', nb: 1 })
    annulerScan(p1, 'retour', 'm0001')
    expect(p1.retours.m0001).toBeUndefined()
    expect(p1.annules['retour|m0001']).toMatch(/^\d{4}-/)
  })
  it('fusion des scans du téléphone', () => {
    const p = { id: 'p1', articles: [{ articleId: 'm0001', qte: 1 }], sorties: { m0001: { qte: 1, le: '2026-12-14T09:00' } }, annules: { 'retour|m0001': '2026-12-14T10:00' } }
    const n = fusionnerScans([p], {
      p1: {
        ajouts: [{ articleId: 'm0002', qte: 1 }, { articleId: 'inconnu', qte: 1 }],
        sorties: { m0002: { qte: 1, le: '2026-12-14T09:30' }, m0001: { qte: 1, le: '2026-12-14T08:00' } },
        retours: { m0001: { qte: 1, statut: 'bon', le: '2026-12-14T09:45' } },
      },
      autre: { sorties: { m0001: { qte: 1, le: '2026-12-14T09:00' } } },
    }, [A, B])
    expect(n).toBe(2)
    expect(p.articles.map((x) => x.articleId)).toEqual(['m0001', 'm0002'])
    expect(p.sorties.m0002.le).toBe('2026-12-14T09:30')
    expect(p.retours).toBeUndefined() // antérieur à l'annulation
    expect(fusionnerScans([p], { p1: { annules: { 'sortie|m0002': '2026-12-14T11:00' } } }, [A, B])).toBe(1)
    expect(p.sorties.m0002).toBeUndefined()
  })
})
