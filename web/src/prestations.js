// Prestations d'un projet : prestataires, devis, commandes, exécution, factures, budget par poste.
// Fichier du projet prestations.json :
//   { reglages: { budgetEn: 'ht' | 'ttc' }, budget: [{ id, poste, prevu }], items: [prestation] }
//   prestation : { id, prestataireId, poste, objet, du, au, note, annulee, source: { materiel: loueurId },
//     devis: { demandeLe, recuLe, numero, ht, taux, validite, document, note },
//     commande: { numero, date, lignes: [{ id, designation, qte, pu, taux }], conditions, envoyeeLe },
//     execution: { statut: 'a_venir' | 'en_cours' | 'faite' | 'reserves', note, le },
//     facture: { numero, date, echeance, ht, tva, document, statut: 'recue' | 'validee' | 'payee', payeeLe } }
// Montants en euros, arrondis au centime ; taux de TVA en %.
import { api } from './api.js'
import { creerDocument, nouvelId } from './collection.js'

export const POSTES_PRESTATION = [
  'Son', 'Lumière', 'Vidéo', 'Plateau / scène', 'Accroche / levage', 'Énergie', 'Sécurité', 'SSIAP / incendie',
  'Secours (DPS)', 'Accueil / billetterie', 'Restauration / traiteur', 'Transport', 'Hébergement', 'Nettoyage',
  'Communication / impression', 'Autre',
]
export const TAUX_TVA = [20, 10, 5.5, 2.1, 0]
export const EXECUTIONS = [
  { id: 'a_venir', label: 'À venir' },
  { id: 'en_cours', label: 'En cours' },
  { id: 'faite', label: 'Réalisée' },
  { id: 'reserves', label: 'Réalisée avec réserves' },
]
export const STATUTS_FACTURE = [
  { id: 'recue', label: 'Reçue' },
  { id: 'validee', label: 'Validée (bon à payer)' },
  { id: 'payee', label: 'Payée' },
]
// Étapes, dans l'ordre (classe = couleur de la pastille)
export const ETAPES_PRESTATION = [
  { id: 'a_demander', label: 'Devis à demander', classe: 'gris' },
  { id: 'devis_demande', label: 'Devis demandé', classe: 'orange' },
  { id: 'devis_recu', label: 'Devis reçu', classe: 'bleu' },
  { id: 'commandee', label: 'Commandée', classe: 'bleu' },
  { id: 'realisee', label: 'Réalisée', classe: 'vert' },
  { id: 'facturee', label: 'Facturée', classe: 'orange' },
  { id: 'payee', label: 'Payée', classe: 'vert' },
  { id: 'annulee', label: 'Annulée', classe: 'gris' },
]

const docs = {}
export function prestationsDe(projetId) {
  docs[projetId] ||= creerDocument({
    charger: () => api.fichier(projetId, 'prestations'),
    enregistrer: (d) => api.saveFichier(projetId, 'prestations', d),
    defaut: () => ({ reglages: { budgetEn: 'ht' }, budget: [], items: [] }),
  })
  return docs[projetId]
}

export const centimes = (x) => Math.round((Number(x) || 0) * 100) / 100
const nb = (x) => (x === null || x === undefined || x === '' || !isFinite(Number(x)) ? null : Number(x))

export const nouvelleLigne = (o = {}) => ({ id: nouvelId('lg'), designation: '', qte: 1, pu: null, taux: 20, ...o })
export function nouvellePrestation(o = {}) {
  return {
    id: nouvelId('pre'), prestataireId: '', poste: POSTES_PRESTATION[0], objet: '', du: '', au: '', note: '', annulee: false,
    devis: {}, commande: { lignes: [] }, execution: { statut: 'a_venir' }, facture: {},
    ...o,
  }
}

// Totaux de lignes → { ht, tva, ttc }
export function totaux(lignes = []) {
  let ht = 0
  let tva = 0
  for (const l of lignes) {
    const m = centimes((nb(l.qte) ?? 0) * (nb(l.pu) ?? 0))
    ht += m
    tva += centimes((m * (nb(l.taux) ?? 0)) / 100)
  }
  return { ht: centimes(ht), tva: centimes(tva), ttc: centimes(ht + tva) }
}
export const devisTotaux = (d = {}) => {
  const ht = centimes(d.ht)
  const tva = centimes((ht * (nb(d.taux) ?? 20)) / 100)
  return { ht, tva, ttc: centimes(ht + tva) }
}
export const factureTotaux = (f = {}) => ({ ht: centimes(f.ht), tva: centimes(f.tva), ttc: centimes(centimes(f.ht) + centimes(f.tva)) })
export const estCommandee = (p) => !!p.commande?.date
export const aFacture = (p) => !!(p.facture?.date || nb(p.facture?.ht) !== null)

