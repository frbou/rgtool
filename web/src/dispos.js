import { state, isoLocal, ajouterJours, toast } from './state.js'
import { horsTravail } from './planning.js'
import { agenda, externe, calendrierDe } from './agenda.js'
import { opportunites, datesEnOption, opportuniteVide, estOuverte } from './bureau.js'
import { intermittence, reglages, periodeReference, bilan, SEUIL, finDe, aemManquantes } from './intermittence.js'
import { pointageDe } from './pointage.js'
import { nouvelId } from './collection.js'
import { nomFichier, partagerFichier } from './exports.js'
import { relais, relaisActif, associationIphone } from './relais.js'
import { publierPourIphone } from './synchro.js'
import { agregePlanning, chargerPlanningsAgreges } from './planning.js'
import { chargerParc, parcPourTelephone } from './parc.js'
import { chargerBureau, bureauPourTelephone } from './bureauTelephone.js'
import { nomRef } from './materiel.js'
import { chargerExterne, calendriersConfigures } from './agenda.js'

// « Mes dispos » pour l'app iPhone RG Jour J : tout ce qui m'occupe sur
// les 13 prochains mois (projets, convocations, contrats, options, rendez-vous,
// calendriers en ligne) + le bilan intermittence. Fichier 'rg-dispos' envoyé par AirDrop.
// En retour, les options saisies sur l'iPhone (appel d'un employeur) arrivent
// dans le fichier 'rg-jourj-retour' (options: [...]) et deviennent des pistes du Bureau.

const jourDe = (iso) => (iso || '').slice(0, 10)
const hm = (iso) => (iso || '').slice(11, 16)
// Fin d'un événement « journée entière » : l'iCalendar donne le lendemain à 0 h (exclu)
const finJournee = (x) => {
  const f = jourDe(x.fin) || jourDe(x.debut)
  return x.journee && f > jourDe(x.debut) && hm(x.fin) === '00:00' ? ajouterJours(f, -1) : f
}

