// Phases d'un projet : étude, préparation, production / exploitation, bilan.
// config.phasesProjet [{ id, nom }] (Paramètres) ; les 4 identifiants de base servent aussi aux groupes
// d'onglets du projet. Une tâche porte `phase` (id) et `duree` (jours) ; sans phase : préparation.
export const PHASES_DEFAUT = [
  { id: 'etude', nom: 'Étude' },
  { id: 'preparation', nom: 'Préparation' },
  { id: 'exploitation', nom: 'Production / exploitation' },
  { id: 'bilan', nom: 'Bilan' },
]
export const PHASE_PAR_DEFAUT = 'preparation'
export const phasesDe = (config) => {
  const l = (config?.phasesProjet || []).filter((p) => p?.id && p.nom)
  // les 4 phases de base restent toujours présentes (onglets du projet)
  const base = PHASES_DEFAUT.map((d) => l.find((p) => p.id === d.id) || d)
  return [...base, ...l.filter((p) => !PHASES_DEFAUT.some((d) => d.id === p.id))]
}
export const phaseDe = (t, config) => {
  const ids = phasesDe(config).map((p) => p.id)
  return ids.includes(t?.phase) ? t.phase : PHASE_PAR_DEFAUT
}
export const nomPhase = (id, config) => phasesDe(config).find((p) => p.id === id)?.nom || id
