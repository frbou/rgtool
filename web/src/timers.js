// Timers du Jour J : chronomètres, comptes à rebours d'une durée, comptes à rebours jusqu'à une heure.
// Fonctions pures, partagées avec l'app mobile (copie exacte mobile/timers.js, recopiée par build.sh).
// Un timer est calculé à partir d'heures absolues (ms) : il reste juste après une mise en veille
// ou un rechargement de la page.
//   { id, type: 'chrono'|'rebours'|'heure', libelle, duree (ms, rebours), fin (ms, heure),
//     depart (ms ou null = arrêté), cumul (ms écoulées avant le dernier départ), signale }

export const TYPES_TIMER = [
  { id: 'rebours', label: 'Compte à rebours' },
  { id: 'heure', label: "Jusqu'à une heure" },
  { id: 'chrono', label: 'Chronomètre' },
]
export const DUREES_RAPIDES = [1, 5, 10, 15, 20, 30]

let compteur = 0
const nouvelId = (maintenant) => 'tmr_' + maintenant.toString(36) + (compteur++).toString(36) + Math.random().toString(36).slice(2, 6)

// "5" = 5 min ; "1:30" = 1 min 30 ; "1:05:00" = 1 h 05 ; "90s", "1h30", "1 h 30", "45 min", "2h" acceptés
export function lireDuree(texte) {
  const s = String(texte ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(',', '.')
  if (!s) return null
  let m = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/)
  if (m) {
    const [a, b, c] = [+m[1], +m[2], m[3] === undefined ? null : +m[3]]
    if (b > 59 || (c !== null && c > 59)) return null
    return (c === null ? a * 60 + b : a * 3600 + b * 60 + c) * 1000
  }
  m = s.match(/^(\d+)(?:s|sec)$/)
  if (m) return +m[1] > 0 && +m[1] <= 360000 ? +m[1] * 1000 : null
  m = s.match(/^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)(?:min|mn|m)?)?(?:(\d+)(?:s|sec))?$/)
  if (!m || (!m[1] && !m[2] && !m[3])) return null
  // « 1h30 » : le nombre après h est en minutes ; « 90s » : secondes
  const ms = ((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0)) * 1000
  return ms > 0 && ms <= 100 * 3600000 ? Math.round(ms) : null
}

// Prochaine occurrence de « HH:MM » (aujourd'hui, ou demain si l'heure est passée)
export function prochaineHeure(hhmm, maintenant) {
  const m = String(hhmm || '').match(/^(\d{1,2})[:h](\d{2})$/)
  if (!m || +m[1] > 23 || +m[2] > 59) return null
  const d = new Date(maintenant)
  d.setHours(+m[1], +m[2], 0, 0)
  if (d.getTime() <= maintenant) d.setDate(d.getDate() + 1)
  return d.getTime()
}

export function nouveauTimer(type, libelle, valeur, maintenant) {
  const t = { id: nouvelId(maintenant), type, libelle: String(libelle || '').trim().slice(0, 80), depart: null, cumul: 0, signale: false, cree: maintenant, maj: maintenant }
  if (type === 'rebours') {
    const d = typeof valeur === 'number' ? valeur : lireDuree(valeur)
    if (!d) return null
    t.duree = d
    t.depart = maintenant
  } else if (type === 'heure') {
    const fin = prochaineHeure(valeur, maintenant)
    if (!fin) return null
    t.fin = fin
    t.depart = maintenant
  } else if (type === 'chrono') {
    t.depart = maintenant
  } else return null
  if (!t.libelle) t.libelle = type === 'chrono' ? 'Chrono' : type === 'heure' ? `Jusqu'à ${String(valeur).replace('h', ':')}` : formatDuree(t.duree)
  return t
}

export const enMarche = (t) => t.type === 'heure' || t.depart != null
export const ecoule = (t, maintenant) => (t.cumul || 0) + (t.depart != null ? Math.max(0, maintenant - t.depart) : 0)

// Temps restant (ms, négatif = dépassé) ; null pour un chronomètre
export function restant(t, maintenant) {
  if (t.type === 'rebours') return t.duree - ecoule(t, maintenant)
  if (t.type === 'heure') return t.fin - maintenant
  return null
}

// Valeur affichée : écoulé (chrono) ou restant
export const valeur = (t, maintenant) => (t.type === 'chrono' ? ecoule(t, maintenant) : restant(t, maintenant))

// 'marche' | 'pause' | 'fini' (rebours ou heure à zéro ou dépassé)
export function etatTimer(t, maintenant) {
  const r = restant(t, maintenant)
  if (r !== null && r <= 0) return 'fini'
  return enMarche(t) ? 'marche' : 'pause'
}