export function preparerDispos(sourcesPlanning) {
  const du = ajouterJours(isoLocal(), -7)
  const au = ajouterJours(isoLocal(), 400)
  const dansFenetre = (d, f) => d && f >= du && d <= au
  const items = []
  const moi = reglages().personneId

  for (const s of sourcesPlanning) {
    if (s.statut === 'Archivé') continue
    const projet = state.projets.find((p) => p.id === s.cle)
    const option = s.statut === 'Option'
    // Période du projet (je suis à la régie de mes projets)
    if (projet?.debut && dansFenetre(projet.debut, projet.fin || projet.debut)) {
      items.push({ genre: option ? 'option' : 'projet', projetId: s.cle, debut: projet.debut, fin: projet.fin || projet.debut, titre: s.nom, detail: option ? 'Projet en option' : projet.structure || '' })
    }
    // Mes convocations, jour par jour, avec les horaires
    if (moi) {
      const parJour = new Map()
      for (const e of s.doc.items || []) {
        if (!e.debut || !e.fin || horsTravail(e) || !(e.convoques || []).includes(moi)) continue
        const j = jourDe(e.debut)
        if (!dansFenetre(j, j)) continue
        if (!parJour.has(j)) parJour.set(j, [])
        parJour.get(j).push(e)
      }
      for (const [j, l] of parJour) {
        l.sort((a, b) => a.debut.localeCompare(b.debut))
        items.push({ genre: 'convocation', projetId: s.cle, debut: j, fin: j, titre: s.nom, horaires: `${hm(l[0].debut)}–${hm(l.at(-1).fin)}`, detail: l.map((e) => e.titre || e.type).join(', ') })
      }
    }
  }
  // Contrats d'intermittent non liés à un projet RG
  for (const x of intermittence.etat.doc.items) {
    if (x.type !== 'contrat' || x.projetId || !dansFenetre(x.debut, finDe(x))) continue
    items.push({ genre: 'contrat', debut: x.debut, fin: finDe(x), titre: x.employeur || 'Contrat', detail: [x.fonction, x.heures ? `${x.heures} h` : ''].filter(Boolean).join(' · ') })
  }
  // Dates en option des pistes du Bureau
  for (const { o, d, fin } of datesEnOption()) {
    if (!dansFenetre(d.debut, fin)) continue
    items.push({ genre: o.etape === 'gagne' ? 'confirme' : 'option', debut: d.debut, fin, titre: o.titre, detail: [d.libelle, o.organisme].filter(Boolean).join(' · '), oppId: o.id, dateId: d.id, organisme: o.organisme || '', libelle: d.libelle || o.titre || '' })
  }
  // Agenda personnel et calendriers en ligne
  for (const r of agenda.etat.doc.items) {
    const d = jourDe(r.debut), f = finJournee(r)
    if (!dansFenetre(d, f)) continue
    items.push({ genre: 'rdv', debut: d, fin: f, titre: r.titre || r.type, horaires: r.journee ? '' : `${hm(r.debut)}–${hm(r.fin)}`, detail: r.type || '' })
  }
  for (const x of externe.items || []) {
    const d = jourDe(x.debut), f = finJournee(x)
    if (!dansFenetre(d, f)) continue
    items.push({ genre: 'perso', debut: d, fin: f, titre: x.titre || 'Occupé', horaires: x.journee ? '' : `${hm(x.debut)}–${hm(x.fin)}`, detail: calendrierDe(x.calId)?.nom || '' })
  }
  items.sort((a, b) => a.debut.localeCompare(b.debut))

  // Bilan intermittence
  let inter = null
  if (intermittence.etat.charge) {
    const p = periodeReference()
    const b = bilan(p.du, p.au)
    inter = { seuil: SEUIL, acquis: Math.round(b.acquis * 10) / 10, prevu: Math.round(b.prevu * 10) / 10, total: Math.round(b.total * 10) / 10, du: p.du, au: p.au, dateAnniversaire: p.da }
  }
  // AEM à réclamer, employeurs connus (saisie de mes heures), projets RG en cours
  const aem = aemManquantes.value.map((x) => ({ id: x.id, employeur: x.employeur || 'Contrat', debut: x.debut, fin: finDe(x) }))
  const employeurs = [...new Set(intermittence.etat.doc.items.filter((x) => x.type === 'contrat' && x.employeur && !x.projetId).map((x) => x.employeur.trim()))].sort((a, b) => a.localeCompare(b, 'fr'))
  const projets = sourcesPlanning
    .filter((s) => s.statut !== 'Archivé')
    .map((s) => ({ s, p: state.projets.find((p) => p.id === s.cle) }))
    .filter(({ p }) => p?.debut && (p.fin || p.debut) >= ajouterJours(isoLocal(), -60) && p.debut <= ajouterJours(isoLocal(), 60))
    .map(({ s, p }) => ({ id: s.cle, nom: s.nom, debut: p.debut, fin: p.fin || p.debut }))
  return {
    format: 'rg-dispos',
    version: 1,
    genere: new Date().toISOString(),
    nom: state.config?.identite?.nom || '',
    du,
    au,
    moiDansAnnuaire: !!moi,
    items,
    intermittence: inter,
    relais: associationIphone(),
    // Pour que l'iPhone retire ses options déjà envoyées : pistes connues ici et pistes supprimées
    pistes: opportunites.etat.doc.items.map((o) => o.id),
    pistesSupprimees: opportunites.etat.doc.ecartes || [],
    aem,
    employeurs,
    projets,
    // Mon parc : articles et prêts en cours (onglet Prêts du téléphone, scan des sorties et retours)
    parc: parcPourTelephone(nomRef),
    // Projets, to-do et notes (onglet Projets du téléphone)
    bureau: bureauPourTelephone(),
  }
}

// En ligne : publie « dispos » (chargement de ce qu'il faut ; rien n'est envoyé si rien n'a changé)
export async function publierDisposEnLigne({ forcer = false } = {}) {
  if (!relaisActif()) return null
  await Promise.all([
    chargerPlanningsAgreges(),
    agenda.etat.charge ? null : agenda.charger(),
    opportunites.etat.charge ? null : opportunites.charger(),
    intermittence.etat.charge ? null : intermittence.charger(),
    calendriersConfigures().length && !externe.charge ? chargerExterne().catch(() => null) : null,
    chargerParc(),
    chargerBureau().catch(() => null),
  ])
  const d = preparerDispos(agregePlanning.sources)
  await publierPourIphone('dispos', d, { forcer })
  return d
}

