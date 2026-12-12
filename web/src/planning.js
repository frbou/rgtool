import { reactive } from 'vue'
import { api } from './api.js'
import { state, ajouterJours } from './state.js'
import { reglesProjet, plusStricte } from './conventions.js'
import { lieux } from './annuaire.js'
import { creerCollection, nouvelId } from './collection.js'

// Événement du planning :
// { id, type, titre, debut: 'AAAA-MM-JJTHH:MM', fin: idem, lieuId, public: 'tous'|'technique'|'artistique',
//   convoques: [personneId], notes, lieuRepas: 'Catering'|'Extérieur' (repas seulement, à la place de lieuId) }

const plannings = {}
export function planningDe(projetId) {
  plannings[projetId] ||= creerCollection({
    charger: () => api.fichier(projetId, 'planning'),
    enregistrer: (d) => api.saveFichier(projetId, 'planning', d),
  })
  return plannings[projetId]
}

// Plannings de tous les projets (pour les contrôles et les vues générales).
export const agregePlanning = reactive({ sources: [], charge: false })
export async function chargerPlanningsAgreges() {
  agregePlanning.sources = await api.agrege('planning')
  agregePlanning.charge = true
}

// Remplace, dans l'agrégat, le planning d'un projet par sa version locale
// (après une modification, sans recharger tous les projets).
export function synchroniserAgrege(projetId, items) {
  const s = agregePlanning.sources.find((x) => x.cle === projetId)
  if (s) s.doc.items = items
}

// Déplacement ou changement de durée à la souris (onglet Planning, Planning général) ;
// copie = glisser avec ⌥ (Option). Annulable 8 s depuis la notification.
export async function deplacerEvenement(projetId, evtId, debut, fin, { copie = false } = {}) {
  const col = planningDe(projetId)
  if (!col.etat.charge) await col.charger()
  const e = col.trouver(evtId)
  if (!e) return
  await col.annulable(copie ? `« ${e.titre || e.type} » copié` : `« ${e.titre || e.type} » déplacé`, () => {
    if (copie) {
      const c = JSON.parse(JSON.stringify(e))
      col.etat.doc.items.push({ ...c, id: nouvelId('evt'), debut, fin, postes: (c.postes || []).map((p) => ({ ...p, id: nouvelId('pst') })) })
    } else Object.assign(e, { debut, fin })
  })
  synchroniserAgrege(projetId, col.etat.doc.items)
}
// FullCalendar : glisser (eventDrop, a « delta ») avec ⌥ = copie ; redimensionner = jamais une copie
export const estCopie = (info) => !!info.jsEvent?.altKey && 'delta' in info

export const PUBLICS = [
  { v: 'tous', label: 'Tous' },
  { v: 'technique', label: 'Technique' },
  { v: 'artistique', label: 'Artistique' },
]

const PUBLIC_PAR_TYPE = { Montage: 'technique', Démontage: 'technique', Repérage: 'technique', Transport: 'tous' }
export const publicParDefaut = (type) => PUBLIC_PAR_TYPE[type] || 'tous'

// Couleur stable par type d'événement.
const PALETTE = ['#1f5fa8', '#2e7d4f', '#8e44ad', '#b8452f', '#7a8793', '#b7791f', '#16808a', '#c2185b', '#546e7a', '#6d4c41']
export function couleurType(type) {
  const types = state.config?.listes?.typesEvenement || []
  const i = types.indexOf(type)
  if (type === 'Représentation') return '#b8452f'
  if (type === 'Repas') return '#9aa1ad'
  return PALETTE[(i >= 0 ? i : type.length) % PALETTE.length]
}

export const horsTravail = (e) => (state.config?.listes?.typesHorsTravail || []).includes(e.type)
export const heures = (debut, fin) => (new Date(fin) - new Date(debut)) / 3600000

