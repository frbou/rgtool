import { api } from './api.js'
import { creerCollection } from './collection.js'
import { state, isoLocal, ajouterJours, toast } from './state.js'
import { SEVERITES, servicesJournal } from './journal.js'
import { vhssDe, contenuPage, contenuPublic, signalementDepuisLien, pshDepuisLien, textePsh } from './vhss.js'

// Liens de saisie de la main courante : une personne (sécurité, bénévole…) reçoit un lien
// personnel (mail, SMS, WhatsApp) qui ouvre une page web d'écriture seule servie par index.php.
// Ses messages arrivent dans la main courante du projet avec son nom et son profil.
//
// liensmc.json : { items: [lien] }
// lien : { id, projetId, nom, profil, lien {id, k}, cree, fin (AAAA-MM-JJ, dernier jour inclus), recus, dernier,
//          planning (onglet Planning sur la page), personneId (fiche du répertoire : ses convocations en évidence),
//          empreinte (du contenu dynamique publié : republié seulement s'il change),
//          type : '' (personne) | 'ecran' (écran du PCO : main courante en lecture seule) | 'public' (page publique de signalement VHSS) }
// (le nom et le profil partent chiffrés : le serveur ne voit que le haché de l'identifiant)
export const liensMc = creerCollection({
  charger: () => api.global('liensmc'),
  enregistrer: (d) => api.saveGlobal('liensmc', d),
})

// Profils proposés : sécurité et bénévoles d'abord, puis les corps de métier
export function profilsMc() {
  const metiers = servicesJournal().filter((s) => s !== 'Général')
  // « Artiste » ajouté seulement si aucun corps de métier ne nomme déjà les artistes (ex. « Artistes »)
  const l = ['Sécurité', 'Bénévole', 'Accueil public', ...metiers, ...(metiers.some(estArtiste) ? [] : [ARTISTE])]
  return [...new Set(l)]
}

// --- Onglet Planning de la page (équipes technique et artistique) ---
export const ARTISTE = 'Artiste'
export const estArtiste = (profil) => /^artist/i.test(String(profil || '').trim())
const SANS_PLANNING = ['Sécurité', 'Bénévole', 'Accueil public']
// Planning proposé d'office pour les corps de métier et les artistes
export const planningParDefaut = (profil) => !SANS_PLANNING.includes(profil)
// Public des événements visibles : 'tous' + artistique pour un artiste, + technique pour les autres
export const publicDuLien = (l) => (estArtiste(l.profil) ? 'artistique' : 'technique')
export const PLANNING_JOURS = 31
const PLANNING_MAX_EVTS = 300

