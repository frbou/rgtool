import { computed, reactive } from 'vue'
import { api } from './api.js'
import { state, isoLocal, ajouterJours } from './state.js'
import { creerCollection } from './collection.js'

// --- Annuaire (global) ---
export const personnes = creerCollection({
  charger: () => api.global('personnes'),
  enregistrer: (d) => api.saveGlobal('personnes', d),
})

// --- Répertoire des lieux (global) ---
export const lieux = creerCollection({
  charger: () => api.global('lieux'),
  enregistrer: (d) => api.saveGlobal('lieux', d),
})

// --- Équipe de chaque projet (une collection par projet, créée à la demande) ---
const equipes = {}
export function equipeDe(projetId) {
  equipes[projetId] ||= creerCollection({
    charger: () => api.fichier(projetId, 'equipe'),
    enregistrer: (d) => api.saveFichier(projetId, 'equipe', d),
  })
  return equipes[projetId]
}

// Affectations de tous les projets (lecture seule, pour les fiches et les alertes).
export const agrege = reactive({ equipes: [], charge: false })
export async function chargerEquipesAgregees() {
  agrege.equipes = await api.agrege('equipe')
  agrege.charge = true
}

// « Accueil » : personnel des lieux (direction technique, accueil, régie du lieu…)
export const CATEGORIES = ['Technique', 'Artistique', 'Production', 'Accueil', 'Autre']
export const STATUTS_PERSONNE = ['Intermittent·e', 'Salarié·e permanent·e', 'Prestataire', 'Bénévole', 'Autre']
export const ETATS_CONTRAT = [
  { v: 'a_faire', label: 'À faire' },
  { v: 'envoye', label: 'Envoyé' },
  { v: 'signe', label: 'Signé' },
]

export function nomComplet(p) {
  if (!p) return 'Personne supprimée'
  return [p.prenom, p.nom].filter(Boolean).join(' ') || 'Sans nom'
}

export function personneVide() {
  return {
    id: '',
    prenom: '',
    nom: '',
    categorie: 'Technique',
    statut: 'Intermittent·e',
    metiers: [],
    niveaux: {}, // niveau par métier : 'occasionnel' (absent = confirmé)
    telephone: '',
    email: '',
    ville: '',
    habilitations: [],
    regimeAlimentaire: '',
    urgence: { nom: '', telephone: '' },
    tarif: { cachetBrut: null, journalierHT: null },
    notes: '',
  }
}

// Niveau d'une personne dans un métier
export const NIVEAUX = [
  { v: 'confirme', label: 'Confirmé·e' },
  { v: 'occasionnel', label: 'Occasionnel·le' },
]
export const niveauMetier = (p, m) => (p?.niveaux?.[m] === 'occasionnel' ? 'occasionnel' : 'confirme')

export function lieuVide() {
  return {
    id: '',
    nom: '',
    adresse: '',
    codePostal: '',
    ville: '',
    gps: '',
    jauge: null,
    acces: '',
    quai: '',
    erp: { type: '', typesAnnexes: [], categorie: '', effectif: null },
    pleinAir: false, // lieu en plein air
    domainePublic: false, // en plein air, sur le domaine public (rue, place, parc municipal) → occupation de l'espace public
    contacts: [],
    materiel: [], // inventaire : [{ refId, qte, note }] (materiel.js)
    notes: '',
  }
}

