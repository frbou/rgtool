import { api } from './api.js'
import { creerDocument, nouvelId } from './collection.js'

// Mon parc (matériel qui m'appartient) et ses prêts / locations.
// parc.json  : { items: [article], prefixe: 'M', suivant: 1 }
//   article  : { id, code, refId (catalogue), nom (libellé libre, sinon celui de la référence), lot (bool), qte (taille du lot),
//                serie, etat ok|reparer|hs, emplacement, note }
// prets.json : { items: [pret] }
//   pret     : { id, type pret|location, emprunteur { structureId, personneId, nom }, du, au, cree, clos (date),
//                caution { montant, statut, note }, articles [{ articleId, qte }],
//                sorties { articleId: { qte, le } }, retours { articleId: { qte, statut bon|manquant|abime, nb, note, le } },
//                annules { 'sortie|articleId' | 'retour|articleId': le }, note }
// Une étiquette (QR et texte) porte le code de l'article : la douchette le tape, le téléphone le lit.

export const ETATS_ARTICLE = [
  { v: 'ok', label: 'En état' },
  { v: 'reparer', label: 'À réparer' },
  { v: 'hs', label: 'Hors service' },
]
export const TYPES_PRET = [
  { v: 'pret', label: 'Prêt' },
  { v: 'location', label: 'Location' },
]
export const STATUTS_CAUTION = [
  { v: 'aucune', label: 'Sans caution' },
  { v: 'demandee', label: 'Demandée' },
  { v: 'recue', label: 'Reçue' },
  { v: 'rendue', label: 'Rendue' },
  { v: 'retenue', label: 'Retenue' },
]
export const STATUTS_RETOUR = [
  { v: 'bon', label: 'Bon', court: '✓ Bon' },
  { v: 'manquant', label: 'Manquant', court: 'Manquant' },
  { v: 'abime', label: 'Problème / abîmé', court: 'Abîmé' },
]

export const parc = creerDocument({
  charger: () => api.global('parc'),
  enregistrer: (d) => api.saveGlobal('parc', d),
  defaut: () => ({ items: [], prefixe: 'M', suivant: 1 }),
})
export const prets = creerDocument({
  charger: () => api.global('prets'),
  enregistrer: (d) => api.saveGlobal('prets', d),
  defaut: () => ({ items: [] }),
})

const p2 = (n) => String(n).padStart(2, '0')
export const maintenant = (x = new Date()) => `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}T${p2(x.getHours())}:${p2(x.getMinutes())}`

// ------------------------------------------------------------------ articles et codes
// Code : préfixe (lettres) + numéro sur 4 chiffres, unique (M0001, M0002…). Le suivant = plus grand numéro
// existant + 1 : un parc vidé repart à 0001 ; un trou laissé par une suppression n'est pas réutilisé.
export function normaliserPrefixe(p) {
  return String(p || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4) || 'M'
}
export function prochainCode(doc) {
  const pre = normaliserPrefixe(doc.prefixe)
  const pris = new Set((doc.items || []).map((a) => a.code))
  let n = 1 + Math.max(0, ...[...pris].filter((c) => typeof c === 'string' && c.startsWith(pre) && /^\d+$/.test(c.slice(pre.length))).map((c) => Number(c.slice(pre.length))))
  while (pris.has(pre + String(n).padStart(4, '0'))) n++
  return { code: pre + String(n).padStart(4, '0'), suivant: n + 1 }
}
// Crée `nombre` articles d'une référence (pièces : un par objet ; lot : un article de qte pièces)
export function creerArticles(doc, { refId, nom = '', nombre = 1, lot = false, qte = 1, emplacement = '' }) {
  const out = []
  const n = lot ? 1 : Math.max(1, Math.min(500, Math.round(nombre) || 1))
  for (let i = 0; i < n; i++) {
    const { code, suivant } = prochainCode(doc)
    const a = { id: nouvelId('art'), code, refId, nom, lot: !!lot, qte: lot ? Math.max(1, Math.round(qte) || 1) : 1, serie: '', etat: 'ok', emplacement, note: '' }
    ;(doc.items ||= []).push(a)
    doc.suivant = suivant
    out.push(a)
  }
  return out
}
// Renumérote tout le parc à partir de 0001, dans l'ordre actuel des codes → nombre de codes changés
// (les prêts tiennent par l'identifiant de l'article : rien à reprendre ; les étiquettes, si)
export function renumeroter(doc) {
  const pre = normaliserPrefixe(doc.prefixe)
  const items = [...(doc.items || [])].sort((a, b) => String(a.code).localeCompare(String(b.code), 'fr', { numeric: true }))
  let n = 0
  items.forEach((a, i) => {
    const c = pre + String(i + 1).padStart(4, '0')
    if (a.code !== c) n++
    a.code = c
  })
  doc.suivant = items.length + 1
  return n
}
// Texte lu (douchette, caméra) → code : majuscules, sans espaces ; accepte une adresse qui finit par le code
export function lireCode(texte) {
  const t = String(texte || '').trim().toUpperCase()
  const m = t.match(/([A-Z]{1,4}\d{4,})\s*$/)
  return m ? m[1] : t.replace(/\s+/g, '')
}
export const trouverParCode = (articles, texte) => {
  const c = lireCode(texte)
  return articles.find((a) => a.code === c) || null
}