export function etapePrestation(p) {
  if (p.annulee) return 'annulee'
  if (p.facture?.statut === 'payee') return 'payee'
  if (aFacture(p)) return 'facturee'
  if (estCommandee(p)) return ['faite', 'reserves'].includes(p.execution?.statut) ? 'realisee' : 'commandee'
  if (p.devis?.recuLe || nb(p.devis?.ht) !== null) return 'devis_recu'
  if (p.devis?.demandeLe) return 'devis_demande'
  return 'a_demander'
}
export const etapeInfo = (id) => ETAPES_PRESTATION.find((e) => e.id === id) || ETAPES_PRESTATION[0]

// Montants d'une prestation : estimé (devis), engagé (commande), facturé, payé — en HT et TTC
export function montants(p) {
  if (p.annulee) return { devis: devisTotaux(), engage: totaux(), facture: factureTotaux(), paye: factureTotaux() }
  const devis = devisTotaux(p.devis)
  const engage = estCommandee(p) ? totaux(p.commande.lignes) : totaux()
  const facture = aFacture(p) ? factureTotaux(p.facture) : factureTotaux()
  const paye = p.facture?.statut === 'payee' ? facture : factureTotaux()
  return { devis, engage, facture, paye }
}
// Écart facture − commande (HT) ; null tant qu'il manque l'une des deux
export function ecartFacture(p) {
  if (!estCommandee(p) || !aFacture(p)) return null
  return centimes(factureTotaux(p.facture).ht - totaux(p.commande.lignes).ht)
}

// Budget par poste : prévu, estimé (devis non encore commandés), engagé, facturé, payé, reste
// cle 'ht' | 'ttc' selon le réglage du projet
export function budgetParPoste(budget = [], items = [], cle = 'ht') {
  const m = new Map()
  const ligne = (poste) => m.get(poste) || m.set(poste, { poste, prevu: 0, estime: 0, engage: 0, facture: 0, paye: 0 }).get(poste)
  for (const b of budget) ligne(b.poste || 'Autre').prevu += centimes(b.prevu)
  for (const p of items) {
    if (p.annulee) continue
    const x = montants(p)
    const l = ligne(p.poste || 'Autre')
    if (!estCommandee(p)) l.estime += x.devis[cle]
    l.engage += x.engage[cle]
    l.facture += x.facture[cle]
    l.paye += x.paye[cle]
  }
  const lignes = [...m.values()]
    .map((l) => {
      const o = { ...l }
      for (const k of ['prevu', 'estime', 'engage', 'facture', 'paye']) o[k] = centimes(o[k])
      // ce qui est déjà engagé, ou à défaut facturé, plus les devis en attente
      o.reste = centimes(o.prevu - Math.max(o.engage, o.facture) - o.estime)
      return o
    })
    .sort((a, b) => ordrePoste(a.poste) - ordrePoste(b.poste) || a.poste.localeCompare(b.poste, 'fr'))
  const total = { poste: 'Total', prevu: 0, estime: 0, engage: 0, facture: 0, paye: 0, reste: 0 }
  for (const l of lignes) for (const k of Object.keys(total)) if (k !== 'poste') total[k] = centimes(total[k] + l[k])
  return { lignes, total }
}
const ordrePoste = (p) => (POSTES_PRESTATION.includes(p) ? POSTES_PRESTATION.indexOf(p) : POSTES_PRESTATION.length)

// À suivre : devis à relancer, factures à valider, à payer ou en retard
export function aRelancer(p, aujourdhui, jours = 7) {
  if (etapePrestation(p) !== 'devis_demande') return false
  const d = new Date(p.devis.demandeLe + 'T12:00:00')
  d.setDate(d.getDate() + jours)
  return d.toISOString().slice(0, 10) <= aujourdhui
}
export const factureEnRetard = (p, aujourdhui) =>
  aFacture(p) && p.facture.statut !== 'payee' && !p.annulee && !!p.facture.echeance && p.facture.echeance < aujourdhui
export function aSuivre(items = [], aujourdhui) {
  const r = { relances: [], decisions: [], executions: [], aValider: [], aPayer: [], enRetard: [] }
  for (const p of items) {
    if (p.annulee) continue
    const e = etapePrestation(p)
    if (aRelancer(p, aujourdhui)) r.relances.push(p)
    if (e === 'devis_recu') r.decisions.push(p)
    if (e === 'commandee' && p.au && p.au < aujourdhui) r.executions.push(p)
    if (e === 'facturee' && (p.facture.statut || 'recue') === 'recue') r.aValider.push(p)
    if (e === 'facturee' && p.facture.statut === 'validee') r.aPayer.push(p)
    if (factureEnRetard(p, aujourdhui)) r.enRetard.push(p)
  }
  return r
}

