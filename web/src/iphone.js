import { journalDe, SEVERITES } from './journal.js'
import { pointageDe } from './pointage.js'
import { importerOptionsIphone, importerMesHeures, importerAemRecues } from './dispos.js'
import { api } from './api.js'
import { materielDe, fusionnerPointages } from './materiel.js'
import { importerScansTelephone } from './parc.js'
import { importerBureauTelephone, resumeBureau } from './bureauTelephone.js'
import { state } from './state.js'

// Retour de l'app iPhone « RG Jour J » (fichier 'rg-jourj-retour' reçu par AirDrop) :
// messages de main courante et plages d'heures réelles, fusionnés par id
// (réimporter le même fichier ne crée pas de doublon).
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

export async function lireRetourIphone(fichier) {
  let d
  try {
    d = JSON.parse(await fichier.text())
  } catch {
    throw new Error('Fichier illisible.')
  }
  if (d.format !== 'rg-jourj-retour') throw new Error("Ce fichier ne vient pas de l'app RGtool Jour J (menu ⋯ → Sync).")
  return d
}

export async function importerRetourIphone(projetId, d) {
  const r = { messages: 0, messagesMaj: 0, plages: 0, plagesMaj: 0, plagesSupprimees: 0, ignores: 0 }
  // Options posées sur l'iPhone (onglet Dispos) → pistes du Bureau, quel que soit le projet
  Object.assign(r, await importerOptionsIphone(d.options))
  // Mes heures (pointées pour moi sur l'iPhone) et AEM reçues
  Object.assign(r, await importerMesHeures(d.mesHeures))
  Object.assign(r, await importerAemRecues(d.aemRecues))
  // Mon parc : sorties et retours scannés sur le téléphone (hors projet)
  if (d.prets) r.prets = await importerScansTelephone(d.prets)
  // Projets, to-do et notes saisis sur le téléphone (hors journée)
  if (d.bureau) r.bureau = await importerBureauTelephone(d.bureau)
  // Main courante et heures : seulement pour une journée de projet (fichier avec projet)
  projetId = d.projet ? projetId || d.projet.id : null
  if (!projetId) return r
  // Journée d'un projet absent de ces données (ex. la démo, quand le téléphone est relié à un autre RG) : ignorée
  if (state.projets.length && !state.projets.some((p) => p.id === projetId)) {
    r.projetInconnu = d.projet?.nom || projetId
    return r
  }
  // Main courante
  const journal = journalDe(projetId)
  if (!journal.etat.charge) await journal.charger()
  const items = journal.etat.doc.items
  const msgEcartes = new Set(journal.etat.doc.ecartes || [])
  for (const m of d.messages || []) {
    if (!m.id || !ISO.test(m.quand || '') || !String(m.texte || '').trim()) continue
    if (msgEcartes.has(m.id) && !items.some((x) => x.id === m.id)) { r.ignores++; continue } // supprimé dans RG
    const propre = { quand: m.quand, service: String(m.service || 'Général'), severite: SEVERITES.some((s) => s.v === m.severite) ? m.severite : 'info', texte: String(m.texte).trim(), cree: m.cree || new Date().toISOString(), origine: 'iphone' }
    const ex = items.find((x) => x.id === m.id)
    // Photo jointe : enregistrée dans les documents du projet (une seule fois)
    if (m.photo && /^data:image\/jpeg;base64,/.test(m.photo) && !ex?.photo) {
      try {
        const blob = await (await fetch(m.photo)).blob()
        const nom = `Main courante ${m.quand.slice(0, 10)} ${m.quand.slice(11, 13)}h${m.quand.slice(14, 16)} ${m.id.slice(-4)}.jpg`
        propre.photo = (await api.envoyerDocument('projets', projetId, new File([blob], nom, { type: 'image/jpeg' }))).nom
        r.photos = (r.photos || 0) + 1
      } catch {
        r.photosEchec = (r.photosEchec || 0) + 1
      }
    } else if (ex?.photo) propre.photo = ex.photo
    if (!ex) {
      items.push({ id: m.id, ...propre })
      r.messages++
    } else if (propre.photo && !ex.photo) {
      Object.assign(ex, propre)
      r.messagesMaj++
    } else if (ex.texte !== propre.texte || ex.quand !== propre.quand || ex.service !== propre.service || ex.severite !== propre.severite) {
      Object.assign(ex, propre)
      r.messagesMaj++
    }
  }
  if (r.messages || r.messagesMaj) await journal.sauver()
  // Heures réelles
  if (d.pointage) {
    const pointage = pointageDe(projetId)
    if (!pointage.etat.charge) await pointage.charger()
    const doc = pointage.etat.doc
    const supprimees = new Set(d.pointage.supprimees || [])
    const ecartes = new Set(doc.ecartes || [])
    const avant = doc.items.length
    doc.items = doc.items.filter((x) => !supprimees.has(x.id))
    r.plagesSupprimees = avant - doc.items.length
    for (const x of d.pointage.plages || []) {
      if (!x.id || !x.personneId || !ISO.test(x.debut || '') || !ISO.test(x.fin || '') || x.fin <= x.debut || supprimees.has(x.id)) continue
      if (ecartes.has(x.id) && !doc.items.some((y) => y.id === x.id)) { r.ignores++; continue } // supprimée dans RG
      const propre = { personneId: x.personneId, debut: x.debut, fin: x.fin, pauseMin: Math.max(0, Number(x.pauseMin) || 0), evenementId: x.evenementId || '', note: String(x.note || '') }
      const ex = doc.items.find((y) => y.id === x.id)
      if (!ex) {
        doc.items.push({ id: x.id, ...propre })
        r.plages++
      } else if (Object.keys(propre).some((k) => ex[k] !== propre[k])) {
        Object.assign(ex, propre)
        r.plagesMaj++
      }
    }
    if (r.plages || r.plagesMaj || r.plagesSupprimees) await pointage.sauver()
  }
  // Pointage du matériel : par ligne et par étape, le plus récent l'emporte (annulations comprises)
  if (d.materiel?.pointages) {
    const mat = materielDe(projetId)
    if (!mat.etat.charge) await mat.charger()
    r.materiel = fusionnerPointages(mat.etat.doc, d.materiel)
    if (r.materiel) await mat.sauver()
  }
  return r
}