// ------------------------------------------------------------------ prêts
// Où est chaque article sorti : articleId → pretId (prêts non clos, sorti et pas rendu ; un manquant reste dehors)
export function sortiesEnCours(liste) {
  const m = new Map()
  for (const p of liste) {
    if (p.clos) continue
    for (const id of Object.keys(p.sorties || {})) {
      const r = p.retours?.[id]
      if (!r || r.statut === 'manquant') m.set(id, p.id)
    }
  }
  return m
}
// Quantité attendue d'un article dans un prêt (lot : quantité choisie, sinon 1)
export const qteDans = (p, articleId) => p.articles?.find((x) => x.articleId === articleId)?.qte || 1

// État d'un prêt : prepare (rien de sorti), sorti, partiel (une partie rendue), rendu, clos
export function etatPret(p) {
  if (p.clos) return 'clos'
  const sortis = Object.keys(p.sorties || {})
  if (!sortis.length) return 'prepare'
  const rendus = sortis.filter((id) => p.retours?.[id])
  if (!rendus.length) return 'sorti'
  return rendus.length === sortis.length ? 'rendu' : 'partiel'
}
export const LIBELLES_ETAT_PRET = { prepare: 'À préparer', sorti: 'Sorti', partiel: 'Retour partiel', rendu: 'Rendu', clos: 'Clos' }

// Résumé : lignes prévues, sorties, rendues, écarts au retour
export function resumePret(p) {
  const ids = (p.articles || []).map((x) => x.articleId)
  const sortis = ids.filter((id) => p.sorties?.[id])
  const retours = sortis.map((id) => p.retours?.[id]).filter(Boolean)
  return {
    prevus: ids.length,
    sortis: sortis.length,
    rendus: retours.length,
    manquants: retours.filter((r) => r.statut === 'manquant').length,
    abimes: retours.filter((r) => r.statut === 'abime').length,
    dehors: sortis.length - retours.filter((r) => r.statut !== 'manquant').length,
  }
}

// Scan à la sortie : ajoute l'article au prêt s'il n'y est pas ; refusé s'il est hors service ou déjà dehors ailleurs.
// → { ok, message, ajoute }
export function scannerSortie(p, article, tous, qte) {
  if (!article) return { ok: false, message: 'Code inconnu' }
  if (article.etat === 'hs') return { ok: false, message: `${article.code} est hors service` }
  const ailleurs = sortiesEnCours(tous).get(article.id)
  if (ailleurs && ailleurs !== p.id) return { ok: false, message: `${article.code} est déjà sorti (autre prêt)` }
  if (p.sorties?.[article.id] && !p.retours?.[article.id]) return { ok: true, message: `${article.code} déjà sorti`, deja: true }
  let ajoute = false
  if (!(p.articles || []).some((x) => x.articleId === article.id)) {
    ;(p.articles ||= []).push({ articleId: article.id, qte: article.lot ? article.qte : 1 })
    ajoute = true
  }
  const q = article.lot ? Math.max(1, Math.min(article.qte, Math.round(qte ?? qteDans(p, article.id)) || 1)) : 1
  ;(p.sorties ||= {})[article.id] = { qte: q, le: maintenant() }
  if (p.retours?.[article.id]) delete p.retours[article.id]
  return { ok: true, message: `${article.code} sorti${ajoute ? ' (ajouté au prêt)' : ''}`, ajoute }
}
// Scan au retour (ou correction de l'état) : valeur { statut, nb, note } ; lot : nb = pièces manquantes ou abîmées
export function scannerRetour(p, article, valeur = { statut: 'bon' }) {
  if (!article) return { ok: false, message: 'Code inconnu' }
  const s = p.sorties?.[article.id]
  if (!s) return { ok: false, message: `${article.code} n'est pas sorti dans ce prêt` }
  const statut = STATUTS_RETOUR.some((x) => x.v === valeur.statut) ? valeur.statut : 'bon'
  const nb = statut === 'bon' ? 0 : Math.max(1, Math.min(s.qte, Math.round(valeur.nb ?? p.retours?.[article.id]?.nb ?? s.qte) || 1))
  const note = statut === 'bon' ? '' : valeur.note ?? p.retours?.[article.id]?.note ?? ''
  ;(p.retours ||= {})[article.id] = { qte: statut === 'manquant' ? s.qte - nb : s.qte, statut, nb, note, le: maintenant() }
  return { ok: true, message: `${article.code} rendu${statut === 'bon' ? '' : statut === 'abime' ? ' (abîmé)' : ' (manquant)'}` }
}
// Annuler une saisie (sortie ou retour) ; l'annulation est datée pour la fusion avec le téléphone
export function annulerScan(p, quoi, articleId) {
  const champ = quoi === 'sortie' ? 'sorties' : 'retours'
  if (!p[champ]?.[articleId]) return
  delete p[champ][articleId]
  if (quoi === 'sortie' && p.retours?.[articleId]) delete p.retours[articleId]
  ;(p.annules ||= {})[quoi + '|' + articleId] = maintenant()
}
// Retour rapide (douchette, hors d'un prêt) : trouve le prêt où l'article est dehors
export function pretDeLArticle(tous, articleId) {
  const id = sortiesEnCours(tous).get(articleId)
  return id ? tous.find((p) => p.id === id) : null
}

