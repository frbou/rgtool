import { api } from './api.js'
import { creerCollection, creerDocument, nouvelId } from './collection.js'

// Module Matériel : catalogue de références commun, inventaires des lieux (lieu.materiel),
// fiches techniques des spectacles (spectacle.materiel), besoins et décisions par projet (materiel.json).
//
// référence : { id 'mat_…', famille, nom, marque, modele, unite, poids (kg), watts, cmu (kg), groupe, notes }
//   groupe : références interchangeables (même texte = équivalentes au rapprochement)
// ligne d'inventaire (lieu) : { refId, qte, note }
// ligne de fiche technique (spectacle) : { refId, qte, fournit: 'cie' | 'accueil', note }
// projet (materiel.json) : { lieuId, items: [{ id, refId, qte, note }] (ajouts manuels),
//   decisions: { refId: { source: 'trouver' | 'location' | 'production', loueurId, statut, prix, note,
//     equivalents: [{ refId, qte }] (équivalences acceptées) } } }

export const FAMILLES = ['Scène', 'Son', 'Lumière', 'Vidéo', 'Accroche / levage', 'Énergie / câblage']
export const UNITES = ['pièce', 'lot', 'paire', 'mètre', 'lé']
export const SOURCES = [
  { v: 'trouver', label: 'À trouver' },
  { v: 'location', label: 'Location' },
  { v: 'production', label: 'Notre matériel (production)' },
]
export const STATUTS = [
  { v: 'a_traiter', label: 'À traiter' },
  { v: 'demande', label: 'Demandé' },
  { v: 'confirme', label: 'Confirmé' },
]

