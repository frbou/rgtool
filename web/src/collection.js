import { reactive } from 'vue'
import { toast, marquerEcriture } from './state.js'

// --- Annulation de la dernière action ---
// Exécute fn (qui modifie la liste), puis propose « Annuler » pendant 8 s.
// L'annulation ne touche que les éléments ajoutés, retirés ou modifiés par fn :
// les autres changements faits entre-temps sont conservés. La liste est
// modifiée sur place (les vues qui la partagent restent synchronisées).
const photo = (items) => new Map(items.map((x, i) => [x.id, { json: JSON.stringify(x), i }]))
export async function avecAnnulation(liste, sauver, libelle, fn) {
  const avant = photo(liste())
  await fn()
  const apres = photo(liste())
  const ajoutes = [...apres.keys()].filter((id) => !avant.has(id))
  const retires = [...avant].filter(([id]) => !apres.has(id))
  const modifies = [...avant].filter(([id, v]) => apres.has(id) && apres.get(id).json !== v.json)
  if (!ajoutes.length && !retires.length && !modifies.length) return
  toast(libelle, 'ok', {
    label: 'Annuler',
    fn: async () => {
      const items = liste()
      for (const id of ajoutes) {
        const i = items.findIndex((x) => x.id === id)
        if (i >= 0) items.splice(i, 1)
      }
      for (const [id, v] of modifies) {
        const i = items.findIndex((x) => x.id === id)
        if (i >= 0) items.splice(i, 1, JSON.parse(v.json))
      }
      for (const [id, v] of retires.sort((a, b) => a[1].i - b[1].i)) {
        if (!items.some((x) => x.id === id)) items.splice(Math.min(v.i, items.length), 0, JSON.parse(v.json))
      }
      await sauver()
      toast('Action annulée')
    },
  })
}

// Identifiant court et unique, préfixé par le type (per_, lieu_, aff_…).
export const nouvelId = (prefixe) => prefixe + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

// Collection enregistrée dans un fichier JSON { rev, items: [...] }.
// Les écritures passent par une file : jamais deux PUT simultanés sur le même
// fichier, et plusieurs modifications rapprochées sont regroupées.
// memoriserSuppressions : garde les id supprimés dans doc.ecartes (500 derniers),
// pour qu'un import (fichier de l'iPhone) ne recrée pas ce qui a été supprimé dans RG.
export function creerCollection({ charger: lire, enregistrer: ecrire, memoriserSuppressions = false }) {
  const etat = reactive({ charge: false, doc: { rev: 0, items: [] } })
  let file = Promise.resolve()
  let enAttente = false

  async function charger() {
    const d = await lire()
    d.items ||= []
    etat.doc = d
    etat.charge = true
  }

  function sauver() {
    if (enAttente) return file
    enAttente = true
    file = file
      .then(async () => {
        enAttente = false
        const res = await ecrire(JSON.parse(JSON.stringify(etat.doc)))
        etat.doc.rev = res.rev
        marquerEcriture()
      })
      .catch(async (e) => {
        enAttente = false
        toast(e.status === 409 ? 'Données modifiées ailleurs : elles ont été rechargées.' : e.message, 'erreur')
        await charger()
      })
    return file
  }

  const trouver = (id) => etat.doc.items.find((x) => x.id === id)

  return {
    etat,
    charger,
    sauver,
    trouver,
    ajouter(item) {
      etat.doc.items.push(item)
      return sauver()
    },
    modifier(id, patch) {
      const it = trouver(id)
      if (!it) return
      Object.assign(it, patch)
      return sauver()
    },
    remplacer(item) {
      const i = etat.doc.items.findIndex((x) => x.id === item.id)
      if (i >= 0) etat.doc.items.splice(i, 1, item)
      else etat.doc.items.push(item)
      return sauver()
    },
    // Avec un libellé (« Plage supprimée »), la suppression peut être annulée pendant 8 s.
    supprimer(id, libelle = '') {
      const retirer = () => {
        const i = etat.doc.items.findIndex((x) => x.id === id)
        if (i >= 0) etat.doc.items.splice(i, 1)
        if (memoriserSuppressions) etat.doc.ecartes = [...(etat.doc.ecartes || []).filter((x) => x !== id), id].slice(-500)
        return sauver()
      }
      return libelle ? avecAnnulation(() => etat.doc.items, sauver, libelle, retirer) : retirer()
    },
    // Plusieurs modifications groupées, annulables d'un coup
    annulable(libelle, fn) {
      return avecAnnulation(() => etat.doc.items, sauver, libelle, async () => {
        await fn()
        await sauver()
      })
    },
  }
}

// Document JSON unique (pas une liste), ex. logistique.json.
// Même file d'écriture que les collections.
export function creerDocument({ charger: lire, enregistrer: ecrire, defaut = () => ({}) }) {
  const etat = reactive({ charge: false, doc: { rev: 0, ...defaut() } })
  let file = Promise.resolve()
  let enAttente = false
  async function charger() {
    const d = await lire()
    etat.doc = { ...defaut(), ...d }
    etat.charge = true
  }
  function sauver() {
    if (enAttente) return file
    enAttente = true
    file = file
      .then(async () => {
        enAttente = false
        const res = await ecrire(JSON.parse(JSON.stringify(etat.doc)))
        etat.doc.rev = res.rev
        marquerEcriture()
      })
      .catch(async (e) => {
        enAttente = false
        toast(e.status === 409 ? 'Données modifiées ailleurs : elles ont été rechargées.' : e.message, 'erreur')
        await charger()
      })
    return file
  }
  return { etat, charger, sauver }
}
