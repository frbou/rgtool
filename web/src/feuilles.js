import { nomComplet, lieux, contactsLieu, CATEGORIES, membresIds, trouverSpectacle, personnes, structures, tousSpectacles, fonctionsMembre, effectifScene } from './annuaire.js'
import { horsTravail } from './planning.js'
import { spectaclesProgrammes, roleAccueilli } from './programmation.js'
import { personnesTransport, personnesHebergement, chambreDe, nuits, POSTES_VHR, libelleCharge } from './logistique.js'

// Fonction de régie générale (« Régie générale », « Régisseur·euse général·e »…)
export const estRegieGenerale = (fonction) => /r[ée]gi[a-zé·]*\s+g[ée]n[ée]ral/i.test(fonction || '')
const estProduction = (role) => /produc/i.test(role || '')

// Contacts production et régie générale d'une compagnie (fonctions de préparation ou rôle de ses membres)
function contactsCompagnie(st) {
  const ligne = (libelle, test) => {
    const m = (st.membres || []).filter((x) => fonctionsMembre(x).some(test)).map((x) => ({ ...x, p: personnes.trouver(x.personneId) })).filter((x) => x.p)
    return m.length ? m.map((x) => ({ libelle, nom: nomComplet(x.p), role: x.role, telephone: x.p.telephone || '', email: x.p.email || '' })) : [{ libelle, manque: true }]
  }
  return { id: st.id, nom: st.nom, lignes: [...ligne('Production', estProduction), ...ligne('Régie générale', estRegieGenerale)] }
}

// Fonctions tenues par une personne sur les postes des événements de travail (ordre chronologique)
export function fonctionsTenues(evenements, pid) {
  const out = []
  for (const e of [...evenements].sort((a, b) => a.debut.localeCompare(b.debut))) {
    if (horsTravail(e)) continue
    for (const p of e.postes || []) if (p.personneId === pid && p.fonction && !out.includes(p.fonction)) out.push(p.fonction)
  }
  return out
}

const normaliser = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

export function spectaclesDesCompagnies(projet) {
  const nomProjet = normaliser(projet.nom)
  const out = []
  for (const id of projet.structures || []) {
    const sps = tousSpectacles.value.filter((x) => x.st.id === id)
    const dansLeNom = sps.filter((x) => x.sp.titre && nomProjet.includes(normaliser(x.sp.titre)))
    out.push(...(dansLeNom.length ? dansLeNom : sps.length === 1 ? sps : []))
  }
  return out
}

export function enteteSpectacles(spectacles, idsCompagnies = []) {
  if (spectacles.length) return spectacles.map((x) => [x.sp.titre ? `« ${x.sp.titre} »` : '', x.st.nom].filter(Boolean).join(' — '))
  return idsCompagnies.map((id) => structures.trouver(id)?.nom).filter(Boolean)
}

// Événement sur le plateau avec les artistes : représentation, répétition, échauffement, raccord, filage, générale, balance
export const estPlateau = (e) => /repr[ée]sentation|r[ée]p[ée]tition|[ée]chauffement|raccord|filage|g[ée]n[ée]rale|balance/i.test(`${e.type || ''} ${e.titre || ''}`)