// Fusion des scans reçus du téléphone : { pretId: { sorties, retours, annules, ajouts [{ articleId, qte }] } }
// par article, le plus récent (le) l'emporte ; une annulation efface ce qui est plus ancien. → nombre de changements
const LE = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/
export function fusionnerScans(tous, recus = {}, articles = []) {
  let n = 0
  const connu = new Set(articles.map((a) => a.id))
  for (const [pretId, r] of Object.entries(recus || {})) {
    const p = tous.find((x) => x.id === pretId)
    if (!p || p.clos || !r || typeof r !== 'object') continue
    for (const a of r.ajouts || []) {
      if (!connu.has(a?.articleId) || (p.articles ||= []).some((x) => x.articleId === a.articleId)) continue
      p.articles.push({ articleId: a.articleId, qte: Math.max(1, Math.round(Number(a.qte)) || 1) })
      n++
    }
    for (const [k, le] of Object.entries(r.annules || {})) {
      const [quoi, id] = k.split('|')
      const champ = quoi === 'sortie' ? 'sorties' : quoi === 'retour' ? 'retours' : null
      if (!champ || !connu.has(id) || !LE.test(le)) continue
      if ((p.annules?.[k] || '') < le) (p.annules ||= {})[k] = le
      if (p[champ]?.[id] && p[champ][id].le <= le) {
        delete p[champ][id]
        n++
      }
    }
    for (const champ of ['sorties', 'retours']) {
      for (const [id, x] of Object.entries(r[champ] || {})) {
        if (!connu.has(id) || !x || !LE.test(x.le) || !(Number(x.qte) >= 0)) continue
        if ((p.annules?.[(champ === 'sorties' ? 'sortie|' : 'retour|') + id] || '') >= x.le) continue
        const ex = p[champ]?.[id]
        if (ex && ex.le >= x.le) continue
        const propre = { qte: Math.round(Number(x.qte)), le: x.le }
        if (champ === 'retours') Object.assign(propre, { statut: STATUTS_RETOUR.some((s) => s.v === x.statut) ? x.statut : 'bon', nb: Math.max(0, Math.round(Number(x.nb)) || 0), note: String(x.note || '').slice(0, 300) })
        ;(p[champ] ||= {})[id] = propre
        n++
      }
    }
  }
  return n
}

// ------------------------------------------------------------------ téléphone
// Partie « parc » du fichier des dispos : articles (pour reconnaître un code scanné) et prêts non clos
export async function chargerParc() {
  const { chargerCatalogue } = await import('./materiel.js')
  await Promise.all([chargerCatalogue(), parc.etat.charge ? null : parc.charger(), prets.etat.charge ? null : prets.charger()])
}
export function parcPourTelephone(nomRef = (id) => id) {
  const articles = parc.etat.doc.items || []
  if (!articles.length) return null
  return {
    articles: articles.map((a) => ({ id: a.id, code: a.code, nom: a.nom || nomRef(a.refId), lot: !!a.lot, qte: a.qte || 1, etat: a.etat || 'ok' })),
    prets: prets.etat.doc.items
      .filter((p) => !p.clos)
      .map((p) => ({
        id: p.id, type: p.type, titre: p.emprunteur?.nom || 'Prêt', contact: p.emprunteur?.contact || '', du: p.du || '', au: p.au || '',
        articles: p.articles || [], sorties: p.sorties || {}, retours: p.retours || {}, annules: p.annules || {},
      })),
  }
}
// Retour du téléphone : scans fusionnés, article abîmé → « à réparer » ; → nombre de changements
export async function importerScansTelephone(recus) {
  if (!recus || typeof recus !== 'object') return 0
  await chargerParc()
  const n = fusionnerScans(prets.etat.doc.items, recus, parc.etat.doc.items)
  if (!n) return 0
  let reparer = false
  for (const p of prets.etat.doc.items)
    for (const [id, r] of Object.entries(p.retours || {})) {
      const a = parc.etat.doc.items.find((x) => x.id === id)
      if (r.statut === 'abime' && a?.etat === 'ok' && recus[p.id]?.retours?.[id]) {
        a.etat = 'reparer'
        reparer = true
      }
    }
  await prets.sauver()
  if (reparer) await parc.sauver()
  return n
}
