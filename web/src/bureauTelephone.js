import { state, chargerProjets, marquerEcriture } from './state.js'
import { api } from './api.js'
import { taches, chargerTaches } from './taches.js'
import { notesDe, noteVide } from './notes.js'

// Projets, to-do et notes sur le téléphone (onglet Projets de l'app RGtool Jour J).
// RG → téléphone : partie `bureau` du fichier des dispos. Téléphone → RG : partie `bureau` du retour
// { projets: [{ id, nom, structure, statut, debut, fin, notes, le }], taches: [{ id, cle, titre, statut, priorite, echeance, notes, le }],
//   notes: [{ id, cle, titre, date, contenu, le }] } — `le` en ISO UTC ; la modification la plus récente l'emporte.
// Un projet créé sur le téléphone garde son identifiant téléphone dans `idTelephone` : ses tâches et notes
// (cle = identifiant téléphone) vont dans le projet créé, et un second envoi ne le recrée pas.

export const STATUTS_PROJET = ['Option', 'Confirmé', 'En cours', 'Terminé', 'Archivé']
const CHAMPS_PROJET = ['nom', 'structure', 'statut', 'debut', 'fin', 'notes']
const NOTES_MAX = 150 // notes envoyées au téléphone (les plus récentes)
const FAITES_JOURS = 14 // tâches faites gardées sur le téléphone

const ms = (iso) => (iso ? Date.parse(iso) || 0 : 0)
// La modification du téléphone (le) est-elle plus récente que celle de RG (maj) ?
export const plusRecent = (le, maj) => ms(le) > ms(maj)

const projetsActifs = () => state.projets.filter((p) => p.statut !== 'Archivé')

// Tout ce qu'il faut charger avant `bureauPourTelephone` (synchrone, appelé par preparerDispos)
export async function chargerBureau() {
  await chargerProjets()
  if (!taches.charge) await chargerTaches()
  await Promise.all(['general', ...projetsActifs().map((p) => p.id)].map((cle) => (notesDe(cle).etat.charge ? null : notesDe(cle).charger().catch(() => null))))
}

export function bureauPourTelephone() {
  if (!state.projets) return null
  const actifs = projetsActifs()
  const ids = new Set(['general', ...actifs.map((p) => p.id)])
  const limite = Date.now() - FAITES_JOURS * 86400000
  const lesTaches = []
  for (const [cle, s] of Object.entries(taches.sources || {})) {
    if (!ids.has(cle)) continue
    for (const t of s.doc.items || []) {
      if (t.statut === 'fait' && ms(t.faitLe) < limite) continue
      lesTaches.push({ id: t.id, cle, titre: t.titre, statut: t.statut, priorite: t.priorite || 2, echeance: t.echeance || '', notes: t.notes || '', maj: t.maj || t.faitLe || t.cree || '' })
    }
  }
  const lesNotes = []
  for (const cle of ids) {
    const c = notesDe(cle)
    if (!c.etat.charge) continue
    for (const n of c.etat.doc.items) lesNotes.push({ id: n.id, cle, titre: n.titre || '', date: n.date || '', contenu: n.contenu || '', epingle: !!n.epingle, maj: n.modifie || n.cree || '' })
  }
  lesNotes.sort((a, b) => ms(b.maj) - ms(a.maj))
  return {
    statuts: STATUTS_PROJET,
    projets: actifs.map((p) => ({ id: p.id, idTelephone: p.idTelephone || '', nom: p.nom || '', structure: p.structure || '', statut: p.statut || '', debut: p.debut || '', fin: p.fin || '', notes: p.notes || '', couleur: p.couleur || '', maj: p.modifie || '' })),
    taches: lesTaches,
    notes: lesNotes.slice(0, NOTES_MAX),
  }
}