// Déroulé des journées à venir (aujourd'hui compris, jusqu'à la fin du lien et au plus 31 jours) pour la page du lien.
// Aucun nom de personne : seulement « moi » sur les événements où la personne rattachée est convoquée.
// aide = { aujourdhui, nomLieu(e), couleur(type), budget (taille JSON max) }
export function planningPourLien(items, l, aide) {
  const auj = aide.aujourdhui
  const limite = [l.fin, ajouterJours(auj, PLANNING_JOURS - 1)].filter(Boolean).sort()[0]
  const pub = publicDuLien(l)
  const evts = []
  for (const e of items || []) {
    if (!e.debut || !e.fin || e.fin <= auj + 'T00:00') continue
    const jour = e.debut.slice(0, 10) < auj ? auj : e.debut.slice(0, 10)
    if (jour > limite) continue
    const moi = !!l.personneId && (e.convoques || []).includes(l.personneId)
    if (!moi && e.public && e.public !== 'tous' && e.public !== pub) continue
    evts.push({ jour, debut: e.debut, fin: e.fin, titre: String(e.titre || e.type || '').slice(0, 120), type: e.type || '', lieu: aide.nomLieu(e) || '', couleur: aide.couleur(e.type || ''), notes: String(e.notes || '').trim().slice(0, 300), moi })
  }
  evts.sort((a, b) => a.debut.localeCompare(b.debut) || a.fin.localeCompare(b.fin))
  const grouper = (liste) => {
    const jours = []
    for (const { jour, ...e } of liste) {
      if (jours.at(-1)?.jour !== jour) jours.push({ jour, evts: [] })
      jours.at(-1).evts.push(e)
    }
    return { jours, tronque: liste.length < evts.length }
  }
  let liste = evts.slice(0, PLANNING_MAX_EVTS)
  let p = grouper(liste)
  // Trop long pour le lien : d'abord sans les notes, puis moins de jours
  if (aide.budget && JSON.stringify(p).length > aide.budget) {
    liste = liste.map((e) => ({ ...e, notes: '' }))
    p = grouper(liste)
    while (liste.length && JSON.stringify(p).length > aide.budget) {
      const dernierJour = liste.at(-1).jour
      liste = liste.filter((e) => e.jour !== dernierJour)
      p = grouper(liste)
    }
  }
  return p
}
// --- Écran du PCO : main courante projetée (lecture seule) ---
export const TYPES_LIEN = { ecran: '🖥 Écran PCO', public: '📢 Page publique VHSS' }
export const estPersonne = (l) => !l.type
// Messages des dernières 24 h (aujourd'hui pour un projet d'un jour), les plus récents d'abord, dans la limite de taille.
export function ecranPourLien(items, { maintenant, budget }) {
  const d = new Date(maintenant.getTime() - 24 * 3600 * 1000)
  const borne = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  let messages = (items || [])
    .filter((m) => m.quand && m.quand >= borne && m.texte)
    .sort((a, b) => b.quand.localeCompare(a.quand) || String(b.cree || '').localeCompare(String(a.cree || '')))
    .slice(0, 200)
    .map((m) => ({ id: m.id, quand: m.quand, severite: m.severite || 'info', service: m.service || 'Général', texte: String(m.texte).slice(0, 600), auteur: m.auteur || '', ...(m.psh ? { psh: m.psh.statut === 'pris' ? 'pris' : 'a_traiter' } : {}) }))
  while (budget && messages.length && JSON.stringify(messages).length > budget) messages = messages.slice(0, Math.floor(messages.length * 0.8))
  return { messages }
}
async function ecranDuLien(l, base) {
  const { journalDe } = await import('./journal.js')
  const j = journalDe(l.projetId)
  if (!j.etat.charge) await j.charger()
  return ecranPourLien(j.etat.doc.items, { maintenant: new Date(), budget: BUDGET_LIEN - JSON.stringify(base).length })
}

// Empreinte courte (FNV-1a) : sert à ne republier un lien que si son planning a changé
export function empreinte(texte) {
  let h = 0x811c9dc5
  for (let i = 0; i < texte.length; i++) h = Math.imul(h ^ texte.charCodeAt(i), 0x01000193) >>> 0
  return h.toString(36) + '-' + texte.length.toString(36)
}

export const lienOuvert = (l, aujourdhui = isoLocal()) => !!l.fin && l.fin >= aujourdhui
// Fin proposée : dernier jour du projet (ou dans 7 jours si le projet est déjà passé ou sans date)
export const finParDefaut = (projet, aujourdhui = isoLocal()) => (projet?.fin && projet.fin >= aujourdhui ? projet.fin : ajouterJours(aujourdhui, 7))

