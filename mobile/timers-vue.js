// Timers de l'app RGtool Jour J : horloge, chronomètres, comptes à rebours (durée ou jusqu'à une heure) avec libellé.
// Calculs = timers.js, copie exacte de web/src/timers.js (recopiée par build.sh) : mêmes règles que RG.
// Disponibles en permanence (Jour J → Timers), gardés dans le téléphone. L'app ne peut sonner que si elle est
// ouverte : en revenant dessus, un timer terminé entre-temps s'affiche en rouge avec le dépassement.
// Synchronisés avec RG par la boîte en ligne (si l'app est reliée) : le téléphone publie « timers-tel »,
// lit « timers-rg » (chiffrés), fusion dans timers.js (fusionnerEtat).
import * as T from './timers.js'

const CLE = 'rg-jourj-timers'
let timers = []
try {
  timers = T.timersValides(JSON.parse(localStorage.getItem(CLE) || '[]'))
} catch (e) {}
let syncMeta = {}
try {
  syncMeta = JSON.parse(localStorage.getItem('rg-jourj-timers-sync') || '{}') || {}
} catch (e) {}
let supprimes = T.etatPartage({ supprimes: syncMeta.supprimes }).supprimes
let efface = Number.isFinite(syncMeta.efface) ? syncMeta.efface : 0
let revRg = typeof syncMeta.revRg === 'string' ? syncMeta.revRg : ''
function enregistrer() {
  try {
    localStorage.setItem(CLE, JSON.stringify(timers))
    localStorage.setItem('rg-jourj-timers-show', JSON.stringify(show))
    localStorage.setItem('rg-jourj-timers-journal', JSON.stringify(journal))
    localStorage.setItem('rg-jourj-timers-sync', JSON.stringify({ supprimes, efface, revRg }))
  } catch (e) {}
}
// Après une action : enregistré, puis envoyé à RG 1,5 s plus tard (plusieurs touches = un envoi)
let attenteSync = null
const garder = () => {
  enregistrer()
  clearTimeout(attenteSync)
  attenteSync = setTimeout(() => synchroniser(), 1500)
}
const st = { type: 'rebours' }
// Show (durée du spectacle) et journal de toutes les actions, gardés dans le téléphone
const lire = (cle, f, d) => {
  try {
    return f(JSON.parse(localStorage.getItem(cle) || 'null')) ?? d
  } catch (e) {
    return d
  }
}
const ecrire = (cle, v) => {
  try {
    localStorage.setItem(cle, JSON.stringify(v))
  } catch (e) {}
}
let show = lire('rg-jourj-timers-show', T.showValide, null)
let journal = lire('rg-jourj-timers-journal', T.journalValide, [])
function noterAction(type, t, extra) {
  journal = T.noter(journal, T.entreeJournal(type, t, Date.now(), extra))
  garder()
  if (visible()) afficherJournal()
}
function basculerShow() {
  const n = Date.now()
  if (T.showEnCours(show)) {
    show = T.arreterShow(show, n)
    noterAction('show-stop', null, T.dureeShow(show, n))
  } else {
    show = T.demarrerShow(n)
    noterAction('show-start')
  }
  garder()
  afficherShow()
}
function afficherShow() {
  const enCours = T.showEnCours(show)
  $('#tm-show').replaceChildren(
    el('span', { class: 'tm-show-lbl' }, 'Show :'),
    el('span', { class: 'tm-show-val' }, show ? T.formatChrono(T.dureeShow(show, Date.now())) : '0:00'),
    el('button', { type: 'button', class: 'mini ' + (enCours ? 'tm-stop' : 'principal'), onclick: basculerShow }, enCours ? '■ Show stop' : '▶ Show start'))
  $('#tm-show').classList.toggle('encours', enCours)
}
function afficherJournal() {
  const jourLong = (j) => { const x = new Date(j + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); return x[0].toUpperCase() + x.slice(1) }
  const groupes = T.journalParJour(journal)
  // replaceChildren écrirait « null » pour une partie absente : on ne garde que les nœuds
  $('#tm-journal').replaceChildren(...[
    el('div', { class: 'entete-liste' }, el('h2', {}, 'Journal des timers'), journal.length ? el('button', { type: 'button', class: 'mini', onclick: () => { if (!confirm('Effacer le journal des timers ? (dans RG aussi)')) return; journal = []; efface = Date.now(); garder(); afficherJournal() } }, 'Effacer') : null),
    journal.length ? null : el('p', { class: 'petit' }, "Chaque action (Show start / stop, ajout, démarrage, pause, fin, suppression…) s'inscrit ici avec son heure."),
    ...groupes.map((g) => el('div', { class: 'tm-jour' },
      el('div', { class: 'petit tm-jour-titre' }, jourLong(g.jour)),
      ...g.entrees.map((e) => el('div', { class: 'tm-entree ' + e.type },
        el('span', { class: 'tm-h' }, T.heureSeconde(e.quand)),
        el('div', {}, el('b', {}, e.libelle), ' ', el('span', { class: 'tm-type' }, T.EVENEMENTS_TIMER[e.type]), e.detail ? el('div', { class: 'petit' }, e.detail) : null)))))].filter(Boolean))
}

