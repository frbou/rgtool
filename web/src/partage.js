import { personnes, nomComplet, structures } from './annuaire.js'

// Personnes à qui proposer l'accès au dossier partagé d'un projet : équipe
// embauchée, puis personnes des compagnies programmées, puis le reste du
// répertoire — seulement celles qui ont un e-mail et pas encore d'accès.
export function candidatsPartage(equipe, programmation, exclus) {
  const avecMail = personnes.etat.doc.items.filter((x) => x.email && !exclus.has(x.id))
  const idsEquipe = new Set(equipe.map((a) => a.personneId))
  const idsCies = new Set()
  for (const e of programmation) {
    for (const pid of e.accueillis || []) idsCies.add(pid)
    for (const m of structures.trouver(e.structureId)?.membres || []) idsCies.add(m.personneId)
  }
  const tri = (a, b) => nomComplet(a).localeCompare(nomComplet(b), 'fr')
  return [
    { label: 'Équipe du projet', l: avecMail.filter((x) => idsEquipe.has(x.id)).sort(tri) },
    { label: 'Compagnies programmées', l: avecMail.filter((x) => !idsEquipe.has(x.id) && idsCies.has(x.id)).sort(tri) },
    { label: 'Répertoire', l: avecMail.filter((x) => !idsEquipe.has(x.id) && !idsCies.has(x.id)).sort(tri) },
  ].filter((g) => g.l.length)
}

export async function copierTexte(texte) {
  try {
    await navigator.clipboard.writeText(texte)
  } catch {
    const t = document.createElement('textarea')
    t.value = texte
    document.body.append(t)
    t.select()
    document.execCommand('copy')
    t.remove()
  }
}

export const tailleFichier = (o) => (o < 1024 ? o + ' o' : o < 1048576 ? Math.round(o / 1024) + ' Ko' : (o / 1048576).toFixed(1).replace('.', ',') + ' Mo')
export const dateCourte = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
export const dateHeure = (d) => (d ? new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