// Message reçu (déchiffré) → { journal } (main courante) et/ou { vhss } (signalement confidentiel), ou null s'il est invalide.
// Types : 'mc' (défaut) message libre ; 'psh' besoin d'une personne en situation de handicap ;
// 'alerte' situation VHSS en cours (lieu seulement) ; 'vhss' signalement tracé (fichier vhss, ligne neutre ici).
// Le corps de métier et l'auteur viennent du lien enregistré ici, jamais du message.
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
export function traduireMessage(m, l) {
  if (!m || typeof m !== 'object') return null
  // Écran du PCO : lecture seule ; page publique : alerte et signalement VHSS seulement
  if (l.type === 'ecran' || (l.type === 'public' && !['alerte', 'vhss'].includes(m.type))) return null
  if (!ISO.test(m.quand || '') || !/^jrn_l[a-z0-9]{6,40}$/.test(m.id || '')) return null
  const base = {
    id: m.id,
    quand: m.quand,
    service: l.profil || 'Général',
    cree: typeof m.cree === 'string' && m.cree.length <= 40 ? m.cree : new Date().toISOString(),
    origine: 'lien',
    auteur: l.nom,
  }
  if (m.type === 'vu') {
    const ids = (Array.isArray(m.ids) ? m.ids : []).filter((x) => CONSIGNE_ID.test(x)).slice(0, 50)
    return ids.length ? { vu: { ids, quand: m.quand } } : null
  }
  const texte = String(m.texte || '').trim().slice(0, 4000)
  if (m.type === 'psh') {
    const psh = pshDepuisLien(m)
    if (!psh.besoins.length && !texte) return null
    return { journal: { ...base, severite: psh.evacuation ? 'incident' : 'suivre', texte: textePsh(psh, texte), psh } }
  }
  if (m.type === 'alerte') {
    const lieu = String(m.lieu || '').trim().slice(0, 300)
    return { journal: { ...base, severite: 'urgent', categorie: 'vhss', texte: `🚨 Alerte VHSS en cours${lieu ? ' — ' + lieu : ''} : sécurité et référent·e VHSS à prévenir.` } }
  }
  if (m.type === 'vhss') {
    const v = signalementDepuisLien({ ...m, cree: base.cree }, l)
    return {
      vhss: v,
      journal: { ...base, id: m.id + '_j', severite: 'incident', categorie: 'vhss', texte: 'Signalement VHSS enregistré (confidentiel : onglet VHSS du projet).' },
    }
  }
  if (!texte) return null
  return { journal: { ...base, severite: SEVERITES.some((s) => s.v === m.severite) ? m.severite : 'info', texte } }
}

const fmtJour = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
export function texteInvitationMc(l, projetNom, url) {
  if (l.type === 'ecran') return `Écran du PCO — main courante « ${projetNom} » (lecture seule, jusqu'au ${fmtJour(l.fin)}) :\n${url}\n\nÀ ouvrir sur l'ordinateur relié au vidéoprojecteur ou à l'écran du PCO, puis « ⛶ Plein écran ». Ce lien donne à lire toute la main courante : ne le diffusez pas.`
  return `Bonjour ${l.nom},\n\nVoici ton lien personnel pour écrire dans la main courante « ${projetNom} »${l.planning ? ' et voir le planning' : ''} (jusqu'au ${fmtJour(l.fin)}) :\n${url}\n\nOuvre-le sur ton téléphone et ajoute-le à l'écran d'accueil. Ce lien est personnel : ne le transfère pas.`
}