// --- Classement ERP (établissements recevant du public) ---
export const TYPES_ERP = [
  { code: 'L', libelle: 'Salles d\'audition, de conférences, de réunions, de spectacles ou à usages multiples' },
  { code: 'M', libelle: 'Magasins de vente, centres commerciaux' },
  { code: 'N', libelle: 'Restaurants et débits de boissons' },
  { code: 'O', libelle: 'Hôtels et pensions de famille' },
  { code: 'P', libelle: 'Salles de danse et salles de jeux' },
  { code: 'R', libelle: 'Établissements d\'enseignement, colonies de vacances' },
  { code: 'S', libelle: 'Bibliothèques, centres de documentation' },
  { code: 'T', libelle: 'Salles d\'exposition' },
  { code: 'U', libelle: 'Établissements sanitaires' },
  { code: 'V', libelle: 'Établissements de culte' },
  { code: 'W', libelle: 'Administrations, banques, bureaux' },
  { code: 'X', libelle: 'Établissements sportifs couverts' },
  { code: 'Y', libelle: 'Musées' },
  { code: 'J', libelle: 'Structures d\'accueil pour personnes âgées ou handicapées' },
  { code: 'PA', libelle: 'Établissements de plein air' },
  { code: 'CTS', libelle: 'Chapiteaux, tentes et structures itinérants' },
  { code: 'SG', libelle: 'Structures gonflables' },
  { code: 'PS', libelle: 'Parcs de stationnement couverts' },
  { code: 'GA', libelle: 'Gares' },
  { code: 'OA', libelle: 'Hôtels-restaurants d\'altitude' },
  { code: 'EF', libelle: 'Établissements flottants' },
  { code: 'REF', libelle: 'Refuges de montagne' },
]
export const CATEGORIES_ERP = [
  { v: '1', label: '1re catégorie', detail: '> 1 500 pers.' },
  { v: '2', label: '2e catégorie', detail: '701 à 1 500' },
  { v: '3', label: '3e catégorie', detail: '301 à 700' },
  { v: '4', label: '4e catégorie', detail: '≤ 300' },
  { v: '5', label: '5e catégorie', detail: 'sous le seuil du type' },
]
// Lieu qui n'est pas un ERP (local, entrepôt, terrain…) : y accueillir du public demande une autorisation (GN 6)
export const NON_ERP = 'aucun'
export const libelleTypeErp = (code) => TYPES_ERP.find((t) => t.code === code)?.libelle || ''
// Catégorie indiquée par l'effectif total admissible (public + personnel).
// En dessous de 301 personnes, 4e ou 5e selon le seuil propre au type : RG ne tranche pas.
export function categorieSelonEffectif(n) {
  n = Number(n)
  if (!n) return ''
  if (n > 1500) return '1'
  if (n > 700) return '2'
  if (n > 300) return '3'
  return '4-5'
}
// « ERP type L (+ N), 3e catégorie »
export function resumeErp(erp) {
  if (erp?.type === NON_ERP) return 'Pas un ERP'
  if (!erp?.type && !erp?.categorie) return ''
  const types = erp.type ? `type ${erp.type}${erp.typesAnnexes?.length ? ' (+ ' + erp.typesAnnexes.join(', ') + ')' : ''}` : ''
  const cat = CATEGORIES_ERP.find((c) => c.v === erp.categorie)?.label || ''
  return ['ERP', [types, cat].filter(Boolean).join(', ')].join(' ')
}

// État d'une habilitation : expirée, expire bientôt (délai des paramètres), ou valide.
export function etatHabilitation(h) {
  if (!h?.expiration) return 'ok'
  const auj = isoLocal()
  const delai = state.config?.regles?.alerteHabilitationJours ?? 60
  if (h.expiration < auj) return 'expiree'
  if (h.expiration <= ajouterJours(auj, delai)) return 'bientot'
  return 'ok'
}

export const alertesHabilitations = computed(() => {
  const out = []
  for (const p of personnes.etat.doc.items) {
    for (const h of p.habilitations || []) {
      const e = etatHabilitation(h)
      if (e !== 'ok') out.push({ personne: p, habilitation: h, etat: e })
    }
  }
  return out.sort((a, b) => a.habilitation.expiration.localeCompare(b.habilitation.expiration))
})

// Alerte administrative d'une affectation : contrat non signé ou DPAE non faite
// alors que la première convocation approche (délai des paramètres).
export function alerteAdmin(aff, projet) {
  const debut = aff.debut || projet?.debut
  if (!debut) return null
  const manque = []
  if (aff.contrat !== 'signe') manque.push('contrat')
  if (!aff.dpae) manque.push('DPAE')
  if (!manque.length) return null
  const delai = state.config?.regles?.alerteAdministratifJours ?? 7
  const auj = isoLocal()
  const fin = aff.fin || projet?.fin || debut
  if (fin < auj) return null // période passée : plus d'alerte
  if (debut > ajouterJours(auj, delai)) return null
  return { manque, retard: debut <= auj }
}

export function totalCachets(aff) {
  let nombre = 0
  let brut = 0
  for (const c of aff.cachets || []) {
    const n = Number(c.nombre) || 0
    nombre += n
    brut += n * (Number(c.montantBrut) || 0)
  }
  return { nombre, brut }
}

export const euros = (n) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(n || 0)

// Contacts d'un lieu, résolus depuis l'annuaire.
// Format : { personneId, fonction } ; les anciens contacts saisis en texte
// ({ nom, fonction, telephone, email }) restent lisibles.
export function contactsLieu(l) {
  return (l?.contacts || []).map((c) => {
    if (!c.personneId) return { ...c, ancien: true }
    const p = personnes.trouver(c.personneId)
    return { personneId: c.personneId, fonction: c.fonction, nom: nomComplet(p), telephone: p?.telephone || '', email: p?.email || '', manquant: !p }
  })
}

