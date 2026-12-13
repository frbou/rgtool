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

// Postes à proposer à une personne, par jour, fonction et projet, sur les événements où elle est libre.
// Le besoin peut varier dans la journée (2 régisseurs son l'après-midi, 1 le soir) : un poste
// par « niveau » — le 1er couvre tous les événements qui demandent au moins 1 personne, le 2e
// ceux qui en demandent au moins 2… —, du début du premier à la fin du dernier événement concerné.
// Niveaux aux mêmes horaires regroupés (nb).
// → [{ cle, jour, fonction, projet, debut, fin, nb }] triés par date
export function postesPour(pid, fonctions, besoins, sources) {
  const groupes = new Map() // jour|fonction|projet → Map(événement → { e, n })
  const libre = new Map()
  for (const b of besoins) {
    // Déjà sur un poste de cet événement : rien à proposer. Simplement convoqué·e (sans poste) : proposé·e,
    // c'est souvent la personne prévue pour le poste encore libre.
    if (!fonctions.includes(b.fonction) || (b.e.postes || []).some((p) => p.personneId === pid)) continue
    if (!libre.has(b.e.id)) libre.set(b.e.id, !occupee(sources, pid, b.e))
    if (!libre.get(b.e.id)) continue
    const base = `${b.jour}|${b.fonction}|${b.s.cle}`
    if (!groupes.has(base)) groupes.set(base, { b, evts: new Map() })
    const g = groupes.get(base).evts
    g.set(b.e.id, { e: b.e, n: (g.get(b.e.id)?.n || 0) + 1 })
  }
  const out = []
  for (const [base, { b, evts }] of groupes) {
    const l = [...evts.values()]
    const max = Math.max(...l.map((x) => x.n))
    const niveaux = new Map()
    for (let k = 1; k <= max; k++) {
      const c = l.filter((x) => x.n >= k)
      const debut = c.map((x) => x.e.debut).sort()[0]
      const fin = c.map((x) => x.e.fin).sort().at(-1)
      const cle = `${base}|${debut}|${fin}`
      if (niveaux.has(cle)) niveaux.get(cle).nb++
      else niveaux.set(cle, { cle, jour: b.jour, fonction: b.fonction, projet: b.s.nom, debut, fin, nb: 1 })
    }
    out.push(...niveaux.values())
  }
  return out.sort((a, b) => a.debut.localeCompare(b.debut) || b.fin.localeCompare(a.fin) || a.fonction.localeCompare(b.fonction, 'fr'))
}
export const horairesPoste = (x) => `${fmtHeureCourt(x.debut)} – ${fmtFinCourt(x.debut, x.fin)}`
// Dates affichées dans l'e-mail et la page : date, poste, heure de début et de fin (rien d'autre)
// → [{ jour, lignes: ['Machiniste · 9 h – 1 h 30 (+1)'] }]
export function datesDepuisPostes(postes) {
  const parJour = new Map()
  for (const x of [...postes].sort((a, b) => a.debut.localeCompare(b.debut))) {
    if (!parJour.has(x.jour)) parJour.set(x.jour, [])
    parJour.get(x.jour).push(`${x.fonction} · ${horairesPoste(x)}`)
  }
  return [...parJour].sort((a, b) => a[0].localeCompare(b[0])).map(([jour, lignes]) => ({ jour, lignes }))
}