export function resumeImport(r) {
  const l = []
  if (r.projetInconnu) l.push(`journée « ${r.projetInconnu} » ignorée (projet absent de ce RG)`)
  if (r.messages || r.messagesMaj) l.push(`${r.messages} message(s) ajouté(s)${r.messagesMaj ? `, ${r.messagesMaj} mis à jour` : ''}`)
  if (r.plages || r.plagesMaj || r.plagesSupprimees) l.push(`heures : ${r.plages} plage(s) ajoutée(s)${r.plagesMaj ? `, ${r.plagesMaj} modifiée(s)` : ''}${r.plagesSupprimees ? `, ${r.plagesSupprimees} supprimée(s)` : ''}`)
  if (r.materiel) l.push(`matériel : ${r.materiel} pointage(s)`)
  if (r.prets) l.push(`prêts : ${r.prets} scan(s)`)
  if (r.bureau) l.push(...resumeBureau(r.bureau))
  if (r.photos) l.push(`${r.photos} photo(s) dans les documents du projet`)
  if (r.photosEchec) l.push(`${r.photosEchec} photo(s) non enregistrée(s)`)
  if (r.optionsMaj) l.push(`${r.optionsMaj} option(s) mise(s) à jour`)
  if (r.heures || r.heuresMaj) l.push(`mes heures : ${r.heures} jour(s) ajouté(s)${r.heuresMaj ? `, ${r.heuresMaj} modifié(s)` : ''}`)
  if (r.heuresCouvertes) l.push(`${r.heuresCouvertes} jour(s) déjà couvert(s) par un contrat`)
  if (r.aem) l.push(`${r.aem} AEM marquée(s) reçue(s)`)
  if (r.options || r.optionsDeja) l.push(`${r.options} option(s) ajoutée(s) dans Bureau → Prospection & booking${r.optionsDeja ? ` (${r.optionsDeja} déjà là)` : ''}`)
  if (r.ignores) l.push(`${r.ignores} élément(s) supprimé(s) dans RG non réimporté(s)`)
  return l.length ? 'Téléphone : ' + l.join(' ; ') : 'Rien de nouveau : tout est déjà dans RG.'
}
