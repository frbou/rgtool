// Exports Excel du Gantt (onglets Tâches + Gantt) et de la journée par corps de métier (onglets Événements + Planning).
// Fonctions pures : reçoivent des données déjà préparées par les composants, renvoient les feuilles pour xlsx.js.
import { barre, dureeDe, estJalon, ecartJours, plusJours, semaineISO } from './gantt.js'
import { ref, eclaircir } from './xlsx.js'

const TETE = { gras: true, fond: '#e8ebef', bordure: true, vertical: 'center' }
const TITRE = { gras: true, taille: 14 }
const STATUT = { a_faire: 'À faire', en_cours: 'En cours', fait: 'Fait' }
const PRIORITE = { 1: 'Haute', 2: 'Normale', 3: 'Basse' }
const LETTRES = ['D', 'L', 'M', 'M', 'J', 'V', 'S']
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const jourSemaine = (d) => new Date(d + 'T12:00').getDay()

// phases : [{ nom, couleur, taches: [t] }] dans l'ordre d'affichage ; plage { du, au } ; projet { nom, debut, fin }
export function feuillesGantt({ projet = {}, phases = [], plage, aujourdhui, reunions = [] }) {
  // --- Tâches ---
  const tete = ['Phase', 'Tâche', 'Statut', 'Priorité', 'Responsable', 'Début', 'Échéance', 'Durée (j)', 'Jalon', 'Faite le', 'Notes']
  const lignes = [tete.map((v) => ({ v, style: TETE }))]
  for (const p of phases)
    for (const t of p.taches) {
      const b = barre(t)
      lignes.push([
        p.nom,
        t.titre || '',
        STATUT[t.statut] || '',
        PRIORITE[t.priorite] || '',
        t.responsable || '',
        b ? { date: b.debut } : '',
        t.echeance ? { date: t.echeance } : '',
        estJalon(t) ? '' : dureeDe(t) || (t.echeance ? 1 : ''),
        estJalon(t) ? 'oui' : '',
        t.faitLe ? { date: t.faitLe.slice(0, 10) } : '',
        t.notes || '',
      ])
    }
  const taches = { nom: 'Tâches', lignes, colonnes: [22, 44, 10, 10, 18, 12, 12, 10, 7, 12, 50], figer: { lignes: 1 } }

  // --- Gantt : 3 colonnes fixes puis un jour par colonne ---
  const du = plage.du
  const n = ecartJours(du, plage.au) + 1
  const C0 = 3
  const jours = Array.from({ length: n }, (_, i) => plusJours(du, i))
  const g = [[{ v: projet.nom ? `Gantt — ${projet.nom}` : 'Gantt', style: TITRE }], [], [], [], []]
  const fusions = []
  // Mois (ligne 1), semaines (ligne 2), numéros (3), initiales (4)
  const tl = (l, i, v, st) => ((g[l][C0 + i] = { v, style: st }), 0)
  let m0 = 0
  let s0 = 0
  jours.forEach((d, i) => {
    const fin = i === n - 1
    if (fin || jours[i + 1].slice(0, 7) !== d.slice(0, 7)) {
      tl(1, m0, `${MOIS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`, { ...TETE, aligne: 'center' })
      if (i > m0) fusions.push(`${ref(1, C0 + m0)}:${ref(1, C0 + i)}`)
      m0 = i + 1
    }
    if (fin || jourSemaine(jours[i + 1]) === 1) {
      tl(2, s0, `S${semaineISO(d)}`, { ...TETE, aligne: 'center', taille: 9 })
      if (i > s0) fusions.push(`${ref(2, C0 + s0)}:${ref(2, C0 + i)}`)
      s0 = i + 1
    }
    const we = [0, 6].includes(jourSemaine(d))
    const auj = d === aujourdhui
    const dansProjet = projet.debut && d >= projet.debut && d <= (projet.fin || projet.debut)
    const st = { aligne: 'center', taille: 9, bordure: true, fond: auj ? '#b8452f' : dansProjet ? '#f6e3dc' : we ? '#eeeeee' : '#f7f8fa', couleur: auj ? '#ffffff' : undefined, gras: auj }
    tl(3, i, Number(d.slice(8, 10)), st)
    tl(4, i, LETTRES[jourSemaine(d)], st)
  })
  g[3][0] = { v: 'Tâche', style: TETE }
  g[3][1] = { v: 'Début', style: TETE }
  g[3][2] = { v: 'Fin', style: TETE }
  fusions.push('A4:A5', 'B4:B5', 'C4:C5')
  const fondJour = (d) => ([0, 6].includes(jourSemaine(d)) ? { fond: '#f0f0f0' } : null)
  const hauteurs = { 0: 22, 1: 16, 2: 14 }
  // Réunions du planning : une ligne, ● (ou le nombre) le jour de chaque réunion, horaires et titres en commentaire de la ligne
  if (reunions.length) {
    const REU = '#0f7c7c'
    const parJour = new Map(reunions.map((r) => [r.jour, r.items]))
    const l = [{ v: 'Réunions', style: { gras: true, couleur: REU } }, { date: reunions[0].jour, style: { gras: true } }, { date: reunions.at(-1).jour, style: { gras: true } }]
    jours.forEach((d, i) => {
      const it = parJour.get(d)
      l[C0 + i] = it ? { v: it.length > 1 ? String(it.length) : '●', style: { couleur: '#ffffff', fond: REU, gras: true, aligne: 'center', taille: 9 } } : fondJour(d) ? { v: '', style: fondJour(d) } : null
    })
    g.push(l)
    for (const r of reunions)
      for (const x of r.items) g.push([{ v: `   ${x.heure}${x.fin ? '–' + x.fin : ''} ${x.titre}`, style: { couleur: REU } }, { date: r.jour }, ''])
  }
  for (const p of phases) {
    const coul = p.couleur || '#546e7a'
    const bs = p.taches.map(barre).filter(Boolean)
    const deb = bs.length ? bs.map((b) => b.debut).sort()[0] : null
    const fin = bs.length ? bs.map((b) => b.fin).sort().at(-1) : null
    const ligne = [{ v: p.nom, style: { gras: true, couleur: coul } }, deb ? { date: deb, style: { gras: true } } : '', fin ? { date: fin, style: { gras: true } } : '']
    jours.forEach((d, i) => {
      const dans = deb && d >= deb && d <= fin
      ligne[C0 + i] = dans ? { v: '', style: { fond: eclaircir(coul, 0.8) } } : fondJour(d) ? { v: '', style: fondJour(d) } : null
    })
    g.push(ligne)
    for (const t of p.taches) {
      const b = barre(t)
      const fait = t.statut === 'fait'
      const c = fait ? '#9aa1ad' : coul
      const l = [{ v: t.titre || '', style: fait ? { couleur: '#7a8793' } : null }, b ? { date: b.debut } : '', b ? { date: b.fin } : '']
      jours.forEach((d, i) => {
        if (b && b.jalon && d === b.debut) l[C0 + i] = { v: '◆', style: { couleur: c, gras: true, aligne: 'center' } }
        else if (b && !b.jalon && d >= b.debut && d <= b.fin) l[C0 + i] = { v: '', style: { fond: c } }
        else l[C0 + i] = fondJour(d) ? { v: '', style: fondJour(d) } : null
      })
      g.push(l)
    }
  }
  const gantt = { nom: 'Gantt', lignes: g, colonnes: [40, 11, 11, ...jours.map(() => 3.3)], fusions, figer: { lignes: 5, colonnes: C0 }, hauteurs, paysage: true }
  return [taches, gantt]
}