// Catalogue pré-rempli (identifiants fixes : la démo s'y réfère)
const r = (id, famille, nom, o = {}) => ({ id: 'mat_' + id, famille, nom, marque: '', modele: '', unite: 'pièce', poids: null, watts: null, cmu: null, groupe: '', notes: '', ...o })
export const CATALOGUE_DEFAUT = [
  // Scène
  r('praticable', 'Scène', 'Praticable 2 × 1 m', { poids: 30 }),
  r('pieds-prat', 'Scène', 'Pieds de praticable (jeu de 4)', { unite: 'lot' }),
  r('escalier', 'Scène', 'Escalier de praticable'),
  r('tapis-danse', 'Scène', 'Tapis de danse noir', { unite: 'lé' }),
  r('tapis-blanc', 'Scène', 'Tapis de danse blanc', { unite: 'lé' }),
  r('pendrillon', 'Scène', 'Pendrillon noir'),
  r('frise', 'Scène', 'Frise noire'),
  r('fond-noir', 'Scène', 'Rideau de fond noir'),
  r('allemande', 'Scène', 'Allemande / patience'),
  r('cyclo', 'Scène', 'Cyclorama'),
  r('tulle', 'Scène', 'Tulle'),
  r('table', 'Scène', 'Table'),
  r('chaise', 'Scène', 'Chaise noire'),
  r('pupitre', 'Scène', "Pupitre d'orchestre"),
  r('lampe-pupitre', 'Scène', 'Lampe de pupitre'),
  r('echelle', 'Scène', 'Échelle'),
  r('gaffer', 'Scène', 'Gaffer noir', { unite: 'lot' }),
  // Son
  r('console-son-num', 'Son', 'Console son numérique'),
  r('console-son-ana', 'Son', 'Console son analogique'),
  r('facade', 'Son', 'Système de diffusion façade', { unite: 'paire' }),
  r('enceinte', 'Son', 'Enceinte de façade', { poids: 25 }),
  r('sub', 'Son', 'Subwoofer', { poids: 50 }),
  r('rappel', 'Son', 'Enceinte de rappel / front fill'),
  r('retour', 'Son', 'Retour de scène (wedge)', { poids: 20 }),
  r('side', 'Son', 'Side fill'),
  r('ampli', 'Son', 'Amplificateur'),
  r('stagebox', 'Son', 'Stage box / boîtier de scène'),
  r('multipaire-son', 'Son', 'Multipaire son'),
  r('sm58', 'Son', 'Micro dynamique chant (type SM58)', { groupe: 'micro-dyn' }),
  r('sm57', 'Son', 'Micro dynamique instrument (type SM57)', { groupe: 'micro-dyn' }),
  r('micro-stat', 'Son', 'Micro statique'),
  r('kit-batterie', 'Son', 'Kit micros batterie', { unite: 'lot' }),
  r('hf-main', 'Son', 'Micro HF main'),
  r('hf-serre-tete', 'Son', 'Micro HF serre-tête'),
  r('hf-cravate', 'Son', 'Micro HF cravate'),
  r('ears', 'Son', 'Retour ear monitor (in-ear)'),
  r('di', 'Son', 'Boîte de direct (DI)'),
  r('pied-micro-grand', 'Son', 'Pied de micro grand'),
  r('pied-micro-petit', 'Son', 'Pied de micro petit'),
  r('lecteur', 'Son', 'Ordinateur / lecteur de diffusion'),
  r('carte-son', 'Son', 'Carte son'),
  r('intercom-ceinture', 'Son', 'Intercom poste ceinture'),
  r('intercom-fixe', 'Son', 'Intercom poste fixe'),
  r('xlr', 'Son', 'Câble XLR'),
  // Lumière
  r('console-lum', 'Lumière', 'Console lumière'),
  r('pc1k', 'Lumière', 'PC 1 kW', { watts: 1000, poids: 7 }),
  r('pc2k', 'Lumière', 'PC 2 kW', { watts: 2000, poids: 12 }),
  r('fresnel1k', 'Lumière', 'Fresnel 1 kW', { watts: 1000, poids: 7 }),
  r('fresnel2k', 'Lumière', 'Fresnel 2 kW', { watts: 2000, poids: 12 }),
  r('dec-613', 'Lumière', 'Découpe 1 kW 28–54° (type 613 SX)', { watts: 1000, poids: 11, groupe: 'decoupe-1k' }),
  r('dec-614', 'Lumière', 'Découpe 1 kW 16–35° (type 614 SX)', { watts: 1000, poids: 11, groupe: 'decoupe-1k' }),
  r('dec-2k', 'Lumière', 'Découpe 2 kW (type 714 SX)', { watts: 2000, poids: 20 }),
  r('dec-led', 'Lumière', 'Découpe LED', { watts: 300 }),
  r('par64', 'Lumière', 'PAR 64', { watts: 1000, poids: 4 }),
  r('par-led', 'Lumière', 'PAR LED', { watts: 150, poids: 4 }),
  r('cycliode', 'Lumière', 'Cycliode 1 kW', { watts: 1000 }),
  r('asservi-wash', 'Lumière', 'Asservi wash', { watts: 600, poids: 20 }),
  r('asservi-spot', 'Lumière', 'Asservi spot / lyre', { watts: 600, poids: 25 }),
  r('poursuite', 'Lumière', 'Poursuite', { watts: 1200 }),
  r('gradateur', 'Lumière', 'Gradateur 12 × 2 kW'),
  r('splitter', 'Lumière', 'Splitter DMX'),
  r('brouillard', 'Lumière', 'Machine à brouillard (hazer)'),
  r('fumee', 'Lumière', 'Machine à fumée'),
  r('fumee-lourde', 'Lumière', 'Machine à fumée lourde'),
  r('pied-proj', 'Lumière', 'Pied de projecteur'),
  r('platine', 'Lumière', 'Platine de sol'),
  r('echelle-lum', 'Lumière', 'Échelle de latéraux'),
  r('volet', 'Lumière', 'Volet 4 faces'),
  r('iris', 'Lumière', 'Iris'),
  r('porte-gobo', 'Lumière', 'Porte-gobo'),
  // Vidéo
  r('vp-fort', 'Vidéo', 'Vidéoprojecteur 10 000 lm et plus', { watts: 1500 }),
  r('vp', 'Vidéo', 'Vidéoprojecteur moins de 10 000 lm', { watts: 500 }),
  r('optique', 'Vidéo', 'Optique de vidéoprojecteur'),
  r('obturateur', 'Vidéo', 'Obturateur DMX'),
  r('ecran', 'Vidéo', 'Écran de projection cadre'),
  r('ecran-retour', 'Vidéo', 'Écran retour / moniteur'),
  r('regie-video', 'Vidéo', 'Ordinateur de régie vidéo'),
  r('melangeur', 'Vidéo', 'Mélangeur vidéo'),
  r('camera', 'Vidéo', 'Caméra'),
  r('hdbaset', 'Vidéo', 'Liaison HDBaseT / fibre'),
  r('hdmi', 'Vidéo', 'Câble HDMI / SDI'),
  // Accroche / levage
  r('palan-500', 'Accroche / levage', 'Palan électrique 500 kg', { cmu: 500, poids: 35 }),
  r('palan-1t', 'Accroche / levage', 'Palan électrique 1 t', { cmu: 1000, poids: 60 }),
  r('palan-manuel', 'Accroche / levage', 'Palan manuel 1 t', { cmu: 1000 }),
  r('controleur', 'Accroche / levage', 'Contrôleur de palans'),
  r('pont-tri', 'Accroche / levage', 'Pont triangulaire 3 m', { poids: 15 }),
  r('pont-carre', 'Accroche / levage', 'Pont carré 3 m', { poids: 20 }),
  r('pont-2m', 'Accroche / levage', 'Pont 2 m'),
  r('angle', 'Accroche / levage', "Angle / cube de pont"),
  r('elingue', 'Accroche / levage', 'Élingue acier'),
  r('manille', 'Accroche / levage', 'Manille'),
  r('crochet', 'Accroche / levage', 'Crochet / collier de projecteur'),
  r('securite', 'Accroche / levage', 'Élingue de sécurité'),
  r('pied-levage', 'Accroche / levage', 'Pied de levage'),
  r('tour', 'Accroche / levage', 'Tour de levage'),
  r('nacelle', 'Accroche / levage', 'Nacelle'),
  // Énergie / câblage
  r('armoire', 'Énergie / câblage', 'Armoire électrique 63 A tri'),
  r('distrib', 'Énergie / câblage', 'Distribution P17 32 A tri'),
  r('p17', 'Énergie / câblage', 'Prolongateur P17 32 A'),
  r('rallonge', 'Énergie / câblage', 'Prolongateur 16 A'),
  r('multi-lum', 'Énergie / câblage', 'Multipaire lumière 6 circuits'),
  r('dmx', 'Énergie / câblage', 'Câble DMX'),
  r('triplette', 'Énergie / câblage', 'Triplette'),
  r('groupe', 'Énergie / câblage', 'Groupe électrogène'),
]

