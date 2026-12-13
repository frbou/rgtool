import { reactive } from 'vue'
import { api } from './api.js'

// Soutenir RGtool : RG est libre et gratuit. Une clé Soutien (envoyée aux personnes
// qui soutiennent le projet) retire le rappel mensuel et la mention « Réalisé avec RGtool »
// au bas des impressions. Liens de don : laisser vide pour masquer le bouton.
export const LIENS_DON = [
  { nom: 'Liberapay', detail: 'don mensuel ou annuel, sans commission', url: '' },
  { nom: 'Ko-fi', detail: 'soutien en ligne, carte ou PayPal', url: 'https://ko-fi.com/frbou' },
].filter((l) => l.url)
export const PRIX_SOUTIEN = '20 € par an'
export const JOURS_ENTRE_RAPPELS = 30

export const soutien = reactive({ charge: false, actif: false, nom: '', fin: '', expiree: false, dernierRappel: '', cle: '', peutFabriquer: false })

function appliquer(e) {
  Object.assign(soutien, { nom: '', fin: '', expiree: false, cle: '' }, e, { charge: true })
  document.documentElement.classList.toggle('soutien-actif', !!soutien.actif)
}
export async function chargerSoutien() {
  appliquer(await api.soutien())
  // Premier lancement : le compte à rebours du rappel commence aujourd'hui.
  if (!soutien.actif && !soutien.dernierRappel) appliquer(await api.soutienRappel())
}
export async function enregistrerCleSoutien(cle) {
  appliquer(await api.saveSoutien({ cle }))
}
export async function retirerCleSoutien() {
  appliquer(await api.retirerSoutien())
}
export async function rappelSoutienVu() {
  appliquer(await api.soutienRappel())
}

// Vrai si le rappel « Soutenir » doit s'afficher aujourd'hui (dates AAAA-MM-JJ).
export function doitRappeler(etat, aujourdhui) {
  if (!etat || etat.actif || !etat.dernierRappel) return false
  const jours = (new Date(aujourdhui + 'T12:00') - new Date(etat.dernierRappel + 'T12:00')) / 86400000
  return jours >= JOURS_ENTRE_RAPPELS
}

// Invité·e : faut-il envoyer la clé Soutien de RG au serveur de la personne qui invite ?
// (serveur qui l'exige, clé active ici, et le serveur n'a pas cette clé ou une plus ancienne)
export function cleAEnvoyer(serveur, local) {
  if (!serveur?.exige || !local?.actif || !local.cle) return false
  if (serveur.etat === 'absent' || serveur.etat === 'expire' || serveur.etat === 'grace') return true
  return (serveur.fin || '') !== (local.fin || '')
}
