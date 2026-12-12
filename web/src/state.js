import { reactive } from 'vue'
import { api } from './api.js'

// État partagé de l'application : configuration, liste des projets, notifications.
export const state = reactive({
  pret: false,
  horsLigne: false,
  config: null,
  projets: [],
  toasts: [],
  derniereEcriture: null,
})

let toastId = 0
// action facultative : { label, fn } (ex. « Annuler ») ; la notification reste alors 8 s.
export function toast(message, type = 'ok', action = null) {
  const id = ++toastId
  state.toasts.push({ id, message, type, action })
  setTimeout(() => fermerToast(id), action ? 8000 : type === 'erreur' ? 7000 : 3000)
  return id
}
export function fermerToast(id) {
  const i = state.toasts.findIndex((t) => t.id === id)
  if (i >= 0) state.toasts.splice(i, 1)
}

export function marquerEcriture() {
  state.derniereEcriture = new Date()
}

export async function chargerProjets() {
  state.projets = await api.projets()
}

export async function chargerTout() {
  const [config, projets, sante] = await Promise.all([api.config(), api.projets(), api.sante()])
  state.version = sante.version
  state.os = sante.os
  state.config = config
  state.projets = projets
  state.pret = true
}

// Date du jour au format AAAA-MM-JJ, en heure locale (toISOString donnerait l'heure UTC).
export function isoLocal(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
export function ajouterJours(iso, n) {
  const d = new Date(iso + 'T12:00')
  d.setDate(d.getDate() + n)
  return isoLocal(d)
}

export const STATUT_CLASSES = {
  Option: 'st-option',
  Confirmé: 'st-confirme',
  'En cours': 'st-encours',
  Terminé: 'st-termine',
  Archivé: 'st-archive',
}

const fmtJour = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
export function formatPeriode(debut, fin) {
  const d = debut ? new Date(debut + 'T12:00') : null
  const f = fin ? new Date(fin + 'T12:00') : null
  if (d && f && debut !== fin) return `${fmtJour.format(d)} → ${fmtJour.format(f)}`
  if (d) return fmtJour.format(d)
  if (f) return `jusqu'au ${fmtJour.format(f)}`
  return 'Dates à définir'
}
