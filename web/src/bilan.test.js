import { describe, it, expect } from 'vitest'
import { bilanHeures, bilanTaches, ecartsMateriel, incidents, trameBilan } from './bilan.js'

describe('bilan du projet', () => {
  it('heures prévu / réel par personne', () => {
    const b = bilanHeures([{ pid: 'a', jour: '1', h: 8 }, { pid: 'a', jour: '2', h: 4 }, { pid: 'b', jour: '1', h: 6 }], [{ pid: 'a', jour: '1', h: 6 }, { pid: 'a', jour: '1', h: 3 }, { pid: 'c', jour: '1', h: 2 }])
    expect(b.lignes.find((x) => x.pid === 'a')).toEqual({ pid: 'a', prevu: 12, prevuPointe: 8, reel: 9, jours: 1, ecart: 1 })
    expect(b.lignes.find((x) => x.pid === 'b').ecart).toBe(0)
    expect(b.total).toEqual({ prevu: 18, prevuPointe: 8, reel: 11, ecart: 3 })
  })
  it('tâches par phase et retards', () => {
    const l = [
      { t: { phase: 'etude', statut: 'fait', echeance: '2027-01-10', faitLe: '2027-01-12T09:00:00Z' } },
      { t: { phase: 'etude', statut: 'fait', echeance: '2027-01-10', faitLe: '2027-01-09T09:00:00Z' } },
      { t: { statut: 'a_faire', echeance: '2027-01-20' } },
      { t: { statut: 'a_faire' } },
    ]
    const b = bilanTaches(l, (t) => t.phase || 'preparation', '2027-01-25')
    expect(b.parPhase).toEqual({ etude: { total: 2, faites: 2, retard: 1 }, preparation: { total: 2, faites: 0, retard: 1 } })
    expect(b.ouvertes.length).toBe(2)
    expect(b.retards.map((x) => x.jours)).toEqual([5, 2])
  })
  it('matériel, incidents, trame', () => {
    const m = ecartsMateriel({ 'loc:mat_par': { reception: { statut: 'manquant', nb: 2 }, rendu: { statut: 'bon' } }, 'prod:mat_hz': { retour: { statut: 'abime' } } }, (id) => ({ mat_par: 'PAR LED', mat_hz: 'Hazer' })[id])
    expect(m.map((x) => [x.nom, x.statut, x.nb])).toEqual([['Hazer', 'abime', 1], ['PAR LED', 'manquant', 2]])
    expect(incidents([{ severite: 'info' }, { severite: 'urgent', quand: 'b' }, { severite: 'incident', quand: 'a' }]).map((x) => x.quand)).toEqual(['a', 'b'])
    const txt = trameBilan({ projet: { nom: 'P' }, heures: bilanHeures([{ pid: 'a', jour: '1', h: 8 }], [{ pid: 'a', jour: '1', h: 9.5 }]), taches: { ouvertes: [1], retards: [] }, materiel: m, incidents: [] })
    expect(txt).toContain('8 h prévues, 9 h30 pointées (écart sur les jours pointés +1 h30)')
    expect(txt).toContain('1 manquant(s), 1 abîmé(s)')
  })
})
