import { reactive } from 'vue'
import { api } from './api.js'
import PHP from './relais-serveur.php?raw'

// Synchronisation en ligne avec l'app iPhone par une « boîte d'échange » PHP
// (hébergement web, sans base de données : un fichier par envoi).
// Tout est chiffré ici (AES-256-GCM) avec une clé secrète que le serveur ne connaît pas :
// le serveur ne voit que du charabia et le haché du jeton d'accès.
// data/relais.json : { url, secret, actif, invitation (code reçu, si invité·e), invites [{id, nom, email, telephone, code, cree}] (si on invite) }
export const relais = reactive({ charge: false, doc: {}, derniere: '', erreur: '', enCours: false, iphoneVu: false, versionServeur: 0, paquet: null, soutienServeur: null, licenceOfferte: '' })

export async function chargerRelais() {
  relais.doc = await api.global('relais')
  relais.charge = true
}
export async function enregistrerRelais(champs) {
  relais.doc = await api.saveGlobal('relais', { ...relais.doc, ...champs })
}
export const relaisActif = () => !!(relais.doc.actif && relais.doc.url && relais.doc.secret)
// Pour associer l'iPhone : glissé dans les fichiers envoyés par AirDrop
export const associationIphone = () => (relaisActif() ? { url: relais.doc.url, secret: relais.doc.secret } : null)
export const lienAssociation = () => `https://frbou.github.io/rg-jourj/#relais=${encodeURIComponent(relais.doc.url)}&cle=${encodeURIComponent(relais.doc.secret)}`

