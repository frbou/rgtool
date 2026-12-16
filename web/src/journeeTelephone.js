// Fichier « journée » de l'app mobile RGtool Jour J (format 'rg-jourj').
// Construit par la page Jour J (bouton « Préparer le téléphone ») et, en ligne, publié automatiquement
// par la synchro : le téléphone dispose toujours de la prochaine journée des projets en cours ou à venir.
import { state, isoLocal } from './state.js'
import { relaisActif, associationIphone } from './relais.js'
import { personnes, nomComplet, lieux, structures, contactsLieu, agrege, chargerEquipesAgregees, trouverSpectacle } from './annuaire.js'
import { agregePlanning, chargerPlanningsAgreges, couleurType, nomLieuEvenement, horsTravail } from './planning.js'
import { roleAccueilli } from './programmation.js'
import { api } from './api.js'
import { journalDe, SEVERITES, servicesJournal, iconeService } from './journal.js'
import { pointageDe, jourDe } from './pointage.js'
import { materielPourTelephone } from './materielProjet.js'

// Journée suivie : choisie à la main dans Jour J (« Préparer le téléphone »), prioritaire tant qu'elle n'est pas passée
export const SUIVIE = 'rg-jourj-en-ligne'
// Projets pris en compte pour la journée automatique
export const STATUTS_ACTIFS = ['Confirmé', 'En cours']
export const projetActif = (statut) => !statut || STATUTS_ACTIFS.includes(statut)

// Un événement touche le jour s'il y commence, ou s'il commence la veille et déborde après minuit
export const toucheJour = (jour, debut, fin) => debut.slice(0, 10) === jour || (debut < jour + 'T00:00' && fin > jour + 'T00:00')

// Prochaine journée (aujourd'hui compris) qui a des événements dans un projet en cours ou à venir ;
// plusieurs projets ce jour-là : celui qui commence le plus tôt. → { projetId, jour } ou null
export function prochaineJournee(sources, aujourdhui) {
  let best = null
  for (const s of sources) {
    if (!projetActif(s.statut)) continue
    for (const e of s.doc?.items || []) {
      if (!e.debut || !e.fin) continue
      const jour = e.debut.slice(0, 10)
      if (jour < aujourdhui) continue
      if (!best || jour < best.jour || (jour === best.jour && e.debut < best.debut)) best = { projetId: s.cle, jour, debut: e.debut }
    }
  }
  return best ? { projetId: best.projetId, jour: best.jour } : null
}

export function derouleJour(sources, jour) {
  const out = []
  for (const s of sources)
    for (const e of s.doc.items || [])
      if (e.debut && e.fin && toucheJour(jour, e.debut, e.fin)) out.push({ cle: s.cle + '/' + e.id, debut: e.debut, fin: e.fin, titre: e.titre || e.type, type: e.type, lieu: nomLieuEvenement(e), nb: (e.convoques || []).length, notes: e.notes, projet: s.nom, couleur: couleurType(e.type), repas: horsTravail(e) })
  return out
}

// Qui est là : convoqués du jour avec leur première et dernière convocation
export function presentsJour(sources, jour, programmations) {
  const m = new Map()
  for (const s of sources) {
    const equipe = agrege.equipes.find((x) => x.cle === s.cle)?.doc.items || []
    const prog = programmations.find((x) => x.cle === s.cle)?.doc.items || []
    for (const e of s.doc.items || []) {
      if (!e.debut || !e.fin || !toucheJour(jour, e.debut, e.fin)) continue
      for (const pid of e.convoques || []) {
        const p = personnes.trouver(pid)
        if (!p) continue
        if (!m.has(pid)) {
          const a = equipe.find((x) => x.personneId === pid)
          let role = a?.fonction || ''
          let groupe = a ? 'Équipe' : ''
          if (!a) {
            const entree = prog.find((x) => (x.accueillis || []).includes(pid))
            const sp = entree ? trouverSpectacle(entree.spectacleId) : null
            const st = structures.trouver(entree?.structureId) || sp?.st
            role = roleAccueilli(pid, sp?.sp, st)
            groupe = st?.nom || 'Accueillis'
          }
          m.set(pid, { p, role: role || p.metiers?.[0] || '', groupe, debut: e.debut, fin: e.fin, projet: s.nom })
        }
        const x = m.get(pid)
        if (e.debut < x.debut) x.debut = e.debut
        if (e.fin > x.fin) x.fin = e.fin
      }
    }
  }
  return [...m.values()].sort((a, b) => (a.groupe === 'Équipe' ? 0 : 1) - (b.groupe === 'Équipe' ? 0 : 1) || a.groupe.localeCompare(b.groupe, 'fr') || a.debut.localeCompare(b.debut) || nomComplet(a.p).localeCompare(nomComplet(b.p), 'fr'))
}

