// Types d'événement (profils) d'un projet : types d'ERP qui conviennent, tâches à prévoir.
// À la création du projet, et à chaque enregistrement (type, lieux ou dates changés), RG ajoute à la to-do :
// - les démarches du type d'événement ;
// - pour chaque lieu qui n'est pas un ERP (fiche du lieu), ou dont le type d'ERP ne convient pas au type d'événement,
//   une demande GN 6 ;
// - pour chaque lieu en plein air sur le domaine public (fiche du lieu), une demande d'occupation de l'espace public ;
// - une déclaration de la manifestation si le public attendu dépasse 1 500 personnes (`publicAttendu`).
// Une tâche n'est proposée qu'une fois par projet (`projet.tachesAuto`), même si elle a été supprimée ensuite.
import { NON_ERP } from './annuaire.js'

export const TACHES_TYPES = {
  buvette: {
    titre: 'Demande d\'autorisation de buvette (débit de boissons temporaire)',
    jours: 15,
    notes: 'Mairie, au moins 15 jours avant (Paris : préfecture de police, 3 mois avant). Boissons des groupes 1 et 3 seulement ; sans alcool, pas d\'autorisation. Nombre limité par an et par association (souvent 5, 10 pour une association sportive) : délai et formulaire à vérifier auprès de la commune.',
  },
  declaration: {
    titre: 'Déclaration de la manifestation',
    jours: 30,
    notes: 'Plus de 1 500 personnes : déclaration au maire au moins 1 mois avant (manifestation culturelle ou récréative à but lucratif), ou en préfecture pour un rassemblement festif à caractère musical. Délais propres à chaque département (souvent 2 mois au-delà de 5 000 personnes, avec un dossier de sécurité).',
  },
}
const tache = (k) => ({ ...TACHES_TYPES[k], id: k })

export const PROFILS_DEFAUT = [
  { id: 'spectacle', nom: 'Spectacle / concert', types: ['L', 'CTS', 'PA'], taches: [] },
  { id: 'salon', nom: 'Salon / exposition', types: ['T'], taches: [] },
  { id: 'repas', nom: 'Repas / banquet', types: ['N'], taches: [tache('buvette')] },
  { id: 'bal', nom: 'Bal / soirée dansante', types: ['P'], taches: [tache('buvette')] },
  { id: 'festival', nom: 'Festival / fête', types: ['L', 'PA', 'CTS'], taches: [tache('buvette')] },
]

export const profilsDe = (config) => (config?.profilsEvenement?.length ? config.profilsEvenement : PROFILS_DEFAUT)
export const trouverProfil = (config, id) => profilsDe(config).find((p) => p.id === id) || null

export const pasUnErp = (lieu) => lieu?.erp?.type === NON_ERP

// Le lieu convient-il ? true / false, ou null si on ne sait pas (lieu sans type d'ERP, profil sans types).
// Un lieu qui n'est pas un ERP ne convient jamais (GN 6), quel que soit le type d'événement.
export function lieuConvient(profil, lieu) {
  if (pasUnErp(lieu)) return false
  const types = (profil?.types || []).map((t) => String(t).trim().toUpperCase()).filter(Boolean)
  const erp = lieu?.erp
  if (!types.length || !erp?.type) return null
  return [erp.type, ...(erp.typesAnnexes || [])].some((t) => types.includes(String(t).toUpperCase()))
}

const moinsJours = (jour, n) => {
  const d = new Date(jour + 'T12:00')
  d.setDate(d.getDate() - (Number(n) || 0))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const SOURCE_GN6 = 'Demande d\'autorisation au maire, présentée par l\'exploitant au moins 2 mois avant la manifestation (art. GN 6, modifié par l\'arrêté du 30 octobre 2023), avec une notice de sécurité. Formulaire auprès de la mairie.'
export function tacheGN6(profil, lieu) {
  const pourquoi = pasUnErp(lieu)
    ? `${lieu.nom} n'est pas un établissement recevant du public : l'accueil du public y demande une autorisation d'utilisation exceptionnelle.`
    : `« ${profil.nom} » ne correspond pas au type d'ERP de ${lieu.nom} (type ${[lieu.erp.type, ...(lieu.erp.typesAnnexes || [])].join(', ')}).`
  return { titre: `Demande d'utilisation exceptionnelle des locaux (GN 6) — ${lieu.nom}`, jours: 60, notes: `${pourquoi} ${SOURCE_GN6}` }
}

export const tacheEspacePublic = (lieu) => ({
  titre: `Demande d'occupation de l'espace public — ${lieu.nom}`,
  jours: 30,
  notes: 'Mairie : autorisation d\'occupation temporaire du domaine public (voirie, place, parc). Délai fixé par la commune, à vérifier.',
})

export const SEUIL_DECLARATION = 1500
// Public attendu du projet : jauge attendue saisie dans le projet (lieux sans jauge), sinon jauge de la fiche
// pour un lieu hors ERP ou en plein air. La jauge d'une salle (ERP) ne compte pas : la salle est faite pour.
export function publicAttendu(p, lieux) {
  return lieux.reduce((s, l) => {
    const saisie = Number(p.jauges?.[l.id])
    if (saisie > 0) return s + saisie
    return s + (pasUnErp(l) || l.pleinAir ? Number(l.jauge) || 0 : 0)
  }, 0)
}

// Tâches à ajouter pour le projet p (champs profil, debut, tachesAuto), lieux = objets du répertoire.
// → [{ cle, titre, notes, echeance, priorite }]
export function tachesAAjouter(p, profil, lieux) {
  const deja = new Set(p.tachesAuto || [])
  const echeance = (j) => (p.debut ? moinsJours(p.debut, j) : '')
  const out = []
  const ajouter = (cle, t, priorite) => {
    if (!deja.has(cle) && t.titre) out.push({ cle, titre: t.titre, notes: t.notes || '', echeance: echeance(t.jours), priorite })
  }
  for (const t of profil?.taches || []) ajouter(`profil:${profil.id}:${t.id}`, t, 2)
  for (const l of lieux) {
    if (pasUnErp(l)) ajouter(`gn6:${l.id}`, tacheGN6(profil, l), 1)
    else if (profil && lieuConvient(profil, l) === false) ajouter(`gn6:${profil.id}:${l.id}`, tacheGN6(profil, l), 1)
    if (l.pleinAir && l.domainePublic) ajouter(`public:${l.id}`, tacheEspacePublic(l), 2)
  }
  const n = publicAttendu(p, lieux)
  const dejaDansProfil = (profil?.taches || []).some((t) => t.id === 'declaration')
  if (n > SEUIL_DECLARATION && !dejaDansProfil) {
    const d = TACHES_TYPES.declaration
    ajouter('declaration', { ...d, titre: `${d.titre} (${n.toLocaleString('fr-FR')} personnes attendues)` }, 1)
  }
  return out
}

// Lignes « jours ; titre » (Paramètres) ↔ tâches
export const tachesEnTexte = (taches) => (taches || []).map((t) => `${t.jours ?? ''} ; ${t.titre}`).join('\n')
export function tachesDepuisTexte(texte, anciennes = []) {
  return String(texte || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i) => {
      const m = l.match(/^(\d+)\s*[;|]\s*(.+)$/)
      const titre = (m ? m[2] : l).trim()
      const ancienne = anciennes.find((t) => t.titre === titre)
      return { id: ancienne?.id || 't' + i + '-' + titre.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '').slice(0, 20), titre, jours: m ? Number(m[1]) : 0, notes: ancienne?.notes || '' }
    })
}