// Proportion écoulée (0 à 1) pour une barre de progression ; null pour un chronomètre
export function progression(t, maintenant) {
  if (t.type === 'chrono') return null
  const total = t.type === 'rebours' ? t.duree : t.fin - (t.cree || t.depart)
  if (!(total > 0)) return 1
  return Math.min(1, Math.max(0, 1 - restant(t, maintenant) / total))
}

export function demarrer(t, maintenant) {
  if (t.type === 'heure' || t.depart != null) return t
  return { ...t, depart: maintenant, maj: maintenant }
}
export function mettreEnPause(t, maintenant) {
  if (t.type === 'heure' || t.depart == null) return t
  return { ...t, cumul: ecoule(t, maintenant), depart: null, maj: maintenant }
}
export const basculer = (t, maintenant) => (t.depart != null ? mettreEnPause(t, maintenant) : demarrer(t, maintenant))
export function reinitialiser(t, maintenant = Date.now()) {
  if (t.type === 'heure') return t
  return { ...t, cumul: 0, depart: null, signale: false, maj: maintenant }
}
// Ajoute (ou retire) du temps à un compte à rebours ; sans effet sur un chronomètre
export function ajouterTemps(t, ms, maintenant) {
  if (t.type === 'rebours') {
    const duree = Math.max(1000, t.duree + ms)
    return { ...t, duree, signale: duree - ecoule(t, maintenant) <= 0 ? t.signale : false, maj: maintenant }
  }
  if (t.type === 'heure') return { ...t, fin: t.fin + ms, signale: t.fin + ms - maintenant <= 0 ? t.signale : false, maj: maintenant }
  return t
}

// Timers qui viennent d'arriver à zéro (à signaler une seule fois) → { timers (marqués), fini: [ids] }
export function aSignaler(timers, maintenant) {
  const fini = []
  const out = timers.map((t) => {
    if (t.signale || etatTimer(t, maintenant) !== 'fini') return t
    fini.push(t.id)
    return { ...t, signale: true }
  })
  return { timers: out, fini }
}

