// État des timers du Jour J dans RG (timers, show, journal) : gardé dans ce navigateur (localStorage)
// et synchronisé avec l'app mobile par la boîte en ligne quand la synchronisation est active :
// RG publie « timers-rg », lit « timers-tel » (chiffrés comme le reste), fusion dans timers.js.
import { reactive } from 'vue'
import * as T from './timers.js'
import { relaisActif, lister, lire, publier } from './relais.js'

const CLES = { timers: 'rg-timers', show: 'rg-timers-show', journal: 'rg-timers-journal', sync: 'rg-timers-sync' }
const lireCle = (cle, d) => {
  try {
    return JSON.parse(localStorage.getItem(cle) || 'null') ?? d
  } catch (e) {
    return d
  }
}
const ecrireCle = (cle, v) => {
  try {
    localStorage.setItem(cle, JSON.stringify(v))
  } catch (e) {
    // stockage plein ou interdit : l'état reste pour cette page
  }
}
const sync = lireCle(CLES.sync, {})
export const tm = reactive({
  ...T.etatPartage({ timers: lireCle(CLES.timers, []), show: lireCle(CLES.show, null), journal: lireCle(CLES.journal, []), supprimes: sync.supprimes, efface: sync.efface }),
  revTel: typeof sync.revTel === 'string' ? sync.revTel : '',
  enLigne: '', // heure de la dernière synchronisation réussie
  erreur: '',
})
const courant = () => ({ timers: tm.timers, supprimes: tm.supprimes, show: tm.show, journal: tm.journal, efface: tm.efface })

function enregistrer() {
  ecrireCle(CLES.timers, tm.timers)
  ecrireCle(CLES.show, tm.show)
  ecrireCle(CLES.journal, tm.journal)
  ecrireCle(CLES.sync, { supprimes: tm.supprimes, efface: tm.efface, revTel: tm.revTel })
}
// Après une action : enregistré tout de suite, envoyé au téléphone 1,5 s plus tard (plusieurs clics = un envoi)
let attente = null
function changer() {
  enregistrer()
  clearTimeout(attente)
  attente = setTimeout(() => synchroniserTimers().catch(() => {}), 1500)
}

export function noterAction(type, t, extra) {
  tm.journal = T.noter(tm.journal, T.entreeJournal(type, t, Date.now(), extra))
}
export function ajouterTimer(t) {
  tm.timers = [...tm.timers, t]
  noterAction('ajout', t)
  changer()
}
export function modifierTimer(id, f, action, extra) {
  const n = Date.now()
  let apres = null
  tm.timers = tm.timers.map((x) => (x.id === id ? (apres = f(x, n)) : x))
  if (action && apres) noterAction(action, apres, extra)
  changer()
}
export function supprimerTimer(t) {
  noterAction('suppression', t)
  tm.timers = tm.timers.filter((x) => x.id !== t.id)
  tm.supprimes = { ...tm.supprimes, [t.id]: Date.now() }
  changer()
}
export function basculerShow() {
  const n = Date.now()
  if (T.showEnCours(tm.show)) {
    tm.show = T.arreterShow(tm.show, n)
    noterAction('show-stop', null, T.dureeShow(tm.show, n))
  } else {
    tm.show = T.demarrerShow(n)
    noterAction('show-start')
  }
  changer()
}
export function effacerJournal() {
  tm.journal = []
  tm.efface = Date.now()
  changer()
}
// Timers arrivés à zéro : marqués, notés au journal (une entrée par fin, même si le téléphone la note aussi)
export function signalerFins(n = Date.now()) {
  const r = T.aSignaler(tm.timers, n)
  if (!r.fini.length) return []
  tm.timers = r.timers
  const finis = r.fini.map((id) => tm.timers.find((x) => x.id === id))
  // l'entrée du journal porte l'heure réelle de la fin (RG fermé à ce moment : notée à la réouverture)
  for (const t of finis) tm.journal = T.noter(tm.journal, T.entreeJournal('fin', t, n + Math.min(0, T.restant(t, n))))
  changer()
  // son et notification seulement pour une fin de moins d'une minute
  return finis.filter((t) => T.restant(t, n) > -60000)
}

// Échange avec le téléphone : lit « timers-tel » s'il a changé, fusionne, publie « timers-rg » s'il a changé.
// Appelée toutes les 5 s quand la page Jour J est ouverte, à chaque tour de synchronisation et après une action.
let enCours = false
export async function synchroniserTimers(fichiers) {
  if (!relaisActif() || enCours) return
  enCours = true
  try {
    const liste = fichiers || (await lister())
    if (liste['timers-tel'] && liste['timers-tel'] !== tm.revTel) {
      const { rev, objet } = await lire('timers-tel')
      if (objet?.format === 'rg-timers') {
        const f = T.fusionnerEtat(courant(), objet)
        tm.timers = f.timers
        tm.supprimes = f.supprimes
        tm.show = f.show
        tm.journal = f.journal
        tm.efface = f.efface
      }
      tm.revTel = rev
      enregistrer()
    }
    await publier('timers-rg', { format: 'rg-timers', ...courant() })
    tm.enLigne = new Date().toISOString()
    tm.erreur = ''
  } catch (e) {
    tm.erreur = e.message
    throw e
  } finally {
    enCours = false
  }
}