// AirDrop d'abord (tant que l'iPhone n'est pas associé en ligne, ou à la demande), puis en ligne si activé
export async function envoyerDisposIphone(sourcesPlanning, airdrop = false) {
  await Promise.all([chargerParc(), chargerBureau().catch(() => null)])
  const d = preparerDispos(sourcesPlanning)
  const enLigne = relaisActif()
  if (!enLigne || !relais.iphoneVu || airdrop) {
    const ok = await partagerFichier(`RG Dispos - ${nomFichier(d.nom || 'moi')} - ${isoLocal()}.json`, JSON.stringify(d))
    if (!ok && !enLigne) return null
  }
  if (enLigne) {
    try {
      await publierPourIphone('dispos', d, { forcer: true })
      toast("Dispos envoyées en ligne aussi : le téléphone les reçoit à sa prochaine ouverture", 'ok')
    } catch (e) {
      toast('En ligne : ' + e.message, 'erreur')
    }
  }
  return d
}

// --- Options saisies sur l'iPhone → pistes du Bureau (fusion par id) ---
// option : { id, debut, fin, organisme, contact, tel, libelle, notes, cree }
const DATE = /^\d{4}-\d{2}-\d{2}$/
export async function importerOptionsIphone(options) {
  const r = { options: 0, optionsDeja: 0 }
  if (!options?.length) return r
  if (!opportunites.etat.charge) await opportunites.charger()
  const items = opportunites.etat.doc.items
  const ecartes = new Set(opportunites.etat.doc.ecartes || [])
  for (const o of options) {
    if (!o.id || !DATE.test(o.debut || '')) continue
    const ex = items.find((x) => x.id === o.id)
    if (ex) {
      if (o.maj && (!ex.majIphone || o.maj > ex.majIphone) && majOption(ex, o)) r.optionsMaj = (r.optionsMaj || 0) + 1
      else r.optionsDeja++
      continue
    }
    if (ecartes.has(o.id) || o.origine === 'mac' || o.statut === 'levee') {
      r.optionsDeja++
      continue
    }
    const fin = DATE.test(o.fin || '') && o.fin >= o.debut ? o.fin : o.debut
    const qui = [o.contact, o.tel].filter(Boolean).join(' · ')
    const quand = (o.cree || new Date().toISOString()).slice(0, 10)
    items.push(
      opportuniteVide({
        id: o.id,
        titre: String(o.libelle || '').trim() || `Option ${o.organisme || ''}`.trim(),
        type: 'Booking',
        etape: 'contacte',
        organisme: String(o.organisme || ''),
        dates: fin === o.debut ? o.debut : `${o.debut} → ${fin}`,
        prochaineAction: 'Confirmer ou lever l’option',
        relance: ajouterJours(isoLocal(), 3),
        datesOption: [{ id: o.id + '_d', debut: o.debut, fin, libelle: String(o.libelle || '') }],
        echanges: [{ id: nouvelId('ech'), date: quand, texte: `Appel${qui ? ' de ' + qui : ''} : option posée sur le téléphone.${o.notes ? ' ' + o.notes : ''}` }],
        notes: [qui, o.notes].filter(Boolean).join('\n'),
        cree: o.cree || new Date().toISOString(),
        ...(o.statut === 'confirmee' ? { etape: 'gagne', prochaineAction: 'Créer le projet ou saisir le contrat', relance: '' } : {}),
        majIphone: o.maj || '',
      }),
    )
    r.options++
  }
  if (r.options || r.optionsMaj) await opportunites.sauver()
  return r
}

// Modification faite sur l'iPhone (dates, objet, confirmée, levée) d'une piste existante
function majOption(p, o) {
  const fin = DATE.test(o.fin || '') && o.fin >= o.debut ? o.fin : o.debut
  const dateId = o.dateId || o.id + '_d'
  p.datesOption ||= []
  let d = p.datesOption.find((x) => x.id === dateId)
  const notes = []
  if (o.statut === 'levee') {
    if (d) p.datesOption = p.datesOption.filter((x) => x !== d)
    notes.push('option levée')
    if (!p.datesOption.length && estOuverte(p)) p.etape = 'perdu'
  } else {
    if (!d) p.datesOption.push((d = { id: dateId, debut: o.debut, fin, libelle: String(o.libelle || '') }))
    if (d.debut !== o.debut || d.fin !== fin) notes.push(`dates : ${o.debut === fin ? o.debut : o.debut + ' → ' + fin}`)
    Object.assign(d, { debut: o.debut, fin })
    if (o.libelle && o.origine !== 'mac') d.libelle = String(o.libelle)
    if (o.statut === 'confirmee' && p.etape !== 'gagne') {
      p.etape = 'gagne'
      p.prochaineAction = 'Créer le projet ou saisir le contrat'
      p.relance = ''
      notes.push('confirmée')
    }
  }
  if (o.organisme && o.origine !== 'mac') p.organisme = String(o.organisme)
  p.majIphone = o.maj
  p.echanges ||= []
  p.echanges.push({ id: nouvelId('ech'), date: o.maj.slice(0, 10), texte: `Sur le téléphone : ${notes.join(', ') || 'option modifiée'}.` })
  return true
}