// --- Actions (relais en ligne) ---
// Contenu chiffré du lien : qui, pour quel projet, et la procédure VHSS / les besoins PSH remplis avec les réglages du projet
// Taille JSON visée pour tout le contenu d'un lien (le serveur refuse au-delà de 96 Ko chiffrés)
const BUDGET_LIEN = 64000
async function planningDuLien(l, base) {
  const { relais } = await import('./relais.js')
  if (!l.planning || (relais.versionServeur && relais.versionServeur < 13)) return null
  const { planningDe, couleurType, nomLieuEvenement } = await import('./planning.js')
  const { lieux } = await import('./annuaire.js')
  if (!lieux.etat.charge) await lieux.charger()
  const pl = planningDe(l.projetId)
  if (!pl.etat.charge) await pl.charger()
  return planningPourLien(pl.etat.doc.items, l, { aujourdhui: isoLocal(), nomLieu: nomLieuEvenement, couleur: couleurType, budget: BUDGET_LIEN - JSON.stringify(base).length })
}
async function objetInvitation(l, projetNom) {
  const v = vhssDe(l.projetId)
  if (!v.etat.charge) await v.charger()
  const reglages = v.etat.doc.reglages || {}
  const de = state.config?.identite?.nom || ''
  if (l.type === 'public') return { projet: projetNom, de, ...contenuPublic(reglages) }
  if (l.type === 'ecran') {
    const base = { ecran: true, nom: l.nom, projet: projetNom, de }
    return { ...base, mc: { ...(await ecranDuLien(l, base)), maj: new Date().toISOString() } }
  }
  const base = { nom: l.nom, profil: l.profil, projet: projetNom, de, ...contenuPage(reglages) }
  const planning = await planningDuLien(l, base)
  return planning ? { ...base, planning: { ...planning, maj: new Date().toISOString() } } : base
}
// Partie qui change toute seule (planning, main courante de l'écran) : son empreinte décide de la republication
const empreinteDynamique = (o) => (o.planning || o.mc ? empreinte(JSON.stringify({ p: o.planning ? { ...o.planning, maj: '' } : null, m: o.mc ? { ...o.mc, maj: '' } : null })) : '')
// Publie le contenu du lien et retient l'empreinte de sa partie dynamique
async function publierLien(l, projetNom, fin = l.fin) {
  const { publierLienMc } = await import('./relais.js')
  const o = await objetInvitation(l, projetNom)
  await publierLienMc(l.lien, o, fin, l.type === 'public')
  l.empreinte = empreinteDynamique(o)
}
// Réglages VHSS / PSH modifiés : les liens ouverts du projet sont republiés
export async function republierLiensProjet(projet) {
  if (!liensMc.etat.charge) await liensMc.charger()
  const ouverts = liensMc.etat.doc.items.filter((l) => l.projetId === projet.id && lienOuvert(l))
  for (const l of ouverts) await publierLien(l, projet.nom)
  if (ouverts.length) await liensMc.sauver()
  return ouverts.length
}
// Synchro : liens à planning et écrans du PCO dont le contenu (ou le jour) a changé → republiés
export async function actualiserPlanningsLiens() {
  const { relais } = await import('./relais.js')
  if (relais.versionServeur && relais.versionServeur < 13) return 0
  let n = 0
  for (const l of liensMc.etat.doc.items.filter((x) => ((x.planning && estPersonne(x)) || x.type === 'ecran') && lienOuvert(x))) {
    const projet = state.projets.find((p) => p.id === l.projetId)
    if (!projet) continue
    const o = await objetInvitation(l, projet.nom)
    const e = empreinteDynamique(o)
    if (e === (l.empreinte || '')) continue
    const { publierLienMc } = await import('./relais.js')
    await publierLienMc(l.lien, o, l.fin)
    l.empreinte = e
    n++
  }
  if (n) await liensMc.sauver()
  return n
}

export async function creerLienMc({ projet, nom, profil, fin, planning = planningParDefaut(profil), personneId = '', type = '' }) {
  const { nouveauLienDispo } = await import('./relais.js')
  if (!liensMc.etat.charge) await liensMc.charger()
  const l = { id: 'lmc_' + Date.now().toString(36), projetId: projet.id, nom: nom.trim().slice(0, 120), profil, lien: nouveauLienDispo(), cree: new Date().toISOString(), fin, recus: 0, dernier: '', planning: !type && !!planning, personneId: type ? '' : personneId || '', ...(TYPES_LIEN[type] ? { type } : {}) }
  await publierLien(l, projet.nom)
  liensMc.etat.doc.items.push(l)
  await liensMc.sauver()
  return l
}
export async function changerFinMc(l, projetNom, fin) {
  await publierLien(l, projetNom, fin)
  l.fin = fin
  await liensMc.sauver()
}
// Onglet Planning activé / retiré, ou fiche rattachée changée : republié tout de suite
export async function changerPlanningMc(l, projetNom, modif) {
  const avant = { planning: l.planning, personneId: l.personneId }
  Object.assign(l, modif)
  try {
    await publierLien(l, projetNom)
  } catch (e) {
    Object.assign(l, avant)
    throw e
  }
  await liensMc.sauver()
}
// Retirer : les derniers messages sont relevés, puis le lien est effacé du serveur
export async function retirerLienMc(l) {
  const { supprimerLienMc } = await import('./relais.js')
  await releverLien(l)
  await supprimerLienMc(l.lien)
  liensMc.etat.doc.items = liensMc.etat.doc.items.filter((x) => x.id !== l.id)
  await liensMc.sauver()
}