// Retour du téléphone → { projetsCrees, projetsMaj, tachesAjoutees, tachesMaj, notesAjoutees, notesMaj, ignores }
export async function importerBureauTelephone(b) {
  const r = { projetsCrees: 0, projetsMaj: 0, tachesAjoutees: 0, tachesMaj: 0, notesAjoutees: 0, notesMaj: 0 }
  if (!b || typeof b !== 'object') return r
  await chargerProjets()
  // Projets : création (une seule fois par identifiant téléphone) ou mise à jour si plus récente
  const correspondance = {} // identifiant téléphone → identifiant RG
  for (const p of state.projets) if (p.idTelephone) correspondance[p.idTelephone] = p.id
  for (const x of Array.isArray(b.projets) ? b.projets : []) {
    if (!x?.id || !String(x.nom || '').trim()) continue
    const champs = Object.fromEntries(CHAMPS_PROJET.filter((k) => typeof x[k] === 'string').map((k) => [k, x[k].trim()]))
    if (champs.statut && !STATUTS_PROJET.includes(champs.statut)) delete champs.statut
    if (champs.debut && champs.fin && champs.fin < champs.debut) champs.fin = champs.debut
    const existant = state.projets.find((p) => p.id === x.id) || state.projets.find((p) => p.id === correspondance[x.id])
    if (!existant) {
      if (state.projets.some((p) => p.id === x.id)) continue
      const cree = await api.creerProjet({ statut: 'Option', ...champs, idTelephone: x.id, couleur: '#5b7c99' })
      correspondance[x.id] = cree.id
      r.projetsCrees++
    } else if (plusRecent(x.le, existant.modifie)) {
      await api.saveProjet({ ...existant, ...champs })
      r.projetsMaj++
    }
  }
  if (r.projetsCrees || r.projetsMaj) {
    await chargerProjets()
    await chargerTaches() // nouveaux projets : leurs listes de tâches
  } else if (!taches.charge) await chargerTaches()
  const cleRG = (cle) => (cle === 'general' ? 'general' : correspondance[cle] || (state.projets.some((p) => p.id === cle) ? cle : null))

  // Tâches : par identifiant, la plus récente l'emporte
  const sourcesAEnregistrer = new Set()
  for (const x of Array.isArray(b.taches) ? b.taches : []) {
    const cle = cleRG(x?.cle)
    if (!x?.id || !cle || !String(x.titre || '').trim()) continue
    const s = taches.sources[cle]
    if (!s) continue
    // Déjà ailleurs (déplacée sur l'ordinateur) : modifiée là où elle est
    const ou = Object.values(taches.sources).find((y) => y.doc.items.some((t) => t.id === x.id))
    const t = (ou || s).doc.items.find((y) => y.id === x.id)
    const patch = { titre: x.titre.trim(), statut: ['a_faire', 'en_cours', 'fait'].includes(x.statut) ? x.statut : 'a_faire', priorite: [1, 2, 3].includes(x.priorite) ? x.priorite : 2, echeance: /^\d{4}-\d{2}-\d{2}$/.test(x.echeance || '') ? x.echeance : '', notes: String(x.notes || ''), maj: x.le }
    if (!t) {
      s.doc.items.push({ id: x.id, responsable: '', cree: x.le || new Date().toISOString(), faitLe: patch.statut === 'fait' ? x.le : '', origine: 'telephone', ...patch })
      sourcesAEnregistrer.add(cle)
      r.tachesAjoutees++
    } else if (plusRecent(x.le, t.maj || t.faitLe || t.cree)) {
      if (patch.statut !== t.statut) patch.faitLe = patch.statut === 'fait' ? x.le : ''
      Object.assign(t, patch)
      sourcesAEnregistrer.add(ou ? ou.cle : cle)
      r.tachesMaj++
    }
  }
  for (const cle of sourcesAEnregistrer) {
    const s = taches.sources[cle]
    const res = cle === 'general' ? await api.saveGlobal('taches', JSON.parse(JSON.stringify(s.doc))) : await api.saveFichier(cle, 'taches', JSON.parse(JSON.stringify(s.doc)))
    s.doc.rev = res.rev
  }

  // Notes
  const collections = new Set()
  for (const x of Array.isArray(b.notes) ? b.notes : []) {
    const cle = cleRG(x?.cle)
    if (!x?.id || !cle || !(String(x.titre || '').trim() || String(x.contenu || '').trim())) continue
    const c = notesDe(cle)
    if (!c.etat.charge) await c.charger()
    const n = c.trouver(x.id)
    const champs = { titre: String(x.titre || '').trim(), contenu: String(x.contenu || ''), modifie: x.le, ...(/^\d{4}-\d{2}-\d{2}$/.test(x.date || '') ? { date: x.date } : {}) }
    if (!n) {
      c.etat.doc.items.push(noteVide({ id: x.id, cree: x.le, origine: 'telephone', ...champs }))
      collections.add(c)
      r.notesAjoutees++
    } else if (plusRecent(x.le, n.modifie || n.cree)) {
      Object.assign(n, champs)
      collections.add(c)
      r.notesMaj++
    }
  }
  for (const c of collections) await c.sauver()
  if (Object.values(r).some(Boolean)) marquerEcriture()
  return r
}

export function resumeBureau(r) {
  const l = []
  if (r.projetsCrees || r.projetsMaj) l.push(`projets : ${r.projetsCrees} créé(s), ${r.projetsMaj} modifié(s)`)
  if (r.tachesAjoutees || r.tachesMaj) l.push(`to-do : ${r.tachesAjoutees} tâche(s) ajoutée(s), ${r.tachesMaj} modifiée(s)`)
  if (r.notesAjoutees || r.notesMaj) l.push(`notes : ${r.notesAjoutees} ajoutée(s), ${r.notesMaj} modifiée(s)`)
  return l
}
