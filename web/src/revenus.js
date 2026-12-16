import { api } from './api.js'
import { creerCollection, nouvelId } from './collection.js'
import { state, isoLocal, ajouterJours, toast } from './state.js'
import { agrege } from './annuaire.js'
import { employeurDuProjet, intermittence, reglages as reglagesInt, elementsComptes, heuresEntre, heuresPeriode, finDe, ajouterMois } from './intermittence.js'

// Revenus du mois (Bureau → Revenus) : salaires d'intermittent (contrats saisis
// et heures des projets RG), allocations estimées, auto-entreprise.
// revenus.json : { items: [recette], reglages: { aj, cotisationsSalariales, tauxCotisations } }
// (ancien réglage tauxNet = « net / brut en % », souvent saisi comme un taux de
// cotisations : repris en cotisationsSalariales, voir reglagesRevenus)
// recette : { id, date, client, libelle, montant (chiffre d'affaires encaissé), heures (facturation à l'heure), notes }
// reglages.calculAE : 'ca' (défaut : CA après abattement ÷ SMIC) | 'heures' (heures facturées, prises telles quelles)
// Taux horaires bruts par employeur et par fonction : intermittence.json
//   « tauxHoraires » { [employeur]: { [fonction]: € brut / h } }
export const revenus = creerCollection({
  charger: () => api.global('revenus'),
  enregistrer: (d) => api.saveGlobal('revenus', d),
})
export function reglagesRevenus() {
  const r = { ...(revenus.etat.doc.reglages || {}) }
  if (r.cotisationsSalariales === undefined && Number(r.tauxNet) > 0) {
    // < 50 % : c'était un taux de cotisations ; sinon un vrai rapport net / brut
    r.cotisationsSalariales = Number(r.tauxNet) < 50 ? Number(r.tauxNet) : Math.round((100 - Number(r.tauxNet)) * 10) / 10
  }
  delete r.tauxNet
  return r
}
export const recetteVide = (champs = {}) => ({ id: nouvelId('rec'), date: isoLocal(), client: '', libelle: '', montant: '', heures: '', notes: '', ...champs })

// --- Taux horaires bruts ---
export const tauxHoraires = () => intermittence.etat.doc.tauxHoraires || {}
export function tauxHoraire(employeur, fonction) {
  const t = tauxHoraires()[(employeur || '').trim()] || {}
  const v = t[(fonction || '').trim()]
  return Number(v) > 0 ? Number(v) : 0
}
export async function reglerTaux(employeur, fonction, taux) {
  const tout = { ...tauxHoraires() }
  const e = (employeur || '').trim()
  const f = (fonction || '').trim()
  if (!e || !f) return
  const t = { ...(tout[e] || {}) }
  if (taux === '' || taux === null || !(Number(taux) >= 0)) delete t[f]
  else t[f] = Number(taux)
  if (Object.keys(t).length) tout[e] = t
  else delete tout[e]
  intermittence.etat.doc.tauxHoraires = tout
  if (t[f] !== undefined) intermittence.etat.doc.tauxMasques = masques().filter((x) => x !== e && x !== `${e}|${f}`)
  await intermittence.sauver()
}

// Employeurs et fonctions retirés de la liste des taux (ils viennent sinon des
// contrats et des projets) : intermittence.json « tauxMasques » ['employeur', 'employeur|fonction']
const masques = () => intermittence.etat.doc.tauxMasques || []
// Supprime un taux (fonction) ou tous les taux d'un employeur, annulable 8 s
export async function supprimerTaux(employeur, fonction = '') {
  const doc = intermittence.etat.doc
  const avant = { taux: JSON.parse(JSON.stringify(tauxHoraires())), masques: [...masques()] }
  const tout = { ...tauxHoraires() }
  if (fonction) {
    const t = { ...(tout[employeur] || {}) }
    delete t[fonction]
    if (Object.keys(t).length) tout[employeur] = t
    else delete tout[employeur]
  } else delete tout[employeur]
  doc.tauxHoraires = tout
  doc.tauxMasques = [...new Set([...masques(), fonction ? `${employeur}|${fonction}` : employeur])]
  await intermittence.sauver()
  toast(fonction ? `Taux « ${fonction} » de ${employeur} supprimé` : `Employeur « ${employeur} » retiré des taux`, '', {
    label: 'Annuler',
    fn: async () => {
      doc.tauxHoraires = avant.taux
      doc.tauxMasques = avant.masques
      await intermittence.sauver()
    },
  })
}

