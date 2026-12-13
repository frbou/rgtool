import { lieux, structures, trouverSpectacle } from './annuaire.js'
import { programmationDe } from './programmation.js'
import { chargerCatalogue, materielDe, calculMateriel, reference, nomRef, modeDe, etapesDe, ETAPES, trierParFamille } from './materiel.js'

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
  const calc = calculMateriel({
    spectacles: spectaclesProgrammes(prog),
    ajouts: d.items || [],
    inventaire: lieuDuMateriel(projet, d)?.materiel || [],
    decisions: d.decisions || {},
  })
  return { doc, ...calc }
}

// Partie « matériel » du fichier de la journée envoyé au téléphone (null s'il n'y a rien à pointer)
export async function materielPourTelephone(projet) {
  const { doc, mouv } = await chargerMaterielProjet(projet)
  if (!mouv.length) return null
  const d = doc.etat.doc
  const veh = (id) => (d.vehicules || []).find((v) => v.id === id)?.nom || ''
  return {
    etapes: ETAPES.map(({ v, label }) => ({ v, label })),
    lignes: trierParFamille(mouv, reference).map((m) => {
      const t = d.transport?.[m.cle] || {}
      return {
        cle: m.cle, nom: nomRef(m.refId), famille: reference(m.refId)?.famille || '', qte: m.qte,
        origine: m.origine === 'loc' ? `Location${m.loueurId ? ' · ' + (structures.trouver(m.loueurId)?.nom || '') : ''}` : m.origine === 'cie' ? 'Compagnie' : 'Production',
        etapes: etapesDe(modeDe(m, d.transport || {})), colis: t.colis || '', vehicule: veh(t.vehiculeId),
      }
    }),
    pointages: d.pointages || {},
  }
}
