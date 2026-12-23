import { horsTravail } from './planning.js'
import { affecter, nouveauPoste } from './postes.js'

// Modifications groupées des événements sélectionnés dans le planning.
// Chaque fonction modifie les événements en place et renvoie le nombre d'événements changés.

// Lieu : événements de travail (les repas gardent leur lieu Catering / Extérieur)
export function lotLieu(evts, lieuId) {
  let n = 0
  for (const e of evts) {
    if (horsTravail(e) && e.lieuRepas) continue
    if ((e.lieuId || '') === lieuId) continue
    e.lieuId = lieuId
    n++
  }
  return n
}

// Affecte une personne sur le poste d'une fonction : premier poste libre de cette fonction,
// sinon le premier poste de la fonction (la personne qui l'occupait est remplacée),
// sinon un poste créé. pid = '' libère les postes de la fonction.
export function lotAffecter(evts, fonction, pid) {
  let n = 0
  for (const e of evts) {
    e.postes ||= []
    const memes = e.postes.filter((p) => p.fonction === fonction)
    if (!pid) {
      const tenus = memes.filter((p) => p.personneId)
      for (const p of tenus) affecter(e, p, '')
      if (tenus.length) n++
      continue
    }
    if (memes.some((p) => p.personneId === pid)) continue
    let poste = memes.find((p) => !p.personneId) || memes[0]
    if (!poste) e.postes.push((poste = nouveauPoste(fonction)))
    // Déjà sur un autre poste de l'événement : on l'en retire
    for (const p of e.postes) if (p !== poste && p.personneId === pid) p.personneId = ''
    affecter(e, poste, pid)
    n++
  }
  return n
}

// Remplace une personne par une autre (postes et convoqués) ; nouveau = '' la retire
export function lotRemplacer(evts, ancien, nouveau) {
  let n = 0
  for (const e of evts) {
    const surPoste = (e.postes || []).filter((p) => p.personneId === ancien)
    const convoque = (e.convoques || []).includes(ancien)
    if (!surPoste.length && !convoque) continue
    e.convoques = (e.convoques || []).filter((id) => id !== ancien)
    if (nouveau && (e.postes || []).some((p) => p.personneId === nouveau)) {
      for (const p of surPoste) p.personneId = '' // déjà sur un poste : le sien reste libre
    } else {
      for (const p of surPoste) p.personneId = nouveau
    }
    if (nouveau && !e.convoques.includes(nouveau)) e.convoques.push(nouveau)
    n++
  }
  return n
}

// Convoque une personne (sans poste)
export function lotConvoquer(evts, pid) {
  let n = 0
  for (const e of evts) {
    e.convoques ||= []
    if (e.convoques.includes(pid)) continue
    e.convoques.push(pid)
    n++
  }
  return n
}