// Journée par corps de métier.
// evenements : [{ debut 'HH:MM', fin, titre, type, lieu, corps, noms, notes }] (déjà triés, textes préparés)
// colonnes : [{ nom, blocs: [{ deb, fin (heures décimales depuis minuit), voie, nbVoies, texte, couleur, repas }] }]
// plage : { min, max } (heures entières) ; pas : fraction d'heure par ligne (0,25 = quart d'heure)
export function feuillesJournee({ projet = {}, jourTexte = '', evenements = [], colonnes = [], plage = { min: 8, max: 20 }, pas = 0.25 }) {
  const tete = ['Début', 'Fin', 'Événement', 'Type', 'Lieu', 'Corps de métier', 'Personnes', 'Notes']
  const ev = [[{ v: [jourTexte, projet.nom].filter(Boolean).join(' — '), style: TITRE }], tete.map((v) => ({ v, style: TETE }))]
  for (const e of evenements) ev.push([e.debut, e.fin, e.titre || '', e.type || '', e.lieu || '', e.corps || '', e.noms || '', e.notes || ''].map((v) => ({ v, style: { retour: true, vertical: 'top' } })))
  const evts = { nom: 'Événements', lignes: ev, colonnes: [8, 10, 34, 16, 20, 26, 44, 40], figer: { lignes: 2 }, hauteurs: { 0: 22 }, paysage: true }

  // Planning : colonne A = heures, puis pour chaque corps de métier autant de sous-colonnes que de voies
  const L0 = 2 // lignes de titre et d'en-tête
  const nbLignes = Math.round((plage.max - plage.min) / pas)
  const p = [[{ v: [jourTexte, projet.nom, 'planning par corps de métier'].filter(Boolean).join(' — '), style: TITRE }], [{ v: 'Heure', style: TETE }]]
  for (let i = 0; i < nbLignes; i++) p.push([])
  const fusions = []
  const largeurs = [7]
  const parHeure = Math.round(1 / pas)
  for (let i = 0; i < nbLignes; i += parHeure) {
    const h = plage.min + i * pas
    p[L0 + i][0] = { v: `${h % 24} h`, style: { aligne: 'right', vertical: 'top', couleur: '#7a8793', taille: 9 } }
    const fin = Math.min(i + parHeure, nbLignes) - 1
    if (fin > i) fusions.push(`${ref(L0 + i, 0)}:${ref(L0 + fin, 0)}`)
  }
  let c = 1
  for (const col of colonnes) {
    const voies = Math.max(1, ...col.blocs.map((b) => b.nbVoies || 1))
    p[1][c] = { v: col.nom, style: { ...TETE, aligne: 'center' } }
    for (let k = 1; k < voies; k++) p[1][c + k] = { v: '', style: TETE }
    if (voies > 1) fusions.push(`${ref(1, c)}:${ref(1, c + voies - 1)}`)
    for (let k = 0; k < voies; k++) largeurs.push(Math.max(12, Math.round(26 / voies)))
    const finVoie = new Array(voies).fill(0)
    for (const b of [...col.blocs].sort((x, y) => x.deb - y.deb)) {
      const v = Math.min(b.voie || 0, voies - 1)
      let l0 = Math.max(0, Math.floor((b.deb - plage.min) / pas + 1e-9))
      const l1 = Math.min(nbLignes, Math.max(l0 + 1, Math.ceil((b.fin - plage.min) / pas - 1e-9)))
      l0 = Math.max(l0, finVoie[v]) // l'arrondi au quart d'heure ne doit pas chevaucher le bloc précédent
      if (l0 >= l1) continue
      finVoie[v] = l1
      // bloc sur une seule voie, ou étendu aux voies libres à droite si nbVoies < voies (même largeur qu'à l'écran)
      const largeur = Math.max(1, Math.round(voies / (b.nbVoies || 1)))
      const k0 = Math.min(voies - 1, v * largeur)
      const k1 = Math.min(voies - 1, k0 + largeur - 1)
      for (let k = k0 + 1; k <= k1; k++) finVoie[k] = Math.max(finVoie[k], l1)
      const st = { fond: b.repas ? '#eeeeee' : eclaircir(b.couleur || '#1f5fa8', 0.72), retour: true, vertical: 'top', bordure: true, taille: 9 }
      for (let l = l0; l < l1; l++) for (let k = k0; k <= k1; k++) p[L0 + l][c + k] = { v: '', style: st }
      p[L0 + l0][c + k0] = { v: b.texte, style: st }
      if (l1 - 1 > l0 || k1 > k0) fusions.push(`${ref(L0 + l0, c + k0)}:${ref(L0 + l1 - 1, c + k1)}`)
    }
    c += voies
  }
  const hauteurs = { 0: 22, 1: 20 }
  for (let i = 0; i < nbLignes; i++) hauteurs[L0 + i] = 13
  return [evts, { nom: 'Planning', lignes: p, colonnes: largeurs, fusions, figer: { lignes: L0, colonnes: 1 }, hauteurs, paysage: true }]
}

