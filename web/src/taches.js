import { reactive, computed } from 'vue'
import { api } from './api.js'
import { toast, marquerEcriture, isoLocal, ajouterJours } from './state.js'
import { avecAnnulation } from './collection.js'

// Tâches de toutes les sources : « general » (to-do hors projet) et un
// fichier par projet. Chaque source est enregistrée séparément ; les
// écritures d'une même source passent par une file pour ne jamais se
// chevaucher (sinon le serveur répondrait « conflit de version »).
export const taches = reactive({
  charge: false,
  sources: {}, // cle -> { cle, nom, couleur, statut, doc: { rev, items } }
})

// Tâche dont le détail est ouvert (au niveau global : une tâche qui change
// de groupe après modification de son échéance reste ouverte).
export const ui = reactive({ ouverte: null })

export const PRIORITES = [
  { v: 1, label: 'Haute' },
  { v: 2, label: 'Normale' },
  { v: 3, label: 'Basse' },
]
export const STATUTS = [
  { v: 'a_faire', label: 'À faire' },
  { v: 'en_cours', label: 'En cours' },
  { v: 'fait', label: 'Fait' },
]

export async function chargerTaches() {
  const liste = await api.taches()
  const sources = {}
  for (const s of liste) {
    s.doc.items ||= []
    sources[s.cle] = s
  }
  taches.sources = sources
  taches.charge = true
}

const files = {}
const enAttente = {}

function enregistrer(cle) {
  if (enAttente[cle]) return files[cle] // une écriture est déjà prévue : elle prendra l'état le plus récent
  enAttente[cle] = true
  const run = async () => {
    enAttente[cle] = false
    const s = taches.sources[cle]
    if (!s) return
    const envoi = JSON.parse(JSON.stringify(s.doc))
    const res = cle === 'general' ? await api.saveGlobal('taches', envoi) : await api.saveFichier(cle, 'taches', envoi)
    s.doc.rev = res.rev
    marquerEcriture()
  }
  files[cle] = (files[cle] || Promise.resolve())
    .then(run)
    .catch(async (e) => {
      toast(e.status === 409 ? 'Tâches modifiées ailleurs : la liste a été rechargée.' : e.message, 'erreur')
      await chargerTaches()
    })
  return files[cle]
}

const nouvelId = () => 'tch_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

export function ajouterTache(cle, champs) {
  const s = taches.sources[cle]
  const t = {
    id: nouvelId(),
    titre: champs.titre.trim(),
    notes: '',
    statut: 'a_faire',
    priorite: 2,
    echeance: '',
    responsable: '',
    cree: new Date().toISOString(),
    faitLe: '',
    ...champs,
  }
  s.doc.items.push(t)
  return enregistrer(cle)
}

export function modifierTache(cle, id, patch) {
  const t = taches.sources[cle]?.doc.items.find((x) => x.id === id)
  if (!t) return
  if ('statut' in patch && patch.statut !== t.statut) {
    patch.faitLe = patch.statut === 'fait' ? new Date().toISOString() : ''
  }
  Object.assign(t, patch)
  return enregistrer(cle)
}

export function supprimerTache(cle, id, libelle = 'Tâche supprimée') {
  const liste = () => taches.sources[cle].doc.items
  return avecAnnulation(liste, () => enregistrer(cle), libelle, () => {
    const items = liste()
    const i = items.findIndex((x) => x.id === id)
    if (i >= 0) items.splice(i, 1)
    return enregistrer(cle)
  })
}

export async function deplacerTache(deCle, id, versCle) {
  if (deCle === versCle) return
  const t = taches.sources[deCle].doc.items.find((x) => x.id === id)
  if (!t) return
  taches.sources[versCle].doc.items.push({ ...t })
  await enregistrer(versCle) // d'abord ajouter, ensuite retirer : jamais de perte
  await supprimerTache(deCle, id)
}

// Toutes les tâches d'une source vers une autre (ex. projet « bureau » → Bureau)
export async function deplacerToutesTaches(deCle, versCle) {
  const de = taches.sources[deCle]?.doc.items || []
  if (deCle === versCle || !de.length) return 0
  const n = de.length
  taches.sources[versCle].doc.items.push(...JSON.parse(JSON.stringify(de)))
  await enregistrer(versCle) // d'abord ajouter, ensuite retirer : jamais de perte
  taches.sources[deCle].doc.items.splice(0)
  await enregistrer(deCle)
  return n
}

// Toutes les tâches à plat, avec leur source.
export const toutes = computed(() => {
  const out = []
  for (const s of Object.values(taches.sources)) {
    for (const t of s.doc.items) out.push({ t, s })
  }
  return out
})

export function trier(a, b) {
  return (
    (a.t.echeance || '9999').localeCompare(b.t.echeance || '9999') ||
    (a.t.priorite || 2) - (b.t.priorite || 2) ||
    (a.t.cree || '').localeCompare(b.t.cree || '')
  )
}

// Regroupe par échéance : en retard, aujourd'hui, 7 prochains jours, plus tard, sans date, faites.
export function grouper(liste) {
  const auj = isoLocal()
  const sem = ajouterJours(auj, 7)
  const g = { retard: [], aujourdhui: [], semaine: [], plusTard: [], sansDate: [], faites: [] }
  for (const x of liste) {
    const e = x.t.echeance
    if (x.t.statut === 'fait') g.faites.push(x)
    else if (!e) g.sansDate.push(x)
    else if (e < auj) g.retard.push(x)
    else if (e === auj) g.aujourdhui.push(x)
    else if (e <= sem) g.semaine.push(x)
    else g.plusTard.push(x)
  }
  for (const k of Object.keys(g)) g[k].sort(trier)
  g.faites.sort((a, b) => (b.t.faitLe || '').localeCompare(a.t.faitLe || ''))
  return g
}

export const GROUPES = [
  { cle: 'retard', label: 'En retard', classe: 'alerte' },
  { cle: 'aujourdhui', label: "Aujourd'hui", classe: 'fort' },
  { cle: 'semaine', label: '7 prochains jours' },
  { cle: 'plusTard', label: 'Plus tard' },
  { cle: 'sansDate', label: 'Sans échéance' },
]
