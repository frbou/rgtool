import { nomComplet, lieux, totalCachets, ETATS_CONTRAT } from './annuaire.js'
import { horsTravail, finMinuit } from './planning.js'
import { toast } from './state.js'

// --- Téléchargement d'un fichier généré dans le navigateur (hors ligne) ---
export function telecharger(nom, contenu, type) {
  const blob = new Blob([contenu], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nom
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export const nomFichier = (s) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'export'

// --- CSV (séparateur « ; » et BOM UTF-8 : s'ouvre directement dans Excel ou Numbers en français) ---
export function csv(lignes) {
  const champ = (v) => {
    if (v === null || v === undefined) return ''
    const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v)
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  return '\uFEFF' + lignes.map((l) => l.map(champ).join(';')).join('\r\n') + '\r\n'
}

export function csvAnnuaire(personnes) {
  const lignes = [['Prénom', 'Nom', 'Catégorie', 'Statut', 'Métiers', 'Téléphone', 'E-mail', 'Ville', 'Régime alimentaire', "Contact d'urgence", "Téléphone d'urgence", 'Cachet brut habituel', 'Tarif journalier HT', 'Habilitations', 'Notes']]
  for (const p of [...personnes].sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr'))) {
    lignes.push([
      p.prenom, p.nom, p.categorie, p.statut, (p.metiers || []).map((m) => (p.niveaux?.[m] === 'occasionnel' ? m + ' (occasionnel)' : m)).join(', '), p.telephone, p.email, p.ville, p.regimeAlimentaire,
      p.urgence?.nom, p.urgence?.telephone, p.tarif?.cachetBrut ?? '', p.tarif?.journalierHT ?? '',
      (p.habilitations || []).map((h) => [h.type, h.detail, h.expiration ? 'exp. ' + h.expiration : ''].filter(Boolean).join(' ')).join(' | '),
      p.notes,
    ])
  }
  return csv(lignes)
}

// sources : [{ cle, nom, doc: { items: affectations } }]
export function csvCachets(sources, personnes) {
  const trouver = (id) => personnes.find((p) => p.id === id)
  const libContrat = (v) => ETATS_CONTRAT.find((e) => e.v === v)?.label || v
  const lignes = [['Projet', 'Personne', 'Fonction', 'Date', 'Nombre', 'Brut unitaire', 'Total brut', 'Note', 'Contrat', 'DPAE']]
  for (const s of sources) {
    for (const a of s.doc.items || []) {
      const nom = nomComplet(trouver(a.personneId))
      const cachets = a.cachets?.length ? a.cachets : [null]
      for (const c of cachets) {
        const n = Number(c?.nombre) || 0
        const u = Number(c?.montantBrut) || 0
        lignes.push([s.nom, nom, a.fonction, c?.date || '', c ? n : '', c ? u : '', c ? n * u : '', c?.note || '', libContrat(a.contrat), a.dpae ? 'Faite' : 'À faire'])
      }
    }
  }
  return csv(lignes)
}

// Heures convoquées par personne et par jour, tous projets (d'après le planning).
export function csvHeures(sources, personnes, du, au) {
  const parCle = new Map()
  for (const s of sources) {
    for (const e of s.doc.items || []) {
      const jour = e.debut.slice(0, 10)
      if ((du && jour < du) || (au && jour > au)) continue
      for (const pid of e.convoques || []) {
        const k = pid + '|' + jour
        if (!parCle.has(k)) parCle.set(k, { pid, jour, debut: e.debut, fin: e.fin, travail: 0, projets: new Set() })
        const x = parCle.get(k)
        if (e.debut < x.debut) x.debut = e.debut
        if (e.fin > x.fin) x.fin = e.fin
        if (!horsTravail(e)) x.travail += (new Date(e.fin) - new Date(e.debut)) / 3600000
        x.projets.add(s.nom)
      }
    }
  }
  const trouver = (id) => personnes.find((p) => p.id === id)
  const lignes = [['Personne', 'Date', 'Première convocation', 'Fin', 'Heures de travail', 'Amplitude (h)', 'Projets']]
  const liste = [...parCle.values()].sort((a, b) => nomComplet(trouver(a.pid)).localeCompare(nomComplet(trouver(b.pid)), 'fr') || a.jour.localeCompare(b.jour))
  for (const x of liste) {
    const amplitude = (new Date(x.fin) - new Date(x.debut)) / 3600000
    lignes.push([nomComplet(trouver(x.pid)), x.jour, x.debut.slice(11, 16), x.fin.slice(0, 10) === x.jour ? x.fin.slice(11, 16) : finMinuit(x.jour, x.fin) ? '24:00' : x.fin.slice(11, 16) + ' (+1)', Math.round(x.travail * 100) / 100, Math.round(amplitude * 100) / 100, [...x.projets].join(', ')])
  }
  return csv(lignes)
}

// Heures réelles d'un projet : une ligne par personne et par jour pointé.
// reel : Map 'pid|jour' → plages ; prevu : Map 'pid|jour' → { h }
export function csvPointage(nomProjet, reel, prevu, personnes, fonctionDe) {
  const trouver = (id) => personnes.find((p) => p.id === id)
  const arrondi = (h) => Math.round(h * 100) / 100
  const lignes = [['Projet', 'Personne', 'Fonction', 'Date', 'Début', 'Fin', 'Pauses (min)', 'Heures réelles', 'Heures prévues', 'Écart (h)', 'Notes']]
  const cles = [...reel.keys()].sort((a, b) => {
    const [pa, ja] = a.split('|')
    const [pb, jb] = b.split('|')
    return nomComplet(trouver(pa)).localeCompare(nomComplet(trouver(pb)), 'fr') || ja.localeCompare(jb)
  })
  for (const k of cles) {
    const [pid, jour] = k.split('|')
    const plages = reel.get(k)
    let h = 0
    let pause = 0
    let fin = plages[0].fin
    for (const x of plages) {
      pause += Number(x.pauseMin) || 0
      h += (new Date(x.fin) - new Date(x.debut)) / 3600000 - (Number(x.pauseMin) || 0) / 60
      if (x.fin > fin) fin = x.fin
    }
    const hp = prevu.get(k)?.h || 0
    lignes.push([
      nomProjet, nomComplet(trouver(pid)), fonctionDe(pid), jour, plages[0].debut.slice(11, 16),
      fin.slice(0, 10) === jour ? fin.slice(11, 16) : finMinuit(jour, fin) ? '24:00' : fin.slice(11, 16) + ' (+1)', pause, arrondi(h), arrondi(hp), arrondi(h - hp),
      plages.map((x) => x.note).filter(Boolean).join(' | '),
    ])
  }
  return csv(lignes)
}

// Récapitulatif des cachets d'un projet : total par personne
export const resumeCachets = (items) => items.reduce((s, a) => s + totalCachets(a).brut, 0)

// --- iCalendar (.ics) ---
const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
const utc = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
function plier(ligne) {
  // Lignes de 75 octets maximum (RFC 5545), repliées avec une espace
  const out = []
  let cur = ''
  let octets = 0
  for (const ch of ligne) {
    const n = new TextEncoder().encode(ch).length
    if (octets + n > 74) {
      out.push(cur)
      cur = ' '
      octets = 1
    }
    cur += ch
    octets += n
  }
  out.push(cur)
  return out.join('\r\n')
}

// evenements : [{ e, projet: { cle, nom } }]
export function ics(nomCalendrier, evenements, personnes) {
  const trouver = (id) => personnes.find((p) => p.id === id)
  const maintenant = utc(new Date().toISOString())
  const l = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RG Regie generale//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + esc(nomCalendrier)]
  for (const { e, projet } of evenements) {
    const lieu = e.lieuId ? lieux.trouver(e.lieuId) : null
    const adresse = lieu ? [lieu.nom, lieu.adresse, [lieu.codePostal, lieu.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ') : ''
    const description = [
      `${e.type} — ${projet.nom}`,
      (e.convoques || []).length ? 'Convoqués : ' + e.convoques.map((id) => nomComplet(trouver(id))).join(', ') : '',
      e.notes,
    ].filter(Boolean).join('\n')
    l.push(
      'BEGIN:VEVENT',
      `UID:${projet.cle}-${e.id}@rg.local`,
      `DTSTAMP:${maintenant}`,
      `DTSTART:${utc(e.debut)}`,
      `DTEND:${utc(e.fin)}`,
      'SUMMARY:' + esc(`${e.titre} · ${projet.nom}`),
      ...(adresse ? ['LOCATION:' + esc(adresse)] : []),
      'DESCRIPTION:' + esc(description),
      'END:VEVENT',
    )
  }
  l.push('END:VCALENDAR')
  return l.map(plier).join('\r\n') + '\r\n'
}

// --- Contacts (.vcf, vCard 3.0) ---
// contacts : [{ uid, prenom, nom, org, titre, tel, email, note }]
// Une fiche « liste » (groupe au format Apple) rassemble les contacts sous nomListe :
// Contacts (Mac, iPhone) crée la liste à l'import ; les autres logiciels l'ignorent.
export function vcf(nomListe, contacts) {
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\;')
  const l = []
  for (const c of contacts) {
    const fn = [c.prenom, c.nom].filter(Boolean).join(' ') || c.org || 'Sans nom'
    l.push(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'PRODID:-//RG Regie generale//FR',
      `UID:${c.uid}`,
      `N:${esc(c.nom)};${esc(c.prenom)};;;`,
      `FN:${esc(fn)}`,
      ...(c.org ? [`ORG:${esc(c.org)}`] : []),
      ...(c.titre ? [`TITLE:${esc(c.titre)}`] : []),
      ...(c.tel ? [`TEL;TYPE=CELL,VOICE:${c.tel}`] : []),
      ...(c.email ? [`EMAIL;TYPE=INTERNET:${c.email}`] : []),
      ...(c.note ? [`NOTE:${esc(c.note)}`] : []),
      `CATEGORIES:${esc(nomListe)}`,
      'END:VCARD',
    )
  }
  l.push(
    'BEGIN:VCARD',
    'VERSION:3.0',
    'PRODID:-//RG Regie generale//FR',
    `UID:rg-liste-${nomFichier(nomListe).toLowerCase()}`,
    `N:${esc(nomListe)};;;;`,
    `FN:${esc(nomListe)}`,
    'X-ADDRESSBOOKSERVER-KIND:group',
    ...contacts.map((c) => `X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:${c.uid}`),
    'END:VCARD',
  )
  return l.map(plier).join('\r\n') + '\r\n'
}

// Fichier pour l'iPhone : feuille de partage de Safari (AirDrop) ; si Safari refuse (clic trop ancien,
// après un chargement), un bouton « AirDrop… » dans la notification relance le partage ;
// sinon, fichier téléchargé à envoyer par AirDrop depuis le Finder.
export async function partagerFichier(nom, contenu) {
  const fichier = new File([contenu], nom, { type: 'application/json' })
  const partager = () => navigator.share({ files: [fichier], title: nom })
  if (navigator.canShare?.({ files: [fichier] })) {
    try {
      await partager()
      return true
    } catch (e) {
      if (e.name === 'AbortError') return false
      if (e.name === 'NotAllowedError') {
        toast("Fichier prêt pour le téléphone", 'ok', { label: 'AirDrop…', fn: () => partager().catch(() => {}) })
        return true
      }
    }
  }
  telecharger(nom, contenu, 'application/json')
  toast("Fichier créé (Téléchargements) : envoyez-le au téléphone (AirDrop, e-mail, messagerie…), puis chargez-le dans RGtool Jour J")
  return true
}