export const catalogue = creerDocument({
  charger: () => api.global('materiel'),
  enregistrer: (d) => api.saveGlobal('materiel', d),
  defaut: () => ({ items: [] }),
})
// Premier chargement : catalogue pré-rempli une seule fois (ensuite, références libres)
export async function chargerCatalogue() {
  if (!catalogue.etat.charge) await catalogue.charger()
  if (!catalogue.etat.doc.initialise) {
    const dejaLa = new Set(catalogue.etat.doc.items.map((x) => x.id))
    catalogue.etat.doc.items.push(...CATALOGUE_DEFAUT.filter((x) => !dejaLa.has(x.id)).map((x) => ({ ...x })))
    catalogue.etat.doc.initialise = true
    await catalogue.sauver()
  }
}
export const reference = (id) => catalogue.etat.doc.items.find((x) => x.id === id)
export const nomRef = (id) => reference(id)?.nom || 'Référence supprimée'
export const decisionVide = () => ({ source: 'trouver', loueurId: '', statut: 'a_traiter', prix: null, note: '' })
// Référence déjà au catalogue ? même nom, ou même marque + modèle (casse, accents et espaces ignorés)
const cleTexte = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, '')
export function doublonReference(items, x) {
  const nom = cleTexte(x.nom)
  const mm = x.marque && x.modele ? cleTexte(x.marque) + '|' + cleTexte(x.modele) : ''
  return (items || []).find((y) => (nom && cleTexte(y.nom) === nom) || (mm && y.marque && y.modele && cleTexte(y.marque) + '|' + cleTexte(y.modele) === mm)) || null
}
export const nouvelleReference = (o = {}) => ({ ...r('', o.famille || FAMILLES[0], o.nom || ''), id: nouvelId('mat'), ...o })

// Fichier matériel d'un projet
const docs = {}
export function materielDe(projetId) {
  docs[projetId] ||= creerDocument({
    charger: () => api.fichier(projetId, 'materiel'),
    enregistrer: (d) => api.saveFichier(projetId, 'materiel', d),
    defaut: () => ({ items: [], decisions: {} }),
  })
  return docs[projetId]
}

// ------------------------------------------------------------------ calculs (fonctions pures)

// Somme des quantités par référence
export function cumuler(lignes) {
  const m = new Map()
  for (const l of lignes || []) {
    if (!l.refId || !(l.qte > 0)) continue
    m.set(l.refId, (m.get(l.refId) || 0) + l.qte)
  }
  return m
}

// Besoins d'un projet : fiches techniques des spectacles + ajouts manuels.
// spectacles : [{ titre, materiel }] → [{ refId, accueil, cie, origines: [{ titre, qte, cie }] }]
export function besoins(spectacles, manuels = []) {
  const m = new Map()
  const ligne = (refId) => {
    if (!m.has(refId)) m.set(refId, { refId, accueil: 0, cie: 0, origines: [] })
    return m.get(refId)
  }
  for (const sp of spectacles) {
    for (const l of sp.materiel || []) {
      if (!l.refId || !(l.qte > 0)) continue
      const b = ligne(l.refId)
      const cie = l.fournit === 'cie'
      b[cie ? 'cie' : 'accueil'] += l.qte
      b.origines.push({ titre: sp.titre, qte: l.qte, cie })
    }
  }
  for (const l of manuels) {
    if (!l.refId || !(l.qte > 0)) continue
    const b = ligne(l.refId)
    b.accueil += l.qte
    b.origines.push({ titre: 'Ajout', qte: l.qte, cie: false })
  }
  return [...m.values()]
}