// Heures de l'équipe : onglet Récapitulatif (comme à l'écran : une colonne par jour ou par semaine) + onglet Détail par jour.
// colonnes : libellés ; lignes : [{ nom, fonction, cellules: [{ h, pointe, etat ''|'limite'|'depasse', note }], total, totalDepasse,
//   moyenne, prevu, reel, ecart (null si rien de pointé), jours, joursPointes, cachets, alertes: [texte] }]
// detail : [{ nom, fonction, date, projets, prevu, reel (null si non pointé), debut, fin, amplitude, repos, pause, ampEtat, reposEtat }]
export function feuillesHeures({ titre = '', colonnes = [], lignes = [], totaux = {}, detail = [], libelleTotal = 'Total', moyenne = null }) {
  const H = { format: '0.00', aligne: 'right', vertical: 'top' }
  const N = { aligne: 'right', vertical: 'top' }
  const fond = { depasse: '#f8d7d2', limite: '#fbe5c8', ko: '#f8d7d2', reduit: '#fbe5c8' }
  const tete = ['Personne', 'Fonction', ...colonnes, libelleTotal, ...(moyenne ? [moyenne] : []), 'Prévu', 'Réel', 'Écart', 'Jours', 'dont pointés', 'Cachets', 'Alertes']
  const r = [[{ v: titre, style: TITRE }], tete.map((v, i) => ({ v, style: { ...TETE, aligne: i >= 2 && i < tete.length - 1 ? 'center' : undefined, retour: true } }))]
  for (const l of lignes) {
    r.push([
      { v: l.nom, style: { gras: true, vertical: 'top' } },
      { v: l.fonction || '', style: { vertical: 'top' } },
      ...l.cellules.map((c) => (c.h ? { v: c.h, style: { ...H, couleur: c.pointe ? undefined : '#7a8793', italique: !c.pointe, fond: fond[c.etat] } } : '')),
      { v: l.total, style: { ...H, gras: true, fond: l.totalDepasse ? fond.depasse : '#f2f4f6' } },
      ...(moyenne ? [l.moyenne == null ? '' : { v: l.moyenne, style: { ...H, fond: l.moyenneDepasse ? fond.depasse : undefined } }] : []),
      { v: l.prevu, style: H },
      l.joursPointes ? { v: l.reel, style: { ...H, gras: true } } : '',
      l.ecart == null ? '' : { v: l.ecart, style: H },
      { v: l.jours, style: N },
      { v: l.joursPointes, style: N },
      l.cachets ? { v: l.cachets, style: N } : '',
      { v: l.alertes.join('\n'), style: { retour: true, vertical: 'top', couleur: l.alertes.length ? '#b8452f' : undefined } },
    ])
  }
  const t = { gras: true, fond: '#e8ebef', bordure: true }
  r.push([
    { v: `${lignes.length} personne(s)`, style: t },
    { v: '', style: t },
    ...colonnes.map(() => ({ v: '', style: t })),
    { v: totaux.retenu || 0, style: { ...t, ...H } },
    ...(moyenne ? [{ v: '', style: t }] : []),
    { v: totaux.prevu || 0, style: { ...t, ...H } },
    { v: totaux.reel || 0, style: { ...t, ...H } },
    { v: '', style: t },
    { v: '', style: t },
    { v: '', style: t },
    { v: totaux.cachets || '', style: t },
    { v: '', style: t },
  ])
  const recap = {
    nom: 'Récapitulatif',
    lignes: r,
    colonnes: [24, 18, ...colonnes.map(() => 9), 9, ...(moyenne ? [10] : []), 8, 8, 8, 6, 8, 8, 46],
    figer: { lignes: 2, colonnes: 2 },
    hauteurs: { 0: 22, 1: 30 },
    paysage: true,
  }
  const dt = ['Personne', 'Fonction', 'Date', 'Projets', 'Prévu (h)', 'Réel (h)', 'Pointé', 'Écart (h)', 'Début', 'Fin', 'Amplitude (h)', 'Repos avant (h)', 'Pause manquante']
  const d = [dt.map((v) => ({ v, style: TETE }))]
  for (const x of detail)
    d.push([
      x.nom,
      x.fonction || '',
      { date: x.date },
      x.projets || '',
      { v: x.prevu, style: H },
      x.reel == null ? '' : { v: x.reel, style: H },
      x.reel == null ? 'non' : 'oui',
      x.reel == null ? '' : { v: Math.round((x.reel - x.prevu) * 100) / 100, style: H },
      x.debut || '',
      x.fin || '',
      x.amplitude == null ? '' : { v: x.amplitude, style: { ...H, fond: fond[x.ampEtat] } },
      x.repos == null ? '' : { v: x.repos, style: { ...H, fond: fond[x.reposEtat] } },
      x.pause ? { v: x.pause, style: { fond: fond.ko } } : '',
    ])
  const det = { nom: 'Détail par jour', lignes: d, colonnes: [24, 18, 11, 30, 9, 9, 7, 9, 7, 7, 11, 12, 18], figer: { lignes: 1 }, paysage: true }
  return [recap, det]
}
