import { describe, it, expect } from 'vitest'
import { traduireMessage, alerteDe, alertesRecentes, lienOuvert, finParDefaut, profilsMc, texteInvitationMc, planningPourLien, planningParDefaut, empreinte, fusionnerConsignes, marquerVues, etatVu, consigneValide, contenuLiensTelephone, ecranPourLien } from './liensMainCourante.js'

const lien = { nom: 'Sam', profil: 'Sécurité', fin: '2027-01-10' }
const m = { id: 'jrn_lmk2abc123def', quand: '2027-01-09T21:14', severite: 'incident', texte: '  Malaise au bar  ', cree: '2027-01-09T20:14:03.000Z' }

describe('liens de saisie de la main courante', () => {
  it('message reçu → message de la main courante, profil et auteur pris du lien', () => {
    const r = traduireMessage({ ...m, service: 'Général', auteur: 'Autre' }, lien).journal
    expect(r).toMatchObject({ id: m.id, quand: m.quand, service: 'Sécurité', severite: 'incident', texte: 'Malaise au bar', origine: 'lien', auteur: 'Sam' })
  })
  it('refuse un message invalide', () => {
    expect(traduireMessage(null, lien)).toBeNull()
    expect(traduireMessage({ ...m, texte: '  ' }, lien)).toBeNull()
    expect(traduireMessage({ ...m, quand: '21:14' }, lien)).toBeNull()
    expect(traduireMessage({ ...m, id: 'jrn_iphone1' }, lien)).toBeNull()
    expect(traduireMessage({ ...m, severite: 'grave' }, lien).journal.severite).toBe('info')
  })
  it('besoin PSH : liste filtrée, évacuation → incident', () => {
    const r = traduireMessage({ ...m, type: 'psh', besoins: ['Fauteuil roulant / mobilité réduite', 'Aide à l’évacuation', 'inventé'], lieu: 'Balcon rang B', texte: 'Avec sa sœur' }, lien).journal
    expect(r.psh).toEqual({ besoins: ['Fauteuil roulant / mobilité réduite', 'Aide à l’évacuation'], lieu: 'Balcon rang B', evacuation: true, statut: 'a_traiter' })
    expect(r.severite).toBe('incident')
    expect(r.texte).toContain('♿ Besoin PSH')
    expect(traduireMessage({ ...m, type: 'psh', besoins: [], texte: '' }, lien)).toBeNull()
  })
  it('alerte VHSS : urgente, lieu seulement', () => {
    const r = traduireMessage({ ...m, type: 'alerte', lieu: 'Bar', texte: 'détail ignoré' }, lien).journal
    expect(r).toMatchObject({ severite: 'urgent', categorie: 'vhss' })
    expect(r.texte).toContain('Bar')
    expect(r.texte).not.toContain('détail')
  })
  it('signalement VHSS : fichier à part, ligne neutre dans la main courante', () => {
    const r = traduireMessage({ ...m, type: 'vhss', natures: ['Exhibition', 'x'], concerne: 'Public', misEnCause: 'Nimporte', actions: ['Sécurité prévenue'], danger: 'oui', texte: 'Faits' }, lien)
    expect(r.vhss).toMatchObject({ id: m.id, auteur: 'Sam', profil: 'Sécurité', natures: ['Exhibition'], concerne: 'Public', misEnCause: '', actions: ['Sécurité prévenue'], danger: false, texte: 'Faits', statut: 'ouvert' })
    expect(r.journal.id).toBe(m.id + '_j')
    expect(r.journal.texte).not.toContain('Faits')
  })
  it('lien ouvert jusqu’à sa fin incluse', () => {
    expect(lienOuvert(lien, '2027-01-10')).toBe(true)
    expect(lienOuvert(lien, '2027-01-11')).toBe(false)
  })
  it('fin proposée : fin du projet, sinon dans 7 jours', () => {
    expect(finParDefaut({ fin: '2027-01-10' }, '2027-01-02')).toBe('2027-01-10')
    expect(finParDefaut({ fin: '2026-12-01' }, '2027-01-02')).toBe('2027-01-09')
    expect(finParDefaut({}, '2027-01-02')).toBe('2027-01-09')
  })
  it('profils : sécurité et bénévole d’abord, sans doublon', () => {
    const p = profilsMc()
    expect(p.slice(0, 2)).toEqual(['Sécurité', 'Bénévole'])
    expect(new Set(p).size).toBe(p.length)
  })
  it('texte d’invitation avec le lien', () => {
    expect(texteInvitationMc(lien, 'Gala', 'https://x/?m=a#k=b')).toContain('https://x/?m=a#k=b')
  })
  it('alertes pour le téléphone : urgent, VHSS, évacuation seulement', () => {
    const j = (x) => traduireMessage({ ...m, ...x }, lien).journal
    expect(alerteDe(j({ type: 'alerte', lieu: 'Bar' }), 'Gala')).toMatchObject({ type: 'vhss', auteur: 'Sam', projet: 'Gala' })
    expect(alerteDe(j({ severite: 'urgent' })).type).toBe('urgent')
    expect(alerteDe(j({ type: 'psh', besoins: ['Aide à l’évacuation'] })).type).toBe('evacuation')
    expect(alerteDe(traduireMessage({ ...m, type: 'vhss', texte: 'x' }, lien).journal).type).toBe('signalement')
    expect(alerteDe(j({ severite: 'incident' }))).toBeNull()
    expect(alerteDe({ ...j({ severite: 'urgent' }), origine: 'iphone' })).toBeNull()
  })
  it('alertes récentes : 24 h, sans doublon, plus récentes d’abord', () => {
    const a = (id, quand) => ({ id, quand })
    const r = alertesRecentes([a('1', '2027-01-09T21:00'), a('2', '2027-01-08T20:00'), a('1', '2027-01-09T21:00'), a('3', '2027-01-09T22:00')], new Date('2027-01-09T23:00'))
    expect(r.map((x) => x.id)).toEqual(['3', '1'])
  })

  it('planning du lien : journées à venir, public filtré, convocations en évidence, sans nom', () => {
    const items = [
      { id: 'a', type: 'Montage', titre: 'Montage', debut: '2027-01-08T09:00', fin: '2027-01-08T12:00', public: 'technique', convoques: ['p1'] }, // passé
      { id: 'b', type: 'Montage', titre: 'Montage lumière', debut: '2027-01-09T09:00', fin: '2027-01-09T13:00', public: 'technique', convoques: ['p1', 'p2'], notes: 'Quai B' },
      { id: 'c', type: 'Répétition', debut: '2027-01-09T14:00', fin: '2027-01-09T18:00', public: 'artistique', convoques: ['p3'] },
      { id: 'd', type: 'Représentation', titre: 'Spectacle', debut: '2027-01-10T20:30', fin: '2027-01-11T00:00', convoques: ['p2'] },
      { id: 'e', type: 'Démontage', debut: '2027-01-12T00:00', fin: '2027-01-12T03:00', public: 'technique' }, // après la fin du lien
      { id: 'f', type: 'Nuit', debut: '2027-01-08T22:00', fin: '2027-01-09T02:00' }, // déborde sur aujourd'hui
    ]
    const aide = { aujourdhui: '2027-01-09', nomLieu: () => 'Grande salle', couleur: () => '#123456' }
    const tech = planningPourLien(items, { profil: 'Régie lumière', fin: '2027-01-11', personneId: 'p1' }, aide)
    expect(tech.jours.map((j) => j.jour)).toEqual(['2027-01-09', '2027-01-10'])
    expect(tech.jours[0].evts.map((e) => e.titre)).toEqual(['Nuit', 'Montage lumière'])
    expect(tech.jours[0].evts[1]).toMatchObject({ moi: true, lieu: 'Grande salle', notes: 'Quai B', couleur: '#123456' })
    expect(JSON.stringify(tech)).not.toMatch(/p1|p2|convoques/)
    const art = planningPourLien(items, { profil: 'Artiste', fin: '2027-01-11' }, aide)
    expect(art.jours[0].evts.map((e) => e.type)).toEqual(['Nuit', 'Répétition'])
    expect(planningPourLien(items, { profil: 'Artistes', fin: '2027-01-11' }, aide)).toEqual(art)
    expect(art.jours[1].evts[0].moi).toBe(false)
    // trop long : notes retirées puis derniers jours
    const lienT = { profil: 'Régie lumière', fin: '2027-01-11' }
    const plein = planningPourLien(items, lienT, aide)
    const sansNotes = JSON.stringify({ ...plein, jours: plein.jours.map((j) => ({ ...j, evts: j.evts.map((e) => ({ ...e, notes: '' })) })) })
    const court = planningPourLien(items, lienT, { ...aide, budget: sansNotes.length - 1 })
    expect(court.jours.length).toBe(1)
    expect(court.tronque).toBe(true)
    expect(court.jours[0].evts.every((e) => e.notes === '')).toBe(true)
  })
  it('planning proposé aux corps de métier et aux artistes, empreinte stable', () => {
    expect(profilsMc().filter((p) => /^artist/i.test(p)).length).toBe(1)
    expect(planningParDefaut('Artiste')).toBe(true)
    expect(planningParDefaut('Sécurité')).toBe(false)
    expect(empreinte('abc')).toBe(empreinte('abc'))
    expect(empreinte('abc')).not.toBe(empreinte('abd'))
    expect(texteInvitationMc({ nom: 'Lou', fin: '2027-01-10', planning: true }, 'P', 'u')).toMatch('et voir le planning')
  })

  it('consignes : accusé « vu » reçu par lien, fusion des consignes envoyées du téléphone', () => {
    const l1 = { id: 'lmc_1', projetId: 'p', nom: 'Sam', profil: 'Sécurité', fin: '2099-01-01', lien: { id: 'a', k: 'b' } }
    const l2 = { ...l1, id: 'lmc_2', nom: 'Lou' }
    expect(traduireMessage({ ...m, type: 'vu', ids: ['csg_abc1234', 'mauvais'] }, l1)).toEqual({ vu: { ids: ['csg_abc1234'], quand: m.quand } })
    expect(traduireMessage({ ...m, type: 'vu', ids: [] }, l1)).toBeNull()
    const doc = { items: [l1, l2], consignes: [] }
    const c = { id: 'csg_abc1234', quand: '2027-01-09T20:00', texte: 'Portes à 20 h 15', de: 'Régie' }
    expect(consigneValide(c)).toBe(true)
    expect(consigneValide({ ...c, texte: '  ' })).toBe(false)
    expect(fusionnerConsignes(doc, l1, [{ nom: 'c-1', consigne: c }, { nom: 'c-2', consigne: { id: 'x' } }])).toBe(2)
    expect(fusionnerConsignes(doc, l2, [{ nom: 'c-3', consigne: c }])).toBe(1)
    expect(fusionnerConsignes(doc, l2, [{ nom: 'c-3', consigne: c }])).toBe(0)
    expect(doc.consignes).toHaveLength(1)
    expect(doc.consignes[0]).toMatchObject({ projetId: 'p', origine: 'telephone' })
    expect(etatVu(doc.consignes[0])).toEqual({ vus: 0, total: 2 })
    expect(marquerVues(doc, l1, ['csg_abc1234'], '2027-01-09T20:02')).toBe(1)
    expect(marquerVues(doc, l1, ['csg_abc1234'], '2027-01-09T20:05')).toBe(0)
    expect(doc.consignes[0].envois.lmc_1.vu).toBe('2027-01-09T20:02')
    expect(etatVu(doc.consignes[0])).toEqual({ vus: 1, total: 2 })
    const t = contenuLiensTelephone(doc, [{ id: 'p', nom: 'Projet' }, { id: 'q', nom: 'Autre' }], 'Régie', '2027-01-09')
    expect(t.projets).toEqual([{ id: 'p', nom: 'Projet' }])
    expect(t.liens.map((x) => x.nom)).toEqual(['Sam', 'Lou'])
    expect(t.consignes[0].envois).toEqual({ lmc_1: { vu: '2027-01-09T20:02' }, lmc_2: { vu: '' } })
  })
})