// Intermittent·es dont un métier correspond à un poste libre de la période, avec leurs postes
// → [{ p, fonctions, postes }] (personnes sans poste libre écartées), par nombre de postes décroissant
export function profilsCorrespondants(personnesListe, besoins, sources) {
  const fonctionsBesoin = new Set(besoins.map((b) => b.fonction))
  const out = []
  for (const p of personnesListe) {
    if (!estIntermittent(p)) continue
    const fonctions = (p.metiers || []).filter((m) => fonctionsBesoin.has(m))
    if (!fonctions.length) continue
    const postes = postesPour(p.id, fonctions, besoins, sources)
    if (postes.length) out.push({ p, fonctions, postes })
  }
  return out.sort((a, b) => b.postes.length - a.postes.length)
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
  `Je prépare les plannings ${fmtPeriode(du, au)} et je cherche du monde sur les dates ci-dessous. Peux-tu m'indiquer tes disponibilités, date par date ?`

// E-mail d'une personne (texte brut) : bonjour, message, dates, lien, signature
export function texteMail({ prenom, message, dates, lien, limite, identite = {} }) {
  const l = [`Bonjour${prenom ? ' ' + prenom : ''},`, '', message, '']
  for (const j of dates) l.push(`– ${fmtJourLong(j.jour)} : ${j.lignes.join(' ; ')}`)
  l.push('', 'Pour répondre (dispo / pas dispo pour chaque date, une seule fois) :', lien, '')
  if (limite) l.push(`Merci de me répondre avant le ${fmtJourLong(limite)}.`)
  l.push('', 'Merci !', [identite.nom, identite.fonction].filter(Boolean).join(' — '), identite.telephone || '')
  return l.join('\n').trim()
}
export const sujetMail = (du, au, identite = {}) => `Disponibilités ${fmtPeriode(du, au)}${identite.nom ? ' — ' + identite.nom : ''}`

// --- Affecter une personne sur toute la plage demandée ---
// Pour chaque poste qui lui a été proposé (personne.postes) à une date où elle a répondu « dispo » :
// les événements de ce jour, de ce projet et de cette fonction compris dans les horaires du poste,
// avec un poste libre, où elle n'est pas déjà sur un poste ni prise ailleurs (même horaire).
// → [{ sCle, sNom, eId, posteId, jour, fonction }]
export function ciblesAffectation(sources, x) {
  const out = []
  const pris = [] // événements retenus dans ce lot (pas deux à la même heure)
  const vus = new Set()
  for (const p of x.postes || []) {
    if (x.reponse?.jours?.[p.jour] !== 'oui') continue
    for (const s of sources) {
      if (!actif(s) || (p.projetId ? s.cle !== p.projetId : s.nom !== p.projet)) continue
      for (const e of s.doc.items || []) {
        if (vus.has(e.id) || horsTravail(e) || e.debut?.slice(0, 10) !== p.jour || e.debut < p.debut || e.fin > p.fin) continue
        if ((e.postes || []).some((y) => y.personneId === x.pid)) continue
        const libre = (e.postes || []).find((y) => !y.personneId && y.fonction === p.fonction)
        if (!libre || occupee(sources, x.pid, e) || pris.some((y) => chevauche(y, e))) continue
        vus.add(e.id)
        pris.push(e)
        out.push({ sCle: s.cle, sNom: s.nom, eId: e.id, posteId: libre.id, jour: p.jour, fonction: p.fonction })
      }
    }
  }
  return out
}

// --- Confirmation après affectation ---
// Postes tenus par une personne entre du et au (projets actifs, hors repas) : un par jour, fonction
// et projet, du début du premier à la fin du dernier événement → [{ cle, jour, fonction, projet, lieuId, debut, fin }]
export function affectationsPersonne(sources, pid, du, au) {
  const m = new Map()
  for (const s of sources) {
    if (!actif(s)) continue
    for (const e of s.doc.items || []) {
      const jour = e.debut?.slice(0, 10)
      if (!jour || jour < du || jour > au || horsTravail(e)) continue
      for (const p of e.postes || []) {
        if (p.personneId !== pid) continue
        const cle = `${jour}|${p.fonction}|${s.cle}`
        const x = m.get(cle) || { cle, jour, fonction: p.fonction, projet: s.nom, lieuId: e.lieuId || '', debut: e.debut, fin: e.fin }
        if (e.debut < x.debut) x.debut = e.debut
        if (e.fin > x.fin) x.fin = e.fin
        if (!x.lieuId && e.lieuId) x.lieuId = e.lieuId
        m.set(cle, x)
      }
    }
  }
  return [...m.values()].sort((a, b) => a.debut.localeCompare(b.debut))
}
// Affectations à confirmer pour une demande : seulement les postes tenus aux dates et dans les
// fonctions qui ont été proposées à la personne (pas ses autres dates sur la période)
export function affectationsDeLaDemande(sources, d, x) {
  const l = affectationsPersonne(sources, x.pid, d.du, d.au)
  if (x.postes?.length) return l.filter((a) => x.postes.some((p) => p.jour === a.jour && p.fonction === a.fonction))
  return l.filter((a) => (x.dates || []).some((j) => j.jour === a.jour)) // demandes d'avant la 1.54.2
}
// Empreinte des affectations confirmées : si elle change, la confirmation est à renvoyer
export const empreinteAffectations = (l) => l.map((x) => `${x.cle}|${x.debut}|${x.fin}`).join(';')
export function texteConfirmation({ prenom, affectations, nomLieu = () => '', identite = {} }) {
  const l = [`Bonjour${prenom ? ' ' + prenom : ''},`, '', `C'est confirmé, je compte sur toi :`, '']
  for (const x of affectations) {
    const lieu = nomLieu(x.lieuId)
    l.push(`– ${fmtJourLong(x.jour)} : ${x.fonction} · ${horairesPoste(x)} · ${x.projet}${lieu ? ' — ' + lieu : ''}`)
  }
  l.push('', 'Je reviens vers toi pour le contrat et la feuille de route.', '', 'Merci !', [identite.nom, identite.fonction].filter(Boolean).join(' — '), identite.telephone || '')
  return l.join('\n').trim()
}
export const sujetConfirmation = (affectations, identite = {}) => {
  const j = [...new Set(affectations.map((x) => x.jour))]
  const quand = j.length === 1 ? fmtJourLong(j[0]) : `${j.length} dates`
  return `Confirmation : ${quand}${identite.nom ? ' — ' + identite.nom : ''}`
}

// --- Décliner : pas retenu·e cette fois, prioritaire sur les prochaines demandes ---
export function texteDeclin({ prenom, du, au, identite = {} }) {
  const l = [`Bonjour${prenom ? ' ' + prenom : ''},`, '', `Merci d'avoir répondu pour mes besoins ${fmtPeriode(du, au)}.`,
    'Finalement, je ne peux pas te retenir cette fois-ci : les postes sont pourvus.',
    'Je te mets en priorité sur mes prochaines demandes.', '', 'Merci et à bientôt,', [identite.nom, identite.fonction].filter(Boolean).join(' — '), identite.telephone || '']
  return l.join('\n').trim()
}
export const sujetDeclin = (du, au, identite = {}) => `Disponibilités ${fmtPeriode(du, au)} : pas retenu cette fois${identite.nom ? ' — ' + identite.nom : ''}`
// Personnes déclinées dans une demande et pas encore sollicitées depuis : pid → date du déclin
export function prioritaires(demandes) {
  const m = new Map()
  for (const d of demandes) for (const x of d.personnes || []) if (x.decline?.le && !(m.get(x.pid) > x.decline.le)) m.set(x.pid, x.decline.le)
  for (const d of demandes) for (const x of d.personnes || []) if (m.has(x.pid) && d.cree > m.get(x.pid)) m.delete(x.pid)
  return m
}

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