// --- Consignes de la régie vers les liens (depuis RG ou l'app mobile), avec accusé « vu » ---
// liensmc.json + consignes : [{ id 'csg_…', projetId, quand, texte, de, origine 'rg'|'telephone', retiree,
//                               envois: { lienId: { nom (fichier du serveur), vu (AAAA-MM-JJTHH:MM ou '') } } }]
// Contenu chiffré pour chaque lien : { id, quand, texte, de }
export const CONSIGNE_ID = /^csg_[a-z0-9]{6,40}$/
export const MAX_CONSIGNE = 1000
export function consigneValide(c) {
  return !!c && typeof c === 'object' && CONSIGNE_ID.test(c.id || '') && ISO.test(c.quand || '') && typeof c.texte === 'string' && !!c.texte.trim() && c.texte.length <= MAX_CONSIGNE
}
export const nouvelleConsigne = (texte, de, quand) => ({ id: 'csg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), quand, texte: String(texte).trim().slice(0, MAX_CONSIGNE), de: String(de || '').slice(0, 80) })
// Consignes lues sur le serveur pour un lien (envoyées par le téléphone ou un autre poste) → ajoutées à doc.consignes
export function fusionnerConsignes(doc, l, recues) {
  doc.consignes ||= []
  let n = 0
  for (const { nom, consigne: c } of recues) {
    if (!consigneValide(c)) continue
    let x = doc.consignes.find((y) => y.id === c.id)
    if (!x) {
      x = { id: c.id, projetId: l.projetId, quand: c.quand, texte: c.texte.trim(), de: String(c.de || '').slice(0, 80), origine: 'telephone', envois: {} }
      doc.consignes.push(x)
      n++
    }
    if (!x.envois[l.id]) {
      x.envois[l.id] = { nom, vu: '' }
      n++
    } else if (x.envois[l.id].nom !== nom) {
      x.envois[l.id].nom = nom
      n++
    }
  }
  return n
}
// Accusé « vu » reçu d'un lien → heure de lecture gardée (la première)
export function marquerVues(doc, l, ids, quand) {
  let n = 0
  for (const id of ids) {
    const e = (doc.consignes || []).find((c) => c.id === id)?.envois?.[l.id]
    if (e && !e.vu) {
      e.vu = quand
      n++
    }
  }
  return n
}
export function etatVu(c) {
  const e = Object.values(c.envois || {})
  return { vus: e.filter((x) => x.vu).length, total: e.length }
}
const consignesConnues = (doc, l) => (doc.consignes || []).filter((c) => !c.retiree && c.envois?.[l.id]?.nom).length
// Garde les 300 plus récentes
const elaguerConsignes = (doc) => {
  doc.consignes = (doc.consignes || []).sort((a, b) => a.quand.localeCompare(b.quand)).slice(-300)
}

export async function envoyerConsigne({ projet, texte, liens, origine = 'rg' }) {
  const { envoyerConsigneMc, hacheLienMc } = await import('./relais.js')
  if (!liensMc.etat.charge) await liensMc.charger()
  const ouverts = liens.filter((l) => lienOuvert(l) && estPersonne(l))
  if (!ouverts.length) throw new Error('Aucun lien ouvert choisi.')
  const objet = nouvelleConsigne(texte, state.config?.identite?.nom || 'La régie', isoMinuteLocale())
  if (!objet.texte) throw new Error('Consigne vide.')
  const r = await envoyerConsigneMc(ouverts.map((l) => l.lien), objet)
  const c = { ...objet, projetId: projet.id, origine, envois: {} }
  for (const l of ouverts) {
    const nom = r.noms?.[await hacheLienMc(l.lien.id)]
    if (nom) c.envois[l.id] = { nom, vu: '' }
  }
  if (!Object.keys(c.envois).length) throw new Error('Le serveur a refusé la consigne.')
  const doc = liensMc.etat.doc
  doc.consignes = [...(doc.consignes || []), c]
  elaguerConsignes(doc)
  await liensMc.sauver()
  publierLiensTelephone().catch(() => {})
  return { consigne: c, refus: ouverts.length - Object.keys(c.envois).length }
}
// Retirer : la consigne disparaît des pages (gardée ici, barrée)
export async function retirerConsigne(c) {
  const { retirerConsigneMc } = await import('./relais.js')
  for (const [lid, e] of Object.entries(c.envois || {})) {
    const l = liensMc.etat.doc.items.find((x) => x.id === lid)
    if (l && e.nom) await retirerConsigneMc(l.lien, [e.nom])
  }
  c.retiree = true
  await liensMc.sauver()
  publierLiensTelephone().catch(() => {})
}
const pad2 = (n) => String(n).padStart(2, '0')
function isoMinuteLocale(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}
// Fichier « liens » pour l'app mobile (boîte chiffrée) : liens ouverts avec leur clé, pour envoyer des consignes
// depuis le téléphone, et les consignes des 7 derniers jours avec leurs « vu ».
export function contenuLiensTelephone(doc, projets, de, aujourdhui = isoLocal()) {
  const ouverts = (doc.items || []).filter((l) => estPersonne(l) && lienOuvert(l, aujourdhui) && projets.some((p) => p.id === l.projetId))
  const ids = new Set(ouverts.map((l) => l.projetId))
  const borne = ajouterJours(aujourdhui, -7)
  return {
    format: 'rg-liens',
    version: 1,
    de,
    projets: projets.filter((p) => ids.has(p.id)).map((p) => ({ id: p.id, nom: p.nom })),
    liens: ouverts.map((l) => ({ id: l.id, projetId: l.projetId, nom: l.nom, profil: l.profil, lien: l.lien })),
    consignes: (doc.consignes || [])
      .filter((c) => !c.retiree && ids.has(c.projetId) && c.quand >= borne)
      .slice(-60)
      .map((c) => ({ id: c.id, projetId: c.projetId, quand: c.quand, texte: c.texte, de: c.de, envois: Object.fromEntries(Object.entries(c.envois || {}).map(([k, e]) => [k, { vu: e.vu || '' }])) })),
  }
}
export async function publierLiensTelephone() {
  const { publierPourIphone } = await import('./synchro.js')
  await publierPourIphone('liens', contenuLiensTelephone(liensMc.etat.doc, state.projets || [], state.config?.identite?.nom || 'La régie'))
}

// --- Alertes poussées au téléphone de la régie (fichier « alertes » de la boîte, lu par l'app mobile) ---
// Message reçu d'un lien qui doit faire sonner le téléphone : urgent (dont alerte VHSS), signalement VHSS, aide à l'évacuation.
export function alerteDe(m, projetNom = '') {
  if (m?.origine !== 'lien') return null
  let type = ''
  if (m.categorie === 'vhss') type = m.severite === 'urgent' ? 'vhss' : 'signalement'
  else if (m.severite === 'urgent') type = 'urgent'
  else if (m.psh?.evacuation) type = 'evacuation'
  if (!type) return null
  return { id: m.id, quand: m.quand, type, texte: String(m.texte || '').split('\n')[0].slice(0, 300), auteur: m.auteur || '', profil: m.service || '', projet: projetNom }
}
// Garde les alertes des dernières 24 h (30 au plus), les plus récentes d'abord, sans doublon
export function alertesRecentes(liste, maintenant = new Date()) {
  const limite = new Date(maintenant.getTime() - 24 * 3600 * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  const borne = `${limite.getFullYear()}-${pad(limite.getMonth() + 1)}-${pad(limite.getDate())}T${pad(limite.getHours())}:${pad(limite.getMinutes())}`
  const vus = new Set()
  return liste
    .filter((a) => a && a.quand >= borne && !vus.has(a.id) && vus.add(a.id))
    .sort((a, b) => b.quand.localeCompare(a.quand))
    .slice(0, 30)
}
let nouvellesAlertes = []

async function releverLien(l) {
  const { releverLienMc, effacerMessagesMc } = await import('./relais.js')
  const { journalDe } = await import('./journal.js')
  const recus = await releverLienMc(l.lien)
  if (!recus.length) return 0
  const journal = journalDe(l.projetId)
  if (!journal.etat.charge) await journal.charger()
  const items = journal.etat.doc.items
  const ecartes = new Set(journal.etat.doc.ecartes || [])
  const signalements = vhssDe(l.projetId)
  if (!signalements.etat.charge) await signalements.charger()
  let n = 0
  let nv = 0
  let vues = 0
  for (const { message } of recus) {
    const t = traduireMessage(message, l)
    if (!t) continue
    if (t.vu) {
      vues += marquerVues(liensMc.etat.doc, l, t.vu.ids, t.vu.quand)
      continue
    }
    if (t.vhss && !signalements.etat.doc.items.some((x) => x.id === t.vhss.id)) {
      signalements.etat.doc.items.push(t.vhss)
      nv++
    }
    if (t.journal && !ecartes.has(t.journal.id) && !items.some((x) => x.id === t.journal.id)) {
      items.push(t.journal)
      n++
      const a = alerteDe(t.journal, state.projets.find((p) => p.id === l.projetId)?.nom || '')
      if (a) nouvellesAlertes.push(a)
    }
  }
  if (nv) await signalements.sauver()
  if (n) await journal.sauver()
  // Enregistré avant d'effacer les messages du serveur (rien de perdu si RG se ferme entre les deux)
  if (vues) await liensMc.sauver()
  if (nv) toast(`⚠ Nouveau signalement VHSS (${l.nom}) : onglet VHSS du projet`, 'erreur')
  await effacerMessagesMc(l.lien, recus.map((r) => r.nom))
  if (n) {
    l.recus = (l.recus || 0) + n
    l.dernier = new Date().toISOString()
  }
  return n
}

// Synchro (toutes les 20 s) : une requête pour tous les liens, relevé de ceux qui ont des messages
export async function releverMainCourante() {
  if (!liensMc.etat.charge) await liensMc.charger()
  const liens = liensMc.etat.doc.items
  if (!liens.length) return 0
  const { etatLiensMc, lireConsignesMc, hacheLienMc, relais } = await import('./relais.js')
  if (relais.versionServeur && relais.versionServeur < 12) return 0
  const { attente: enAttente, consignes: nbConsignes } = await etatLiensMc()
  let total = 0
  let consignesNeuves = 0
  for (const l of liens) {
    const h = await hacheLienMc(l.lien.id)
    // Consignes envoyées depuis le téléphone : nombre du serveur ≠ nombre connu ici → relues
    if (h in nbConsignes && nbConsignes[h] !== consignesConnues(liensMc.etat.doc, l)) {
      try {
        consignesNeuves += fusionnerConsignes(liensMc.etat.doc, l, await lireConsignesMc(l.lien))
      } catch (e) {
        console.warn('Consignes non relues :', e.message)
      }
    }
    if (!enAttente[h]) continue
    const n = await releverLien(l)
    if (n) {
      total += n
      const projet = state.projets.find((p) => p.id === l.projetId)
      toast(`Main courante${projet ? ' « ' + projet.nom + ' »' : ''} : ${n} message(s) de ${l.nom}`, 'ok')
    }
  }
  if (consignesNeuves) elaguerConsignes(liensMc.etat.doc)
  if (total || consignesNeuves) await liensMc.sauver()
  if (nouvellesAlertes.length) await publierAlertes()
  try {
    if (relais.versionServeur >= 14) await publierLiensTelephone()
  } catch (e) {
    console.warn('Liens non publiés pour le téléphone :', e.message)
  }
  try {
    await actualiserPlanningsLiens()
  } catch (e) {
    console.warn('Planning des liens non republié :', e.message)
  }
  return total
}
// Alertes publiées tout de suite pour le téléphone (bandeau, vibration et bip dans l'app mobile)
async function publierAlertes() {
  const doc = liensMc.etat.doc
  doc.alertes = alertesRecentes([...nouvellesAlertes, ...(doc.alertes || [])])
  nouvellesAlertes = []
  await liensMc.sauver()
  const { publierPourIphone } = await import('./synchro.js')
  await publierPourIphone('alertes', { format: 'rg-alertes', version: 1, genere: new Date().toISOString(), alertes: doc.alertes })
}