describe('écran du PCO et page publique', () => {
  const id = 'jrn_labcdef12'
  it('écran : lecture seule, page publique : alerte et signalement seulement', () => {
    expect(traduireMessage({ id, quand: '2027-01-09T20:00', texte: 'x' }, { nom: 'Écran PCO', type: 'ecran' })).toBeNull()
    const pub = { nom: 'Page publique VHSS', profil: 'Accueil public', type: 'public' }
    expect(traduireMessage({ id, quand: '2027-01-09T20:00', texte: 'spam' }, pub)).toBeNull()
    const a = traduireMessage({ id, quand: '2027-01-09T20:00', type: 'alerte', lieu: 'bar' }, pub)
    expect(a.journal.severite).toBe('urgent')
    const s = traduireMessage({ id, quand: '2027-01-09T20:00', type: 'vhss', role: 'temoin', natures: [], texte: 'faits', contact: '06' }, pub)
    expect(s.vhss.role).toBe('temoin')
    expect(s.vhss.contact).toBe('06')
  })
  it('écran : 24 dernières heures, les plus récents d\'abord, dans la limite de taille', () => {
    const items = [
      { id: 'a', quand: '2027-01-08T10:00', texte: 'trop vieux' },
      { id: 'b', quand: '2027-01-09T19:00', texte: 'un', severite: 'incident', service: 'Sécurité', psh: { statut: 'pris' } },
      { id: 'c', quand: '2027-01-09T20:00', texte: 'deux' },
    ]
    const e = ecranPourLien(items, { maintenant: new Date(2027, 0, 9, 20, 30) })
    expect(e.messages.map((m) => m.id)).toEqual(['c', 'b'])
    expect(e.messages[1]).toMatchObject({ severite: 'incident', service: 'Sécurité', psh: 'pris' })
    const beaucoup = Array.from({ length: 150 }, (_, i) => ({ id: 'm' + i, quand: '2027-01-09T20:00', texte: 'x'.repeat(500) }))
    expect(JSON.stringify(ecranPourLien(beaucoup, { maintenant: new Date(2027, 0, 9, 20, 30), budget: 20000 }).messages).length).toBeLessThanOrEqual(20000)
  })
  it('les écrans et la page publique ne reçoivent pas de consignes', () => {
    const doc = { items: [{ id: 'lmc_1', projetId: 'p', nom: 'Sam', profil: 'Sécurité', fin: '2027-01-10', lien: { id: 'a', k: 'b' } }, { id: 'lmc_2', projetId: 'p', nom: 'Écran PCO', fin: '2027-01-10', type: 'ecran', lien: { id: 'c', k: 'd' } }], consignes: [] }
    const t = contenuLiensTelephone(doc, [{ id: 'p', nom: 'Projet' }], 'Alex', '2027-01-09')
    expect(t.liens.map((x) => x.nom)).toEqual(['Sam'])
  })
})