const pad = (n) => String(n).padStart(2, '0')
export function isoMinute(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export const fmtHeure = (iso) => iso.slice(11, 16).replace(':', ' h ')
export const fmtHeureCourt = (iso) => {
  const [h, m] = iso.slice(11, 16).split(':')
  return m === '00' ? `${Number(h)} h` : `${Number(h)} h ${m}`
}

// Fin à minuit pile le lendemain du début = fin de la journée, pas « le lendemain ».
export const finMinuit = (debut, fin) => fin.slice(11, 16) === '00:00' && fin.slice(0, 10) === ajouterJours(debut.slice(0, 10), 1)
export const finLendemain = (debut, fin) => fin.slice(0, 10) > debut.slice(0, 10) && !finMinuit(debut, fin)
// « 23 h », « minuit » ou « 2 h (+1) »
export const fmtFinCourt = (debut, fin) => (finMinuit(debut, fin) ? 'minuit' : fmtHeureCourt(fin) + (finLendemain(debut, fin) ? ' (+1)' : ''))

// Lieu d'un repas : Catering ou Extérieur (au lieu d'une salle du répertoire).
export const LIEUX_REPAS = ['Catering', 'Extérieur']
export const nomLieuEvenement = (e) => (horsTravail(e) && e.lieuRepas) || (e.lieuId ? lieux.trouver(e.lieuId)?.nom || '' : '')

// Durée quotidienne : au-delà du maximum (10 h) = orange, limite atteinte ;
// au-delà de la durée portée (Paramètres), à défaut 12 h = rouge.
export const seuilJourRouge = () => {
  const r = state.config?.regles || {}
  return Math.max(Number(r.dureeMaxDerogationHeures) || 12, Number(r.dureeMaxJourHeures) || 10)
}
// seuil : seuil rouge propre au projet (calculerControles), sinon celui des règles générales
export const niveauDuree = (h, seuil = seuilJourRouge()) => (h > seuil + 1e-9 ? 'rouge' : 'orange')

// --- Contrôles : conflits, durée quotidienne, repos quotidien ---
// Calculés par personne sur tous les projets actifs.
// options.embauches : Set des personnes salariées par l'organisateur (tous projets).
// Durée et repos ne sont contrôlés que pour elles ; les conflits, pour tout le monde.
export function calculerControles(sources, options = {}) {
  const embauches = options.embauches
  // Règles de chaque projet (sa convention, sinon celle de son lieu, sinon les règles
  // générales) ; plusieurs projets dans une même journée ou période : la plus stricte.
  const base = state.config?.regles || {}
  const cache = new Map()
  const reglesSource = (s) => {
    if (!cache.has(s.cle)) cache.set(s.cle, options.regles ? options.regles(s) : reglesProjet(s.cle, base))
    return cache.get(s.cle)
  }
  const params = (items) => {
    const sources = [...new Map(items.map((x) => [x.s.cle, x.s])).values()]
    const r = plusStricte(sources.map(reglesSource))
    const repos = Number(r.reposQuotidienHeures) || 11
    const dureeMax = Number(r.dureeMaxJourHeures) || 10
    // Durée portée au-delà du maximum (ex. 12 h en montage/démontage) et repos réduit : 0 = non.
    const dureeDerog = Math.max(Number(r.dureeMaxDerogationHeures) || 0, 0)
    return {
      repos,
      dureeMax,
      reduit: Math.min(Number(r.reposReduitHeures) || 0, repos),
      typesReduit: r.typesReposReduit || [],
      dureeDerog,
      typesDerog: r.typesDureeDerogation || [],
      amplMax: Number(r.amplitudeMaxHeures) || 0, // 0 = 24 h − repos
      seuilRouge: Math.max(dureeDerog || 12, dureeMax),
    }
  }
  const parPersonne = new Map()

  for (const s of sources) {
    if (s.statut === 'Archivé') continue
    for (const e of s.doc.items || []) {
      if (!e.debut || !e.fin || e.fin <= e.debut) continue
      for (const pid of e.convoques || []) {
        if (!parPersonne.has(pid)) parPersonne.set(pid, [])
        parPersonne.get(pid).push({ e, s, deb: new Date(e.debut), fin: new Date(e.fin) })
      }
    }
  }

  const conflits = []
  const duree = []
  const dureeDerogL = []
  const reposKo = []
  const reposReduitL = []

  for (const [pid, liste] of parPersonne) {
    liste.sort((a, b) => a.deb - b.deb)

    // Conflits : deux convocations qui se chevauchent (un repas pendant un
    // service du même projet n'est pas un conflit).
    for (let i = 0; i < liste.length; i++) {
      for (let j = i + 1; j < liste.length && liste[j].deb < liste[i].fin; j++) {
        const a = liste[i]
        const b = liste[j]
        const memeProjet = a.s.cle === b.s.cle
        if (memeProjet && (horsTravail(a.e) || horsTravail(b.e))) continue
        conflits.push({ pid, a, b })
      }
    }

    if (embauches && !embauches.has(pid)) continue

    // Durée de travail par jour (hors repas), rattachée au jour de début.
    const parJour = new Map()
    for (const x of liste) {
      if (horsTravail(x.e)) continue
      const jour = x.e.debut.slice(0, 10)
      if (!parJour.has(jour)) parJour.set(jour, { h: 0, items: [] })
      const j = parJour.get(jour)
      j.h += (x.fin - x.deb) / 3600000 - (Number(x.e.pauseMin) || 0) / 60 // pause : pointage des heures réelles
      j.items.push(x)
    }
    for (const [jour, j] of parJour) {
      const P = params(j.items)
      const derog = P.dureeDerog > P.dureeMax && j.items.some((x) => P.typesDerog.includes(x.e.type))
      if (j.h > (derog ? P.dureeDerog : P.dureeMax) + 1e-9) duree.push({ pid, jour, heures: j.h, items: j.items, seuil: P.seuilRouge, max: derog ? P.dureeDerog : P.dureeMax })
      else if (j.h > P.dureeMax + 1e-9) dureeDerogL.push({ pid, jour, heures: j.h, items: j.items, derog: P.dureeDerog })
    }

    // Repos quotidien : on enchaîne les convocations séparées de moins de
    // `repos` heures ; si l'amplitude dépasse 24 h − repos, le repos
    // quotidien ne peut pas être respecté.
    // Repos réduit (CCNEAC) : pour une période qui comprend un événement d'un
    // type autorisé (montage, démontage, répétitions…), le repos peut descendre
    // à `reduit` heures (amplitude jusqu'à 24 h − reduit) ; ce n'est plus une
    // alerte mais un avertissement avec les heures de repos à récupérer.
    // Amplitude maximale fixée par la convention (ex. 12 h) : contrôlée de la même façon.
    let periode = null
    const eligible = (p, P) => P.reduit > 0 && p.items.some((x) => !horsTravail(x.e) && P.typesReduit.includes(x.e.type))
    const clore = (repriseH) => {
      if (!periode) return false
      const P = params(periode.items)
      const amplitude = (periode.fin - periode.deb) / 3600000
      const ok = eligible(periode, P)
      const recup = Math.max(amplitude - (24 - P.repos), repriseH != null ? P.repos - repriseH : 0, periode.avant != null ? P.repos - periode.avant : 0, 0)
      const limite = Math.min(24 - (ok ? P.reduit : P.repos), P.amplMax || Infinity)
      if (amplitude > limite + 1e-9) reposKo.push({ pid, ...periode, amplitude, repos: ok ? P.reduit : P.repos, amplMax: P.amplMax && amplitude <= 24 - (ok ? P.reduit : P.repos) + 1e-9 ? P.amplMax : 0 })
      else if (ok && recup > 1e-9) reposReduitL.push({ pid, ...periode, amplitude, recuperer: recup, reduit: P.reduit })
      return ok
    }
    for (const x of liste) {
      const ecart = periode ? (x.deb - periode.fin) / 3600000 : null
      const P = periode ? params([...periode.items, x]) : null
      // Écart entre le repos réduit et le repos normal : accepté (période close)
      // si la période ou la convocation suivante relève du repos réduit.
      const reduitPossible = periode && P.reduit > 0 && ecart >= P.reduit && (eligible(periode, P) || (!horsTravail(x.e) && P.typesReduit.includes(x.e.type)))
      if (periode && ecart < P.repos && !reduitPossible) {
        if (x.fin > periode.fin) periode.fin = x.fin
        periode.items.push(x)
      } else {
        const court = periode && ecart < P.repos ? ecart : null
        // Repos court déjà compté par la période close : pas une seconde fois.
        const dejaCompte = clore(court)
        periode = { deb: x.deb, fin: x.fin, items: [x], avant: dejaCompte ? null : court }
      }
    }
    clore()
  }

  // Index des problèmes par événement, pour l'affichage dans les calendriers.
  const parEvenement = new Map()
  const noter = (x, msg) => {
    const k = x.s.cle + '/' + x.e.id
    if (!parEvenement.has(k)) parEvenement.set(k, [])
    parEvenement.get(k).push(msg)
  }
  for (const c of conflits) {
    noter(c.a, { pid: c.pid, type: 'conflit', autre: c.b })
    noter(c.b, { pid: c.pid, type: 'conflit', autre: c.a })
  }
  for (const d of duree) for (const x of d.items) noter(x, { pid: d.pid, type: 'duree', heures: d.heures, seuil: d.seuil })
  for (const r of reposKo) for (const x of r.items) noter(x, { pid: r.pid, type: 'repos', amplitude: r.amplitude })

  return { conflits, duree, repos: reposKo, reposReduit: reposReduitL, dureeDerogation: dureeDerogL, parEvenement, total: conflits.length + duree.length + reposKo.length }
}

export const fmtH = (h) => {
  const hh = Math.floor(h + 1e-9)
  const mm = Math.round((h - hh) * 60)
  return mm ? `${hh} h ${String(mm).padStart(2, '0')}` : `${hh} h`
}

// --- Services (départements) : regroupement des métiers, défini dans Paramètres ---
export const AUTRES = 'Autres'
export const listeServices = () => state.config?.listes?.services || []
export const nomsServices = () => [...listeServices().map((s) => s.nom), AUTRES]
export function serviceDuMetier(m) {
  return listeServices().find((s) => (s.metiers || []).includes(m))?.nom
}
// Service d'un membre d'équipe : d'après sa fonction sur le projet, sinon ses métiers.
export function serviceDe(a, p) {
  for (const m of [a?.fonction, ...(p?.metiers || [])]) {
    const s = m && serviceDuMetier(m)
    if (s) return s
  }
  return AUTRES
}

// Personnes salariées par l'organisateur sur au moins un projet (d'après les équipes)
export function ensembleEmbauches(equipesAgregees, equipeLocale) {
  const s = new Set()
  for (const src of equipesAgregees || []) for (const a of src.doc?.items || []) s.add(a.personneId)
  for (const a of equipeLocale || []) s.add(a.personneId)
  return s
}