// --- Mes heures pointées sur l'iPhone ---
// x : { id, jour, debut 'HH:MM', fin 'HH:MM', pauseMin, employeur, projetId, note }
// Projet RG → plage du pointage du projet à mon nom (comptée ensuite dans Intermittence) ;
// autre employeur → ligne Intermittence d'un jour (type contrat), sauf si un contrat saisi couvre déjà ce jour.
const HM = /^\d{2}:\d{2}$/
const norm = (t) => String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
export async function importerMesHeures(liste) {
  const r = { heures: 0, heuresMaj: 0, heuresCouvertes: 0 }
  if (!liste?.length) return r
  if (!intermittence.etat.charge) await intermittence.charger()
  const moi = reglages().personneId
  const docI = intermittence.etat.doc
  const ecartesI = new Set(docI.ecartes || [])
  const pointagesAModifier = new Set()
  for (const x of liste) {
    if (!x.id || !DATE.test(x.jour || '') || !HM.test(x.debut || '') || !HM.test(x.fin || '')) continue
    const debut = `${x.jour}T${x.debut}`
    const fin = `${x.fin <= x.debut ? ajouterJours(x.jour, 1) : x.jour}T${x.fin}`
    const pauseMin = Math.max(0, Number(x.pauseMin) || 0)
    if (x.projetId && moi && state.projets.some((p) => p.id === x.projetId)) {
      const pt = pointageDe(x.projetId)
      if (!pt.etat.charge) await pt.charger()
      const doc = pt.etat.doc
      if ((doc.ecartes || []).includes(x.id) && !doc.items.some((y) => y.id === x.id)) continue
      const propre = { personneId: moi, debut, fin, pauseMin, evenementId: '', note: String(x.note || 'Pointé sur le téléphone') }
      const ex = doc.items.find((y) => y.id === x.id)
      if (!ex) {
        doc.items.push({ id: x.id, ...propre })
        r.heures++
        pointagesAModifier.add(pt)
      } else if (Object.keys(propre).some((k) => ex[k] !== propre[k])) {
        Object.assign(ex, propre)
        r.heuresMaj++
        pointagesAModifier.add(pt)
      }
      continue
    }
    const h = Math.round(((new Date(fin) - new Date(debut)) / 3600000 - pauseMin / 60) * 100) / 100
    if (h <= 0) continue
    const employeur = String(x.employeur || '').trim()
    const ex = docI.items.find((y) => y.id === x.id)
    if (ex) {
      if (Number(ex.heures) !== h || ex.employeur !== employeur) {
        Object.assign(ex, { heures: h, employeur })
        r.heuresMaj++
      }
      continue
    }
    if (ecartesI.has(x.id)) continue
    const couvert = docI.items.some((y) => y.type === 'contrat' && y.source !== 'iphone' && y.debut <= x.jour && finDe(y) >= x.jour && (!employeur || norm(y.employeur) === norm(employeur)))
    if (couvert) {
      r.heuresCouvertes++
      continue
    }
    docI.items.push({ id: x.id, type: 'contrat', employeur, fonction: state.config?.identite?.fonction || '', projetId: '', debut: x.jour, fin: x.jour, heures: h, brut: '', aem: false, declare: false, notes: `Pointé sur le téléphone : ${x.debut}–${x.fin}${pauseMin ? `, pause ${pauseMin} min` : ''}${x.note ? ' — ' + x.note : ''}`, source: 'iphone' })
    r.heures++
  }
  for (const pt of pointagesAModifier) await pt.sauver()
  if (docI.items.some((y) => liste.some((x) => x.id === y.id))) await intermittence.sauver()
  return r
}

export async function importerAemRecues(ids) {
  const r = { aem: 0 }
  if (!ids?.length) return r
  if (!intermittence.etat.charge) await intermittence.charger()
  for (const x of intermittence.etat.doc.items) if (ids.includes(x.id) && !x.aem) { x.aem = true; r.aem++ }
  if (r.aem) await intermittence.sauver()
  return r
}
