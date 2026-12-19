import { describe, it, expect } from 'vitest'
import { colonne, serieDate, crc32, fichiersClasseur, classeur, eclaircir } from './xlsx.js'
import { feuillesGantt, feuillesJournee, feuillesHeures } from './exportsExcel.js'

describe('xlsx', () => {
  it('nomme les colonnes et convertit les dates', () => {
    expect([0, 25, 26, 27, 701, 702].map(colonne)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA'])
    expect(serieDate('1900-03-01')).toBe(61)
    expect(serieDate('2026-12-19')).toBe(46375)
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(eclaircir('#000000', 0.5)).toBe('#808080')
  })
  it('écrit un classeur avec feuilles, styles partagés et texte échappé', () => {
    const f = fichiersClasseur([
      { nom: 'Tâches', lignes: [[{ v: 'A & <b>', style: { gras: true } }, 3, { date: '2026-12-19' }]], fusions: ['A1:B1'], figer: { lignes: 1 } },
      { nom: 'Tâches', lignes: [['x']] },
    ])
    expect(f['xl/workbook.xml']).toContain('name="Tâches"')
    expect(f['xl/workbook.xml']).toContain('name="Tâches 2"')
    expect(f['xl/sharedStrings.xml']).toContain('A &amp; &lt;b&gt;')
    expect(f['xl/worksheets/sheet1.xml']).toContain('<c r="C1" s="2"><v>46375</v></c>')
    expect(f['xl/worksheets/sheet1.xml']).toContain('<mergeCell ref="A1:B1"/>')
    expect(f['xl/styles.xml']).toContain('formatCode="dd/mm/yyyy"')
    const z = classeur([{ nom: 'a', lignes: [['b']] }])
    expect([...z.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
    expect(new DataView(z.buffer).getUint32(z.length - 22, true)).toBe(0x06054b50)
  })
})

describe('exports Excel', () => {
  it('Gantt : tâches et frise', () => {
    const phases = [{ nom: 'Préparation', couleur: '#1f5fa8', taches: [{ titre: 'Fiche technique', echeance: '2026-12-10', duree: 3, statut: 'a_faire', priorite: 1 }, { titre: 'Validation', echeance: '2026-12-12', jalon: true }] }]
    const [t, g] = feuillesGantt({ projet: { nom: 'P', debut: '2026-12-11', fin: '2026-12-12' }, phases, plage: { du: '2026-12-07', au: '2026-12-14' }, aujourdhui: '2026-12-09' })
    expect(t.lignes[1].slice(0, 8)).toEqual(['Préparation', 'Fiche technique', 'À faire', 'Haute', '', { date: '2026-12-08' }, { date: '2026-12-10' }, 3])
    expect(t.lignes[2][8]).toBe('oui')
    const fiche = g.lignes[6] // ligne de phase en 5, première tâche en 6
    expect(fiche[0].v).toBe('Fiche technique')
    expect([4, 5, 6].map((i) => fiche[i].style.fond)).toEqual(['#1f5fa8', '#1f5fa8', '#1f5fa8']) // 8 → 10 décembre
    expect(fiche[3]?.style?.fond).not.toBe('#1f5fa8')
    expect(g.lignes[7][3 + 5].v).toBe('◆') // jalon le 12
    expect(g.lignes[3][3 + 2].style.fond).toBe('#b8452f') // aujourd'hui
    expect(g.fusions).toContain('D2:K2') // décembre fusionné sur 8 jours
  })
  it('Journée : événements et blocs fusionnés par voie', () => {
    const [e, p] = feuillesJournee({
      jourTexte: 'samedi 19 décembre',
      evenements: [{ debut: '9:00', fin: '12:00', titre: 'Montage', corps: 'Lumière', noms: 'Alex M.' }],
      colonnes: [
        { nom: 'Lumière', blocs: [{ deb: 9, fin: 12, voie: 0, nbVoies: 2, texte: 'Montage' }, { deb: 10, fin: 11, voie: 1, nbVoies: 2, texte: 'Focus' }, { deb: 13, fin: 14, voie: 0, nbVoies: 1, texte: 'Repas', repas: true }] },
        { nom: 'Son', blocs: [] },
      ],
      plage: { min: 8, max: 15 },
    })
    expect(e.lignes[2].map((c) => c.v).slice(0, 3)).toEqual(['9:00', '12:00', 'Montage'])
    expect(p.colonnes).toEqual([7, 13, 13, 26])
    expect(p.lignes[1][1].v).toBe('Lumière')
    expect(p.fusions).toContain('B2:C2')
    expect(p.lignes[2 + 4][1].v).toBe('Montage') // 9 h = 4e quart d'heure après 8 h
    expect(p.fusions).toContain('B7:B18') // 9 h → 12 h
    expect(p.fusions).toContain('C11:C14') // 10 h → 11 h
    expect(p.fusions).toContain('B23:C26') // repas sur toute la largeur
    expect(p.lignes[1][3].v).toBe('Son')
  })
})

describe('export Excel des heures', () => {
  it('récapitulatif et détail, formats et couleurs', () => {
    const [r, d] = feuillesHeures({
      titre: 'Heures',
      colonnes: ['lun. 14', 'mar. 15'],
      lignes: [{ nom: 'Alex M.', fonction: 'Régie', cellules: [{ h: 11, pointe: true, etat: 'limite' }, { h: 0 }], total: 11, prevu: 10, reel: 11, ecart: 1, jours: 1, joursPointes: 1, cachets: 0, alertes: ['⚠ repos 9 h'] }],
      totaux: { retenu: 11, prevu: 10, reel: 11 },
      detail: [{ nom: 'Alex M.', date: '2026-12-14', prevu: 10, reel: 11, amplitude: 13, ampEtat: 'ok', repos: 9, reposEtat: 'ko', pause: '' }],
      libelleTotal: 'Semaine',
      moyenne: 'Moy. 12 sem.',
    })
    expect(r.lignes[1].map((c) => c.v).slice(0, 5)).toEqual(['Personne', 'Fonction', 'lun. 14', 'mar. 15', 'Semaine'])
    expect(r.lignes[2][2]).toMatchObject({ v: 11, style: { format: '0.00', fond: '#fbe5c8' } })
    expect(r.lignes[2][3]).toBe('')
    expect(r.lignes[2].length).toBe(r.lignes[1].length)
    expect(r.lignes[3][0].v).toBe('1 personne(s)')
    expect(d.lignes[1][2]).toEqual({ date: '2026-12-14' })
    expect(d.lignes[1][7].v).toBe(1)
    expect(d.lignes[1][11].style.fond).toBe('#f8d7d2')
    const f = fichiersClasseur([r, d])
    expect(f['xl/styles.xml']).toContain('formatCode="0.00"')
  })
})