// --- Compagnies, groupes, artistes (global) ---
// structure : { id, nom, type, discipline, ville, siteWeb, licence,
//   membres: [{ personneId, role, fonctions, contact }], accueil: { loges, catering, besoins },
//   ficheTechnique, notes, effectifScene (nombre de personnes sur scène) }
// membre.role : rôle dans les spectacles (proposé par défaut dans la distribution) ;
// membre.fonctions : fonctions de préparation (interlocuteur production, régie générale…), cumulables.
// Personne « hors répertoire » : personne.compagnie = id de la structure ; sa fiche (chiffrée
// comme les autres) n'apparaît que dans la compagnie, pas dans le Répertoire ni les listes de choix.
export const structures = creerCollection({
  charger: () => api.global('structures'),
  enregistrer: (d) => api.saveGlobal('structures', d),
})
export const TYPES_STRUCTURE = ['Compagnie', 'Groupe', 'Artiste solo', 'Collectif', 'Ensemble', 'Orchestre', 'Loueur / prestataire', 'Autre']
export const DISCIPLINES = ['Théâtre', 'Musique', 'Danse', 'Cirque', 'Arts de la rue', 'Marionnette', 'Jeune public', 'Pluridisciplinaire', 'Autre']
export const ROLES_STRUCTURE = [
  'Artiste', 'Musicien·ne', 'Comédien·ne', 'Danseur·euse', 'Direction artistique', 'Mise en scène',
  'Régie générale', 'Régie son', 'Régie lumière', 'Régie plateau', 'Tour manager', 'Administration', 'Production', 'Diffusion', 'Autre',
]
export const FONCTIONS_PREPARATION = ['Production', 'Régie générale', 'Diffusion', 'Administration', 'Tour manager', 'Direction artistique', 'Communication']
// Rôle et fonctions d'un membre (anciennes fiches : la production ou la régie générale était le rôle)
export const fonctionsMembre = (m) => [...new Set([...(m?.fonctions || []), m?.role].filter(Boolean))]
export const horsRepertoire = (p) => !!p?.compagnie
export function structureVide() {
  return {
    id: '', nom: '', type: 'Compagnie', discipline: 'Théâtre', ville: '', siteWeb: '', licence: '', effectifScene: null,
    membres: [], accueil: { loges: '', catering: '', besoins: '' }, ficheTechnique: '', notes: '',
  }
}
export const membresIds = (s) => (s?.membres || []).map((m) => m.personneId)
export const structuresDe = (pid) => structures.etat.doc.items.filter((s) => membresIds(s).includes(pid))
export const nomStructure = (id) => structures.trouver(id)?.nom || 'Compagnie supprimée'
// Rôle dans la structure → catégorie de l'annuaire proposée
export const categorieDuRole = (r) =>
  ['Artiste', 'Musicien·ne', 'Comédien·ne', 'Danseur·euse', 'Direction artistique', 'Mise en scène'].includes(r)
    ? 'Artistique'
    : ['Régie générale', 'Régie son', 'Régie lumière', 'Régie plateau'].includes(r)
      ? 'Technique'
      : 'Production'

// --- Spectacles (rangés dans leur compagnie : structure.spectacles) ---
// spectacle : { id, titre, genre, statut, creation, duree (min), entracte (min), jauge, publicCible, ageMin,
//   distribution: [{ personneId, role }], plateau: { ouverture, profondeur, hauteur },
//   montage: { heures, demontage, services }, besoinsTech, notes }
export const STATUTS_SPECTACLE = ['En création', 'En tournée', 'En répertoire', 'Archivé']
export function spectacleVide() {
  return {
    id: '', titre: '', genre: '', statut: 'En tournée', creation: '', duree: null, entracte: null, jauge: null,
    publicCible: 'Tout public', ageMin: null, effectifScene: null, distribution: [],
    plateau: { ouverture: null, profondeur: null, hauteur: null },
    montage: { heures: null, demontage: null, services: '' }, besoinsTech: '', notes: '',
    materiel: [], // fiche technique : [{ refId, qte, fournit 'cie' | 'accueil', note }] (materiel.js)
  }
}
// Nombre de personnes sur scène : celui du spectacle, sinon celui de la compagnie (un groupe de 45
// musiciens peut n'avoir que 2 fiches dans RG)
export const effectifScene = (sp, st) => Number(sp?.effectifScene) || Number(st?.effectifScene) || null
export const tousSpectacles = computed(() =>
  structures.etat.doc.items.flatMap((st) => (st.spectacles || []).map((sp) => ({ sp, st }))),
)
export const trouverSpectacle = (id) => tousSpectacles.value.find((x) => x.sp.id === id) || null
export const titreSpectacle = (id) => trouverSpectacle(id)?.sp.titre || 'Spectacle supprimé'
export const fmtDuree = (min) => {
  if (!min) return ''
  const h = Math.floor(min / 60)
  const m = min % 60
  return h ? `${h} h${m ? ' ' + String(m).padStart(2, '0') : ''}` : `${m} min`
}
