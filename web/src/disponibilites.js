import { api } from './api.js'
import { state, isoLocal, ajouterJours, toast } from './state.js'
import { creerCollection } from './collection.js'
import { horsTravail, fmtHeureCourt, fmtFinCourt } from './planning.js'
import { postesLibres } from './postes.js'

// Demandes de disponibilité aux intermittent·es : pour une période, les postes à pourvoir
// des projets actifs, les personnes dont un métier correspond, un lien personnel par
// personne (page de réponse servie par index.php, chiffrée) et les réponses date par date.
//
// disponibilites.json : { items: [demande] }
// demande : { id, cree, du, au, limite, message, close,
//   personnes: [{ pid, lien {id, k}, dates [{jour, lignes}], envoye (ISO ou ''), reponse {jours {jour: 'oui'|'non'}, commentaire, le} | null, rev }] }
// (aucun nom ni coordonnée ici : seulement l'identifiant de la fiche du répertoire)
export const demandesDispo = creerCollection({
  charger: () => api.global('disponibilites'),
  enregistrer: (d) => api.saveGlobal('disponibilites', d),
})

export const estIntermittent = (p) => /intermittent/i.test(p?.statut || '')
const actif = (s) => s.statut !== 'Archivé' && s.statut !== 'Terminé'
const chevauche = (a, b) => a.debut < b.fin && b.debut < a.fin

// Postes libres des projets actifs dont l'événement commence entre du et au (inclus)
// → [{ jour, fonction, poste, e, s }] triés par date
export function besoinsPeriode(sources, du, au) {
  const out = []
  for (const s of sources) {
    if (!actif(s)) continue
    for (const e of s.doc.items || []) {
      const jour = e.debut?.slice(0, 10)
      if (!jour || jour < du || jour > au || horsTravail(e)) continue
      for (const poste of postesLibres(e)) if (poste.fonction) out.push({ jour, fonction: poste.fonction, poste, e, s })
    }
  }
  return out.sort((a, b) => a.e.debut.localeCompare(b.e.debut) || a.fonction.localeCompare(b.fonction, 'fr'))
}

// La personne est-elle déjà convoquée (tous projets actifs, hors repas) sur l'horaire de e ?
function occupee(sources, pid, e) {
  for (const s of sources) {
    if (!actif(s)) continue
    for (const x of s.doc.items || []) {
      if (x.id === e.id || horsTravail(x) || !x.debut || !x.fin) continue
      if ((x.convoques || []).includes(pid) && chevauche(x, e)) return true
    }
  }
  return false
}

// Dates à proposer à une personne : besoins d'une des fonctions données, horaires où elle est libre.
// → [{ jour, lignes: ['Régie lumière · Montage 09:00–18:00 · Projet — Lieu'] }]
export function datesPour(pid, fonctions, besoins, sources, { nomLieu = () => '' } = {}) {
  const parJour = new Map()
  const vus = new Set()
  for (const b of besoins) {
    if (!fonctions.includes(b.fonction) || (b.e.convoques || []).includes(pid)) continue
    const cle = b.e.id + '|' + b.fonction
    if (vus.has(cle) || occupee(sources, pid, b.e)) continue
    vus.add(cle)
    const n = besoins.filter((x) => x.e.id === b.e.id && x.fonction === b.fonction).length
    const lieu = nomLieu(b.e.lieuId)
    const ligne = `${n > 1 ? n + ' × ' : ''}${b.fonction} · ${b.e.titre || b.e.type} ${fmtHeureCourt(b.e.debut)}–${fmtFinCourt(b.e.debut, b.e.fin)} · ${b.s.nom}${lieu ? ' — ' + lieu : ''}`
    if (!parJour.has(b.jour)) parJour.set(b.jour, [])
    parJour.get(b.jour).push(ligne)
  }
  return [...parJour].sort((a, b) => a[0].localeCompare(b[0])).map(([jour, lignes]) => ({ jour, lignes }))
}

// Intermittent·es dont un métier correspond à un poste libre de la période, avec leurs dates
// → [{ p, fonctions, dates }] (personnes sans date libre écartées), par nombre de dates décroissant
export function profilsCorrespondants(personnesListe, besoins, sources, options) {
  const fonctionsBesoin = new Set(besoins.map((b) => b.fonction))
  const out = []
  for (const p of personnesListe) {
    if (!estIntermittent(p)) continue
    const fonctions = (p.metiers || []).filter((m) => fonctionsBesoin.has(m))
    if (!fonctions.length) continue
    const dates = datesPour(p.id, fonctions, besoins, sources, options)
    if (dates.length) out.push({ p, fonctions, dates })
  }
  return out.sort((a, b) => b.dates.length - a.dates.length)
}