// 75 000 → « 1:15 » ; 3 723 000 → « 1:02:03 » ; négatif → « −0:12 » (dépassement)
export function formatDuree(ms) {
  if (ms == null || !Number.isFinite(ms)) return ''
  const neg = ms < 0
  // un compte à rebours affiche la seconde entamée (0:01 jusqu'à zéro), un dépassement les secondes pleines
  const s = neg ? Math.floor(-ms / 1000) : Math.ceil(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const p = (n) => String(n).padStart(2, '0')
  return (neg ? '−' : '') + (h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`)
}
export const formatChrono = (ms) => formatDuree(Math.floor(ms / 1000) * 1000)

// Liste relue depuis le stockage : timers valides seulement
export function timersValides(x) {
  if (!Array.isArray(x)) return []
  return x
    .filter((t) => t && typeof t.id === 'string' && TYPES_TIMER.some((y) => y.id === t.type))
    .filter((t) => (t.type === 'rebours' ? t.duree > 0 : t.type === 'heure' ? Number.isFinite(t.fin) : true))
    .slice(0, 30)
}

// ---------- Show : durée du spectacle (Show start → Show stop) ----------
//   { debut (ms), fin (ms ou null = en cours) } ; un nouveau Show start repart de zéro
export const demarrerShow = (maintenant) => ({ debut: maintenant, fin: null, maj: maintenant })
export const arreterShow = (s, maintenant) => (s && s.fin == null ? { ...s, fin: maintenant, maj: maintenant } : s)
export const showEnCours = (s) => !!s && s.fin == null
export const dureeShow = (s, maintenant) => (s ? Math.max(0, (s.fin ?? maintenant) - s.debut) : 0)
export const showValide = (x) => (x && Number.isFinite(x.debut) && (x.fin == null || Number.isFinite(x.fin)) ? { debut: x.debut, fin: x.fin ?? null, maj: Number.isFinite(x.maj) ? x.maj : x.fin ?? x.debut } : null)

// ---------- Journal : chaque action sur un timer ou le show, avec son heure ----------
//   { id, quand (ms), type, libelle, detail }
export const EVENEMENTS_TIMER = {
  'show-start': 'Show start', 'show-stop': 'Show stop', ajout: 'Ajouté', demarrage: 'Démarré', pause: 'Pause',
  fin: 'Terminé', remise: 'Remis à zéro', temps: 'Temps modifié', suppression: 'Supprimé',
}
const p2 = (n) => String(n).padStart(2, '0')
export const heureMinute = (ms) => { const d = new Date(ms); return `${p2(d.getHours())}:${p2(d.getMinutes())}` }
export const heureSeconde = (ms) => { const d = new Date(ms); return `${heureMinute(ms)}:${p2(d.getSeconds())}` }
export const jourDe = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}` }

// Texte du détail, d'après l'état du timer au moment de l'action
export function detailEvenement(type, t, maintenant, extra) {
  if (type === 'show-start') return ''
  if (type === 'show-stop') return `durée ${formatChrono(extra || 0)}`
  if (!t) return ''
  const v = valeur(t, maintenant)
  const etat = t.type === 'chrono' ? `${formatChrono(v)} écoulé` : v <= 0 ? `dépassé de ${formatDuree(v).replace('−', '')}` : `reste ${formatDuree(v)}`
  if (type === 'ajout') return t.type === 'chrono' ? 'chronomètre' : t.type === 'heure' ? `jusqu'à ${heureMinute(t.fin)}` : `compte à rebours de ${formatDuree(t.duree)}`
  if (type === 'fin') return t.type === 'heure' ? `${heureMinute(t.fin)} atteint` : `${formatDuree(t.duree)} écoulées`
  if (type === 'temps') return `${extra > 0 ? '+' : '−'}${Math.round(Math.abs(extra) / 60000)} min, ${etat}`
  return etat
}
let compteurJ = 0
export const entreeJournal = (type, t, maintenant, extra) => ({
  id: type === 'fin' && t ? `tj_fin_${t.id}_${t.type === 'heure' ? t.fin : t.duree}` : 'tj_' + maintenant.toString(36) + (compteurJ++).toString(36) + Math.random().toString(36).slice(2, 5),
  quand: maintenant,
  type,
  libelle: type.startsWith('show') ? 'Show' : t?.libelle || '',
  detail: detailEvenement(type, t, maintenant, extra),
})
export const noter = (journal, e, max = 500) => [...(journal || []), e].slice(-max)
// Par jour puis par heure de l'action (ordre chronologique)
export function journalParJour(journal) {
  const jours = new Map()
  for (const e of [...(journal || [])].sort((a, b) => a.quand - b.quand)) {
    const j = jourDe(e.quand)
    if (!jours.has(j)) jours.set(j, [])
    jours.get(j).push(e)
  }
  return [...jours.entries()].map(([jour, entrees]) => ({ jour, entrees }))
}
export const journalValide = (x) => (Array.isArray(x) ? x.filter((e) => e && Number.isFinite(e.quand) && EVENEMENTS_TIMER[e.type]).slice(-500) : [])

// ---------- Synchronisation entre RG et le téléphone ----------
// Chaque appareil publie son état (fichier chiffré « timers-rg » ou « timers-tel ») et fusionne celui de l'autre :
// un timer = la version modifiée le plus récemment (maj), une suppression gagne sur les modifications plus anciennes,
// le show = le plus récent, le journal = l'union des entrées (sans doublon), après le dernier « Effacer ».
export const majDe = (t) => (Number.isFinite(t?.maj) ? t.maj : t?.cree || 0)
export const toucher = (t, maintenant) => ({ ...t, maj: maintenant })
const nombres = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => typeof k === 'string' && Number.isFinite(v)))
export function etatPartage(x) {
  const e = x && typeof x === 'object' ? x : {}
  return { timers: timersValides(e.timers), supprimes: nombres(e.supprimes), show: showValide(e.show), journal: journalValide(e.journal), efface: Number.isFinite(e.efface) ? e.efface : 0 }
}
export function fusionnerEtat(local, distant, maintenant = Date.now()) {
  const a = etatPartage(local)
  const b = etatPartage(distant)
  const supprimes = { ...a.supprimes }
  for (const [id, q] of Object.entries(b.supprimes)) supprimes[id] = Math.max(supprimes[id] || 0, q)
  // les suppressions de plus de 3 jours sont oubliées
  for (const [id, q] of Object.entries(supprimes)) if (q < maintenant - 3 * 86400000) delete supprimes[id]
  const parId = new Map(a.timers.map((t) => [t.id, t]))
  for (const t of b.timers) {
    const l = parId.get(t.id)
    if (!l || majDe(t) > majDe(l)) parId.set(t.id, t)
    else if (majDe(t) === majDe(l) && t.signale && !l.signale) parId.set(t.id, { ...l, signale: true })
  }
  const timers = [...parId.values()].filter((t) => !(supprimes[t.id] >= majDe(t))).sort((x, y) => (x.cree || 0) - (y.cree || 0)).slice(0, 30)
  const show = !a.show ? b.show : !b.show ? a.show : b.show.maj > a.show.maj ? b.show : a.show
  const efface = Math.max(a.efface, b.efface)
  const vus = new Map()
  for (const e of [...a.journal, ...b.journal]) if (e.quand > efface && !vus.has(e.id)) vus.set(e.id, e)
  const journal = [...vus.values()].sort((x, y) => x.quand - y.quand).slice(-500)
  return { timers, supprimes, show, journal, efface }
}
