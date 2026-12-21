// Timers de l'app RGtool Jour J : horloge, chronomètres, comptes à rebours (durée ou jusqu'à une heure) avec libellé.
// Calculs = timers.js, copie exacte de web/src/timers.js (recopiée par build.sh) : mêmes règles que RG.
// Disponibles en permanence (Jour J → Timers), gardés dans le téléphone. L'app ne peut sonner que si elle est
// ouverte : en revenant dessus, un timer terminé entre-temps s'affiche en rouge avec le dépassement.
import * as T from './timers.js'

const CLE = 'rg-jourj-timers'
let timers = []
try {
  timers = T.timersValides(JSON.parse(localStorage.getItem(CLE) || '[]'))
} catch (e) {}
const garder = () => {
  try {
    localStorage.setItem(CLE, JSON.stringify(timers))
  } catch (e) {}
}
const st = { type: 'rebours' }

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

function maj(id, f) {
  timers = timers.map((x) => (x.id === id ? f(x, Date.now()) : x))
  garder()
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
  const lib = el('input', { class: 'tm-lib', value: t.libelle, 'aria-label': 'Libellé', onchange: (e) => maj(t.id, (x) => ({ ...x, libelle: e.target.value.trim().slice(0, 80) || x.libelle })) })
  const boutons = []
  if (t.type !== 'heure') {
    boutons.push(el('button', { type: 'button', class: 'mini principal', onclick: () => maj(t.id, T.basculer) }, t.depart != null ? '⏸ Pause' : '▶ Démarrer'))
    boutons.push(el('button', { type: 'button', class: 'mini', onclick: () => maj(t.id, (x) => T.reinitialiser(x)) }, '↺'))
  }
  if (t.type !== 'chrono') {
    boutons.push(el('button', { type: 'button', class: 'mini', onclick: () => maj(t.id, (x, m) => T.ajouterTemps(x, -60000, m)) }, '−1'))
    boutons.push(el('button', { type: 'button', class: 'mini', onclick: () => maj(t.id, (x, m) => T.ajouterTemps(x, 60000, m)) }, '+1'))
  }
  boutons.push(el('button', { type: 'button', class: 'mini tm-suppr', 'aria-label': 'Supprimer', onclick: () => { timers = timers.filter((x) => x.id !== t.id); garder(); afficher() } }, '✕'))
  const p = T.progression(t, n)
  return el('div', { class: `carte tm ${etat}`, 'data-id': t.id },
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
}

// Mise à jour légère chaque quart de seconde : textes seulement (les champs en cours de saisie ne bougent pas)
function tic() {
  const n = Date.now()
  const r = T.aSignaler(timers, n)
  if (r.fini.length) {
    timers = r.timers
    garder()
    sonner()
    for (const id of r.fini) window.toast?.(`⏰ ${timers.find((t) => t.id === id)?.libelle} : terminé`)
    if (visible()) afficher(false)
  }
  if (!visible()) return
  const d = new Date(n)
  $('#tm-horloge').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  for (const t of timers) {
    const c = document.querySelector(`.tm[data-id="${t.id}"]`)
    if (!c) continue
    // le DOM n'est touché que si l'affichage change (moins de travail pendant un toucher sur iPhone)
    const changer = (noeud, prop, v) => { if (noeud && noeud[prop] !== v) noeud[prop] = v }
    changer(c, 'className', `carte tm ${T.etatTimer(t, n)}`)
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

window.afficherTimers = () => { afficher(true); garderEcran(true) }
window.quitterTimers = () => garderEcran(false)
window.nbTimers = () => timers.length