const $ = (s) => document.querySelector(s)
const el = (tag, attrs = {}, ...enfants) => {
  const n = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v)
    else if (k === 'value') n.value = v ?? ''
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v)
  }
  for (const e of enfants.flat()) if (e !== null && e !== undefined && e !== false) n.append(e.nodeType ? e : document.createTextNode(e))
  return n
}
const pad = (n) => String(n).padStart(2, '0')
const visible = () => !$('#vue-timers')?.hidden

// Son et vibration de fin (le son n'est permis qu'après un toucher : contexte débloqué au premier geste)
let audio = null
const debloquer = () => {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)()
    if (audio.state === 'suspended') audio.resume()
  } catch (e) {}
}
document.addEventListener('touchend', debloquer, { passive: true })
document.addEventListener('click', debloquer)
function sonner() {
  try {
    navigator.vibrate?.([500, 200, 500, 200, 500])
  } catch (e) {}
  try {
    if (!audio || audio.state !== 'running') return
    for (let i = 0; i < 4; i++) {
      const o = audio.createOscillator()
      const g = audio.createGain()
      o.frequency.value = 880
      const t0 = audio.currentTime + i * 0.35
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.exponentialRampToValueAtTime(0.4, t0 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.25)
      o.connect(g).connect(audio.destination)
      o.start(t0)
      o.stop(t0 + 0.3)
    }
  } catch (e) {}
}

// Écran allumé tant que la page des timers est ouverte (si le téléphone le permet)
let verrou = null
async function garderEcran(oui) {
  try {
    if (oui && !verrou && navigator.wakeLock) verrou = await navigator.wakeLock.request('screen')
    if (!oui && verrou) {
      await verrou.release()
      verrou = null
    }
  } catch (e) {
    verrou = null
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && visible()) {
    verrou = null
    garderEcran(true)
  }
})

function maj(id, f, action, extra) {
  const n = Date.now()
  let apres = null
  timers = timers.map((x) => (x.id === id ? (apres = f(x, n)) : x))
  garder()
  if (action && apres) noterAction(action, apres, extra)
  afficher()
}
function ajouter(type, valeur) {
  const lib = $('#tm-libelle')?.value || ''
  const t = T.nouveauTimer(type, lib, valeur, Date.now())
  if (!t) {
    window.toast?.(type === 'heure' ? 'Indiquez une heure.' : 'Durée non comprise : 5, 1:30, 90s, 1h30…')
    return
  }
  timers = [...timers, t]
  garder()
  noterAction('ajout', t)
  afficher(true)
}

function texte(t, n) {
  return t.type === 'chrono' ? T.formatChrono(T.valeur(t, n)) : T.formatDuree(T.valeur(t, n))
}
function sous(t, n) {
  const e = T.etatTimer(t, n)
  const base = t.type === 'chrono' ? 'chronomètre' : t.type === 'heure' ? (() => { const d = new Date(t.fin); return `à ${pad(d.getHours())}:${pad(d.getMinutes())}` })() : `sur ${T.formatDuree(t.duree)}`
  return base + (e === 'fini' ? ' · terminé' : e === 'pause' ? ' · en pause' : '')
}