// Fonction tenue sur un projet RG : celle de mon affectation dans l'équipe,
// sinon la fonction de l'identité (Paramètres).
export function maFonctionProjet(projetId) {
  const pid = reglagesInt().personneId
  const src = (agrege.equipes || []).find((s) => s.cle === projetId)
  const a = (src?.doc?.items || []).find((x) => x.personneId === pid)
  return a?.fonction || state.config?.identite?.fonction || ''
}
const employeurProjet = (projetId) => employeurDuProjet(state.projets.find((x) => x.id === projetId))

// Brut d'une période de contrat : saisi (AEM), sinon heures × taux de l'employeur
export function brutContrat(x) {
  if (Number(x.brut) > 0) return { montant: Number(x.brut), estime: false }
  const employeur = x.virtuel ? employeurProjet(x.projetId) : x.employeur
  const fonction = x.virtuel ? maFonctionProjet(x.projetId) : x.fonction
  const t = tauxHoraire(employeur, fonction)
  return t ? { montant: heuresPeriode(x) * t, estime: true } : { montant: 0, estime: true, sansTaux: true }
}

// --- Jours non indemnisables (annexe 8, techniciens) ---
// Heures travaillées du mois × 1,4 ÷ 8, nombre entier (arrondi à l'inférieur),
// au plus le nombre de jours du mois. Règle à vérifier auprès de France Travail spectacle.
export const COEF_JNI = 1.4
export const DIVISEUR_JNI = 8
// À partir de 26 jours de travail dans le mois (heures ÷ 8), aucune indemnisation (annexe 8, art. 30).
export const JOURS_TRAVAIL_SANS_INDEMNISATION = 26
export function joursNonIndemnises(h, joursMois) {
  if (h / DIVISEUR_JNI >= JOURS_TRAVAIL_SANS_INDEMNISATION) return joursMois
  return Math.min(joursMois, Math.floor((h * COEF_JNI) / DIVISEUR_JNI + 1e-9))
}

// Auto-entreprise : le chiffre d'affaires, après l'abattement forfaitaire du
// micro-régime, est converti en heures au SMIC horaire brut, puis ajouté aux
// heures salariées du mois. Valeurs réglables (à vérifier auprès de France Travail).
export const ABATTEMENTS_AE = [
  { v: 34, label: 'Prestations de services BNC (libéral) — abattement 34 %' },
  { v: 50, label: 'Prestations de services BIC — abattement 50 %' },
  { v: 71, label: 'Vente de marchandises — abattement 71 %' },
]
export const SMIC_HORAIRE_DEFAUT = 12.02
export function heuresAE(ca, r = reglagesRevenus()) {
  const abatt = r.abattementAE === undefined || r.abattementAE === '' ? 34 : Number(r.abattementAE)
  const smic = Number(r.smicHoraire) > 0 ? Number(r.smicHoraire) : SMIC_HORAIRE_DEFAUT
  return ((Number(ca) || 0) * (1 - abatt / 100)) / smic
}

// Deux façons de compter les heures de l'auto-entreprise :
// - 'ca' : chiffre d'affaires après abattement ÷ SMIC horaire (heuresAE) ;
// - 'heures' : facturation à l'heure, France Travail retient directement les heures facturées.
//   Une recette sans heures indiquées est comptée au chiffre d'affaires (et signalée).
export const CALCULS_AE = [
  { v: 'ca', label: "Sur le chiffre d'affaires (CA après abattement ÷ SMIC)" },
  { v: 'heures', label: "Facturation à l'heure (heures facturées)" },
]
export function heuresAutoEntreprise(recettes, r = reglagesRevenus()) {
  const ca = recettes.reduce((t, x) => t + (Number(x.montant) || 0), 0)
  if (r.calculAE !== 'heures') return { heures: heuresAE(ca, r), mode: 'ca', sansHeures: 0 }
  let h = 0
  let caSans = 0
  let sansHeures = 0
  for (const x of recettes) {
    if (Number(x.heures) > 0) h += Number(x.heures)
    else if (Number(x.montant) > 0) {
      caSans += Number(x.montant)
      sansHeures++
    }
  }
  return { heures: h + heuresAE(caSans, r), mode: 'heures', sansHeures }
}

const finDuMois = (m) => ajouterJours(ajouterMois(m + '-01', 1), -1)
export const joursDuMois = (m) => Number(finDuMois(m).slice(8, 10))

