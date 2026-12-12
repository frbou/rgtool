// Import de contacts vCard (.vcf : Contacts du Mac et de l'iPhone, Google Contacts,
// Outlook, Android) : versions 2.1, 3.0 et 4.0, plusieurs fiches par fichier.

// Texte d'un fichier : UTF-8, sinon Windows-1252 (anciens exports Outlook)
export async function lireFichierVcf(fichier) {
  const octets = new Uint8Array(await fichier.arrayBuffer())
  const utf8 = new TextDecoder('utf-8').decode(octets)
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(octets) : utf8
}

// Décodage quoted-printable (vCard 2.1) vers du texte dans le jeu de caractères donné
function decoderQP(valeur, charset) {
  const octets = []
  for (let i = 0; i < valeur.length; i++) {
    const c = valeur[i]
    if (c === '=' && /^[0-9A-Fa-f]{2}$/.test(valeur.slice(i + 1, i + 3))) {
      octets.push(parseInt(valeur.slice(i + 1, i + 3), 16))
      i += 2
    } else octets.push(...new TextEncoder().encode(c))
  }
  try {
    return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(octets))
  } catch {
    return new TextDecoder('utf-8').decode(new Uint8Array(octets))
  }
}

const deseschapper = (v) => v.replace(/\\([nN])/g, '\n').replace(/\\([,;:\\])/g, '$1')
// Découpe d'une valeur structurée (N, ADR) sur les « ; » non échappés
const composantes = (v) => v.split(/(?<!\\);/).map((x) => deseschapper(x).trim())

// Lignes logiques : dépliage (ligne suivante commençant par espace ou tabulation)
// et lignes quoted-printable coupées par « = » en fin de ligne
function lignes(texte) {
  const brutes = texte.replace(/\r\n?/g, '\n').split('\n')
  const out = []
  for (const l of brutes) {
    const prec = out.length - 1
    if (prec >= 0 && /^[ \t]/.test(l)) out[prec] += l.slice(1)
    else if (prec >= 0 && /ENCODING=QUOTED-PRINTABLE/i.test(out[prec].split(':')[0]) && out[prec].endsWith('=')) out[prec] = out[prec].slice(0, -1) + l
    else out.push(l)
  }
  return out.filter((l) => l.trim())
}

// Une propriété : groupe.NOM;PARAM=VAL;TYPE=a,b:valeur
function propriete(ligne) {
  const i = ligne.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/)
  if (i < 0) return null
  const tete = ligne.slice(0, i).split(';')
  let valeur = ligne.slice(i + 1)
  const nom = tete[0].replace(/^.*\./, '').toUpperCase()
  const types = []
  let encodage = ''
  let charset = ''
  for (const p of tete.slice(1)) {
    const [k, v] = p.includes('=') ? [p.slice(0, p.indexOf('=')).toUpperCase(), p.slice(p.indexOf('=') + 1).replace(/"/g, '')] : ['TYPE', p]
    if (k === 'TYPE') types.push(...v.toUpperCase().split(','))
    else if (k === 'ENCODING') encodage = v.toUpperCase()
    else if (k === 'CHARSET') charset = v
    else if (k === 'PREF' || k === 'PREF=1') types.push('PREF')
  }
  if (encodage === 'QUOTED-PRINTABLE') valeur = decoderQP(valeur, charset)
  return { nom, types, valeur }
}

// Texte vCard → liste de contacts { prenom, nom, telephones [{numero, types}], emails, ville, organisation, fonction, note }
export function lireVcards(texte) {
  const contacts = []
  let c = null
  for (const l of lignes(texte)) {
    const p = propriete(l)
    if (!p) continue
    if (p.nom === 'BEGIN' && /VCARD/i.test(p.valeur)) {
      c = { prenom: '', nom: '', fn: '', telephones: [], emails: [], ville: '', organisation: '', fonction: '', note: '' }
      continue
    }
    if (!c) continue
    if (p.nom === 'END') {
      if (!c.nom && !c.prenom && c.fn) {
        const m = c.fn.trim().split(/\s+/)
        c.prenom = m.length > 1 ? m.slice(0, -1).join(' ') : ''
        c.nom = m.at(-1) || ''
      }
      if (!c.nom && !c.prenom && c.organisation) c.nom = c.organisation
      if (c.nom || c.prenom || c.telephones.length || c.emails.length) contacts.push(c)
      c = null
      continue
    }
    const v = p.valeur
    switch (p.nom) {
      case 'N': {
        const [nom, prenom, autres] = composantes(v)
        c.nom = nom || ''
        c.prenom = [prenom, autres].filter(Boolean).join(' ')
        break
      }
      case 'FN':
        c.fn = deseschapper(v).trim()
        break
      case 'TEL': {
        const numero = deseschapper(v).replace(/^tel:/i, '').trim()
        if (numero) c.telephones.push({ numero, types: p.types })
        break
      }
      case 'EMAIL': {
        const e = deseschapper(v).replace(/^mailto:/i, '').trim()
        if (e) c.emails.push(e)
        break
      }
      case 'ADR':
        if (!c.ville) c.ville = composantes(v)[3] || ''
        break
      case 'ORG':
        c.organisation = composantes(v).filter(Boolean).join(', ')
        break
      case 'TITLE':
      case 'ROLE':
        if (!c.fonction) c.fonction = deseschapper(v).trim()
        break
      case 'NOTE':
        c.note = deseschapper(v).trim()
        break
    }
  }
  return contacts
}

// Numéro de téléphone principal : mobile d'abord, puis préféré, puis le premier
export function telephonePrincipal(c) {
  const t = c.telephones
  return (t.find((x) => x.types.some((y) => y === 'CELL' || y === 'MOBILE' || y === 'IPHONE')) || t.find((x) => x.types.includes('PREF')) || t[0])?.numero || ''
}

// Comparaisons pour repérer une personne déjà dans l'annuaire
export const chiffres = (t) => String(t || '').replace(/\D/g, '').replace(/^0033/, '0').replace(/^33(?=\d{9}$)/, '0')
export const sansAccents = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

export function trouverDoublon(c, liste) {
  const mails = new Set(c.emails.map((e) => e.toLowerCase()))
  const tels = new Set(c.telephones.map((t) => chiffres(t.numero)).filter((t) => t.length >= 9))
  const nom = sansAccents(`${c.prenom} ${c.nom}`)
  return (
    liste.find((p) => p.email && mails.has(p.email.toLowerCase())) ||
    liste.find((p) => p.telephone && tels.has(chiffres(p.telephone))) ||
    liste.find((p) => nom && sansAccents(`${p.prenom} ${p.nom}`) === nom) ||
    null
  )
}

// Notes ajoutées à la fiche : ce qui n'a pas de champ dans RG
export function notesContact(c, metierRetenu) {
  const tel = telephonePrincipal(c)
  const l = []
  if (c.organisation) l.push(`Société : ${c.organisation}`)
  if (c.fonction && !metierRetenu) l.push(`Fonction : ${c.fonction}`)
  const autresTels = c.telephones.filter((t) => t.numero !== tel).map((t) => t.numero)
  if (autresTels.length) l.push(`Autres téléphones : ${autresTels.join(', ')}`)
  if (c.emails.length > 1) l.push(`Autres e-mails : ${c.emails.slice(1).join(', ')}`)
  if (c.note) l.push(c.note)
  return l.join('\n')
}

// Métier de la liste des Paramètres correspondant à la fonction du contact
export function metierDe(c, metiers) {
  const f = sansAccents(c.fonction)
  if (!f) return ''
  return metiers.find((m) => sansAccents(m) === f) || ''
}