function carte(t, n) {
  const etat = T.etatTimer(t, n)
  const lib = el('input', { class: 'tm-lib', value: t.libelle, 'aria-label': 'Libellé', onchange: (e) => maj(t.id, (x, m) => T.toucher({ ...x, libelle: e.target.value.trim().slice(0, 80) || x.libelle }, m)) })
  const boutons = []
  if (t.type !== 'heure') {
    boutons.push(el('button', { type: 'button', class: 'mini principal', onclick: () => maj(t.id, T.basculer, t.depart != null ? 'pause' : 'demarrage') }, t.depart != null ? '⏸ Pause' : '▶ Démarrer'))
    boutons.push(el('button', { type: 'button', class: 'mini', onclick: () => maj(t.id, (x) => T.reinitialiser(x), 'remise') }, '↺'))
  }
  if (t.type !== 'chrono') {
    boutons.push(el('button', { type: 'button', class: 'mini', onclick: () => maj(t.id, (x, m) => T.ajouterTemps(x, -60000, m), 'temps', -60000) }, '−1'))
    boutons.push(el('button', { type: 'button', class: 'mini', onclick: () => maj(t.id, (x, m) => T.ajouterTemps(x, 60000, m), 'temps', 60000) }, '+1'))
  }
  boutons.push(el('button', { type: 'button', class: 'mini tm-suppr', 'aria-label': 'Supprimer', onclick: () => { noterAction('suppression', t); timers = timers.filter((x) => x.id !== t.id); supprimes = { ...supprimes, [t.id]: Date.now() }; garder(); afficher() } }, '✕'))
  const p = T.progression(t, n)
  return el('div', { class: `carte tm tm-${etat}`, 'data-id': t.id },
    lib,
    el('div', { class: 'tm-val' }, texte(t, n)),
    el('div', { class: 'petit tm-sous' }, sous(t, n)),
    p === null ? null : el('div', { class: 'tm-barre' }, el('i', { style: `width:${p * 100}%` })),
    el('div', { class: 'tm-actions' }, boutons))
}

function formulaire() {
  const champ = st.type === 'heure'
    ? el('input', { id: 'tm-valeur', type: 'time', 'aria-label': 'Heure' })
    : st.type === 'rebours' ? el('input', { id: 'tm-valeur', inputmode: 'text', placeholder: 'Durée : 15, 1:30, 1h', 'aria-label': 'Durée' }) : null
  return el('form', { class: 'carte saisie', onsubmit: (e) => { e.preventDefault(); ajouter(st.type, $('#tm-valeur')?.value ?? null) } },
    el('div', { class: 'tm-types' }, T.TYPES_TIMER.map((x) => el('button', { type: 'button', class: 'mini' + (st.type === x.id ? ' principal' : ''), onclick: () => { st.type = x.id; afficher(true) } }, x.label))),
    el('input', { id: 'tm-libelle', maxlength: '80', placeholder: 'Libellé (Entracte, Portes…)', 'aria-label': 'Libellé' }),
    champ,
    el('button', { class: 'bouton principal', type: 'submit' }, '＋ Ajouter'),
    st.type === 'rebours' ? el('div', { class: 'tm-rapides' }, T.DUREES_RAPIDES.map((m) => el('button', { type: 'button', class: 'mini', onclick: () => ajouter('rebours', m * 60000) }, `${m} min`))) : null)
}

let formFait = false
function afficher(refaireForm = false) {
  // refaireForm : reconstruire la saisie (changement de type, après un ajout) ; sinon elle reste telle quelle
  const n = Date.now()
  const d = new Date(n)
  $('#tm-horloge').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  $('#tm-liste').replaceChildren(...timers.map((t) => carte(t, n)))
  if (!formFait || refaireForm) {
    // la saisie n'est reconstruite qu'au besoin (sinon le clavier se fermerait à chaque seconde)
    $('#tm-ajout').replaceChildren(formulaire())
    formFait = true
  }
  $('#tm-vide').hidden = timers.length > 0
  afficherShow()
  afficherJournal()
}