// Réponse d'une personne pour un jour, d'après la demande la plus récente qui le contient :
// 'oui' | 'non' | 'attente' (demande ouverte, pas de réponse) | null (jamais demandé)
export function etatDispo(demandes, pid, jour) {
  const l = [...demandes].sort((a, b) => (b.cree || '').localeCompare(a.cree || ''))
  for (const d of l) {
    const x = (d.personnes || []).find((y) => y.pid === pid && (y.dates || []).some((j) => j.jour === jour))
    if (!x) continue
    const r = x.reponse?.jours?.[jour]
    if (r === 'oui' || r === 'non') return r
    if (!d.close) return 'attente'
  }
  return null
}

// Résumé de la réponse d'une personne : { oui, non, sans }
export function resumeReponse(x) {
  const r = { oui: 0, non: 0, sans: 0 }
  for (const j of x.dates || []) {
    const v = x.reponse?.jours?.[j.jour]
    r[v === 'oui' || v === 'non' ? v : 'sans']++
  }
  return r
}

const fmtJourLong = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
export const fmtPeriode = (du, au) => (du === au ? `le ${fmtJourLong(du)}` : `du ${fmtJourLong(du)} au ${fmtJourLong(au)}`)

export const messageParDefaut = (du, au) =>
  `Je prépare les plannings ${fmtPeriode(du, au)} et je cherche du monde sur les dates ci-dessous. Pouvez-vous m'indiquer vos disponibilités, date par date ?`

// E-mail d'une personne (texte brut) : bonjour, message, dates, lien, signature
export function texteMail({ prenom, message, dates, lien, limite, identite = {} }) {
  const l = [`Bonjour${prenom ? ' ' + prenom : ''},`, '', message, '']
  for (const j of dates) l.push(`– ${fmtJourLong(j.jour)} : ${j.lignes.join(' ; ')}`)
  l.push('', `Pour répondre (dispo / pas dispo pour chaque date) : ${lien}`)
  if (limite) l.push(`Merci de répondre avant le ${fmtJourLong(limite)}.`)
  l.push('', 'Merci !', [identite.nom, identite.fonction].filter(Boolean).join(' — '), identite.telephone || '')
  return l.join('\n').trim()
}
export const sujetMail = (du, au, identite = {}) => `Disponibilités ${fmtPeriode(du, au)}${identite.nom ? ' — ' + identite.nom : ''}`

// Contenu chiffré lu par la page de réponse
export const contenuPage = ({ demande, personne, identite = {} }) => ({
  de: { nom: identite.nom || '', telephone: identite.telephone || '', email: identite.email || '' },
  message: demande.message,
  limite: demande.limite || '',
  dates: personne.dates,
})

// Période proposée : 4 semaines à partir de demain ; date limite de réponse : 5 jours
export const periodeParDefaut = () => {
  const du = ajouterJours(isoLocal(), 1)
  return { du, au: ajouterJours(du, 27), limite: ajouterJours(isoLocal(), 5) }
}

// Relevé des réponses (synchro en ligne, toutes les 2 min, et bouton de la page) :
// le serveur donne la révision de chaque réponse ; seules les nouvelles sont lues et déchiffrées.
let dernierReleve = 0
export async function releverReponsesDispo({ forcer = false } = {}) {
  if (!forcer && Date.now() - dernierReleve < 2 * 60000) return 0
  dernierReleve = Date.now()
  if (!demandesDispo.etat.charge) await demandesDispo.charger()
  const ouvertes = demandesDispo.etat.doc.items.filter((d) => !d.close && (d.personnes || []).length)
  if (!ouvertes.length) return 0
  const { listerDemandesDispo, lireReponseDispo, hacheDispo } = await import('./relais.js')
  const serveur = await listerDemandesDispo()
  let n = 0
  for (const d of ouvertes) {
    for (const x of d.personnes || []) {
      if (!x.lien) continue // lien transmis par Mail, SMS ou copié : la réponse peut arriver
      const rev = serveur[await hacheDispo(x.lien.id)]?.rev || ''
      if (!rev || rev === x.rev) continue
      const r = await lireReponseDispo(x.lien)
      if (!r) continue
      x.reponse = { jours: r.jours || {}, commentaire: String(r.commentaire || '').slice(0, 2000), le: r.le || new Date().toISOString() }
      x.rev = rev
      x.vu = false
      n++
    }
  }
  if (n) {
    await demandesDispo.sauver()
    toast(`Disponibilités : ${n} nouvelle(s) réponse(s)`, 'ok')
  }
  return n
}
// Alerte du menu : réponses arrivées non encore vues (marquées vues à l'ouverture de la page)
export const nbReponsesNonVues = () =>
  demandesDispo.etat.doc.items.reduce((n, d) => n + (d.personnes || []).filter((x) => x.reponse && !x.vu).length, 0)