// Rapprochement besoins ↔ inventaire du lieu.
// besoinsAccueil : [{ refId, qte }] ; inventaire : [{ refId, qte }] ; refs : refId → { groupe }
// acceptes : refId → [{ refId, qte }] équivalences validées entre régisseur·euses (décision du projet)
// 1) chaque besoin prend la même référence ; 2) puis les équivalences acceptées ;
// 3) pour le manque restant, des références du même groupe sont seulement PROPOSÉES (non comptées).
// → [{ refId, besoin, surPlace, equivalents (acceptés), propositions, manque, etat: ok | equiv | partiel | manque }]
export function rapprocher(besoinsAccueil, inventaire, refs = () => null, acceptes = () => null) {
  const stock = cumuler(inventaire)
  const lignes = besoinsAccueil
    .filter((b) => b.qte > 0)
    .map((b) => {
      const pris = Math.min(b.qte, stock.get(b.refId) || 0)
      if (pris) stock.set(b.refId, stock.get(b.refId) - pris)
      return { refId: b.refId, besoin: b.qte, surPlace: pris, equivalents: [], propositions: [], manque: b.qte - pris }
    })
  for (const l of lignes) {
    for (const a of acceptes(l.refId) || []) {
      const pris = Math.min(a.qte, stock.get(a.refId) || 0, l.manque)
      if (!(pris > 0)) continue
      stock.set(a.refId, stock.get(a.refId) - pris)
      l.equivalents.push({ refId: a.refId, qte: pris })
      l.manque -= pris
    }
  }
  // Propositions : sur le stock restant, sans double proposition d'un même appareil
  const reste = new Map(stock)
  for (const l of lignes) {
    const g = refs(l.refId)?.groupe
    if (!l.manque || !g) continue
    let besoin = l.manque
    for (const [id, q] of reste) {
      if (!besoin) break
      if (id === l.refId || !(q > 0) || refs(id)?.groupe !== g) continue
      const p = Math.min(q, besoin)
      reste.set(id, q - p)
      l.propositions.push({ refId: id, qte: p })
      besoin -= p
    }
  }
  for (const l of lignes) {
    const eq = l.equivalents.reduce((t, e) => t + e.qte, 0)
    l.etat = l.manque === 0 ? (eq ? 'equiv' : 'ok') : l.surPlace + eq > 0 ? 'partiel' : 'manque'
  }
  return lignes
}

// Puissance totale (W) d'une liste [{ refId, qte }]
export const puissance = (lignes, refs) => lignes.reduce((t, l) => t + (refs(l.refId)?.watts || 0) * l.qte, 0)

// Ordre d'affichage : famille du catalogue, puis nom
export function trierParFamille(lignes, refs) {
  const rang = (id) => {
    const i = FAMILLES.indexOf(refs(id)?.famille)
    return i < 0 ? 99 : i
  }
  return [...lignes].sort((a, b) => rang(a.refId) - rang(b.refId) || (refs(a.refId)?.nom || '').localeCompare(refs(b.refId)?.nom || '', 'fr'))
}

// Liste de location groupée par loueur : lignes en manque dont la source est « location »
// → [{ loueurId, lignes: [{ refId, qte, prix }] }]
export function listesLocation(lignes, decisions = {}) {
  const m = new Map()
  for (const l of lignes) {
    const d = decisions[l.refId]
    if (!l.manque || d?.source !== 'location') continue
    const k = d.loueurId || ''
    if (!m.has(k)) m.set(k, [])
    m.get(k).push({ refId: l.refId, qte: l.manque, prix: d.prix ?? null })
  }
  return [...m].map(([loueurId, lignes]) => ({ loueurId, lignes }))
}

// ------------------------------------------------------------------ import CSV

// Texte CSV (séparateur ; , ou tabulation, guillemets) → tableau de lignes
export function lireCSV(texte) {
  const t = String(texte || '').replace(/^﻿/, '')
  const premiere = t.split(/\r?\n/).find((l) => l.trim()) || ''
  const sep = ['\t', ';', ','].map((s) => [s, premiere.split(s).length]).sort((a, b) => b[1] - a[1])[0][0]
  const lignes = []
  let ligne = []
  let champ = ''
  let guil = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (guil) {
      if (c === '"' && t[i + 1] === '"') {
        champ += '"'
        i++
      } else if (c === '"') guil = false
      else champ += c
    } else if (c === '"') guil = true
    else if (c === sep) {
      ligne.push(champ)
      champ = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      ligne.push(champ)
      if (ligne.some((x) => x.trim())) lignes.push(ligne.map((x) => x.trim()))
      ligne = []
      champ = ''
    } else champ += c
  }
  ligne.push(champ)
  if (ligne.some((x) => x.trim())) lignes.push(ligne.map((x) => x.trim()))
  return lignes
}

