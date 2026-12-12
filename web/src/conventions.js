import { state } from './state.js'
import { lieux } from './annuaire.js'

// Conventions collectives : chaque lieu peut en indiquer une (lieu.convention), chaque
// projet aussi (projet.convention, prioritaire) ; sinon s'appliquent les règles générales
// (Paramètres → Règles de temps de travail). Les seuils sont modifiables dans Paramètres
// (config.conventions) ; ceux proposés ici sont À VÉRIFIER dans le texte de la convention.
// Juridiquement, la convention est celle de l'employeur (souvent le lieu, pas toujours).
const MONTAGE = ['Montage', 'Démontage']
export const CONVENTIONS_PROPOSEES = [
  {
    id: 'idcc3090',
    nom: 'Spectacle vivant privé (IDCC 3090)',
    note: 'Seuils variables selon l’annexe : annexe II (variétés, musiques actuelles) et tournées permettent 12 h et un repos de 9 h en montage/démontage, à activer ici si besoin.',
    regles: { reposQuotidienHeures: 11, reposReduitHeures: 0, typesReposReduit: [], dureeMaxJourHeures: 10, dureeMaxDerogationHeures: 0, typesDureeDerogation: [], amplitudeMaxHeures: 0, dureeMaxSemaineHeures: 48, moyenneSemaineHeures: 44, moyenneSemaineNb: 12, pauseApresHeures: 6, pauseMinutes: 20 },
  },
  {
    id: 'idcc1285',
    nom: 'Entreprises artistiques et culturelles – CCNEAC (IDCC 1285)',
    note: '12 h en montage, démontage, tournée, festival et 15 jours avant une première ; repos réduit à 9 h avec récupération.',
    regles: { reposQuotidienHeures: 11, reposReduitHeures: 9, typesReposReduit: [...MONTAGE, 'Répétition'], dureeMaxJourHeures: 10, dureeMaxDerogationHeures: 12, typesDureeDerogation: [...MONTAGE], amplitudeMaxHeures: 0, dureeMaxSemaineHeures: 48, moyenneSemaineHeures: 44, moyenneSemaineNb: 12, pauseApresHeures: 6, pauseMinutes: 20 },
  },
  {
    id: 'idcc2717',
    nom: 'Prestataires techniques – ETSCE (IDCC 2717)',
    note: '12 h et repos réduit à 9 h (2 fois par semaine au plus) pour certains personnels (art. 5.5) ; durée hebdomadaire à vérifier.',
    regles: { reposQuotidienHeures: 11, reposReduitHeures: 9, typesReposReduit: [...MONTAGE], dureeMaxJourHeures: 10, dureeMaxDerogationHeures: 12, typesDureeDerogation: [...MONTAGE], amplitudeMaxHeures: 0, dureeMaxSemaineHeures: 48, moyenneSemaineHeures: 44, moyenneSemaineNb: 12, pauseApresHeures: 6, pauseMinutes: 20 },
  },
  {
    id: 'fpt',
    nom: 'Fonction publique territoriale (régie municipale)',
    note: 'Garanties minimales (décret 2000-815) : 10 h par jour, amplitude 12 h, repos 11 h, 48 h par semaine, 44 h en moyenne sur 12 semaines, 20 min de pause après 6 h.',
    regles: { reposQuotidienHeures: 11, reposReduitHeures: 0, typesReposReduit: [], dureeMaxJourHeures: 10, dureeMaxDerogationHeures: 0, typesDureeDerogation: [], amplitudeMaxHeures: 12, dureeMaxSemaineHeures: 48, moyenneSemaineHeures: 44, moyenneSemaineNb: 12, pauseApresHeures: 6, pauseMinutes: 20 },
  },
]

// Conventions disponibles : réglages enregistrés (Paramètres), sinon les propositions.
export const listeConventions = () => state.config?.conventions || CONVENTIONS_PROPOSEES
export const trouverConvention = (id) => (id ? listeConventions().find((c) => c.id === id) : null)

// Convention d'un projet : la sienne, sinon celle de son premier lieu qui en a une.
// Renvoie { convention, origine: 'projet' | 'lieu' | '' , lieu }.
export function conventionDuProjet(p, trouverLieu = (id) => lieux.trouver(id)) {
  if (!p) return { convention: null, origine: '' }
  const c = trouverConvention(p.convention)
  if (c) return { convention: c, origine: 'projet' }
  for (const id of p.lieux || []) {
    const l = trouverLieu(id)
    const cl = trouverConvention(l?.convention)
    if (cl) return { convention: cl, origine: 'lieu', lieu: l }
  }
  return { convention: null, origine: '' }
}

// Règles applicables à un projet : règles générales complétées par sa convention.
export function reglesProjet(projetId, base = state.config?.regles || {}) {
  const p = (state.projets || []).find((x) => x.id === projetId)
  const c = conventionDuProjet(p).convention
  return c ? { ...base, ...c.regles } : base
}

// Plusieurs projets le même jour (deux employeurs) : on retient le plus strict.
export function plusStricte(liste) {
  const l = liste.filter(Boolean)
  if (l.length <= 1) return l[0] || {}
  const nb = (r, k, d) => (r[k] === undefined || r[k] === null || r[k] === '' ? d : Number(r[k]) || 0)
  const minPositif = (k) => (l.some((r) => !nb(r, k, 0)) ? 0 : Math.min(...l.map((r) => nb(r, k, 0))))
  const inter = (k) => (l[0][k] || []).filter((t) => l.every((r) => (r[k] || []).includes(t)))
  const ampl = l.map((r) => nb(r, 'amplitudeMaxHeures', 0)).filter((v) => v > 0)
  return {
    ...l[0],
    reposQuotidienHeures: Math.max(...l.map((r) => nb(r, 'reposQuotidienHeures', 11))),
    dureeMaxJourHeures: Math.min(...l.map((r) => nb(r, 'dureeMaxJourHeures', 10) || 10)),
    reposReduitHeures: l.some((r) => !nb(r, 'reposReduitHeures', 0)) ? 0 : Math.max(...l.map((r) => nb(r, 'reposReduitHeures', 0))),
    dureeMaxDerogationHeures: minPositif('dureeMaxDerogationHeures'),
    typesReposReduit: inter('typesReposReduit'),
    typesDureeDerogation: inter('typesDureeDerogation'),
    amplitudeMaxHeures: ampl.length ? Math.min(...ampl) : 0,
    pauseApresHeures: (() => {
      const v = l.map((r) => nb(r, 'pauseApresHeures', 6)).filter((x) => x > 0)
      return v.length ? Math.min(...v) : 0
    })(),
    pauseMinutes: Math.max(...l.map((r) => nb(r, 'pauseMinutes', 20))),
  }
}
