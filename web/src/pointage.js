import { reactive } from 'vue'
import { api } from './api.js'
import { creerCollection } from './collection.js'
import { horsTravail, heures } from './planning.js'

// Plage d'heures réellement travaillées (personnel embauché uniquement) :
// { id, personneId, debut: 'AAAA-MM-JJTHH:MM', fin: idem, pauseMin, evenementId, note }
// Le jour de rattachement est celui du début (comme pour les contrôles du planning).

const pointages = {}
export function pointageDe(projetId) {
  pointages[projetId] ||= creerCollection({
    charger: () => api.fichier(projetId, 'pointage'),
    enregistrer: (d) => api.saveFichier(projetId, 'pointage', d),
    memoriserSuppressions: true, // ne pas réimporter depuis l'iPhone ce qui a été supprimé ici
  })
  return pointages[projetId]
}

export const agregePointage = reactive({ sources: [], charge: false })
export async function chargerPointagesAgreges() {
  agregePointage.sources = await api.agrege('pointage')
  agregePointage.charge = true
}

export const jourDe = (x) => x.debut.slice(0, 10)
export const dureePlage = (x) => (x.debut && x.fin && x.fin > x.debut ? heures(x.debut, x.fin) - (Number(x.pauseMin) || 0) / 60 : 0)

// Plages converties en « événements » pour réutiliser calculerControles.
export const versEvenements = (items) =>
  items.filter((x) => x.debut && x.fin).map((x) => ({ id: x.id, type: 'Pointage', titre: 'Pointage', debut: x.debut, fin: x.fin, pauseMin: x.pauseMin, convoques: [x.personneId] }))

// Heures prévues par le planning, par personne et par jour (hors repas).
// Map 'pid|jour' → { pid, jour, h, evenements: [e] }
export function prevuParJour(planningItems, ids) {
  const m = new Map()
  for (const e of planningItems || []) {
    if (!e.debut || !e.fin || e.fin <= e.debut || horsTravail(e)) continue
    const jour = e.debut.slice(0, 10)
    for (const pid of e.convoques || []) {
      if (ids && !ids.has(pid)) continue
      const k = pid + '|' + jour
      if (!m.has(k)) m.set(k, { pid, jour, h: 0, evenements: [] })
      const x = m.get(k)
      x.h += heures(e.debut, e.fin)
      x.evenements.push(e)
    }
  }
  for (const x of m.values()) x.evenements.sort((a, b) => a.debut.localeCompare(b.debut))
  return m
}

// Heure de fin saisie (HH:MM) → ISO ; avant le début = le lendemain.
export function finDepuisHeure(debutIso, hhmm) {
  const jour = debutIso.slice(0, 10)
  if (hhmm >= debutIso.slice(11, 16)) return jour + 'T' + hhmm
  const d = new Date(jour + 'T12:00')
  d.setDate(d.getDate() + 1)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${hhmm}`
}