const nombre = (v) => {
  const n = parseFloat(String(v || '').replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
// Colonnes probables : quantité = la plus souvent numérique, désignation = la plus souvent textuelle
export function devinerColonnes(lignes) {
  const corps = lignes.slice(1, 30)
  const nb = Math.max(0, ...lignes.map((l) => l.length))
  let qte = -1
  let des = -1
  let meilleurQ = 0
  let meilleurD = 0
  for (let c = 0; c < nb; c++) {
    const num = corps.filter((l) => nombre(l[c]) !== null).length
    const txt = corps.filter((l) => l[c] && nombre(l[c]) === null).length
    if (num > meilleurQ) [meilleurQ, qte] = [num, c]
    if (txt > meilleurD) [meilleurD, des] = [txt, c]
  }
  const entete = lignes[0] && lignes[0].every((x) => nombre(x) === null)
  return { qte, des, entete: !!entete }
}

export const normaliser = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

// Référence du catalogue correspondant à une désignation : nom, modèle ou « marque modèle » identique,
// sinon désignation contenant le modèle ou le nom (le plus long gagne)
export function trouverReference(designation, refs) {
  const d = normaliser(designation)
  if (!d) return null
  const cles = (x) => [x.nom, x.modele, `${x.marque} ${x.modele}`].map(normaliser).filter((k) => k.length >= 3)
  const exact = refs.find((x) => cles(x).includes(d))
  if (exact) return exact
  let best = null
  let lg = 0
  for (const x of refs) {
    for (const k of cles(x)) {
      if (k.length > lg && (` ${d} `.includes(` ${k} `) || ` ${k} `.includes(` ${d} `))) [best, lg] = [x, k.length]
    }
  }
  if (best) return best
  // tous les mots de la désignation présents dans le nom (le nom le plus court gagne)
  const mots = d.split(' ').filter((m) => m.length >= 2)
  if (mots.length < 2) return null
  let court = Infinity
  for (const x of refs) {
    const k = ` ${normaliser(x.nom)} `
    if (mots.every((m) => k.includes(` ${m} `)) && k.length < court) [best, court] = [x, k.length]
  }
  return best
}

// Lignes du CSV → [{ designation, qte, refId|null }]
export function lignesImport(lignes, { qte, des, entete }, refs) {
  return lignes
    .slice(entete ? 1 : 0)
    .map((l) => ({ designation: l[des] || '', qte: Math.round(nombre(l[qte]) ?? 1) }))
    .filter((l) => l.designation && l.qte > 0)
    .map((l) => ({ ...l, refId: trouverReference(l.designation, refs)?.id || null }))
}

// Import de références dans le catalogue : CSV avec ligne de titres (Nom ou Désignation, Famille, Marque, Modèle,
// Unité, Poids, Puissance ou W, CMU, Groupe, Notes ; ordre libre) → [{ ref, doublon }]
// doublon = référence du catalogue de même marque et même modèle, ou de même nom
const COLONNES_CATALOGUE = {
  nom: ['nom', 'designation', 'reference'],
  famille: ['famille', 'categorie'],
  marque: ['marque', 'fabricant'],
  modele: ['modele'],
  unite: ['unite'],
  poids: ['poids', 'poids kg'],
  watts: ['puissance', 'puissance w', 'w', 'watts'],
  cmu: ['cmu', 'cmu kg'],
  groupe: ['groupe'],
  notes: ['notes', 'remarque', 'remarques'],
}
export function lignesCatalogue(lignes, refs) {
  const titres = (lignes[0] || []).map(normaliser)
  const col = {}
  for (const [champ, noms] of Object.entries(COLONNES_CATALOGUE)) col[champ] = titres.findIndex((t) => noms.includes(t))
  if (col.nom < 0) return []
  const val = (l, champ) => (col[champ] >= 0 ? String(l[col[champ]] || '').trim() : '')
  const famille = (v) => FAMILLES.find((f) => normaliser(f) === normaliser(v)) || FAMILLES[0]
  const cle = (x) => (x.marque && x.modele ? `${normaliser(x.marque)}|${normaliser(x.modele).replace(/ /g, '')}` : '')
  return lignes
    .slice(1)
    .filter((l) => val(l, 'nom'))
    .map((l) => {
      const ref = {
        nom: val(l, 'nom'),
        famille: famille(val(l, 'famille')),
        marque: val(l, 'marque'),
        modele: val(l, 'modele'),
        unite: UNITES.find((u) => normaliser(u) === normaliser(val(l, 'unite'))) || 'pièce',
        poids: nombre(val(l, 'poids')),
        watts: nombre(val(l, 'watts')),
        cmu: nombre(val(l, 'cmu')),
        groupe: val(l, 'groupe'),
        notes: val(l, 'notes'),
      }
      const k = cle(ref)
      const doublon = refs.find((x) => (k && cle(x) === k) || normaliser(x.nom) === normaliser(ref.nom)) || null
      return { ref, doublon }
    })
}

// Ajoute des lignes [{ refId, qte }] à une liste d'inventaire en cumulant les mêmes références
export function fusionnerInventaire(liste, ajouts, extra = {}) {
  const out = (liste || []).map((x) => ({ ...x }))
  for (const a of ajouts) {
    const x = out.find((l) => l.refId === a.refId && (extra.fournit === undefined || l.fournit === extra.fournit))
    if (x) x.qte += a.qte
    else out.push({ refId: a.refId, qte: a.qte, note: '', ...extra })
  }
  return out
}

// ------------------------------------------------------------------ locations et notre matériel
// Deux flux séparés, pointés chacun à l'aller et au retour :
// - 'loc' : locations, par loueur — réception, puis retour au loueur ;
// - 'prod' : notre matériel (fourni par la production), par véhicule et colis — chargement, puis retour au dépôt.
// Le matériel amené par les compagnies est affiché pour mémoire (besoins), sans pointage.
// Projet (materiel.json) : locations { loueurId: { mode livre|enlevement, reception, retour (dates), note } },
//   vehicules [{ id, nom, charge (kg) }], transport { 'prod:refId': { vehiculeId, colis } },
//   pointages { cle: { etape: { qte, le, note } } } ; cle = 'loc:' | 'prod:' + refId
export const ETAPES = [
  { v: 'reception', flux: 'loc', label: 'Livraison', telephone: 'Location · livraison', aide: 'matériel reçu du loueur' },
  { v: 'rendu', flux: 'loc', label: 'Retour au loueur', telephone: 'Location · retour', aide: 'matériel rendu au loueur' },
  { v: 'depart', flux: 'prod', label: 'Chargement', telephone: 'Notre matériel · chargement', aide: 'chargé au départ' },
  { v: 'retour', flux: 'prod', label: 'Retour au dépôt', telephone: 'Notre matériel · retour', aide: 'revenu au dépôt' },
]
export const etapesFlux = (flux) => ETAPES.filter((e) => e.flux === flux).map((e) => e.v)
export const fluxDe = (cle) => cle.split(':')[0]
export const MODES_LOCATION = [
  { v: 'livre', label: 'Livré et repris par le loueur' },
  { v: 'enlevement', label: 'Enlevé et rendu par nous' },
]

// Lignes qui bougent : manque loué ou fourni par la production
// lignes : rapprocher() → [{ cle, refId, qte, origine: 'loc' | 'prod', loueurId }]
export function lignesAMouvoir(lignes, decisions = {}) {
  const out = []
  for (const l of lignes) {
    const d = decisions[l.refId]
    if (!l.manque || !d) continue
    if (d.source === 'location') out.push({ cle: 'loc:' + l.refId, refId: l.refId, qte: l.manque, origine: 'loc', loueurId: d.loueurId || '' })
    if (d.source === 'production') out.push({ cle: 'prod:' + l.refId, refId: l.refId, qte: l.manque, origine: 'prod', loueurId: '' })
  }
  return out
}

// Locations regroupées par loueur (loueur non choisi en dernier) → [{ loueurId, lignes }]
export function parLoueur(mouv) {
  const m = new Map()
  for (const x of mouv) if (x.origine === 'loc') (m.get(x.loueurId) || m.set(x.loueurId, []).get(x.loueurId)).push(x)
  return [...m].sort((a, b) => !a[0] - !b[0]).map(([loueurId, lignes]) => ({ loueurId, lignes }))
}

// Poids chargé par véhicule (kg, références sans poids comptées à part) → { vehiculeId: { poids, sansPoids } }
export function chargesVehicules(mouv, transport = {}, refs = () => null) {
  const out = {}
  for (const m of mouv) {
    const t = transport[m.cle]
    if (m.origine !== 'prod' || !t?.vehiculeId) continue
    const v = (out[t.vehiculeId] ||= { poids: 0, sansPoids: 0 })
    const p = refs(m.refId)?.poids
    if (p) v.poids += p * m.qte
    else v.sansPoids++
  }
  return out
}

// Pointage d'une ligne à une étape : { statut bon|manquant|abime, nb (pièces manquantes ou abîmées), qte (présentes),
// note, le }. Attendu : la quantité de la ligne ; à l'étape retour, ce qui était présent à l'aller s'il a été pointé.
export const STATUTS_POINTAGE = [
  { v: 'bon', label: 'Bon', court: '✓ Bon' },
  { v: 'manquant', label: 'Manquant', court: 'Manquant' },
  { v: 'abime', label: 'Problème / abîmé', court: 'Abîmé' },
]
export function attenduEtape(m, pointages = {}, etape) {
  const [aller, retour] = etapesFlux(m.origine)
  const p = pointages[m.cle]?.[aller]
  return etape === retour && p ? p.qte : m.qte
}
// → { attendu, compte, statut, nb, note, le, etat: attente | ok | manquant | abime }
// (pointage sans statut, d'avant 1.64 : bon si compte ≥ attendu, sinon manquant)
export function etatPointage(m, pointages = {}, etape) {
  const attendu = attenduEtape(m, pointages, etape)
  const p = pointages[m.cle]?.[etape]
  if (!p) return { attendu, compte: null, statut: '', nb: 0, note: '', etat: 'attente' }
  const statut = STATUTS_POINTAGE.some((s) => s.v === p.statut) ? p.statut : p.qte >= attendu ? 'bon' : 'manquant'
  const nb = statut === 'bon' ? 0 : Number.isFinite(p.nb) ? p.nb : Math.max(0, attendu - p.qte)
  return { attendu, compte: p.qte, statut, nb, note: p.note || '', le: p.le, etat: statut === 'bon' ? 'ok' : statut }
}
// Saisie d'un pointage dans materiel.json du projet : valeur = { statut, nb, note } ou null (annulé).
// Une annulation est datée (d.annules { 'cle|etape': le }) : un pointage plus ancien reçu du téléphone ne revient pas.
// Heure locale, comme l'app téléphone.
const p2 = (n) => String(n).padStart(2, '0')
const maintenant = (x = new Date()) => `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}T${p2(x.getHours())}:${p2(x.getMinutes())}`
export function pointer(d, m, etape, valeur) {
  const x = ((d.pointages ||= {})[m.cle] ||= {})
  if (!valeur) {
    if (!x[etape]) return
    delete x[etape]
    if (!Object.keys(x).length) delete d.pointages[m.cle]
    ;(d.annules ||= {})[m.cle + '|' + etape] = maintenant()
    return
  }
  const attendu = attenduEtape(m, d.pointages, etape)
  const statut = valeur.statut || 'bon'
  const nb = statut === 'bon' ? 0 : Math.min(attendu, Math.max(0, Math.round(Number(valeur.nb ?? x[etape]?.nb ?? 1)) || 0))
  const note = statut === 'bon' ? '' : valeur.note ?? x[etape]?.note ?? ''
  x[etape] = { qte: statut === 'manquant' ? attendu - nb : attendu, statut, nb, note, le: maintenant() }
}
// Toutes les lignes non pointées d'une étape → bon ; renvoie leur nombre
export function toutConforme(d, lignes, etape) {
  const restantes = lignes.filter((m) => !d.pointages?.[m.cle]?.[etape])
  for (const m of restantes) pointer(d, m, etape, { statut: 'bon' })
  return restantes.length
}
// Avancement d'une étape sur des lignes (celles de son flux) : total, pointées, manquants, abîmés, écarts (les deux)
export function avancementEtape(mouv, pointages, etape) {
  const flux = ETAPES.find((e) => e.v === etape)?.flux
  const etats = mouv.filter((m) => m.origine === flux).map((m) => etatPointage(m, pointages, etape).etat)
  const n = (e) => etats.filter((x) => x === e).length
  return { total: etats.length, faites: etats.length - n('attente'), manquants: n('manquant'), abimes: n('abime'), ecarts: n('manquant') + n('abime') }
}
// Texte d'un écart (main courante, impression) : « PAR LED : 2 manquant(s) (note) »
export function texteEcart(nom, e) {
  const quoi = e.etat === 'abime' ? `${e.nb} abîmé(s) / problème` : `${e.nb} manquant(s)`
  return `${nom} : ${quoi}${e.note ? ' (' + e.note + ')' : ''}`
}

// Étapes de la version 1.62 (livraison, chargement, déchargement, rechargement, retour) → nouvelles étapes.
// Par ordre de préférence : la première trouvée l'emporte ; le reste est abandonné. Compagnie : plus de pointage.
const ANCIENNES = {
  loc: { reception: ['reception', 'livraison', 'chargement', 'dechargement'], rendu: ['rendu', 'retour'] },
  prod: { depart: ['depart', 'chargement', 'livraison', 'dechargement'], retour: ['retour'] },
}
function migrerEtapes(cle, etapes) {
  const table = ANCIENNES[fluxDe(cle)]
  if (!table) return null
  const out = {}
  for (const [nouvelle, anciennes] of Object.entries(table)) {
    const v = anciennes.map((a) => etapes[a]).find(Boolean)
    if (v) out[nouvelle] = v
  }
  return out
}
// Met materiel.json du projet au format des flux séparés → true si modifié
export function migrerMateriel(d) {
  let modifie = false
  for (const [cle, etapes] of Object.entries(d.pointages || {})) {
    const n = migrerEtapes(cle, etapes || {})
    if (JSON.stringify(n) === JSON.stringify(etapes)) continue
    if (n && Object.keys(n).length) d.pointages[cle] = n
    else delete d.pointages[cle]
    modifie = true
  }
  for (const [cle, t] of Object.entries(d.transport || {})) {
    if (fluxDe(cle) === 'loc' && t?.mode === 'camion') {
      const loueurId = d.decisions?.[cle.slice(4)]?.loueurId || ''
      ;((d.locations ||= {})[loueurId] ||= { mode: 'livre' }).mode = 'enlevement'
    }
    if (fluxDe(cle) !== 'prod') delete d.transport[cle]
    else if ('mode' in t) delete t.mode
    else continue
    modifie = true
  }
  return modifie
}

// Fusion des pointages reçus du téléphone dans materiel.json (d) : par ligne et par étape, le plus récent (le)
// l'emporte ; une annulation (d'un côté ou de l'autre) efface les pointages plus anciens qu'elle.
// Les étapes d'une ancienne app sont converties. recus : { pointages, annules } → nombre de changements
const CLE_ANNULE = /^(loc|prod):mat_[\w-]+\|(reception|rendu|depart|retour)$/
export function fusionnerPointages(d, recus = {}) {
  let n = 0
  const locaux = (d.pointages ||= {})
  for (const [k, le] of Object.entries(recus.annules || {})) {
    if (!CLE_ANNULE.test(k) || typeof le !== 'string') continue
    const [cle, etape] = k.split('|')
    const propre = le.slice(0, 16)
    if ((d.annules?.[k] || '') < propre) (d.annules ||= {})[k] = propre
    const ex = locaux[cle]?.[etape]
    if (ex && ex.le <= propre) {
      delete locaux[cle][etape]
      if (!Object.keys(locaux[cle]).length) delete locaux[cle]
      n++
    }
  }
  for (const [cle, brutes] of Object.entries(recus.pointages || {})) {
    if (!/^(loc|prod):mat_[\w-]+$/.test(cle) || typeof brutes !== 'object' || !brutes) continue
    for (const [etape, p] of Object.entries(migrerEtapes(cle, brutes) || {})) {
      if (!p || !(Number(p.qte) >= 0) || typeof p.le !== 'string') continue
      const propre = { qte: Math.round(Number(p.qte)), le: p.le.slice(0, 16), note: String(p.note || '').slice(0, 300) }
      if (STATUTS_POINTAGE.some((s) => s.v === p.statut)) Object.assign(propre, { statut: p.statut, nb: Math.max(0, Math.round(Number(p.nb)) || 0) })
      if ((d.annules?.[cle + '|' + etape] || '') >= propre.le) continue
      const ex = locaux[cle]?.[etape]
      if (ex && ex.le >= propre.le) continue
      if (ex && ex.qte === propre.qte && ex.note === propre.note && ex.statut === propre.statut && ex.nb === propre.nb) continue
      ;(locaux[cle] ||= {})[etape] = propre
      n++
    }
  }
  return n
}

// Calcul complet d'un projet : besoins (spectacles + ajouts), rapprochement avec l'inventaire du lieu,
// matériel des compagnies (pour mémoire), lignes qui bougent (locations, notre matériel)
export function calculMateriel({ spectacles = [], ajouts = [], inventaire = [], decisions = {} }, refs = reference) {
  const bes = besoins(spectacles, ajouts)
  const lignes = rapprocher(bes.map((b) => ({ refId: b.refId, qte: b.accueil })), inventaire, refs, (id) => decisions[id]?.equivalents).map((l) => ({
    ...l,
    origines: bes.find((b) => b.refId === l.refId)?.origines,
  }))
  const cie = bes.filter((b) => b.cie).map((b) => ({ refId: b.refId, qte: b.cie }))
  return { bes, lignes, cie, mouv: lignesAMouvoir(lignes, decisions) }
}
