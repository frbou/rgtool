import { lieux, structures, trouverSpectacle } from './annuaire.js'
import { programmationDe } from './programmation.js'
import { nouvelId } from './collection.js'
import { journalDe } from './journal.js'
import { chargerCatalogue, materielDe, calculMateriel, reference, nomRef, etapesFlux, migrerMateriel, ETAPES, etatPointage, texteEcart, trierParFamille } from './materiel.js'

// Matériel d'un projet hors de l'onglet Matériel (fichier du téléphone pour Jour J)
export const spectaclesProgrammes = (prog) =>
  prog.etat.doc.items.filter((x) => x.statut !== 'Annulé').map((x) => trouverSpectacle(x.spectacleId)?.sp).filter(Boolean)
export const lieuDuMateriel = (projet, doc) => lieux.trouver(doc.lieuId || (projet.lieux || [])[0] || '')

export async function chargerMaterielProjet(projet) {
  const doc = materielDe(projet.id)
  const prog = programmationDe(projet.id)
  await Promise.all([
    chargerCatalogue(),
    doc.etat.charge ? null : doc.charger(),
    prog.etat.charge ? null : prog.charger(),
    lieux.etat.charge ? null : lieux.charger(),
    structures.etat.charge ? null : structures.charger(),
  ])
  const d = doc.etat.doc
  if (migrerMateriel(d)) await doc.sauver()
  const calc = calculMateriel({
    spectacles: spectaclesProgrammes(prog),
    ajouts: d.items || [],
    inventaire: lieuDuMateriel(projet, d)?.materiel || [],
    decisions: d.decisions || {},
  })
  return { doc, ...calc }
}

// Partie « matériel » du fichier de la journée envoyé au téléphone (null s'il n'y a rien à pointer)
// lignes : groupe = loueur (locations) ou véhicule (notre matériel), triées par groupe puis colis et famille
export async function materielPourTelephone(projet) {
  const { doc, mouv } = await chargerMaterielProjet(projet)
  if (!mouv.length) return null
  const d = doc.etat.doc
  const veh = (id) => (d.vehicules || []).find((v) => v.id === id)?.nom || ''
  const loueur = (id) => (id ? structures.trouver(id)?.nom || 'Loueur' : 'Loueur à choisir')
  const lignes = trierParFamille(mouv, reference).map((m) => {
    const t = d.transport?.[m.cle] || {}
    const loc = m.origine === 'loc'
    return {
      cle: m.cle, nom: nomRef(m.refId), famille: reference(m.refId)?.famille || '', qte: m.qte,
      groupe: loc ? `Location · ${loueur(m.loueurId)}` : `Notre matériel · ${veh(t.vehiculeId) || 'sans véhicule'}`,
      origine: loc ? `Location · ${loueur(m.loueurId)}` : 'Notre matériel',
      etapes: etapesFlux(m.origine), colis: loc ? '' : t.colis || '', vehicule: loc ? '' : veh(t.vehiculeId),
    }
  })
  lignes.sort((a, b) => a.groupe.localeCompare(b.groupe, 'fr') || a.colis.localeCompare(b.colis, 'fr'))
  return {
    etapes: ETAPES.map(({ v, telephone }) => ({ v, label: telephone })),
    lignes,
    pointages: d.pointages || {},
    annules: d.annules || {},
  }
}

// Écarts d'une étape → main courante du projet (incident) ; lignes : celles à examiner
export async function ecartsVersMainCourante(projet, pointages, etape, lignes) {
  const ecarts = lignes.map((m) => ({ m, e: etatPointage(m, pointages, etape) })).filter((x) => x.e.etat === 'manquant' || x.e.etat === 'abime')
  if (!ecarts.length) return 0
  const j = journalDe(projet.id)
  await j.charger()
  const libelle = ETAPES.find((e) => e.v === etape)?.telephone || etape
  const now = new Date()
  const p2 = (n) => String(n).padStart(2, '0')
  j.etat.doc.items.push({
    id: nouvelId('jrn'),
    quand: `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}T${p2(now.getHours())}:${p2(now.getMinutes())}`,
    service: 'Général',
    severite: 'incident',
    texte: `Matériel — ${libelle} : ` + ecarts.map(({ m, e }) => texteEcart(nomRef(m.refId), e)).join(' ; '),
    cree: now.toISOString(),
  })
  await j.sauver()
  return ecarts.length
}