// --- Chiffrement (même code dans l'app iPhone) ---
const texte = new TextEncoder()
const enBase64 = (u8) => {
  let s = ''
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
  return btoa(s)
}
const deBase64 = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0))
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('')
const sha256 = (t) => {
  if (!globalThis.crypto?.subtle) throw new Error('Chiffrement indisponible dans ce navigateur : ouvrez RG avec Safari ou Chrome à jour (adresse 127.0.0.1)')
  return crypto.subtle.digest('SHA-256', texte.encode(t))
}
export const jetonDe = async (secret) => hex(await sha256('rg-auth:' + secret))
export const hacheJeton = async (secret) => hex(await sha256(await jetonDe(secret)))
const cleDe = async (secret) => crypto.subtle.importKey('raw', await sha256('rg-enc:' + secret), 'AES-GCM', false, ['encrypt', 'decrypt'])
export async function chiffrer(secret, objet) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cleDe(secret), texte.encode(JSON.stringify(objet))))
  const tout = new Uint8Array(12 + ct.length)
  tout.set(iv)
  tout.set(ct, 12)
  return 'rg1:' + enBase64(tout)
}
export async function dechiffrer(secret, contenu) {
  if (!String(contenu).startsWith('rg1:')) throw new Error('Contenu inconnu')
  const tout = deBase64(contenu.slice(4))
  const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: tout.subarray(0, 12) }, await cleDe(secret), tout.subarray(12))
  return JSON.parse(new TextDecoder().decode(clair))
}
export function nouveauSecret() {
  return enBase64(crypto.getRandomValues(new Uint8Array(24))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// --- Transport ---
async function appel(params, corps, doc = relais.doc) {
  const url = doc.url.replace(/\/+$/, '') + '/index.php?' + new URLSearchParams(params)
  let r
  try {
    r = await fetch(url, { method: corps === undefined ? 'GET' : 'POST', headers: { 'X-RG-Jeton': await jetonDe(doc.secret) }, body: corps, cache: 'no-store' })
  } catch {
    throw new Error(`Serveur injoignable (${doc.url}) : pas de réseau, adresse fausse ou index.php absent`)
  }
  const d = await r.json().catch(() => ({}))
  if (r.status === 401) throw new Error(doc.invitation ? "Accès refusé par le serveur : l'invitation a peut-être été retirée" : 'Clé refusée par le serveur : renvoyez le fichier index.php téléchargé depuis RG')
  if (r.status === 429) throw new Error("Serveur : trop d'essais avec une mauvaise clé depuis cette connexion, réessayez dans 1 h")
  if (!r.ok) throw new Error(d.erreur || `Erreur serveur ${r.status}`)
  return d
}
export const VERSION_SERVEUR = 15 // version du index.php généré par ce RG
export const lister = (doc) =>
  appel({}, undefined, doc).then((d) => {
    relais.versionServeur = d.version || 1
    relais.paquet = d.paquet || null
    relais.soutienServeur = d.soutien || null // invité·e : clé Soutien exigée par ce serveur ?
    relais.licenceOfferte = d.cleSoutien || '' // invité·e testeur·euse : licence offerte par la personne qui invite
    return d.fichiers || {}
  })
export async function lire(nom) {
  const d = await appel({ f: nom })
  return { rev: d.rev, objet: await dechiffrer(relais.doc.secret, d.data) }
}
export const supprimer = (nom) => appel({ f: nom, op: 'supprimer' }, '')
// Invité·e : envoie sa clé Soutien au serveur de la personne qui invite (vérifiée là-bas)
export const envoyerCleSoutien = (cle) =>
  appel({ op: 'soutien' }, JSON.stringify({ cle })).then((d) => (relais.soutienServeur = d.soutien || null))
const derniersEnvois = {}
// Publie un objet (ignoré s'il n'a pas changé depuis le dernier envoi, hors champ « genere »)
export async function publier(nom, objet, { forcer = false } = {}) {
  const empreinte = JSON.stringify({ ...objet, genere: undefined })
  if (!forcer && derniersEnvois[nom] === empreinte) return false
  await appel({ f: nom }, await chiffrer(relais.doc.secret, objet))
  derniersEnvois[nom] = empreinte
  return true
}

// --- Demandes de disponibilité (page de réponse servie par index.php : ?d=ID#k=CLÉ) ---
// Chaque lien a son identifiant (connu du serveur par son haché) et sa clé (après #, jamais envoyée) :
// la demande et la réponse sont chiffrées avec cette clé.
export const hacheDispo = async (id) => hex(await sha256('rg-dispo:' + id))
export const lienDispo = (lien) => `${relais.doc.url.replace(/\/+$/, '')}/?d=${lien.id}#k=${lien.k}`
// Lettres et chiffres seulement : un « - » ou « _ » en fin de lien est coupé par certaines messageries
const alphanum = (n) => {
  const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  return [...crypto.getRandomValues(new Uint8Array(n))].map((x) => c[x % 62]).join('')
}
export const nouveauLienDispo = () => ({ id: alphanum(32), k: alphanum(32) })
export const lienFragile = (lien) => /[^A-Za-z0-9]/.test(lien.id + lien.k)
export async function publierDemandeDispo(lien, objet, expire) {
  return appel({ op: 'dispo-creer' }, JSON.stringify({ h: await hacheDispo(lien.id), expire, data: await chiffrer(lien.k, objet) }))
}
export const listerDemandesDispo = () => appel({ op: 'dispos' }).then((d) => d.dispos || {})
export const supprimerDemandeDispo = async (lien) => appel({ op: 'dispo-suppr' }, JSON.stringify({ h: await hacheDispo(lien.id) }))
export async function lireReponseDispo(lien) {
  const r = await fetch(`${relais.doc.url.replace(/\/+$/, '')}/index.php?` + new URLSearchParams({ d: lien.id, op: 'lire' }), { cache: 'no-store' })
  if (!r.ok) throw new Error(`Réponse illisible (${r.status})`)
  const d = await r.json()
  return d.reponse ? dechiffrer(lien.k, d.reponse) : null
}

// --- Saisie de la main courante par des invité·es (page servie par index.php : ?m=ID#k=CLÉ) ---
// Même principe que les disponibilités : le serveur ne connaît que le haché de l'identifiant ;
// nom, profil et messages sont chiffrés avec la clé du lien (après #, jamais envoyée).
export const hacheLienMc = async (id) => hex(await sha256('rg-mc:' + id))
export const urlLienMc = (lien) => `${relais.doc.url.replace(/\/+$/, '')}/?m=${lien.id}#k=${lien.k}`
// publique : page de signalement ouverte à tous (QR code) → envois limités par adresse sur le serveur
export async function publierLienMc(lien, objet, expire, publique = false) {
  return appel({ op: 'mc-creer' }, JSON.stringify({ h: await hacheLienMc(lien.id), expire, data: await chiffrer(lien.k, objet), ...(publique ? { public: true } : {}) }))
}
export const listerLiensMc = () => appel({ op: 'mc' }).then((d) => d.liens || {})
// Liste complète : messages en attente et nombre de consignes par haché de lien
export const etatLiensMc = () => appel({ op: 'mc' }).then((d) => ({ attente: d.liens || {}, consignes: d.consignes || {} }))
// Consigne de la régie : une copie chiffrée par lien → { noms: {h: nom}, refus: [h] }
export async function envoyerConsigneMc(liens, objet) {
  const envois = []
  for (const lien of liens) envois.push({ h: await hacheLienMc(lien.id), data: await chiffrer(lien.k, objet) })
  return appel({ op: 'mc-consigne' }, JSON.stringify({ envois }))
}
export async function lireConsignesMc(lien) {
  const d = await appel({ op: 'mc-consignes' }, JSON.stringify({ h: await hacheLienMc(lien.id) }))
  const out = []
  for (const [nom, data] of Object.entries(d.consignes || {})) {
    try {
      out.push({ nom, consigne: await dechiffrer(lien.k, data) })
    } catch {
      // illisible : ignorée
    }
  }
  return out
}
export const retirerConsigneMc = async (lien, noms) => appel({ op: 'mc-consigne-suppr' }, JSON.stringify({ h: await hacheLienMc(lien.id), noms }))
export async function releverLienMc(lien) {
  const d = await appel({ op: 'mc-releve' }, JSON.stringify({ h: await hacheLienMc(lien.id) }))
  const out = []
  for (const [nom, data] of Object.entries(d.messages || {})) {
    try {
      out.push({ nom, message: await dechiffrer(lien.k, data) })
    } catch {
      out.push({ nom, message: null }) // illisible : effacé sans import
    }
  }
  return out
}
export const effacerMessagesMc = async (lien, noms) => appel({ op: 'mc-effacer' }, JSON.stringify({ h: await hacheLienMc(lien.id), noms }))
export const supprimerLienMc = async (lien) => appel({ op: 'mc-suppr' }, JSON.stringify({ h: await hacheLienMc(lien.id) }))

// --- Fichier index.php à déposer sur l'hébergement ---
export async function fichierServeur() {
  const h = await hacheJeton(relais.doc.secret)
  return PHP.replace('@@JETON@@', h).replace('@@SOUTIEN_EXIGE@@', relais.doc.exigerSoutien ? 'true' : 'false')
}

// --- Invitations : diffuser RG à d'autres régisseur·euses (lien personnel révocable) ---
export const estInvite = () => !!relais.doc.invitation
export const lienInvitation = (inv) => `${relais.doc.url.replace(/\/+$/, '')}/?i=${inv.code}`
export const pageTelechargement = () => (relais.doc.invitation ? `${relais.doc.url.replace(/\/+$/, '')}/?i=${relais.doc.invitation}` : '')
const opProprio = (op, corps) => appel({ op }, corps === undefined ? undefined : JSON.stringify(corps))
export const listerInvites = () => opProprio('invites')
export async function inviter({ nom, email = '', telephone = '' }) {
  const code = nouveauSecret()
  const id = nouvelIdInvite()
  const de = (await import('./state.js')).state.config?.identite?.nom || ''
  await opProprio('inviter', { id, nom, de, code: hex(await sha256('rg-invite:' + code)) })
  const inv = { id, nom, email, telephone, code, cree: new Date().toISOString() }
  await enregistrerRelais({ invites: [...(relais.doc.invites || []), inv] })
  return inv
}
const nouvelIdInvite = () => [...crypto.getRandomValues(new Uint8Array(8))].map((x) => (x % 36).toString(36)).join('') + Date.now().toString(36)
// Licence perpétuelle offerte (testeur·euse) : clé fabriquée par le RG local (clé privée sur cet ordinateur), déposée sur le serveur
export async function offrirLicence(inv) {
  const { cle } = await api.fabriquerSoutien({ nom: inv.nom })
  await opProprio('licence', { id: inv.id, cle })
  await enregistrerRelais({ invites: (relais.doc.invites || []).map((x) => (x.id === inv.id ? { ...x, licence: cle } : x)) })
  return cle
}
export const revoquerInvite = (id, revoque) => opProprio('revoquer', { id, revoque })
export async function oublierInvite(id) {
  await opProprio('oublier', { id })
  await enregistrerRelais({ invites: (relais.doc.invites || []).filter((x) => x.id !== id) })
  return true
}
// Envoi du zip d'un système (fabriqué par le serveur local de RG) puis de la version
export async function publierPaquet(os) {
  const r = await fetch(`/api/diffusion/paquet?os=${os}`)
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erreur || `Zip ${os} impossible`)
  return appel({ op: 'paquet', os }, await r.blob())
}
export const publierVersion = (version, notes) => opProprio('publier', { version, notes })

// Côté invité·e : lien reçu → inscription (clé créée ici, seul son haché part) puis synchro activée
export function lireLienInvitation(lien) {
  let u
  try {
    u = new URL(String(lien).trim())
  } catch {
    throw new Error("Ce n'est pas un lien : collez le lien complet reçu (https://…/?i=…)")
  }
  const code = u.searchParams.get('i')
  if (!code) throw new Error("Lien d'invitation incomplet (il manque « ?i=… »)")
  return { url: (u.origin + u.pathname).replace(/\/index\.php$/, '').replace(/\/+$/, ''), code }
}
export async function accepterInvitation(lien) {
  const { url, code } = lireLienInvitation(lien)
  const secret = nouveauSecret()
  let r
  try {
    r = await fetch(`${url}/index.php?` + new URLSearchParams({ i: code, op: 'inscrire' }), { method: 'POST', body: JSON.stringify({ jeton: await hacheJeton(secret) }), cache: 'no-store' })
  } catch {
    throw new Error(`Serveur injoignable (${url}) : vérifiez la connexion internet`)
  }
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(r.status === 401 ? "Lien d'invitation inconnu : vérifiez-le ou demandez-en un nouveau" : d.erreur || `Erreur serveur ${r.status}`)
  await enregistrerRelais({ url, secret, actif: true, invitation: code })
  relais.paquet = d.paquet || null
  return d
}
// Nouvelle version publiée par la personne qui invite ? (x.y.z, beta : x.y.z-beta.n, plus ancienne que x.y.z)
export function versionPlusRecente(publiee, actuelle) {
  const lire = (v) => {
    const [base, pre] = String(v || '').split('-')
    const n = base.split('.').map((x) => Number(x) || 0)
    return [n[0] || 0, n[1] || 0, n[2] || 0, pre ? Number(pre.replace(/\D+/g, '')) || 0 : Infinity]
  }
  const a = lire(publiee)
  const b = lire(actuelle)
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

// Mise à jour depuis RG : le serveur local télécharge le zip (jeton de la boîte), l'installe et redémarre
export async function mettreAJour(version) {
  const { url } = relais.doc
  return api.miseAJour({ url, jeton: await jetonDe(relais.doc.secret), version })
}
