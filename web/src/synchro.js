import { toast } from './state.js'
import { relais, relaisActif, lister, lire, supprimer, publier, associationIphone, envoyerCleSoutien } from './relais.js'
import { soutien, cleAEnvoyer, enregistrerCleSoutien } from './soutien.js'
import { importerRetourIphone, resumeImport } from './iphone.js'

// Boucle de synchronisation en ligne (lancée par App.vue) :
// - toutes les 20 s : relève les envois de l'iPhone (« retour-… »), les importe puis les efface ;
// - toutes les 2 min : republie « Mes dispos » et la journée du téléphone (seulement si elles ont changé) :
//   la prochaine journée des projets en cours ou à venir, ou celle choisie dans Jour J tant qu'elle n'est pas passée.
let minuterie = null
let dernierDispos = 0
export function demarrerSynchro() {
  clearInterval(minuterie)
  minuterie = setInterval(() => tour(), 20000)
  setTimeout(() => tour(), 3000)
}
export async function tour({ manuel = false } = {}) {
  if (!relaisActif() || relais.enCours) return
  relais.enCours = true
  try {
    const n = await relever()
    // Main courante saisie par des invité·es (liens personnels) : une requête, relevé si des messages attendent
    const { releverMainCourante } = await import('./liensMainCourante.js')
    const nMc = await releverMainCourante().catch((e) => {
      if (manuel) toast('Main courante en ligne : ' + e.message, 'erreur')
      return 0
    })
    if (manuel && !n && !nMc) toast('Synchronisation en ligne : rien de nouveau')
    // Dispos et journées : toutes les 2 min (envoyées seulement si elles ont changé), tout de suite après un import
    // (y compris des messages des liens de saisie : la main courante du téléphone de la régie suit)
    if (manuel || n || nMc || Date.now() - dernierDispos > 2 * 60000) {
      dernierDispos = Date.now()
      const { publierDisposEnLigne } = await import('./dispos.js')
      await publierDisposEnLigne()
      const { publierJourneeEnLigne } = await import('./journeeTelephone.js')
      await publierJourneeEnLigne().catch((e) => {
        if (manuel) toast('Journée du téléphone : ' + e.message, 'erreur')
      })
    }
    // Réponses aux demandes de disponibilité : toutes les 2 min (une requête), tout de suite si manuel
    const { releverReponsesDispo } = await import('./disponibilites.js')
    await releverReponsesDispo({ forcer: manuel })
    relais.derniere = new Date().toISOString()
    relais.erreur = ''
  } catch (e) {
    relais.erreur = e.message
    if (manuel) toast(e.message, 'erreur')
  } finally {
    relais.enCours = false
  }
}

const echecsSignales = new Set()
async function relever() {
  const fichiers = await lister()
  // Invité·e dont le serveur exige une clé Soutien : la clé active de RG lui est envoyée si besoin
  if (cleAEnvoyer(relais.soutienServeur, soutien)) await envoyerCleSoutien(soutien.cle)
  // Licence perpétuelle offerte par la personne qui invite : activée ici si RG n'a pas de clé active
  if (relais.licenceOfferte && soutien.charge && !soutien.actif && soutien.cle !== relais.licenceOfferte) {
    await enregistrerCleSoutien(relais.licenceOfferte)
    if (soutien.actif) toast(`Licence RGtool activée (${soutien.nom}) : merci de tester RGtool !`, 'ok')
  }
  relais.iphoneVu = !!fichiers.iphone // l'iPhone dépose « iphone » quand il est associé
  const retours = Object.keys(fichiers).filter((n) => n.startsWith('retour-')).sort()
  let n = 0
  for (const nom of retours) {
    // Un envoi qui ne s'importe pas ne bloque ni les suivants ni la publication des dispos
    try {
      const { objet } = await lire(nom)
      const r = await importerRetourIphone(null, objet)
      await supprimer(nom)
      n++
      const resume = resumeImport(r)
      if (!resume.startsWith('Rien')) toast(resume.replace('Téléphone :', '📱 En ligne :'), r.projetInconnu ? 'info' : 'ok')
    } catch (e) {
      if (!echecsSignales.has(nom)) toast(`📱 En ligne : un envoi du téléphone n'a pas pu être importé (${e.message})`, 'erreur')
      echecsSignales.add(nom)
    }
  }
  return n
}

// Publication d'un fichier pour l'iPhone (journée ou dispos), avec l'association glissée dedans
export async function publierPourIphone(nom, objet, options) {
  return publier(nom, { ...objet, relais: associationIphone() }, options)
}