// Prestations proposées depuis l'onglet Matériel : une par loueur choisi qui n'a pas encore sa prestation
// locations : listesLocation() → [{ loueurId, lignes: [{ refId, qte, prix (total HT de la ligne) }] }]
// Famille du catalogue matériel → poste du budget
const POSTE_FAMILLE = { Son: 'Son', Lumière: 'Lumière', Vidéo: 'Vidéo', Scène: 'Plateau / scène', 'Accroche / levage': 'Accroche / levage', 'Énergie / câblage': 'Énergie' }
export function posteDesFamilles(familles = []) {
  const n = new Map()
  for (const f of familles) if (POSTE_FAMILLE[f]) n.set(POSTE_FAMILLE[f], (n.get(POSTE_FAMILLE[f]) || 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Autre'
}
export function propositionsMateriel(locations = [], items = [], nomRef = (id) => id, familleDe = () => '') {
  const deja = new Set(items.map((p) => p.source?.materiel).filter(Boolean))
  return locations
    .filter((l) => l.loueurId && !deja.has(l.loueurId) && l.lignes.length)
    .map((l) => ({
      loueurId: l.loueurId,
      prestation: nouvellePrestation({
        prestataireId: l.loueurId,
        poste: posteDesFamilles(l.lignes.map((x) => familleDe(x.refId))),
        objet: 'Location de matériel',
        source: { materiel: l.loueurId },
        commande: {
          lignes: l.lignes.map((x) =>
            nouvelleLigne({ designation: nomRef(x.refId), qte: x.qte, pu: x.prix ? centimes(x.prix / (x.qte || 1)) : null }),
          ),
        },
      }),
    }))
}

// Numéro de bon de commande : BC-AAAA-NNN (compteur global par année, fichier compteurs.json)
export function prochainNumeroBC(compteurs, annee) {
  const bc = (compteurs.bc ||= {})
  const n = (Number(bc[annee]) || 0) + 1
  bc[annee] = n
  return `BC-${annee}-${String(n).padStart(3, '0')}`
}

export const euros = (x) =>
  (Number(x) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const date = (iso) => (iso ? iso.split('-').reverse().join('/') : '')
const periode = (p) => (p.du && p.au && p.au !== p.du ? `du ${date(p.du)} au ${date(p.au)}` : p.du ? `le ${date(p.du)}` : '')

// Texte de la demande de devis (e-mail)
export function texteDemandeDevis({ p, projet, lieu, identite = {} }) {
  const lignes = (p.commande?.lignes || []).filter((l) => l.designation)
  return [
    'Bonjour,',
    '',
    `Pour le projet « ${projet.nom} »${lieu ? `, à ${lieu.nom}${lieu.ville ? ' (' + lieu.ville + ')' : ''}` : ''}${periode(p) ? ', ' + periode(p) : ''}, je souhaiterais un devis pour : ${p.objet || p.poste}.`,
    ...(lignes.length ? ['', ...lignes.map((l) => `- ${l.qte ?? ''} × ${l.designation}`)] : []),
    ...(p.note ? ['', p.note] : []),
    '',
    'Merci de me préciser vos disponibilités et vos conditions.',
    '',
    'Bien cordialement,',
    identite.nom || '',
    identite.fonction || '',
    identite.telephone || '',
  ].join('\n')
}
// Texte de l'envoi du bon de commande (e-mail)
export function texteCommande({ p, projet, identite = {} }) {
  const t = totaux(p.commande.lignes)
  return [
    'Bonjour,',
    '',
    `Je vous confirme la commande ${p.commande.numero || ''} pour le projet « ${projet.nom} »${periode(p) ? ', ' + periode(p) : ''} : ${p.objet || p.poste}.`,
    '',
    ...p.commande.lignes.filter((l) => l.designation).map((l) => `- ${l.qte ?? ''} × ${l.designation}${nb(l.pu) !== null ? ` — ${euros(l.pu)} HT` : ''}`),
    '',
    `Total : ${euros(t.ht)} HT, ${euros(t.ttc)} TTC.`,
    ...(p.devis?.numero ? [`Selon votre devis n° ${p.devis.numero}${p.devis.recuLe ? ' du ' + date(p.devis.recuLe) : ''}.`] : []),
    ...(p.commande.conditions ? ['', p.commande.conditions] : []),
    '',
    'Merci de me confirmer la bonne réception de cette commande.',
    '',
    'Bien cordialement,',
    identite.nom || '',
    identite.fonction || '',
    identite.telephone || '',
  ].join('\n')
}

// Bon de commande imprimable (page HTML autonome, imprimée dans une iframe → PDF)
const h = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const br = (s) => h(s).replace(/\n/g, '<br>')
export function htmlBonCommande({ p, projet, identite = {}, prestataire = {}, contact = '', lieu = null }) {
  const c = p.commande || {}
  const t = totaux(c.lignes)
  const parTaux = new Map()
  for (const l of c.lignes || []) {
    const m = centimes((nb(l.qte) ?? 0) * (nb(l.pu) ?? 0))
    const k = nb(l.taux) ?? 0
    parTaux.set(k, centimes((parTaux.get(k) || 0) + (m * k) / 100))
  }
  const logo = /^data:image\/(png|jpe?g|svg\+xml);base64,/.test(identite.logo || '') ? `<img class="logo" src="${h(identite.logo)}" alt="">` : ''
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${h(c.numero || 'Bon de commande')}</title><style>
@page { size: A4 portrait; margin: 14mm; }
body { font: 10pt/1.4 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #111; margin: 0; }
.tete { display: flex; justify-content: space-between; gap: 10mm; align-items: flex-start; }
.logo { max-height: 18mm; max-width: 50mm; display: block; margin-bottom: 3mm; }
h1 { font-size: 18pt; margin: 0 0 2mm; letter-spacing: .5px; }
.num { font-size: 11pt; } .muted { color: #555; }
.blocs { display: flex; gap: 8mm; margin: 8mm 0 6mm; }
.bloc { flex: 1; border: 1px solid #bbb; border-radius: 2mm; padding: 3mm 4mm; }
.bloc h2 { font-size: 8pt; text-transform: uppercase; letter-spacing: .6px; color: #555; margin: 0 0 1.5mm; }
table { width: 100%; border-collapse: collapse; margin-top: 4mm; }
th, td { border-bottom: 1px solid #ccc; padding: 2mm 1.5mm; text-align: left; vertical-align: top; }
th { font-size: 8pt; text-transform: uppercase; color: #555; border-bottom: 1.5px solid #333; }
.n { text-align: right; white-space: nowrap; }
.totaux { margin-left: auto; width: 75mm; margin-top: 4mm; }
.totaux td { border: 0; padding: 1mm 1.5mm; } .totaux .ttc td { border-top: 1.5px solid #333; font-weight: 700; font-size: 11pt; }
.cond { margin-top: 8mm; } .signature { margin-top: 12mm; display: flex; justify-content: flex-end; }
.signature div { width: 70mm; border-top: 1px solid #999; padding-top: 2mm; font-size: 9pt; color: #555; }
</style></head><body>
<div class="tete"><div>${logo}<b>${h(identite.nom)}</b>${identite.fonction ? '<br>' + h(identite.fonction) : ''}${identite.facturation ? '<br>' + br(identite.facturation) : ''}${identite.telephone ? '<br>' + h(identite.telephone) : ''}${identite.email ? '<br>' + h(identite.email) : ''}</div>
<div style="text-align:right"><h1>BON DE COMMANDE</h1><div class="num"><b>${h(c.numero || '(sans numéro)')}</b></div><div class="muted">${c.date ? 'du ' + date(c.date) : ''}</div></div></div>
<div class="blocs">
<div class="bloc"><h2>Prestataire</h2><b>${h(prestataire.nom || 'Prestataire')}</b>${prestataire.ville ? '<br>' + h(prestataire.ville) : ''}${contact ? '<br>' + h(contact) : ''}</div>
<div class="bloc"><h2>Projet</h2><b>${h(projet.nom)}</b>${lieu ? '<br>' + h(lieu.nom) + (lieu.ville ? ', ' + h(lieu.ville) : '') : ''}${periode(p) ? '<br>Prestation ' + h(periode(p)) : ''}${p.devis?.numero ? '<br>Devis n° ' + h(p.devis.numero) + (p.devis.recuLe ? ' du ' + date(p.devis.recuLe) : '') : ''}</div>
</div>
<div><b>Objet :</b> ${h(p.objet || p.poste)}</div>
<table><thead><tr><th>Désignation</th><th class="n">Qté</th><th class="n">PU HT</th><th class="n">TVA</th><th class="n">Total HT</th></tr></thead><tbody>
${(c.lignes || []).filter((l) => l.designation || nb(l.pu) !== null).map((l) => `<tr><td>${br(l.designation)}</td><td class="n">${h(l.qte ?? '')}</td><td class="n">${nb(l.pu) !== null ? euros(l.pu) : ''}</td><td class="n">${h(nb(l.taux) ?? 0)} %</td><td class="n">${euros((nb(l.qte) ?? 0) * (nb(l.pu) ?? 0))}</td></tr>`).join('\n')}
</tbody></table>
<table class="totaux"><tr><td>Total HT</td><td class="n">${euros(t.ht)}</td></tr>
${[...parTaux].filter(([k]) => k > 0).map(([k, v]) => `<tr><td>TVA ${h(k)} %</td><td class="n">${euros(v)}</td></tr>`).join('')}
<tr class="ttc"><td>Total TTC</td><td class="n">${euros(t.ttc)}</td></tr></table>
${c.conditions ? `<div class="cond"><b>Conditions</b><br>${br(c.conditions)}</div>` : ''}
<div class="signature"><div>Bon pour commande — date et signature</div></div>
</body></html>`
}

// Feuilles Excel : prestations et budget
export function feuillesPrestations({ projet = {}, items = [], budget = [], cle = 'ht', nomPrestataire = (id) => id }) {
  const gras = { gras: true, fond: '#e8eaed', bordure: true }
  const eur = { format: '#,##0.00 "€"', bordure: true }
  const tete = ['Prestataire', 'Poste', 'Objet', 'Du', 'Au', 'Étape', 'Devis n°', 'Devis HT', 'BC n°', 'Commande HT', 'Commande TTC', 'Exécution', 'Facture n°', 'Facture HT', 'Facture TTC', 'Échéance', 'Statut facture', 'Payée le', 'Écart facture − commande HT']
  const lignes = [[{ v: `Prestations — ${projet.nom || ''}`, style: { gras: true, taille: 13 } }], tete.map((v) => ({ v, style: gras }))]
  for (const p of items) {
    const x = montants(p)
    const ec = ecartFacture(p)
    lignes.push([
      nomPrestataire(p.prestataireId), p.poste, p.objet,
      p.du ? { date: p.du } : '', p.au ? { date: p.au } : '',
      etapeInfo(etapePrestation(p)).label,
      p.devis?.numero || '', nb(p.devis?.ht) !== null ? { v: x.devis.ht, style: eur } : '',
      p.commande?.numero || '', estCommandee(p) ? { v: x.engage.ht, style: eur } : '', estCommandee(p) ? { v: x.engage.ttc, style: eur } : '',
      EXECUTIONS.find((e) => e.id === p.execution?.statut)?.label || '',
      p.facture?.numero || '', aFacture(p) ? { v: x.facture.ht, style: eur } : '', aFacture(p) ? { v: x.facture.ttc, style: eur } : '',
      p.facture?.echeance ? { date: p.facture.echeance } : '',
      aFacture(p) ? STATUTS_FACTURE.find((s) => s.id === (p.facture.statut || 'recue'))?.label : '',
      p.facture?.payeeLe ? { date: p.facture.payeeLe } : '',
      ec !== null ? { v: ec, style: { ...eur, couleur: ec > 0 ? '#b3261e' : '#111111' } } : '',
    ])
  }
  const b = budgetParPoste(budget, items, cle)
  const tb = ['Poste', `Prévu ${cle.toUpperCase()}`, 'Devis en attente', 'Engagé (commandes)', 'Facturé', 'Payé', 'Reste']
  const lb = [[{ v: `Budget (${cle.toUpperCase()}) — ${projet.nom || ''}`, style: { gras: true, taille: 13 } }], tb.map((v) => ({ v, style: gras }))]
  for (const l of [...b.lignes, b.total]) {
    const st = l === b.total ? { ...eur, gras: true, fond: '#f3f4f6' } : eur
    lb.push([{ v: l.poste, style: l === b.total ? { gras: true, fond: '#f3f4f6', bordure: true } : { bordure: true } }, ...['prevu', 'estime', 'engage', 'facture', 'paye'].map((k) => ({ v: l[k], style: st })), { v: l.reste, style: { ...st, couleur: l.reste < 0 ? '#b3261e' : '#111111' } }])
  }
  return [
    { nom: 'Prestations', lignes, colonnes: [24, 18, 30, 11, 11, 16, 12, 12, 14, 13, 13, 18, 13, 12, 12, 11, 18, 11, 14], figer: { lignes: 2 } },
    { nom: 'Budget', lignes: lb, colonnes: [26, 14, 14, 16, 14, 14, 14], figer: { lignes: 2 } },
  ]
}