export function lieuxJour(sources, jour) {
  const ids = new Set()
  for (const s of sources) for (const e of s.doc.items || []) if (e.lieuId && e.debut && e.fin && toucheJour(jour, e.debut, e.fin)) ids.add(e.lieuId)
  return [...ids].map((id) => lieux.trouver(id)).filter(Boolean).map((l) => ({ ...l, contacts: contactsLieu(l) }))
}

export function productionJour(sources) {
  const out = []
  for (const s of sources) {
    const p = state.projets.find((x) => x.id === s.cle)
    for (const c of p?.contacts || []) if (c.nom) out.push({ ...c, projet: s.nom })
  }
  return out
}

export function referentsJour(presents) {
  const ids = new Set(presents.filter((x) => x.groupe !== 'Équipe').map((x) => x.p.id))
  const out = []
  for (const st of structures.etat.doc.items) {
    if (!(st.membres || []).some((m) => ids.has(m.personneId))) continue
    const ref = (st.membres || []).find((m) => m.contact) || null
    const p = ref ? personnes.trouver(ref.personneId) : null
    out.push({ st, p, role: ref?.role || '' })
  }
  return out
}

export const titreDuJour = (jour) => {
  const s = new Date(jour + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return s[0].toUpperCase() + s.slice(1)
}

// Fichier de la journée d'un projet (pj = projet de state.projets) ; sources et programmations déjà chargées
export async function construireJournee(pj, jour, sources, programmations) {
  const source = sources.find((x) => x.cle === pj.id)
  if (!source) return null
  const journal = journalDe(pj.id)
  if (!journal.etat.charge) await journal.charger()
  const pointage = pointageDe(pj.id)
  if (!pointage.etat.charge) await pointage.charger()
  const deroule = derouleJour([source], jour).sort((a, b) => a.debut.localeCompare(b.debut) || a.fin.localeCompare(b.fin))
  const presents = presentsJour([source], jour, programmations)
  const identite = state.config?.identite || {}
  // Heures réelles : toute l'équipe embauchée du projet, avec ses convocations du jour (hors repas)
  const equipePointage = (agrege.equipes.find((x) => x.cle === pj.id)?.doc.items || [])
    .map((a) => ({ a, p: personnes.trouver(a.personneId) }))
    .filter((x) => x.p)
    .map(({ a, p }) => ({
      id: p.id, nom: nomComplet(p), role: a.fonction || '', tel: p.telephone || '',
      prevu: (source.doc.items || [])
        .filter((e) => e.debut?.slice(0, 10) === jour && e.fin > e.debut && !horsTravail(e) && (e.convoques || []).includes(p.id))
        .sort((x, y) => x.debut.localeCompare(y.debut))
        .map((e) => ({ id: e.id, debut: e.debut, fin: e.fin, titre: e.titre || e.type })),
    }))
    .sort((x, y) => (y.prevu.length ? 1 : 0) - (x.prevu.length ? 1 : 0) || (x.prevu[0]?.debut || '').localeCompare(y.prevu[0]?.debut || '') || x.nom.localeCompare(y.nom, 'fr'))
  const idsEquipe = new Set(equipePointage.map((x) => x.id))
  const adresse = (l) => [l.adresse, [l.codePostal, l.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  return {
    format: 'rg-jourj',
    version: 1,
    genere: new Date().toISOString(),
    jour,
    titreJour: titreDuJour(jour),
    projet: { id: pj.id, nom: pj.nom },
    services: servicesJournal().map((nom) => ({ nom, icone: iconeService(nom) })),
    severites: SEVERITES,
    deroule: deroule.map((x) => ({ debut: x.debut, fin: x.fin, titre: x.titre, lieu: x.lieu || '', nb: x.nb, notes: x.notes || '', repas: !!x.repas })),
    presents: presents.map((x) => ({ nom: nomComplet(x.p), role: x.role, groupe: x.groupe, debut: x.debut, fin: x.fin, tel: x.p.telephone || '', regime: x.p.regimeAlimentaire || '' })),
    lieux: lieuxJour([source], jour).map((l) => ({ nom: l.nom, adresse: adresse(l), contacts: l.contacts.map((c) => ({ nom: c.nom, fonction: c.fonction || '', tel: c.telephone || '' })) })),
    production: productionJour([source]).map((c) => ({ nom: c.nom, fonction: c.fonction || '', tel: c.telephone || '' })),
    compagnies: referentsJour(presents).map((r) => ({ nom: r.st.nom, referent: r.p ? nomComplet(r.p) : '', role: r.role, tel: r.p?.telephone || '' })),
    regie: { nom: identite.nom || '', tel: identite.telephone || '' },
    messages: journal.etat.doc.items.filter((m) => m.quand?.slice(0, 10) === jour),
    pointage: {
      dureeMaxJourHeures: state.config?.regles?.dureeMaxJourHeures || 10,
      equipe: equipePointage,
      plages: pointage.etat.doc.items.filter((x) => x.debut && jourDe(x) === jour && idsEquipe.has(x.personneId)),
    },
    // Matériel à pointer : seulement s'il y en a
    materiel: await materielPourTelephone(pj).catch(() => null),
    relais: associationIphone(),
  }
}

// Journée à publier : celle choisie dans Jour J tant qu'elle n'est pas passée, sinon la prochaine journée
export function journeeCible(sources, aujourdhui, suivie) {
  if (suivie?.jour >= aujourdhui && sources.some((s) => s.cle === suivie.projetId && s.statut !== 'Archivé')) return { projetId: suivie.projetId, jour: suivie.jour, manuelle: true }
  return prochaineJournee(sources, aujourdhui)
}

// Dernier jour (AAAA-MM-JJ) d'une période de `jours` jours commençant à `jour`
export const finPeriode = (jour, jours) => {
  const d = new Date(jour + 'T12:00')
  d.setDate(d.getDate() + jours - 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Journées des `jours` prochains jours (aujourd'hui compris) des projets actifs : une par projet et par jour, dans l'ordre
export function journeesAVenir(sources, aujourdhui, jours = 31) {
  const dernier = finPeriode(aujourdhui, jours)
  const m = new Map()
  for (const s of sources) {
    if (!projetActif(s.statut)) continue
    for (const e of s.doc?.items || []) {
      if (!e.debut || !e.fin) continue
      const jour = e.debut.slice(0, 10)
      if (jour < aujourdhui || jour > dernier) continue
      const k = s.cle + '|' + jour
      if (!m.has(k) || e.debut < m.get(k).debut) m.set(k, { projetId: s.cle, jour, debut: e.debut })
    }
  }
  return [...m.values()].sort((a, b) => a.jour.localeCompare(b.jour) || a.debut.localeCompare(b.debut)).map(({ projetId, jour }) => ({ projetId, jour }))
}

// Liste publiée : journées des 31 prochains jours + celle choisie dans Jour J ; `defaut` = journée à montrer si le téléphone n'a rien choisi
export function listeJournees(sources, aujourdhui, suivie, jours = 31) {
  const liste = journeesAVenir(sources, aujourdhui, jours)
  const defaut = journeeCible(sources, aujourdhui, suivie)
  if (defaut && !liste.some((x) => x.projetId === defaut.projetId && x.jour === defaut.jour)) {
    liste.push({ projetId: defaut.projetId, jour: defaut.jour })
    liste.sort((a, b) => a.jour.localeCompare(b.jour))
  }
  return { liste, defaut: defaut ? { projetId: defaut.projetId, jour: defaut.jour } : null }
}

// Synchro en ligne : publie les prochaines journées (fichier « journees », envoyé seulement s'il a changé)
export async function publierJourneeEnLigne() {
  if (!relaisActif()) return null
  const [, , programmations] = await Promise.all([
    chargerPlanningsAgreges(), chargerEquipesAgregees(), api.agrege('programmation'),
    personnes.etat.charge ? null : personnes.charger(), lieux.etat.charge ? null : lieux.charger(),
    structures.etat.charge ? null : structures.charger(),
  ])
  let suivie = null
  try {
    suivie = JSON.parse(localStorage.getItem(SUIVIE) || 'null')
  } catch {
    // valeur illisible : journée automatique
  }
  const { liste, defaut } = listeJournees(agregePlanning.sources, isoLocal(), suivie)
  const journees = []
  for (const x of liste) {
    const pj = state.projets.find((p) => p.id === x.projetId)
    const d = pj && (await construireJournee(pj, x.jour, agregePlanning.sources, programmations))
    if (!d) continue
    delete d.genere
    delete d.relais
    journees.push(d)
  }
  const { publierPourIphone } = await import('./synchro.js')
  await publierPourIphone('journees', { format: 'rg-journees', version: 1, genere: new Date().toISOString(), defaut, journees, relais: associationIphone() })
  return { defaut, nb: journees.length }
}