// Mise à jour légère chaque quart de seconde : textes seulement (les champs en cours de saisie ne bougent pas)
function tic() {
  const n = Date.now()
  const r = T.aSignaler(timers, n)
  if (r.fini.length) {
    timers = r.timers
    const finis = r.fini.map((id) => timers.find((x) => x.id === id))
    // entrée du journal à l'heure réelle de la fin ; son et notification seulement pour une fin de moins d'une minute
    for (const t of finis) journal = T.noter(journal, T.entreeJournal('fin', t, n + Math.min(0, T.restant(t, n))))
    garder()
    const recents = finis.filter((t) => T.restant(t, n) > -60000)
    if (recents.length) sonner()
    for (const t of recents) window.toast?.(`⏰ ${t?.libelle} : terminé`)
    if (visible()) afficher(false)
  }
  if (!visible()) return
  const d = new Date(n)
  $('#tm-horloge').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  const sv = $('#tm-show .tm-show-val')
  const txt = show ? T.formatChrono(T.dureeShow(show, n)) : '0:00'
  if (sv && sv.textContent !== txt) sv.textContent = txt
  for (const t of timers) {
    const c = document.querySelector(`.tm[data-id="${t.id}"]`)
    if (!c) continue
    // le DOM n'est touché que si l'affichage change (moins de travail pendant un toucher sur iPhone)
    const changer = (noeud, prop, v) => { if (noeud && noeud[prop] !== v) noeud[prop] = v }
    changer(c, 'className', `carte tm tm-${T.etatTimer(t, n)}`)
    changer(c.querySelector('.tm-val'), 'textContent', texte(t, n))
    changer(c.querySelector('.tm-sous'), 'textContent', sous(t, n))
    const p = T.progression(t, n)
    const b = c.querySelector('.tm-barre i')
    if (b && p !== null) {
      const w = (Math.round(p * 1000) / 10) + '%'
      if (b.style.width !== w) b.style.width = w
    }
  }
}
setInterval(tic, 500)

// ---------- Synchronisation avec RG (boîte en ligne, fonctions fournies par app.js : window.relaisTimers) ----------
let syncEnCours = false
let dernierEnvoi = ''
let dernierTour = 0
async function synchroniser() {
  const R = window.relaisTimers
  if (!R?.actif() || syncEnCours || !navigator.onLine) return
  syncEnCours = true
  dernierTour = Date.now()
  try {
    const fichiers = await R.lister()
    if (fichiers['timers-rg'] && fichiers['timers-rg'] !== revRg) {
      const { rev, objet } = await R.lire('timers-rg')
      if (objet?.format === 'rg-timers') {
        const f = T.fusionnerEtat({ timers, supprimes, show, journal, efface }, objet)
        timers = f.timers
        supprimes = f.supprimes
        show = f.show
        journal = f.journal
        efface = f.efface
      }
      revRg = rev
      enregistrer()
      if (visible()) afficher(false)
    }
    const contenu = { format: 'rg-timers', timers, supprimes, show, journal, efface }
    const empreinte = JSON.stringify(contenu)
    if (empreinte !== dernierEnvoi) {
      await R.ecrire('timers-tel', contenu)
      dernierEnvoi = empreinte
    }
  } catch (e) {
    // hors ligne ou serveur injoignable : nouvel essai au prochain tour
  } finally {
    syncEnCours = false
  }
}
// Toutes les 5 s sur la page des timers, toutes les 15 s ailleurs (l'app ouverte)
setInterval(() => {
  if (visible() || Date.now() - dernierTour > 15000) synchroniser()
}, 5000)
setTimeout(() => synchroniser(), 2000)

window.afficherTimers = () => { afficher(true); garderEcran(true) }
window.quitterTimers = () => garderEcran(false)
window.nbTimers = () => timers.length