// Bilan d'un mois 'AAAA-MM'
export function revenusMois(m) {
  const du = m + '-01'
  const au = finDuMois(m)
  const nbJours = joursDuMois(m)
  const lignes = []
  for (const x of elementsComptes()) {
    if (x.type !== 'contrat' || !x.debut) continue
    const h = heuresEntre(x, du, au)
    if (h <= 0) continue
    const total = heuresPeriode(x)
    const b = brutContrat(x)
    lignes.push({
      x,
      employeur: x.virtuel ? employeurProjet(x.projetId) : x.employeur,
      fonction: x.virtuel ? maFonctionProjet(x.projetId) : x.fonction,
      debut: x.debut,
      fin: finDe(x),
      heures: h,
      brut: total ? (b.montant * h) / total : 0,
      estime: b.estime,
      sansTaux: !!b.sansTaux,
      virtuel: !!x.virtuel,
      projetId: x.projetId || '',
    })
  }
  // Heures des projets : regroupées par projet (une ligne par jour sinon)
  const groupees = []
  for (const l of lignes.sort((a, b) => a.debut.localeCompare(b.debut))) {
    const g = l.virtuel && groupees.find((y) => y.virtuel && y.projetId === l.projetId)
    if (g) {
      g.fin = l.fin > g.fin ? l.fin : g.fin
      g.heures += l.heures
      g.brut += l.brut
      g.sansTaux = g.sansTaux || l.sansTaux
    } else groupees.push({ ...l })
  }
  const heures = groupees.reduce((t, l) => t + l.heures, 0)
  const brut = groupees.reduce((t, l) => t + l.brut, 0)
  const r = reglagesRevenus()
  const cotisSal = Number(r.cotisationsSalariales) > 0 ? Number(r.cotisationsSalariales) / 100 : 0
  const tauxNet = cotisSal ? 1 - cotisSal : 0
  const recettes = (revenus.etat.doc.items || []).filter((x) => x.date?.startsWith(m)).sort((a, b) => a.date.localeCompare(b.date))
  const ca = recettes.reduce((t, x) => t + (Number(x.montant) || 0), 0)
  const hAEcalc = heuresAutoEntreprise(recettes, r)
  const hAE = hAEcalc.heures
  const jni = joursNonIndemnises(heures + hAE, nbJours)
  const jniSalaires = joursNonIndemnises(heures, nbJours)
  const joursIndemnisables = nbJours - jni
  const aj = Number(r.aj) > 0 ? Number(r.aj) : 0
  const allocations = aj * joursIndemnisables
  const tauxCotis = Number(r.tauxCotisations) > 0 ? Number(r.tauxCotisations) / 100 : 0
  const salaires = tauxNet ? brut * tauxNet : brut
  const ae = ca * (1 - tauxCotis)
  return {
    mois: m, du, au, nbJours, lignes: groupees, heures, brut,
    salairesNet: tauxNet ? brut * tauxNet : null,
    estime: groupees.some((l) => l.estime), sansTaux: groupees.some((l) => l.sansTaux),
    jni, jniSalaires, heuresAE: hAE, modeAE: hAEcalc.mode, recettesSansHeures: hAEcalc.sansHeures, joursIndemnisables, aj, allocations,
    recettes, ca, aeNet: tauxCotis ? ae : null,
    // Revenu global : salaires (net si le taux est réglé, sinon brut) + allocations + auto-entreprise (après cotisations si réglé)
    total: salaires + allocations + ae,
    totalNet: !!tauxNet,
  }
}

// Employeurs connus : contrats saisis, projets RG où je suis convoqué, taux déjà réglés
export function employeursConnus(projetsRG) {
  const m = new Map()
  const ajouter = (e, f) => {
    e = (e || '').trim()
    if (!e) return
    if (!m.has(e)) m.set(e, new Set())
    if ((f || '').trim()) m.get(e).add(f.trim())
  }
  for (const x of intermittence.etat.doc.items) if (x.type === 'contrat') ajouter(x.employeur, x.fonction)
  for (const p of projetsRG || []) ajouter(p.employeur, maFonctionProjet(p.projetId))
  for (const [e, t] of Object.entries(tauxHoraires())) for (const f of Object.keys(t)) ajouter(e, f)
  const caches = new Set(masques())
  return [...m]
    .filter(([nom]) => !caches.has(nom) || Object.keys(tauxHoraires()[nom] || {}).length)
    .map(([nom, fs]) => ({ nom, fonctions: [...fs].filter((f) => !caches.has(`${nom}|${f}`) || tauxHoraire(nom, f)).sort((a, b) => a.localeCompare(b, 'fr')) }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
}