// Construit le contenu d'une feuille de route.
// variante : 'technique' | 'artistique' | 'nominative'
// equipe : personnes convocables (embauchées + accueillies, cf. programmation.convocables)
// programmation : entrées de programmation du projet (spectacles achetés)
export function construireFeuille({ variante, personne, structure, projet, du, au, evenements, equipe, logistique, programmation = [] }) {
  const programmes = spectaclesProgrammes(programmation)
  const pid = personne?.id
  // Feuille d'une compagnie / d'un groupe : les personnes de la compagnie
  // concernées par le projet = personnes accueillies (programmation)
  // + membres présents dans l'équipe + personnes convoquées sur ses événements.
  // À défaut, tous les membres de la compagnie.
  let membres = []
  if (variante === 'compagnie') {
    const ids = new Set()
    for (const x of programmes) if (x.st.id === structure.id) for (const id of x.prog.accueillis || []) ids.add(id)
    for (const id of membresIds(structure)) if (equipe.some((x) => x.p.id === id)) ids.add(id)
    // convoqués sur ses événements, hors personnel embauché (régisseurs du lieu…)
    const embauches = new Set(equipe.filter((x) => !x.accueilli).map((x) => x.p.id))
    for (const e of evenements) if (e.structureId === structure.id) for (const id of e.convoques || []) if (!embauches.has(id) || membresIds(structure).includes(id)) ids.add(id)
    membres = ids.size ? [...ids] : membresIds(structure)
    membres = membres.filter((id) => personnes.trouver(id))
  }
  const catMembres = new Set(membres.map((id) => personnes.trouver(id)?.categorie))
  const cat = variante === 'technique' ? 'Technique' : variante === 'artistique' ? 'Artistique' : variante === 'compagnie' ? (catMembres.has('Technique') ? 'Technique' : 'Artistique') : personne?.categorie

  // Événements de la période concernant ce public
  const dansPeriode = (e) => e.debut.slice(0, 10) >= du && e.debut.slice(0, 10) <= au
  // Convives d'un repas : équipe (personnel embauché) ou artistes (accueillis, catégorie Artistique)
  const estArtiste = (x) => x.accueilli || x.p.categorie === 'Artistique'
  const groupeRepas = new Set(equipe.filter((x) => (variante === 'artistique' ? estArtiste(x) : !estArtiste(x))).map((x) => x.p.id))
  const concerne = (e) => {
    if (variante === 'nominative') return (e.convoques || []).includes(pid)
    if (variante === 'compagnie') return e.structureId === structure.id || (e.convoques || []).some((id) => membres.includes(id))
    if (!(e.public === 'tous' || e.public === variante || !e.public)) return false
    // Repas : feuille équipe → repas de l'équipe ; feuille artistes → repas des artistes
    if (horsTravail(e) && e.public !== variante && (e.convoques || []).length) return e.convoques.some((id) => groupeRepas.has(id))
    return true
  }
  const evts = evenements.filter((e) => dansPeriode(e) && concerne(e)).sort((a, b) => a.debut.localeCompare(b.debut))

  // Déroulé jour par jour
  const jours = []
  for (const e of evts) {
    const j = e.debut.slice(0, 10)
    if (!jours.length || jours.at(-1).date !== j) jours.push({ date: j, evts: [] })
    jours.at(-1).evts.push(e)
  }
  const qui = (e) => {
    // Plateau (représentation, répétition, échauffement, raccord…) : l'effectif sur scène,
    // plus les autres personnes convoquées (technique…)
    const scene = surScene(e)
    if (scene) {
      const autres = (e.convoques || []).filter((id) => !scene.membres.includes(id)).length
      return `${scene.n} sur scène${autres ? ` + ${autres} pers.` : ''}`
    }
    const n = (e.convoques || []).length
    if (e.public === 'technique') return 'Technique'
    if (e.public === 'artistique') return 'Artistique'
    return n && n === equipe.length ? 'Tous' : n ? `${n} pers.` : 'Tous'
  }

  // Lieux : ceux des événements, sinon ceux du projet
  const idsLieux = [...new Set(evts.filter((e) => !(horsTravail(e) && e.lieuRepas)).map((e) => e.lieuId).filter(Boolean))]
  const lieuxFeuille = (idsLieux.length ? idsLieux : projet.lieux || []).map((id) => lieux.trouver(id)).filter(Boolean)

  // Spectacles : ceux des événements, sinon ceux programmés sur le projet
  const idsSp = [...new Set(evts.map((e) => e.spectacleId).filter(Boolean))]
  let spectacles = idsSp.length ? idsSp.map(trouverSpectacle).filter(Boolean) : programmes.filter((x) => x.sp).map(({ sp, st }) => ({ sp, st }))
  // Ni événement ni programmation liés : spectacles des compagnies liées au projet (Infos)
  // — le seul de la compagnie, ou ceux dont le titre figure dans le nom du projet.
  if (!spectacles.length) spectacles = spectaclesDesCompagnies(projet)
  if (variante === 'compagnie') spectacles = spectacles.filter((x) => x.st.id === structure.id)

  // Effectif sur scène d'un événement de plateau : son spectacle, sinon sa compagnie,
  // sinon le seul spectacle de la feuille → { n, membres } ou null
  const surScene = (e) => {
    if (!estPlateau(e)) return null
    const x = e.spectacleId ? trouverSpectacle(e.spectacleId) : null
    const st = x?.st || (e.structureId ? structures.trouver(e.structureId) : null)
    const seul = !x && !st && spectacles.length === 1 ? spectacles[0] : null
    const n = x ? effectifScene(x.sp, x.st) : st ? effectifScene(null, st) : seul ? effectifScene(seul.sp, seul.st) : null
    return n ? { n, membres: membresIds(x?.st || st || seul?.st) } : null
  }

  // Personnes dont on parle dans cette feuille
  const membresCat = (c) => equipe.filter((x) => x.p.categorie === c).map((x) => x.p.id)
  const cible = variante === 'nominative' ? [pid] : variante === 'compagnie' ? membres : membresCat(cat)
  const touche = (ids) => !ids.length || ids.some((id) => cible.includes(id))
  // VHR rattaché à un spectacle : sur la feuille de sa compagnie ; ailleurs,
  // seulement si des personnes visées par la feuille y figurent.
  const progDe = (x) => (x.progId ? programmes.find((y) => y.prog.id === x.progId) : null)
  const pourLaCie = (x) => variante === 'compagnie' && progDe(x)?.st.id === structure.id
  const inclure = (x, ids) => pourLaCie(x) || ids.some((id) => cible.includes(id)) || (!x.progId && !ids.length)

  const transports = (logistique.transports || [])
    .filter((t) => (!t.date || (t.date >= du && t.date <= au)) && inclure(t, personnesTransport(t)))
    .sort((a, b) => `${a.date}${a.heureDepart}`.localeCompare(`${b.date}${b.heureDepart}`))

  const hebergements = (logistique.hebergements || [])
    .filter((h) => (!h.depart || h.depart >= du) && (!h.arrivee || h.arrivee <= au) && inclure(h, personnesHebergement(h)))
    .map((h) => ({
      ...h,
      nuits: nuits(h),
      chambres: variante === 'nominative' ? [chambreDe(h, pid)].filter(Boolean) : pourLaCie(h) ? h.chambres || [] : (h.chambres || []).filter((c) => touche(c.occupants || [])),
    }))

  // Repas (événements hors temps de travail) avec effectifs et régimes
  const repas = evts.filter(horsTravail).map((e) => {
    const convives = (e.convoques || [])
      .filter((id) => variante === 'nominative' || variante === 'compagnie' || groupeRepas.has(id))
      .map((id) => equipe.find((x) => x.p.id === id)?.p)
      .filter(Boolean)
    const regimes = {}
    for (const p of convives) if (p.regimeAlimentaire) regimes[p.regimeAlimentaire] = (regimes[p.regimeAlimentaire] || 0) + 1
    return { e, couverts: convives.length, regimes }
  })

  // Personnel embauché d'un côté, compagnies accueillies de l'autre
  const accueillisParCie = []
  for (const x of equipe.filter((y) => y.accueilli)) {
    let g = accueillisParCie.find((c) => c.nom === x.groupe)
    if (!g) accueillisParCie.push((g = { nom: x.groupe, personnes: [] }))
    g.personnes.push(x)
  }
  // Équipe de la période : les personnes convoquées ou sur un poste ce(s) jour(s)-là,
  // avec la fonction tenue sur les postes (elle peut changer d'un jour à l'autre).
  const evtsPeriode = evenements.filter(dansPeriode)
  const presents = new Set(evtsPeriode.flatMap((e) => [...(e.convoques || []), ...(e.postes || []).map((p) => p.personneId)]).filter(Boolean))
  const fonctionDe = (x) => fonctionsTenues(evtsPeriode, x.p.id).join(' / ') || x.a.fonction
  // Régie générale toujours en tête, puis par catégorie et par nom
  const equipeTriee = equipe
    .filter((y) => !y.accueilli && (!presents.size || presents.has(y.p.id)))
    .map((y) => ({ ...y, fonction: fonctionDe(y) }))
    .sort(
    (a, b) =>
      Number(estRegieGenerale(b.fonction)) - Number(estRegieGenerale(a.fonction)) ||
      CATEGORIES.indexOf(a.p.categorie) - CATEGORIES.indexOf(b.p.categorie) ||
      nomComplet(a.p).localeCompare(nomComplet(b.p), 'fr'),
  )
  const fr = projet.feuilleRoute || {}
  const moi = pid ? equipe.find((x) => x.p.id === pid) : null
  const fonction = (moi && fonctionDe(moi)) || personne?.metiers?.[0] || ''
  // Téléphones de l'équipe : seulement sur la feuille nominative de la régie générale
  const feuilleRG = variante === 'nominative' && estRegieGenerale(fonction)

  // Contacts production et régie générale des compagnies, sur toutes les feuilles
  const idsCies = variante === 'compagnie' ? [structure.id] : [...new Set([...programmes.map((x) => x.st.id), ...(projet.structures || [])])]
  const compagnies = idsCies.map((id) => structures.trouver(id)).filter(Boolean).map(contactsCompagnie)

  return {
    variante,
    titre: { technique: 'Technique', artistique: 'Artistique', nominative: cat === 'Artistique' ? 'Artistique' : 'Technique', compagnie: structure?.type || 'Compagnie' }[variante],
    structure: variante === 'compagnie' ? structure : null,
    membres,
    // Personnes de la compagnie avec leur rôle (spectacle, sinon compagnie)
    membresDetail: membres.map((id) => {
      const x = programmes.find((y) => y.st.id === structure?.id && (y.prog.accueillis || []).includes(id))
      return { p: personnes.trouver(id), role: roleAccueilli(id, x?.sp, structure) }
    }),
    accueillis: variante === 'compagnie' || (variante === 'nominative' && !feuilleRG) ? [] : accueillisParCie,
    telEquipe: feuilleRG,
    compagnies,
    personne,
    fonction,
    premiere: evts.find((e) => !horsTravail(e)) || evts[0],
    jours,
    qui,
    spectacles,
    // En-tête : « Spectacle » — Compagnie, sinon les compagnies liées au projet
    entete: enteteSpectacles(spectacles, variante === 'compagnie' ? [structure.id] : projet.structures || []),
    lieux: lieuxFeuille.map((l) => ({ ...l, contacts: contactsLieu(l) })),
    afficherQuai: cat !== 'Artistique',
    // Prise en charge des VHR prévue au contrat (feuille de compagnie)
    priseEnCharge:
      variante === 'compagnie'
        ? programmes
            .filter((x) => x.st.id === structure.id)
            .map((x) => ({
              titre: x.sp?.titre || x.st.nom,
              postes: POSTES_VHR.map(([k, lib]) => ({ lib, charge: libelleCharge(x.prog.frais?.[k]?.charge) })),
            }))
        : [],
    transports,
    hebergements,
    repas,
    equipe: equipeTriee,
    infosTechniques: variante === 'compagnie' ? (catMembres.has('Technique') ? fr.infosTechniques : '') : cat !== 'Artistique' ? fr.infosTechniques : '',
    infosArtistiques: cat === 'Artistique' || variante === 'artistique' || variante === 'compagnie' ? fr.infosArtistiques : '',
    notes: fr.notes,
  }
}
