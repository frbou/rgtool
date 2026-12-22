// RG Jour J (iPhone) : la journée préparée dans RG sur le Mac, reçue par
// AirDrop, consultable hors connexion ; main courante saisie sur place et
// renvoyée au Mac par AirDrop (« Sync ») ou, si RG l'a activée, par la synchronisation
// en ligne : contenus chiffrés de bout en bout (AES-256), illisibles pour le serveur.
'use strict'
const VERSION_APP = '1.19.0'
const CLE = 'rg-jourj'

// ---------- État (enregistré dans l'iPhone) ----------
let etat = { donnees: null, messages: [], service: 'Général', severite: 'info', plages: [], supprimees: [], pointageAEnvoyer: false, matPointages: {}, matAnnules: {}, matAEnvoyer: false, matEtape: '', dispos: null, options: [], disposOuvert: false, bureau: { projets: {}, taches: {}, notes: {} }, bureauAEnvoyer: false, pretsScans: {}, pretsAEnvoyer: false, pretOuvert: '', pretMode: 'sortie', mesHeures: [], aemRecues: [], mhPour: '', relais: null, revs: {}, relaisEtat: null, journees: [], choixJour: null, dernierJourj: '', alertes: [], alertesVues: [], liensRegie: null, consignesEnvoyees: [] }
try {
  const s = JSON.parse(localStorage.getItem(CLE) || 'null')
  if (s) etat = { ...etat, ...s }
} catch (e) {}
const sauverSansEnvoi = () => {
  try {
    localStorage.setItem(CLE, JSON.stringify(etat))
  } catch (e) {
    toast("Impossible d'enregistrer sur l'iPhone (mémoire pleine ?)")
  }
}
// Chaque saisie est envoyée au Mac quelques secondes après (si la synchro en ligne est active)
const sauver = () => {
  sauverSansEnvoi()
  if (!tourEnCours) planifierEnvoi()
}

const $ = (s) => document.querySelector(s)
const el = (tag, attrs = {}, ...enfants) => {
  const n = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v
    else if (k === 'style') n.style.cssText = v
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v)
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v)
  }
  for (const e of enfants.flat()) if (e !== null && e !== undefined && e !== false) n.append(e.nodeType ? e : document.createTextNode(e))
  return n
}
const pad = (n) => String(n).padStart(2, '0')
const isoMaintenant = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const heure = (iso) => {
  const [h, m] = iso.slice(11, 16).split(':')
  return m === '00' ? `${Number(h)} h` : `${Number(h)} h ${m}`
}
const fin = (x) => heure(x.fin) + (x.fin.slice(0, 10) > x.debut.slice(0, 10) ? ' (+1)' : '')
const telLien = (t) => 'tel:' + String(t || '').replace(/[^\d+]/g, '')
const nouvelId = (pre = 'jrn') => pre + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

let minuterieToast = null
// toast() est une fonction globale du script : déjà visible comme window.toast pour les modules (timers-vue.js)
function toast(t) {
  const n = $('#toast')
  n.textContent = t
  n.hidden = false
  clearTimeout(minuterieToast)
  minuterieToast = setTimeout(() => (n.hidden = true), 3500)
}

// ---------- Photos de la main courante (IndexedDB : trop lourdes pour localStorage) ----------
let baseP = null
const basePhotos = () => (baseP ||= new Promise((ok, ko) => {
  const r = indexedDB.open('rg-jourj-photos', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('photos')
  r.onsuccess = () => ok(r.result)
  r.onerror = () => ko(r.error)
}))
async function photoOp(mode, fn) {
  const db = await basePhotos()
  return new Promise((ok, ko) => {
    const t = db.transaction('photos', mode)
    const req = fn(t.objectStore('photos'))
    t.oncomplete = () => ok(req?.result)
    t.onerror = () => ko(t.error)
  })
}
const lirePhoto = (id) => photoOp('readonly', (s) => s.get(id)).catch(() => null)
const ecrirePhoto = (id, data) => photoOp('readwrite', (s) => s.put(data, id))
async function nettoyerPhotos() {
  try {
    const garder = new Set(etat.messages.filter((m) => m.photo).map((m) => m.id))
    const cles = await photoOp('readonly', (s) => s.getAllKeys())
    await photoOp('readwrite', (s) => { for (const k of cles || []) if (!garder.has(k)) s.delete(k) })
  } catch (e) {}
}
// Réduite à 1600 px, JPEG ~75 % (quelques centaines de Ko)
async function reduirePhoto(fichier) {
  const url = URL.createObjectURL(fichier)
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url })
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * k)
    c.height = Math.round(img.naturalHeight * k)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.75)
  } finally {
    URL.revokeObjectURL(url)
  }
}
const cachePhotos = new Map()

// ---------- Chargement d'une journée ----------
async function charger(fichier) {
  let d
  try {
    d = JSON.parse(await fichier.text())
  } catch (e) {
    return toast("Ce fichier n'est pas lisible.")
  }
  associer(d.relais)
  if (d.format === 'rg-dispos') return chargerDispos(d)
  if (d.format !== 'rg-jourj') return toast("Ce fichier ne vient pas de RG (Jour J → Préparer l'iPhone, ou Bureau → Mes dispos → iPhone).")
  ajouterAuCatalogue(d)
  if (appliquerJournee(d) !== false) {
    etat.choixJour = { projetId: d.projet.id, jour: d.jour }
    sauver()
  }
}
// auto = reçue en ligne : pas de question ; renvoie false si elle ne peut pas encore remplacer la journée en cours
function appliquerJournee(d, auto = false) {
  const premiere = !etat.donnees
  const memeProjet = etat.donnees && etat.donnees.projet.id === d.projet.id
  const autreJour = !!etat.donnees && etat.donnees.jour !== d.jour
  const nonEnvoyes = etat.messages.filter((m) => m.origine === 'iphone' && !m.exporte)
  // Heures pointées : propres au jour ; matériel : propre au projet
  const pointageNonEnvoye = (etat.pointageAEnvoyer && (!memeProjet || autreJour)) || (etat.matAEnvoyer && !memeProjet)
  if ((!memeProjet && nonEnvoyes.length) || pointageNonEnvoye) {
    if (auto) return false
    if (!confirm(`Des ${nonEnvoyes.length ? 'messages' : ''}${nonEnvoyes.length && pointageNonEnvoye ? ' et des ' : ''}${pointageNonEnvoye ? 'heures pointées' : ''} de « ${etat.donnees.projet.nom} » n'ont pas été envoyés au Mac. Les remplacer quand même ?`)) return false
  }
  const nouvelle = !etat.donnees || !memeProjet || etat.donnees.jour !== d.jour
  // Messages : ceux du Mac + ceux saisis ici (même projet), sans doublon
  const parId = new Map()
  for (const m of d.messages || []) parId.set(m.id, { ...m, origine: 'mac' })
  // Saisis ici : gardés s'ils ne sont pas envoyés, ou s'ils sont de ce jour
  if (memeProjet) for (const m of etat.messages) if (m.origine === 'iphone' && (!m.exporte || m.quand?.slice(0, 10) === d.jour)) parId.set(m.id, m)
  etat.donnees = d
  etat.messages = [...parId.values()]
  // Pointage : celui du Mac, sauf si des heures saisies ici (même projet) n'ont pas encore été envoyées
  if (!(memeProjet && !autreJour && etat.pointageAEnvoyer)) {
    etat.plages = (d.pointage?.plages || []).map((x) => ({ ...x }))
    etat.supprimees = []
    etat.pointageAEnvoyer = false
  }
  // Matériel : pointages du Mac ; ceux saisis ici et pas encore envoyés gardés s'ils sont plus récents
  // (une annulation du Mac efface ce qui est plus ancien ; les annulations faites ici et pas envoyées restent)
  const matMac = JSON.parse(JSON.stringify(d.materiel?.pointages || {}))
  const annulesMac = d.materiel?.annules || {}
  if (memeProjet && etat.matAEnvoyer) {
    for (const [cle, et] of Object.entries(etat.matPointages || {}))
      for (const [e, p] of Object.entries(et)) if ((!matMac[cle]?.[e] || matMac[cle][e].le < p.le) && !(annulesMac[cle + '|' + e] >= p.le)) (matMac[cle] ||= {})[e] = p
    for (const [k, le] of Object.entries(etat.matAnnules || {})) {
      const [cle, e] = k.split('|')
      if (matMac[cle]?.[e] && matMac[cle][e].le <= le) delete matMac[cle][e]
    }
  } else {
    etat.matAEnvoyer = false
    etat.matAnnules = {}
  }
  etat.matPointages = matMac
  if (!d.services.some((s) => s.nom === etat.service)) etat.service = d.services[0]?.nom || 'Général'
  sauver()
  nettoyerPhotos()
  if (!auto) fermerMenu()
  if (!auto || nouvelle) toast(`${auto ? 'Reçue du Mac' : 'Journée chargée'} : ${d.projet.nom} · ${d.titreJour}`)
  if (auto && !nouvelle) return rafraichir()
  if (auto && (VUES_JOURNEE.includes(vue) || (premiere && ['dispos', 'vide'].includes(vue)))) vue = 'jourj'
  afficher()
}
// Mise à jour discrète de l'écran (données reçues en ligne), sans changer d'onglet
function rafraichir() {
  if (!$('#feuille-option').hidden || !$('#feuille-heure').hidden) return
  if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return afficherDispos()
  afficher()
}
document.querySelectorAll('[data-charger]').forEach((i) =>
  i.addEventListener('change', (ev) => {
    const f = ev.target.files?.[0]
    ev.target.value = ''
    if (f) charger(f)
  }),
)

// ---------- Sync : fichier de la main courante à renvoyer au Mac ----------
// Ce qu'il y a à envoyer au Mac ; enLigne : seulement le neuf (les messages déjà envoyés sont déjà dans RG)
async function preparerRetour(enLigne = false) {
  const d = etat.donnees
  const miens = d ? etat.messages.filter((m) => m.origine === 'iphone' && (!enLigne || !m.exporte)) : []
  const completes = d ? etat.plages.filter((x) => x.fin) : []
  const enCours = d ? etat.plages.length - completes.length : 0
  const pointage = !!d && etat.pointageAEnvoyer
  const materiel = !!d && etat.matAEnvoyer
  const options = etat.options.filter((o) => !o.exporte)
  const heuresMoi = etat.mesHeures.filter((x) => x.fin && !x.exporte)
  const aem = etat.aemRecues.filter((a) => !a.exporte)
  const prets = etat.pretsAEnvoyer && Object.keys(etat.pretsScans || {}).length > 0
  const B = bureauLocal()
  const bureau = etat.bureauAEnvoyer && ['projets', 'taches', 'notes'].some((k) => Object.values(B[k]).some((x) => x.le))
  if (!miens.length && !pointage && !materiel && !options.length && !heuresMoi.length && !aem.length && !prets && !bureau) return null
  // Photos : seulement celles pas encore envoyées
  const photos = {}
  for (const m of miens) if (m.photo && !m.photoEnvoyee) photos[m.id] = cachePhotos.get(m.id) || (await lirePhoto(m.id))
  const contenu = {
    format: 'rg-jourj-retour',
    version: 1,
    projet: d ? d.projet : null,
    jour: d ? d.jour : null,
    exporteLe: new Date().toISOString(),
    messages: miens.map(({ id, quand, service, severite, texte, cree }) => ({ id, quand, service, severite, texte, cree, ...(photos[id] ? { photo: photos[id] } : {}) })),
    pointage: pointage ? { plages: completes, supprimees: etat.supprimees } : null,
    materiel: materiel ? { pointages: etat.matPointages, annules: etat.matAnnules || {} } : null,
    options: options.map(({ id, dateId, origine, statut, maj, debut, fin, organisme, contact, tel, libelle, notes, cree }) => ({ id, dateId, origine, statut, maj, debut, fin, organisme, contact, tel, libelle, notes, cree })),
    mesHeures: heuresMoi.map(({ id, jour, debut, fin, pauseMin, employeur, projetId, note }) => ({ id, jour, debut, fin, pauseMin, employeur, projetId, note })),
    aemRecues: aem.map((a) => a.id),
    prets: prets ? etat.pretsScans : null,
    // Seulement ce qui a été enregistré (une note ouverte puis abandonnée n'a pas de date)
    bureau: bureau ? { projets: Object.values(B.projets).filter((x) => x.le), taches: Object.values(B.taches).filter((x) => x.le), notes: Object.values(B.notes).filter((x) => x.le) } : null,
  }
  const nbHeures = pointage ? completes.length : 0
  const resume = [miens.length ? `${miens.length} message(s)` : '', Object.keys(photos).length ? `${Object.keys(photos).length} photo(s)` : '', nbHeures ? `${nbHeures} plage(s) d'heures` : '', materiel ? 'pointage du matériel' : '', options.length ? `${options.length} option(s)` : '', heuresMoi.length ? `${heuresMoi.length} jour(s) de mes heures` : '', aem.length ? `${aem.length} AEM reçue(s)` : '', prets ? 'scans du parc' : '', bureau ? 'projets, to-do et notes' : ''].filter(Boolean).join(', ')
  const marquer = () => {
    for (const m of miens) m.exporte = true
    for (const o of options) o.exporte = true
    for (const x of heuresMoi) x.exporte = true
    for (const a of aem) a.exporte = true
    for (const m of miens) if (photos[m.id]) m.photoEnvoyee = true
    if (pointage && !enCours) etat.pointageAEnvoyer = false
    if (materiel) etat.matAEnvoyer = false
    if (prets) etat.pretsAEnvoyer = false
    if (bureau) etat.bureauAEnvoyer = false
  }
  return { contenu, marquer, resume, enCours, options }
}
function apresEnvoi() {
  sauver()
  if (etat.donnees) {
    afficherMessages()
    afficherHeures()
    afficherMateriel()
  }
  afficherDispos()
  afficherPrets()
  afficherProjets()
}

// Envoi par AirDrop (fichier)
async function synchroniser() {
  const r = await preparerRetour()
  if (!r) return toast("Rien à envoyer : aucun message, pointage, option ni heure saisi sur l'iPhone.")
  if (r.enCours && !confirm(`${r.enCours} pointage(s) sans heure de départ ne seront pas envoyés. Continuer ?`)) return
  const d = etat.donnees
  const propre = (d ? d.projet.nom : 'Dispos').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w() -]+/g, '-').replace(/-+/g, '-').trim()
  const nom = `RG iPhone - ${propre} - ${isoMaintenant().replace('T', ' ').replace(':', 'h')}.json`
  const fichier = new File([JSON.stringify(r.contenu, null, 1)], nom, { type: 'application/json' })
  try {
    if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
      await navigator.share({ files: [fichier], title: 'RGtool Jour J' })
    } else {
      const a = el('a', { href: URL.createObjectURL(fichier), download: nom })
      document.body.append(a)
      a.click()
      a.remove()
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return // partage annulé
    return toast("Partage impossible : " + (e.message || e))
  }
  r.marquer()
  apresEnvoi()
  toast(`Envoyé : ${r.resume}. Sur le Mac : Importer depuis l'iPhone (${r.options.length && !d ? 'Bureau → Prospection' : 'Main courante, Pointage ou Bureau'}).`)
}

// ---------- Synchronisation en ligne (boîte d'échange chiffrée, voir RG → Paramètres) ----------
const texteUtf8 = new TextEncoder()
const enBase64 = (u8) => {
  let s = ''
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000))
  return btoa(s)
}
const deBase64 = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0))
const enHex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('')
const sha256 = (t) => crypto.subtle.digest('SHA-256', texteUtf8.encode(t))
const cleDe = async (secret) => crypto.subtle.importKey('raw', await sha256('rg-enc:' + secret), 'AES-GCM', false, ['encrypt', 'decrypt'])
async function chiffrer(secret, objet) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cleDe(secret), texteUtf8.encode(JSON.stringify(objet))))
  const tout = new Uint8Array(12 + ct.length)
  tout.set(iv)
  tout.set(ct, 12)
  return 'rg1:' + enBase64(tout)
}
async function dechiffrer(secret, contenu) {
  const tout = deBase64(String(contenu).slice(4))
  const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: tout.subarray(0, 12) }, await cleDe(secret), tout.subarray(12))
  return JSON.parse(new TextDecoder().decode(clair))
}
// Pour timers-vue.js (module) : échange des timers avec RG par la boîte en ligne
window.relaisTimers = {
  actif: () => !!etat.relais,
  lister: () => appelRelais({}).then((d) => d.fichiers || {}),
  lire: async (nom) => { const lu = await appelRelais({ f: nom }); return { rev: lu.rev, objet: await dechiffrer(etat.relais.secret, lu.data) } },
  ecrire: async (nom, objet) => appelRelais({ f: nom }, await chiffrer(etat.relais.secret, objet)),
}
async function appelRelais(params, corps) {
  const r = etat.relais
  let rep
  try {
    rep = await fetch(r.url.replace(/\/+$/, '') + '/index.php?' + new URLSearchParams(params), { method: corps === undefined ? 'GET' : 'POST', headers: { 'X-RG-Jeton': enHex(await sha256('rg-auth:' + r.secret)) }, body: corps, cache: 'no-store' })
  } catch (e) {
    throw new Error('Pas de connexion au serveur')
  }
  const d = await rep.json().catch(() => ({}))
  if (rep.status === 401) throw new Error('Clé refusée : réassociez l’iPhone depuis RG')
  if (rep.status === 429) throw new Error('Serveur : trop d’essais refusés depuis ce réseau, réessayez dans 1 h')
  if (!rep.ok) throw new Error(d.erreur || `Erreur serveur ${rep.status}`)
  return d
}
function associer(r) {
  if (!r || !r.url || !r.secret) return
  if (etat.relais && etat.relais.url === r.url && etat.relais.secret === r.secret) return
  etat.relais = { url: r.url, secret: r.secret }
  etat.revs = {}
  etat.relaisEtat = { derniere: '', erreur: '' }
  sauver()
  toast('Synchronisation en ligne activée avec RG')
  setTimeout(() => tourEnLigne(), 500)
}
let tourEnCours = false
let dernierEnvoi = ''
async function tourEnLigne(manuel = false) {
  if (!etat.relais || tourEnCours || !navigator.onLine) {
    if (manuel && !navigator.onLine) toast('Pas de réseau : envoi au retour de la connexion')
    return majPastille()
  }
  tourEnCours = true
  majPastille()
  let recu = false
  try {
    const { fichiers = {} } = await appelRelais({})
    // Signale au Mac que cet iPhone est associé (RG cesse alors d'ouvrir AirDrop à chaque envoi)
    if (!fichiers.iphone) await appelRelais({ f: 'iphone' }, await chiffrer(etat.relais.secret, { associe: new Date().toISOString(), version: VERSION_APP }))
    for (const nom of ['alertes', 'liens', 'dispos', 'journees', 'jourj']) {
      if (!fichiers[nom] || fichiers[nom] === etat.revs[nom]) continue
      const lu = await appelRelais({ f: nom })
      const d = await dechiffrer(etat.relais.secret, lu.data)
      const ok = nom === 'alertes' ? recevoirAlertes(d) : nom === 'liens' ? recevoirLiens(d) : nom === 'dispos' ? chargerDispos(d, true) : nom === 'journees' ? recevoirJournees(d) : recevoirJourj(d)
      if (ok !== false) {
        etat.revs[nom] = lu.rev
        recu = true
      }
    }
    const r = await preparerRetour(true)
    if (r) {
      const empreinte = JSON.stringify({ ...r.contenu, exporteLe: '' })
      if (empreinte !== dernierEnvoi || manuel) {
        await appelRelais({ f: 'retour-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }, await chiffrer(etat.relais.secret, r.contenu))
        dernierEnvoi = empreinte
        r.marquer()
        apresEnvoi()
        if (manuel) toast(`Envoyé au Mac : ${r.resume}`)
      }
    } else if (manuel && !recu) toast('À jour : rien de nouveau')
    etat.relaisEtat = { derniere: new Date().toISOString(), erreur: '' }
  } catch (e) {
    etat.relaisEtat = { ...(etat.relaisEtat || {}), erreur: e.message || String(e) }
    if (manuel) toast(etat.relaisEtat.erreur)
  } finally {
    tourEnCours = false
    sauverSansEnvoi()
    majPastille()
  }
}
// ---------- Consignes aux personnes qui ont un lien de saisie (sécurité, bénévoles, équipes) ----------
// RG publie le fichier « liens » (liens ouverts avec leur clé, consignes récentes et leurs « vu ») ; le téléphone
// chiffre la consigne pour chaque lien et la dépose directement sur le serveur (index.php v14), même Mac éteint.
// La personne la voit en bandeau bleu ; son « Vu » remonte dans RG puis ici.
function recevoirLiens(d) {
  if (!d || d.format !== 'rg-liens' || !Array.isArray(d.liens)) return false
  etat.liensRegie = d
  const connues = new Set((d.consignes || []).map((c) => c.id))
  etat.consignesEnvoyees = (etat.consignesEnvoyees || []).filter((c) => !connues.has(c.id))
  if (vue === 'consignes') afficherConsignes()
  if (vue === 'jourj') afficherJourJ()
  return true
}
const liensDuProjet = () => (etat.liensRegie?.liens || []).filter((l) => l.projetId === etat.donnees?.projet?.id)
const consignesDuProjet = () => [...(etat.liensRegie?.consignes || []), ...(etat.consignesEnvoyees || [])].filter((c) => c.projetId === etat.donnees?.projet?.id).sort((a, b) => b.quand.localeCompare(a.quand))
const vusDe = (c) => { const e = Object.values(c.envois || {}); return { vus: e.filter((x) => x.vu).length, total: e.length } }
let consigneChoix = new Set()
function afficherConsignes() {
  const liens = liensDuProjet()
  consigneChoix = new Set([...consigneChoix].filter((id) => liens.some((l) => l.id === id)))
  const profils = [...new Set(liens.map((l) => l.profil))].sort((a, b) => a.localeCompare(b, 'fr'))
  const dest = $('#csg-dest')
  const puce = (label, actif, onclick) => el('button', { type: 'button', class: 'puce-csg' + (actif ? ' actif' : ''), onclick }, label)
  const tousChoisis = liens.length && liens.every((l) => consigneChoix.has(l.id))
  const basculerIds = (ids) => { const tous = ids.every((id) => consigneChoix.has(id)); for (const id of ids) tous ? consigneChoix.delete(id) : consigneChoix.add(id); afficherConsignes() }
  dest.replaceChildren(
    puce(`Tous (${liens.length})`, tousChoisis, () => basculerIds(liens.map((l) => l.id))),
    ...profils.map((p) => { const ids = liens.filter((l) => l.profil === p).map((l) => l.id); return puce(p, ids.every((id) => consigneChoix.has(id)), () => basculerIds(ids)) }),
    ...liens.map((l) => puce(l.nom, consigneChoix.has(l.id), () => basculerIds([l.id]))),
  )
  $('#btn-consigne').textContent = `📣 Envoyer à ${consigneChoix.size} personne(s)`
  $('#btn-consigne').disabled = !consigneChoix.size
  const nomLien = (id) => (etat.liensRegie?.liens || []).find((l) => l.id === id)?.nom || 'lien retiré'
  const histo = consignesDuProjet()
  $('#csg-liste').replaceChildren(...(histo.length ? histo.map((c) => {
    const v = vusDe(c)
    const qui = Object.entries(c.envois || {}).map(([id, e]) => ({ nom: nomLien(id), vu: e.vu })).sort((a, b) => (a.vu ? 1 : 0) - (b.vu ? 1 : 0) || a.nom.localeCompare(b.nom, 'fr'))
    return el('details', { class: 'carte csg' },
      el('summary', {}, el('span', { class: 'csg-h' }, heure(c.quand)), el('span', { class: 'csg-t' }, c.texte), el('span', { class: 'csg-vu' + (v.vus === v.total ? ' complet' : '') }, c.attente ? 'envoyée' : `vu ${v.vus}/${v.total}`)),
      el('div', { class: 'csg-qui' }, ...qui.map((q) => el('span', { class: q.vu ? 'ok' : '' }, `${q.vu ? '✓' : '○'} ${q.nom}${q.vu ? ' · ' + heure(q.vu) : ''}`))))
  }) : [el('p', { class: 'petit' }, 'Aucune consigne envoyée pour ce projet.')]))
}
async function envoyerConsigne(e) {
  e.preventDefault()
  const texte = $('#csg-texte').value.trim().slice(0, 1000)
  const liens = liensDuProjet().filter((l) => consigneChoix.has(l.id))
  if (!texte || !liens.length) return
  if (!etat.relais || !navigator.onLine) return toast('Pas de réseau : consigne non envoyée')
  const d = new Date()
  const objet = { id: 'csg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), quand: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`, texte, de: etat.liensRegie?.de || 'La régie' }
  const btn = $('#btn-consigne')
  btn.disabled = true
  try {
    const envois = []
    const parH = {}
    for (const l of liens) {
      const h = enHex(await sha256('rg-mc:' + l.lien.id))
      parH[h] = l.id
      envois.push({ h, data: await chiffrer(l.lien.k, objet) })
    }
    const r = await appelRelais({ op: 'mc-consigne' }, JSON.stringify({ envois }))
    const ok = Object.keys(r.noms || {}).map((h) => parH[h]).filter(Boolean)
    if (!ok.length) throw new Error('Le serveur a refusé la consigne (index.php version 14 ?)')
    etat.consignesEnvoyees = [...(etat.consignesEnvoyees || []), { ...objet, projetId: etat.donnees.projet.id, attente: true, envois: Object.fromEntries(ok.map((id) => [id, { vu: '' }])) }].slice(-50)
    sauverSansEnvoi()
    $('#csg-texte').value = ''
    toast(`Consigne envoyée à ${ok.length} personne(s)` + (ok.length < liens.length ? ` (${liens.length - ok.length} refus)` : ''))
  } catch (err) {
    toast(err.message || String(err))
  } finally {
    afficherConsignes()
  }
}
$('#form-consigne')?.addEventListener('submit', envoyerConsigne)

// ---------- Alertes des liens de saisie (VHSS, urgence, évacuation) ----------
// Publiées par RG dès qu'il les relève (fichier « alertes ») : bandeau rouge sur tous les écrans,
// vibration (Android) et bip, jusqu'à « Vu ». Une alerte de plus de 24 h n'est plus montrée.
const TYPES_ALERTE = { vhss: '🚨 Alerte VHSS', signalement: '🛡 Signalement VHSS', urgent: '🚨 Urgent', evacuation: '♿ Aide à l’évacuation' }
function alertesNonVues() {
  const borne = new Date(Date.now() - 24 * 3600 * 1000)
  const b = `${borne.getFullYear()}-${pad(borne.getMonth() + 1)}-${pad(borne.getDate())}T${pad(borne.getHours())}:${pad(borne.getMinutes())}`
  const vues = new Set(etat.alertesVues)
  return (etat.alertes || []).filter((a) => a.quand >= b && !vues.has(a.id))
}
function recevoirAlertes(d) {
  if (!d || d.format !== 'rg-alertes' || !Array.isArray(d.alertes)) return false
  const avant = new Set(alertesNonVues().map((a) => a.id))
  etat.alertes = d.alertes.slice(0, 30)
  const neuves = alertesNonVues().filter((a) => !avant.has(a.id))
  afficherAlertes()
  if (neuves.length) signalerAlerte()
  return true
}
function afficherAlertes() {
  const b = $('#bandeau-alertes')
  if (!b) return
  const l = alertesNonVues()
  b.hidden = !l.length
  if (!l.length) return b.replaceChildren()
  b.replaceChildren(...[
    ...l.slice(0, 4).map((a) => el('div', { class: 'alerte-ligne' },
      el('b', {}, `${heure(a.quand)} · ${TYPES_ALERTE[a.type] || '🚨 Alerte'}`),
      el('div', {}, a.texte),
      el('div', { class: 'alerte-qui' }, [a.auteur && `${a.auteur}${a.profil ? ' (' + a.profil + ')' : ''}`, a.projet].filter(Boolean).join(' · ')))),
    l.length > 4 ? el('div', { class: 'alerte-qui' }, `+ ${l.length - 4} autre(s)`) : null,
    el('button', { class: 'alerte-vu', onclick: () => {
      etat.alertesVues = [...l.map((a) => a.id), ...etat.alertesVues].slice(0, 200)
      sauverSansEnvoi()
      afficherAlertes()
    } }, 'Vu'),
  ].filter(Boolean))
}
// Son : iOS n'autorise le son qu'après un geste ; le contexte audio est débloqué au premier toucher
let audio = null
const debloquerSon = () => {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)()
    if (audio.state === 'suspended') audio.resume()
  } catch (e) {}
}
document.addEventListener('touchend', debloquerSon, { passive: true })
document.addEventListener('click', debloquerSon)
function signalerAlerte() {
  try {
    navigator.vibrate?.([400, 150, 400, 150, 400])
  } catch (e) {}
  try {
    if (!audio || audio.state !== 'running') return
    for (let i = 0; i < 3; i++) {
      const o = audio.createOscillator()
      const g = audio.createGain()
      o.frequency.value = 880
      g.gain.value = 0.25
      o.connect(g).connect(audio.destination)
      const t = audio.currentTime + i * 0.35
      o.start(t)
      o.stop(t + 0.2)
    }
  } catch (e) {}
}

function majPastille() {
  const p = $('#pastille-relais')
  if (!etat.relais) return (p.hidden = true)
  p.hidden = false
  const e = etat.relaisEtat || {}
  p.className = 'pastille-relais ' + (tourEnCours ? 'encours' : e.erreur || !navigator.onLine ? 'erreur' : e.derniere ? 'ok' : '')
  p.title = e.erreur || (e.derniere ? 'Synchronisé à ' + new Date(e.derniere).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'En ligne')
}
let minuterieEnvoi = null
function planifierEnvoi() {
  if (!etat.relais) return
  clearTimeout(minuterieEnvoi)
  minuterieEnvoi = setTimeout(() => tourEnLigne(), 1500)
}

// ---------- Affichage ----------
const VUES = ['vide', 'jourj', 'maintenant', 'main', 'consignes', 'heures', 'materiel', 'contacts', 'dispos', 'prets', 'projets', 'outils', 'timers']
const VUES_JOURNEE = ['maintenant', 'main', 'consignes', 'heures', 'materiel', 'contacts']
let vue = 'jourj'
let vueAvantTimers = 'jourj'
function changerVue(v) {
  const rien = !etat.donnees && !(etat.dispos || etat.options.length || etat.disposOuvert)
  if (rien && !['outils', 'projets', 'timers'].includes(v)) v = 'vide'
  if (v === 'timers' && vue !== 'timers') vueAvantTimers = vue
  if (vue === 'timers' && v !== 'timers') window.quitterTimers?.()
  if (!rien && v === 'vide') v = aDesJournees() ? 'jourj' : 'dispos'
  if (!etat.donnees && VUES_JOURNEE.includes(v)) v = aDesJournees() ? 'jourj' : 'dispos'
  if (v === 'jourj' && !aDesJournees()) v = 'dispos'
  if (v === 'materiel' && !etat.donnees?.materiel?.lignes?.length) v = 'jourj'
  if (v === 'consignes' && !liensDuProjet().length) v = 'jourj'
  if (v === 'consignes') afficherConsignes()
  if (v !== 'prets') fermerCamera()
  vue = v
  const onglet = VUES_JOURNEE.includes(v) ? 'jourj' : v
  document.querySelectorAll('#onglets button').forEach((b) => b.classList.toggle('actif', b.dataset.vue === onglet))
  if (v === 'jourj') afficherJourJ()
  for (const id of VUES) $('#vue-' + id).hidden = id !== v
  if (v === 'outils') window.afficherOutils?.()
  if (v === 'timers') window.afficherTimers?.()
  majTitre()
  window.scrollTo(0, 0)
}
document.querySelectorAll('#onglets button').forEach((b) => b.addEventListener('click', () => changerVue(b.dataset.vue)))

function majTitre() {
  const d = etat.donnees
  if (vue === 'jourj') {
    $('#projet-nom').textContent = 'Jour J'
    $('#jour-nom').textContent = d ? `${d.projet.nom} · ${d.titreJour}` : 'Choisissez une journée'
  } else if (vue === 'projets') {
    $('#projet-nom').textContent = 'Projets'
    $('#jour-nom').textContent = 'Projets · to-do · notes'
  } else if (vue === 'timers') {
    $('#projet-nom').textContent = 'Timers'
    $('#jour-nom').textContent = d ? `${d.projet.nom} · ${d.titreJour}` : 'Horloge · chronos · comptes à rebours'
  } else if (vue === 'outils') {
    $('#projet-nom').textContent = 'Outils'
    $('#jour-nom').textContent = 'Sûreté · SSIAP · DPS · dégagements · structures'
  } else if (vue === 'prets') {
    $('#projet-nom').textContent = 'Mon parc'
    $('#jour-nom').textContent = 'Prêts et locations'
  } else if (vue === 'dispos') {
    $('#projet-nom').textContent = 'Mes dispos'
    $('#jour-nom').textContent = etat.dispos ? `préparées le ${new Date(etat.dispos.genere).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : 'aucun fichier « dispos » chargé'
  } else if (d) {
    $('#projet-nom').textContent = d.projet.nom
    $('#jour-nom').textContent = d.titreJour
  } else {
    $('#projet-nom').textContent = 'RGtool Jour J'
    $('#jour-nom').textContent = 'Aucune journée chargée'
  }
}
function afficher() {
  const d = etat.donnees
  const dispos = !!(etat.dispos || etat.options.length || etat.disposOuvert)
  const rien = !(d || dispos || aDesJournees())
  // Barre d'onglets toujours là (Outils en permanence) ; sans rien de chargé : Accueil + Outils
  $('#onglets').hidden = false
  document.querySelectorAll('#onglets button').forEach((b) => {
    const v = b.dataset.vue
    b.hidden = rien ? !['vide', 'projets', 'outils'].includes(v) : v === 'vide' || (v === 'jourj' && !aDesJournees())
  })
  const nbOnglets = [...document.querySelectorAll('#onglets button')].filter((b) => !b.hidden).length
  $('#onglets').classList.toggle('serre', nbOnglets > 6)
  $('#onglets').classList.toggle('defile', nbOnglets > 8)
  $('#version').textContent = `RGtool Jour J ${VERSION_APP}` + (d ? ` · journée préparée le ${new Date(d.genere).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : '')
  afficherDispos()
  afficherPrets()
  afficherProjets()
  changerVue(vue)
  if (rien) return
  if (!d) return
  afficherMaintenant()
  afficherSaisie()
  afficherMessages()
  afficherHeures()
  afficherMateriel()
  afficherContacts()
}

function afficherMaintenant() {
  const d = etat.donnees
  if (!d) return
  const now = isoMaintenant()
  const estAujourdhui = now.slice(0, 10) === d.jour
  const passee = d.jour < now.slice(0, 10)
  $('#journee-passee').hidden = !passee
  if (passee) $('#journee-passee-titre').textContent = `Journée passée : ${d.titreJour}`
  $('#horloge').textContent = now.slice(11, 16)
  const etatEvt = (x) => (!estAujourdhui ? '' : x.fin <= now ? 'passe' : x.debut <= now ? 'encours' : '')
  const encours = estAujourdhui ? d.deroule.filter((x) => etatEvt(x) === 'encours' && !x.repas) : []
  const prochain = estAujourdhui ? d.deroule.find((x) => x.debut > now) : null
  const c1 = $('#carte-encours')
  c1.replaceChildren(el('div', { class: 'etiquette' }, 'En ce moment'))
  if (!estAujourdhui) c1.append(el('div', { class: 'petit' }, `Journée du ${d.titreJour} (pas aujourd'hui).`))
  else if (!encours.length) c1.append(el('div', { class: 'petit' }, "Pas d'événement en cours."))
  for (const x of encours) c1.append(el('b', { class: 'grand' }, x.titre), el('div', { class: 'petit' }, `jusqu'à ${fin(x)}${x.lieu ? ' · ' + x.lieu : ''}`))
  const c2 = $('#carte-prochain')
  c2.hidden = !estAujourdhui
  c2.replaceChildren(el('div', { class: 'etiquette' }, 'Prochain'))
  if (prochain) {
    const min = Math.round((new Date(prochain.debut) - new Date()) / 60000)
    const dans = min < 60 ? `dans ${min} min` : `dans ${Math.floor(min / 60)} h${min % 60 ? ' ' + pad(min % 60) : ''}`
    c2.append(el('div', { class: 'compte' }, dans), el('b', { class: 'grand' }, `${heure(prochain.debut)} — ${prochain.titre}`), el('div', { class: 'petit' }, [prochain.lieu, prochain.nb ? prochain.nb + ' pers.' : ''].filter(Boolean).join(' · ')))
  } else c2.append(el('div', { class: 'petit' }, "Plus rien de prévu aujourd'hui."))
  $('#deroule').replaceChildren(
    ...(d.deroule.length ? d.deroule.map((x) =>
      el('div', { class: `ligne ${etatEvt(x)} ${x.repas ? 'repas' : ''}` },
        el('span', { class: 'h' }, `${heure(x.debut)} – ${fin(x)}`),
        el('div', { class: 'corps' }, el('b', {}, x.titre), el('div', { class: 'petit' }, [x.lieu, x.nb ? x.nb + ' pers.' : ''].filter(Boolean).join(' · ')), x.notes ? el('div', { class: 'petit' }, x.notes) : null),
      ),
    ) : [el('div', { class: 'vide' }, 'Rien au planning.')]),
  )
}

const severite = (v) => (etat.donnees?.severites || []).find((s) => s.v === v) || { v, label: v, couleur: '#546e7a' }
const icone = (nom) => (etat.donnees?.services || []).find((s) => s.nom === nom)?.icone || '📝'

function afficherSaisie() {
  const d = etat.donnees
  $('#services').replaceChildren(
    ...d.services.map((s) =>
      el('button', { type: 'button', class: 'service' + (etat.service === s.nom ? ' actif' : ''), onclick: () => { etat.service = s.nom; sauver(); afficherSaisie() } },
        el('span', { class: 'ico' }, s.icone), s.nom),
    ),
  )
  $('#severites').replaceChildren(
    ...d.severites.map((s) =>
      el('button', { type: 'button', class: 'sev' + (etat.severite === s.v ? ' actif' : ''), style: `--c:${s.couleur}`, onclick: () => { etat.severite = s.v; afficherSaisie() } }, s.label),
    ),
  )
}
$('#saisie').addEventListener('submit', (ev) => {
  ev.preventDefault()
  const texte = $('#texte').value.trim() || (photoEnAttente ? 'Photo' : '')
  if (!texte || !etat.donnees) return
  const id = nouvelId()
  const m = { id, quand: isoMaintenant(), service: etat.service, severite: etat.severite, texte, cree: new Date().toISOString(), origine: 'iphone', exporte: false }
  if (photoEnAttente) {
    m.photo = true
    cachePhotos.set(id, photoEnAttente)
    ecrirePhoto(id, photoEnAttente).catch(() => toast("Photo non enregistrée sur l'iPhone"))
    retirerPhoto()
  }
  etat.messages.push(m)
  etat.severite = 'info'
  sauver()
  $('#texte').value = ''
  $('#texte').blur()
  afficherSaisie()
  afficherMessages()
  toast('Message ajouté')
})

let photoEnAttente = null
function retirerPhoto() {
  photoEnAttente = null
  $('#photo-apercu').hidden = true
}
$('#photo').addEventListener('change', async (ev) => {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  try {
    photoEnAttente = await reduirePhoto(f)
    $('#photo-apercu img').src = photoEnAttente
    $('#photo-apercu').hidden = false
  } catch (e) {
    toast('Photo illisible')
  }
})
$('#photo-retirer').addEventListener('click', retirerPhoto)
function imagePhoto(m) {
  const img = el('img', { class: 'msg-photo', alt: 'Photo' })
  const mettre = (d) => d && (img.src = d)
  if (cachePhotos.has(m.id)) mettre(cachePhotos.get(m.id))
  else lirePhoto(m.id).then((d) => { if (d) { cachePhotos.set(m.id, d); mettre(d) } })
  return img
}

function afficherMessages() {
  const liste = [...etat.messages].sort((a, b) => b.quand.localeCompare(a.quand) || (b.cree || '').localeCompare(a.cree || ''))
  const aEnvoyer = etat.messages.filter((m) => m.origine === 'iphone' && !m.exporte).length
  $('#a-envoyer').textContent = aEnvoyer ? `${aEnvoyer} à envoyer au Mac (menu ⋯ → Sync)` : ''
  $('#messages').replaceChildren(
    ...(liste.length ? liste.map((m) => {
      const s = severite(m.severite)
      return el('div', { class: 'ligne message', style: `--c:${s.couleur}` },
        el('span', { class: 'h' }, heure(m.quand)),
        el('span', { class: 'ico' }, icone(m.service)),
        el('div', { class: 'corps' },
          el('div', {}, el('span', { class: 'pastille' }, s.label), el('span', { class: 'petit' }, m.service), m.origine === 'iphone' && !m.exporte ? el('span', { class: 'non-envoye' }, ' ● à envoyer') : null),
          el('div', { class: 'txt' }, m.texte),
          m.photo && m.origine === 'iphone' ? imagePhoto(m) : null,
        ),
        m.origine === 'iphone' ? el('button', { class: 'suppr', 'aria-label': 'Supprimer', onclick: () => supprimer(m) }, '✕') : null,
      )
    }) : [el('div', { class: 'vide' }, 'Aucun message pour cette journée.')]),
  )
}
function supprimer(m) {
  if (!confirm(m.exporte ? 'Supprimer ce message ? (Déjà envoyé au Mac : il restera dans RG.)' : 'Supprimer ce message ?')) return
  etat.messages = etat.messages.filter((x) => x.id !== m.id)
  sauver()
  nettoyerPhotos()
  afficherMessages()
}

// ---------- Heures réelles (personnel embauché) ----------
// plage : { id, personneId, debut, fin ('' = en cours), pauseMin, evenementId, note } — même format que RG
const duree = (x) => (x.debut && x.fin && x.fin > x.debut ? (new Date(x.fin) - new Date(x.debut)) / 3600000 - (Number(x.pauseMin) || 0) / 60 : 0)
const fmtH = (h) => {
  const m = Math.round(Math.abs(h) * 60)
  return `${Math.floor(m / 60)} h${m % 60 ? ' ' + pad(m % 60) : ''}`
}
const lendemain = (iso) => {
  const d = new Date(iso.slice(0, 10) + 'T12:00')
  d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
// Heure de fin (HH:MM) → ISO ; avant le début = le lendemain
const finDepuisHeure = (debut, hhmm) => (hhmm >= debut.slice(11, 16) ? debut.slice(0, 10) : lendemain(debut)) + 'T' + hhmm
// « Maintenant » ramené au jour préparé (si l'iPhone sert un autre jour, on garde l'heure)
const maintenantDuJour = () => {
  const now = isoMaintenant()
  const d = etat.donnees.jour
  return now.slice(0, 10) === d || now.slice(0, 10) === lendemain(d + 'T00:00') ? now : d + now.slice(10)
}
const plagesDe = (pid) => etat.plages.filter((x) => x.personneId === pid).sort((a, b) => a.debut.localeCompare(b.debut))
function modifie() {
  etat.pointageAEnvoyer = true
  sauver()
  afficherHeures()
}
function depuisPrevu(p) {
  for (const e of p.prevu) etat.plages.push({ id: nouvelId('ptg'), personneId: p.id, debut: e.debut, fin: e.fin, pauseMin: 0, evenementId: e.id, note: '' })
}
function arrivee(p) {
  etat.plages.push({ id: nouvelId('ptg'), personneId: p.id, debut: maintenantDuJour(), fin: '', pauseMin: 0, evenementId: '', note: '' })
  modifie()
  toast(`Arrivée de ${p.nom} à ${maintenantDuJour().slice(11, 16)}`)
}
function depart(x, p) {
  x.fin = finDepuisHeure(x.debut, maintenantDuJour().slice(11, 16))
  modifie()
  toast(`Départ de ${p.nom} à ${x.fin.slice(11, 16)} (${fmtH(duree(x))})`)
}
function supprimerPlage(x) {
  if (!confirm(`Supprimer cette plage (${x.debut.slice(11, 16)}${x.fin ? '–' + x.fin.slice(11, 16) : ', en cours'}) ?`)) return
  etat.plages = etat.plages.filter((y) => y.id !== x.id)
  etat.supprimees.push(x.id)
  modifie()
}
function afficherHeures() {
  const d = etat.donnees
  if (!d) return
  const equipe = d.pointage?.equipe || []
  const max = Number(d.pointage?.dureeMaxJourHeures) || 10
  const lignes = equipe.map((p) => {
    const pl = plagesDe(p.id)
    const hPrevu = p.prevu.reduce((t, e) => t + duree(e), 0)
    const hReel = pl.reduce((t, x) => t + duree(x), 0)
    const ouverte = pl.find((x) => !x.fin)
    const heureInput = (valeur, label, onchange) => el('input', { type: 'time', value: valeur, 'aria-label': label, onchange })
    return el('div', { class: 'carte pointe' + (ouverte ? ' ouverte' : '') },
      el('div', { class: 'tete' },
        el('div', { class: 'corps' }, el('b', {}, p.nom), ' ', el('span', { class: 'petit' }, p.role),
          el('div', { class: 'petit' }, p.prevu.length ? 'Prévu ' + p.prevu.map((e) => `${heure(e.debut)}–${heure(e.fin)}`).join(', ') + ` · ${fmtH(hPrevu)}` : 'Non convoqué au planning')),
        el('div', { class: 'total' }, pl.length ? el('b', {}, fmtH(hReel)) : el('span', { class: 'petit' }, '—'),
          pl.length && p.prevu.length ? el('div', { class: 'petit ecart' }, Math.abs(hReel - hPrevu) < 1 / 120 ? '= prévu' : (hReel > hPrevu ? '+' : '−') + fmtH(hReel - hPrevu)) : null),
      ),
      ...pl.map((x) =>
        el('div', { class: 'plage' },
          heureInput(x.debut.slice(11, 16), 'Arrivée', (ev) => {
            if (!ev.target.value) return
            const finH = x.fin && x.fin.slice(11, 16)
            x.debut = x.debut.slice(0, 10) + 'T' + ev.target.value
            if (finH) x.fin = finDepuisHeure(x.debut, finH)
            modifie()
          }),
          el('span', {}, '–'),
          x.fin
            ? heureInput(x.fin.slice(11, 16), 'Départ', (ev) => { if (ev.target.value) { x.fin = finDepuisHeure(x.debut, ev.target.value); modifie() } })
            : el('button', { type: 'button', class: 'mini principal', onclick: () => depart(x, p) }, 'Départ'),
          x.fin && x.fin.slice(0, 10) > x.debut.slice(0, 10) ? el('span', { class: 'petit' }, '+1') : null,
          el('button', { type: 'button', class: 'suppr-plage', 'aria-label': 'Supprimer la plage', onclick: () => supprimerPlage(x) }, '✕'),
          el('label', { class: 'pause' }, el('input', { type: 'number', inputmode: 'numeric', min: '0', step: '5', value: x.pauseMin || 0, 'aria-label': 'Pause (min)', onchange: (ev) => { x.pauseMin = Math.max(0, Number(ev.target.value) || 0); modifie() } }), el('span', { class: 'petit' }, 'min')),
        ),
      ),
      hReel > max ? el('div', { class: 'alerte' }, `⚠ ${fmtH(hReel)} : plus de ${max} h dans la journée`) : null,
      el('div', { class: 'actions' },
        !ouverte ? el('button', { type: 'button', class: 'mini', onclick: () => arrivee(p) }, '▶ Arrivée') : null,
        !pl.length && p.prevu.length ? el('button', { type: 'button', class: 'mini', onclick: () => { depuisPrevu(p); modifie() } }, '= prévu') : null,
      ),
    )
  })
  const sansPlage = equipe.filter((p) => p.prevu.length && !plagesDe(p.id).length)
  $('#heures-etat').textContent = etat.pointageAEnvoyer ? '● à envoyer au Mac (menu ⋯ → Sync)' : ''
  $('#btn-tous-prevu').hidden = !sansPlage.length
  $('#heures').replaceChildren(...(lignes.length ? lignes : [el('div', { class: 'vide' }, "Personne de l'équipe embauchée ce jour-là.")]))
}
$('#btn-tous-prevu').addEventListener('click', () => {
  const l = (etat.donnees.pointage?.equipe || []).filter((p) => p.prevu.length && !plagesDe(p.id).length)
  if (!l.length) return
  l.forEach(depuisPrevu)
  modifie()
  toast(`${l.length} personne(s) pointée(s) d'après le prévu : corrigez les écarts`)
})

// ---------- Matériel : pointage par étape (locations : livraison, retour ; notre matériel : chargement, retour) ----------
// Pointage { statut bon|manquant|abime, nb, qte (présentes), note, le } ; attendu au retour = présent à l'aller (même calcul que RG)
const STATUTS_MAT = [{ v: 'bon', label: '✓ Bon' }, { v: 'manquant', label: 'Manquant' }, { v: 'abime', label: 'Abîmé' }]
const matPointage = (l, e) => etat.matPointages?.[l.cle]?.[e] || null
function attenduMat(l, e) {
  const aller = matPointage(l, l.etapes[0])
  return e === l.etapes[1] && aller ? aller.qte : l.qte
}
function etatMat(l, e) {
  const attendu = attenduMat(l, e)
  const p = matPointage(l, e)
  if (!p) return { attendu, statut: '', nb: 0, note: '' }
  const statut = STATUTS_MAT.some((s) => s.v === p.statut) ? p.statut : p.qte >= attendu ? 'bon' : 'manquant'
  return { attendu, statut, nb: statut === 'bon' ? 0 : Number.isFinite(p.nb) ? p.nb : Math.max(0, attendu - p.qte), note: p.note || '' }
}
function pointerMat(l, e, v) {
  const x = (etat.matPointages[l.cle] ||= {})
  if (!v) {
    delete x[e]
    ;(etat.matAnnules ||= {})[l.cle + '|' + e] = isoMaintenant()
  } else {
    const attendu = attenduMat(l, e)
    const statut = v.statut || 'bon'
    const nb = statut === 'bon' ? 0 : Math.min(attendu, Math.max(1, Math.round(Number(v.nb ?? x[e]?.nb ?? 1)) || 1))
    x[e] = { qte: statut === 'manquant' ? attendu - nb : attendu, statut, nb, note: statut === 'bon' ? '' : v.note ?? x[e]?.note ?? '', le: isoMaintenant() }
  }
  etat.matAEnvoyer = true
  sauver()
  afficherMateriel()
}
function afficherMateriel() {
  const m = etat.donnees?.materiel
  if (!m?.lignes?.length) return
  const etapes = m.etapes.filter((e) => m.lignes.some((l) => l.etapes.includes(e.v)))
  if (!etapes.some((e) => e.v === etat.matEtape)) etat.matEtape = etapes[0].v
  const e = etat.matEtape
  const avancement = (v) => {
    const ls = m.lignes.filter((l) => l.etapes.includes(v))
    const etats = ls.map((l) => etatMat(l, v).statut)
    return { total: ls.length, faites: etats.filter(Boolean).length, ecarts: etats.filter((s) => s === 'manquant' || s === 'abime').length }
  }
  $('#mat-etapes').replaceChildren(...etapes.map((x) => {
    const a = avancement(x.v)
    return el('button', { type: 'button', class: 'etape' + (x.v === e ? ' actif' : ''), onclick: () => { etat.matEtape = x.v; sauverSansEnvoi(); afficherMateriel() } },
      el('b', {}, x.label), el('span', { class: 'petit' + (a.ecarts ? ' rouge' : a.faites === a.total ? ' vert' : '') }, `${a.faites}/${a.total}${a.ecarts ? ' · ' + a.ecarts + ' écart(s)' : ''}`))
  }))
  const lignes = m.lignes.filter((l) => l.etapes.includes(e))
  // Titres : loueur ou véhicule (groupe), à défaut la famille (fichiers RG 1.63)
  let titre = null
  const cartes = []
  for (const l of lignes) {
    const g = l.groupe || l.famille || 'Autre'
    if (g !== titre) { titre = g; cartes.push(el('h3', { class: 'famille' }, g)) }
    const s = etatMat(l, e)
    const ecart = s.statut === 'manquant' || s.statut === 'abime'
    cartes.push(el('div', { class: 'carte mat' + (s.statut ? ' s-' + s.statut : '') },
      el('div', { class: 'tete' },
        el('div', { class: 'corps' }, el('b', {}, l.nom), el('div', { class: 'petit' }, (l.groupe ? [l.colis, l.famille] : [l.origine, l.vehicule, l.colis]).filter(Boolean).join(' · '))),
        el('div', { class: 'total' }, el('b', {}, String(s.attendu)), el('div', { class: 'petit' }, 'attendu')),
      ),
      el('div', { class: 'statuts-mat' }, ...STATUTS_MAT.map((x) =>
        el('button', { type: 'button', class: 's-' + x.v + (s.statut === x.v ? ' actif' : ''), onclick: () => pointerMat(l, e, { statut: x.v, nb: s.nb || 1 }) }, x.label))),
      ecart ? el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'mini', 'aria-label': 'Un de moins', onclick: () => pointerMat(l, e, { statut: s.statut, nb: s.nb - 1 }) }, '−'),
        el('span', { class: 'nb-mat' }, `${s.nb} ${s.statut === 'manquant' ? 'manquant(s)' : 'abîmé(s)'}`),
        el('button', { type: 'button', class: 'mini', 'aria-label': 'Un de plus', onclick: () => pointerMat(l, e, { statut: s.statut, nb: s.nb + 1 }) }, '+'),
      ) : null,
      ecart ? el('input', { type: 'text', class: 'note-mat', value: s.note, placeholder: s.statut === 'abime' ? 'Quel problème ?' : 'À venir, perdu…', onchange: (ev) => pointerMat(l, e, { statut: s.statut, nb: s.nb, note: ev.target.value.trim() }) }) : null,
      s.statut ? el('button', { type: 'button', class: 'lien-annuler', onclick: () => pointerMat(l, e, null) }, '↺ Annuler ce pointage') : null,
    ))
  }
  $('#materiel').replaceChildren(...cartes)
  const restants = lignes.filter((l) => !matPointage(l, e))
  $('#btn-mat-tout').hidden = !restants.length
  $('#btn-mat-tout').textContent = `Tout le reste est bon (${restants.length})`
  $('#mat-etat').textContent = etat.matAEnvoyer ? '● à envoyer au Mac' : ''
}
$('#btn-mat-tout').addEventListener('click', () => {
  const m = etat.donnees?.materiel
  const e = etat.matEtape
  const restants = (m?.lignes || []).filter((l) => l.etapes.includes(e) && !matPointage(l, e))
  if (!restants.length) return
  for (const l of restants) (etat.matPointages[l.cle] ||= {})[e] = { qte: attenduMat(l, e), statut: 'bon', nb: 0, note: '', le: isoMaintenant() }
  etat.matAEnvoyer = true
  sauver()
  afficherMateriel()
  toast(`${restants.length} ligne(s) pointée(s) bonnes`)
})

// ---------- Mon parc : prêts et locations, sorties et retours au scan (caméra ou saisie du code) ----------
// Fichier dispos du Mac : parc { articles [{ id, code, nom, lot, qte, etat }], prets [{ id, titre, contact, du, au, articles, sorties, retours, annules }] }
// Scans faits ici : etat.pretsScans { pretId: { sorties, retours, annules, ajouts } } (même format que RG, le plus récent l'emporte)
const STATUTS_RETOUR = [{ v: 'bon', label: '✓ Bon' }, { v: 'manquant', label: 'Manquant' }, { v: 'abime', label: 'Abîmé' }]
const parcArticles = () => etat.dispos?.parc?.articles || []
const articleDe = (id) => parcArticles().find((a) => a.id === id)
const lireCode = (t) => { const s = String(t || '').trim().toUpperCase(); const m = s.match(/([A-Z]{1,4}\d{4,})\s*$/); return m ? m[1] : s.replace(/\s+/g, '') }
// Prêt tel qu'il est vu ici : celui du Mac + scans locaux
function pretEffectif(p) {
  const s = etat.pretsScans?.[p.id] || {}
  const r = { ...p, articles: [...(p.articles || [])], sorties: { ...(p.sorties || {}) }, retours: { ...(p.retours || {}) } }
  for (const a of s.ajouts || []) if (!r.articles.some((x) => x.articleId === a.articleId)) r.articles.push(a)
  for (const [k, le] of Object.entries(s.annules || {})) {
    const [quoi, id] = k.split('|')
    const champ = quoi === 'sortie' ? 'sorties' : 'retours'
    if (r[champ][id] && r[champ][id].le <= le) delete r[champ][id]
  }
  for (const champ of ['sorties', 'retours'])
    for (const [id, x] of Object.entries(s[champ] || {})) if (!r[champ][id] || r[champ][id].le < x.le) r[champ][id] = x
  return r
}
const pretsEffectifs = () => (etat.dispos?.parc?.prets || []).map(pretEffectif)
// Scans déjà connus du Mac (revenus dans le fichier dispos) : plus besoin de les garder ici
function oublierScansConnus(parc) {
  if (!parc) return
  for (const [pid, s] of Object.entries(etat.pretsScans || {})) {
    const p = parc.prets.find((x) => x.id === pid)
    if (!p) { delete etat.pretsScans[pid]; continue }
    s.ajouts = (s.ajouts || []).filter((a) => !(p.articles || []).some((x) => x.articleId === a.articleId))
    for (const champ of ['sorties', 'retours'])
      for (const [id, x] of Object.entries(s[champ] || {})) if (p[champ]?.[id]?.le >= x.le) delete s[champ][id]
    for (const [k, le] of Object.entries(s.annules || {})) if ((p.annules?.[k] || '') >= le) delete s.annules[k]
    if (!s.ajouts.length && !Object.keys(s.sorties || {}).length && !Object.keys(s.retours || {}).length && !Object.keys(s.annules || {}).length) delete etat.pretsScans[pid]
  }
}
const scansDe = (pid) => (etat.pretsScans[pid] ||= { sorties: {}, retours: {}, annules: {}, ajouts: [] })
function noterScan() {
  etat.pretsAEnvoyer = true
  sauver()
  afficherPrets()
}
// → { ok, message }
function scanSortie(p, a) {
  if (!a) return { ok: false, message: 'Code inconnu' }
  if (a.etat === 'hs') return { ok: false, message: `${a.code} est hors service` }
  const ailleurs = pretsEffectifs().find((x) => x.id !== p.id && x.sorties[a.id] && (!x.retours[a.id] || x.retours[a.id].statut === 'manquant'))
  if (ailleurs) return { ok: false, message: `${a.code} est déjà sorti (${ailleurs.titre})` }
  if (p.sorties[a.id] && !p.retours[a.id]) return { ok: true, message: `${a.code} déjà sorti` }
  const s = scansDe(p.id)
  const ligne = p.articles.find((x) => x.articleId === a.id)
  if (!ligne) s.ajouts.push({ articleId: a.id, qte: a.lot ? a.qte : 1 })
  s.sorties[a.id] = { qte: a.lot ? ligne?.qte || a.qte : 1, le: isoMaintenant() }
  if (p.retours[a.id]) { delete s.retours[a.id]; s.annules['retour|' + a.id] = isoMaintenant() }
  noterScan()
  return { ok: true, message: `${a.code} sorti${ligne ? '' : ' (ajouté)'}` }
}
function scanRetour(p, a, v = { statut: 'bon' }) {
  if (!a) return { ok: false, message: 'Code inconnu' }
  const so = p.sorties[a.id]
  if (!so) return { ok: false, message: `${a.code} n'est pas sorti dans ce prêt` }
  const statut = v.statut || 'bon'
  const nb = statut === 'bon' ? 0 : Math.max(1, Math.min(so.qte, Math.round(v.nb ?? p.retours[a.id]?.nb ?? so.qte) || 1))
  const note = statut === 'bon' ? '' : v.note ?? p.retours[a.id]?.note ?? ''
  scansDe(p.id).retours[a.id] = { qte: statut === 'manquant' ? so.qte - nb : so.qte, statut, nb, note, le: isoMaintenant() }
  noterScan()
  return { ok: true, message: `${a.code} rentré${statut === 'bon' ? '' : statut === 'abime' ? ' (abîmé)' : ' (manquant)'}` }
}
function annulerScanPret(p, quoi, id) {
  const s = scansDe(p.id)
  const champ = quoi === 'sortie' ? 'sorties' : 'retours'
  delete s[champ][id]
  s.annules[quoi + '|' + id] = isoMaintenant()
  if (quoi === 'sortie') { delete s.retours[id]; s.annules['retour|' + id] = isoMaintenant() }
  noterScan()
}
// Code lu (caméra ou saisie) dans le prêt ouvert, selon le mode
function traiterCode(texte) {
  const p = pretsEffectifs().find((x) => x.id === etat.pretOuvert)
  if (!p) return { ok: false, message: 'Ouvrez un prêt' }
  const c = lireCode(texte)
  const a = parcArticles().find((x) => x.code === c)
  const r = etat.pretMode === 'sortie' ? scanSortie(p, a) : scanRetour(p, a)
  if (!a) r.message = `Code inconnu : ${c}`
  return r
}

function afficherPrets() {
  const parc = etat.dispos?.parc
  if (!parc) {
    $('#prets-etat').textContent = ''
    $('#pret-ouvert').hidden = true
    $('#prets-liste').hidden = false
    $('#prets-liste').replaceChildren(el('div', { class: 'carte' }, el('b', {}, 'Aucun matériel reçu'),
      el('p', { class: 'petit' }, etat.dispos ? "Les dispos reçues ne contiennent pas de parc : dans RG (1.65 ou plus), Répertoire → Mon parc · prêts, ajoutez votre matériel. Il arrive ici avec les dispos (en ligne : dans les 2 minutes ; sinon 📱 Mes dispos → téléphone)." : "Dans RG, Répertoire → Mon parc · prêts, puis 📱 Mes dispos → téléphone (Bureau → Intermittence) : le parc et les prêts en cours arrivent avec les dispos.")))
    return
  }
  const liste = pretsEffectifs()
  $('#prets-etat').textContent = etat.pretsAEnvoyer ? '● à envoyer au Mac' : ''
  const p = liste.find((x) => x.id === etat.pretOuvert)
  $('#prets-liste').hidden = !!p
  $('#pret-ouvert').hidden = !p
  if (!p) {
    $('#prets-liste').replaceChildren(...(liste.length ? liste.map((x) => {
      const sortis = Object.keys(x.sorties).length
      const rendus = Object.keys(x.retours).length
      return el('button', { type: 'button', class: 'carte pret', onclick: () => { etat.pretOuvert = x.id; etat.pretMode = sortis && sortis === x.articles.length ? 'retour' : 'sortie'; sauverSansEnvoi(); afficherPrets(); window.scrollTo(0, 0) } },
        el('b', {}, x.titre), el('div', { class: 'petit' }, [x.type === 'location' ? 'Location' : 'Prêt', x.du && x.au ? `${x.du.slice(8, 10)}/${x.du.slice(5, 7)} → ${x.au.slice(8, 10)}/${x.au.slice(5, 7)}` : x.du].filter(Boolean).join(' · ')),
        el('div', { class: 'petit' }, `${x.articles.length} article(s) · ${sortis} sorti(s) · ${rendus} rendu(s)`))
    }) : [el('p', { class: 'petit' }, 'Aucun prêt en cours : créez-le dans RG (Répertoire → Mon parc).')]))
    return
  }
  $('#pret-titre').textContent = p.titre
  $('#pret-info').textContent = [p.contact, p.du && p.au ? `du ${p.du.slice(8, 10)}/${p.du.slice(5, 7)} au ${p.au.slice(8, 10)}/${p.au.slice(5, 7)}` : ''].filter(Boolean).join(' · ')
  document.querySelectorAll('#pret-modes button').forEach((b) => b.classList.toggle('actif', b.dataset.mode === etat.pretMode))
  const mode = etat.pretMode
  const lignes = p.articles.map((x) => ({ ...x, a: articleDe(x.articleId), so: p.sorties[x.articleId], re: p.retours[x.articleId] })).sort((x, y) => (x.a?.code || '').localeCompare(y.a?.code || ''))
  const faits = mode === 'sortie' ? lignes.filter((l) => l.so).length : lignes.filter((l) => l.re).length
  const total = mode === 'sortie' ? lignes.length : lignes.filter((l) => l.so).length
  $('#pret-avancement').textContent = `${faits}/${total} ${mode === 'sortie' ? 'sorti(s)' : 'rentré(s)'}`
  $('#pret-lignes').replaceChildren(...lignes.map((l) => {
    const nom = l.a ? `${l.a.code} · ${l.a.nom}` : 'Article supprimé'
    if (mode === 'sortie') {
      return el('div', { class: 'carte mat ligne-pret' + (l.so ? ' s-bon' : '') },
        el('div', { class: 'tete' }, el('div', { class: 'corps' }, el('b', {}, nom), el('div', { class: 'petit' }, l.a?.lot ? `lot de ${l.so?.qte || l.qte}` : '')),
          el('div', { class: 'total' }, el('b', {}, l.so ? '✓' : '—'), el('div', { class: 'petit' }, l.so ? 'sorti' : 'à sortir'))),
        l.so ? el('button', { type: 'button', class: 'lien-annuler', onclick: () => annulerScanPret(p, 'sortie', l.articleId) }, '↺ Annuler la sortie')
          : el('button', { type: 'button', class: 'mini principal', onclick: () => { const r = scanSortie(p, l.a); if (!r.ok) toast(r.message) } }, 'Sortir sans scanner'))
    }
    if (!l.so) return el('div', { class: 'carte mat ligne-pret pas-sorti' }, el('b', {}, nom), el('div', { class: 'petit' }, 'pas sorti'))
    const ecart = l.re && l.re.statut !== 'bon'
    return el('div', { class: 'carte mat ligne-pret' + (l.re ? ' s-' + l.re.statut : '') },
      el('div', { class: 'tete' }, el('div', { class: 'corps' }, el('b', {}, nom), el('div', { class: 'petit' }, l.a?.lot ? `lot de ${l.so.qte}` : '')),
        el('div', { class: 'total' }, el('b', {}, l.re ? (l.re.statut === 'bon' ? '✓' : '!') : '—'), el('div', { class: 'petit' }, l.re ? 'rentré' : 'dehors'))),
      el('div', { class: 'statuts-mat' }, ...STATUTS_RETOUR.map((s) => el('button', { type: 'button', class: 's-' + s.v + (l.re?.statut === s.v ? ' actif' : ''), onclick: () => scanRetour(p, l.a, { statut: s.v, nb: l.re?.nb || 1 }) }, s.label))),
      ecart && l.a?.lot ? el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'mini', onclick: () => scanRetour(p, l.a, { statut: l.re.statut, nb: l.re.nb - 1 }) }, '−'),
        el('span', { class: 'nb-mat' }, `${l.re.nb} ${l.re.statut === 'manquant' ? 'manquant(s)' : 'abîmé(s)'}`),
        el('button', { type: 'button', class: 'mini', onclick: () => scanRetour(p, l.a, { statut: l.re.statut, nb: l.re.nb + 1 }) }, '+')) : null,
      ecart ? el('input', { type: 'text', class: 'note-mat', value: l.re.note || '', placeholder: l.re.statut === 'abime' ? 'Quel problème ?' : 'Perdu, à venir…', onchange: (ev) => scanRetour(p, l.a, { statut: l.re.statut, nb: l.re.nb, note: ev.target.value.trim() }) }) : null,
      l.re ? el('button', { type: 'button', class: 'lien-annuler', onclick: () => annulerScanPret(p, 'retour', l.articleId) }, '↺ Annuler le retour') : null)
  }))
}
$('#pret-retour').addEventListener('click', () => { etat.pretOuvert = ''; sauverSansEnvoi(); fermerCamera(); afficherPrets() })
document.querySelectorAll('#pret-modes button').forEach((b) => b.addEventListener('click', () => { etat.pretMode = b.dataset.mode; sauverSansEnvoi(); afficherPrets() }))
$('#form-code').addEventListener('submit', (ev) => {
  ev.preventDefault()
  const r = traiterCode($('#code-saisi').value)
  $('#code-saisi').value = ''
  toast((r.ok ? '✓ ' : '✕ ') + r.message)
})

// Caméra : lecture continue des QR codes (jsQR, chargé à la première ouverture ; fonctionne hors connexion)
let flux = null
let dernierCode = { c: '', t: 0 }
function chargerJsQR() {
  if (window.jsQR) return Promise.resolve()
  return new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'jsQR.js'; s.onload = ok; s.onerror = () => ko(new Error('Lecteur de QR indisponible')); document.head.appendChild(s) })
}
function bip(ok) {
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)()
    const o = c.createOscillator()
    o.frequency.value = ok ? 1200 : 300
    o.connect(c.destination)
    o.start()
    o.stop(c.currentTime + (ok ? 0.08 : 0.25))
  } catch (e) {}
  if (navigator.vibrate) navigator.vibrate(ok ? 60 : [80, 60, 80])
}
async function ouvrirCamera() {
  try {
    await chargerJsQR()
    flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
  } catch (e) {
    return toast("Caméra indisponible : autorisez-la dans Réglages, ou tapez le code. " + (e.message || ''))
  }
  const v = $('#camera-video')
  v.srcObject = flux
  await v.play()
  $('#camera').hidden = false
  $('#camera-mode').textContent = etat.pretMode === 'sortie' ? 'Sortie : visez une étiquette' : 'Retour : visez une étiquette'
  $('#camera-msg').textContent = ''
  const can = document.createElement('canvas')
  const ctx = can.getContext('2d', { willReadFrequently: true })
  let derniere = 0
  const boucle = (t) => {
    if (!flux) return
    if (t - derniere > 120 && v.videoWidth) {
      derniere = t
      const k = Math.min(1, 640 / v.videoWidth)
      can.width = Math.round(v.videoWidth * k)
      can.height = Math.round(v.videoHeight * k)
      ctx.drawImage(v, 0, 0, can.width, can.height)
      const q = window.jsQR(ctx.getImageData(0, 0, can.width, can.height).data, can.width, can.height, { inversionAttempts: 'dontInvert' })
      const c = q?.data ? lireCode(q.data) : ''
      if (c && !(c === dernierCode.c && Date.now() - dernierCode.t < 2500)) {
        dernierCode = { c, t: Date.now() }
        const r = traiterCode(c)
        bip(r.ok)
        const m = $('#camera-msg')
        m.textContent = (r.ok ? '✓ ' : '✕ ') + r.message
        m.className = r.ok ? 'ok' : 'ko'
      }
    }
    requestAnimationFrame(boucle)
  }
  requestAnimationFrame(boucle)
}
function fermerCamera() {
  if (flux) for (const tr of flux.getTracks()) tr.stop()
  flux = null
  $('#camera').hidden = true
}
$('#btn-camera').addEventListener('click', ouvrirCamera)
$('#camera-fermer').addEventListener('click', fermerCamera)

// ---------- Projets, to-do et notes (fichier dispos du Mac : `bureau`) ----------
// Modifications faites ici : etat.bureau { projets, taches, notes } (par id, avec `le` en ISO UTC),
// envoyées au Mac par le retour et oubliées quand elles reviennent dans les dispos (ou que le Mac a plus récent).
const msB = (iso) => (iso ? Date.parse(iso) || 0 : 0)
const bureauLocal = () => (etat.bureau ||= { projets: {}, taches: {}, notes: {} })
const bureauMac = () => etat.dispos?.bureau || { projets: [], taches: [], notes: [], statuts: ['Option', 'Confirmé', 'En cours', 'Terminé', 'Archivé'] }
function oublierBureauConnu(b) {
  if (!b) return
  const L = bureauLocal()
  for (const [id, p] of Object.entries(L.projets)) {
    const m = b.projets.find((x) => x.id === id || x.idTelephone === id)
    if (m && (m.idTelephone === id || msB(m.maj) >= msB(p.le))) delete L.projets[id]
  }
  for (const k of ['taches', 'notes'])
    for (const [id, x] of Object.entries(L[k])) {
      const m = b[k].find((y) => y.id === id)
      if (m && msB(m.maj) >= msB(x.le)) delete L[k][id]
    }
}
// Identifiant d'un projet créé ici, devenu un projet du Mac
const cleMac = (cle) => bureauMac().projets.find((p) => p.idTelephone === cle)?.id || cle
function projetsEffectifs() {
  const L = bureauLocal()
  const liste = bureauMac().projets.map((p) => (L.projets[p.id] ? { ...p, ...L.projets[p.id] } : p))
  for (const p of Object.values(L.projets)) if (!liste.some((x) => x.id === p.id || x.idTelephone === p.id)) liste.push({ ...p, local: true })
  return liste.filter((p) => p.statut !== 'Archivé')
}
const fusion = (k) => {
  const L = bureauLocal()[k]
  const liste = bureauMac()[k].map((x) => (L[x.id] ? { ...x, ...L[x.id] } : x))
  for (const x of Object.values(L)) if (!liste.some((y) => y.id === x.id)) liste.push(x)
  return liste.map((x) => ({ ...x, cle: cleMac(x.cle) }))
}
function noterBureau(k, obj) {
  obj.le = new Date().toISOString()
  bureauLocal()[k][obj.id] = obj
  etat.bureauAEnvoyer = true
  sauver()
  afficherProjets()
}
const nomSource = (cle) => (cle === 'general' ? 'Bureau' : projetsEffectifs().find((p) => p.id === cle)?.nom || 'Projet')
const jm = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '')
const datesProjet = (p) => (p.debut ? (p.fin && p.fin !== p.debut ? `${jm(p.debut)} → ${jm(p.fin)}` : jm(p.debut)) : 'dates à préciser')
let burMode = 'projets'
let burProjet = '' // projet ouvert ('nouveau' = création)
let burEdition = null // { k: 'taches'|'notes', id } ouverte
let burFiltre = '' // '' = tout, 'general' ou id de projet

const champ = (label, input) => el('label', { class: 'champ-outil large' }, el('span', { class: 'petit' }, label), input)
function inp(type, valeur, attrs = {}) {
  const n = el(type === 'textarea' ? 'textarea' : 'input', type === 'textarea' ? { rows: 4, ...attrs } : { type, ...attrs })
  n.value = valeur ?? ''
  return n
}
const selectSources = (actuel, avecTout = false) => {
  const s = el('select', {})
  const opts = [...(avecTout ? [['', 'Tout']] : []), ['general', 'Bureau (hors projet)'], ...projetsEffectifs().map((p) => [p.id, p.nom])]
  for (const [v, l] of opts) s.append(el('option', { value: v }, l))
  s.value = actuel
  return s
}

function ligneTache(t, avecSource) {
  const retard = t.statut !== 'fait' && t.echeance && t.echeance < isoMaintenant().slice(0, 10)
  if (burEdition?.k === 'taches' && burEdition.id === t.id) {
    const titre = inp('text', t.titre), ech = inp('date', t.echeance), notes = inp('textarea', t.notes, { rows: 3 }), src = selectSources(t.cle)
    const st = el('select', {}, el('option', { value: 'a_faire' }, 'À faire'), el('option', { value: 'en_cours' }, 'En cours'), el('option', { value: 'fait' }, 'Fait'))
    st.value = t.statut
    return el('div', { class: 'carte edition-bur' }, champ('Tâche', titre), champ('Échéance', ech), champ('Statut', st), champ('Liste', src), champ('Notes', notes),
      el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'mini principal', onclick: () => { if (!titre.value.trim()) return toast('Titre vide'); burEdition = null; noterBureau('taches', { id: t.id, cle: src.value, titre: titre.value.trim(), echeance: ech.value, statut: st.value, priorite: t.priorite || 2, notes: notes.value }) } }, 'Enregistrer'),
        el('button', { type: 'button', class: 'mini', onclick: () => { burEdition = null; afficherProjets() } }, 'Annuler')))
  }
  return el('div', { class: 'ligne-tache' + (t.statut === 'fait' ? ' faite' : '') },
    el('button', { type: 'button', class: 'coche', 'aria-label': 'Fait', onclick: () => noterBureau('taches', { ...t, statut: t.statut === 'fait' ? 'a_faire' : 'fait' }) }, t.statut === 'fait' ? '✓' : ''),
    el('button', { type: 'button', class: 'corps-tache', onclick: () => { burEdition = { k: 'taches', id: t.id }; afficherProjets() } },
      el('span', {}, t.titre),
      el('span', { class: 'petit' + (retard ? ' rouge' : '') }, [avecSource ? nomSource(t.cle) : '', t.echeance ? 'échéance ' + jm(t.echeance) : '', t.statut === 'en_cours' ? 'en cours' : ''].filter(Boolean).join(' · '))))
}
function listeTaches(liste, avecSource) {
  const ouvertes = liste.filter((t) => t.statut !== 'fait').sort((a, b) => (a.echeance || '9999').localeCompare(b.echeance || '9999') || (a.priorite || 2) - (b.priorite || 2))
  const faites = liste.filter((t) => t.statut === 'fait')
  return [
    ...(ouvertes.length ? ouvertes.map((t) => ligneTache(t, avecSource)) : [el('p', { class: 'petit' }, 'Rien à faire.')]),
    faites.length ? el('details', { class: 'faites' }, el('summary', { class: 'petit' }, `${faites.length} faite(s) récemment`), ...faites.map((t) => ligneTache(t, avecSource))) : null,
  ]
}
function ajoutTache(cleFixe) {
  const titre = inp('text', '', { placeholder: 'Nouvelle tâche…' }), ech = inp('date', ''), src = cleFixe ? null : selectSources(burFiltre || 'general')
  const ajouter = () => {
    if (!titre.value.trim()) return
    noterBureau('taches', { id: nouvelId('tch'), cle: cleFixe || src.value, titre: titre.value.trim(), echeance: ech.value, statut: 'a_faire', priorite: 2, notes: '' })
  }
  return el('form', { class: 'carte ajout-bur', onsubmit: (ev) => { ev.preventDefault(); ajouter() } }, titre, el('div', { class: 'ligne-ajout' }, src, ech, el('button', { class: 'mini principal' }, 'Ajouter')))
}
function carteNote(n, avecSource) {
  if (burEdition?.k === 'notes' && burEdition.id === n.id) {
    const titre = inp('text', n.titre, { placeholder: 'Titre' }), contenu = inp('textarea', n.contenu, { rows: 8 }), src = selectSources(n.cle)
    return el('div', { class: 'carte edition-bur' }, champ('Titre', titre), champ('Note', contenu), champ('Rangée dans', src),
      el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'mini principal', onclick: () => { if (!titre.value.trim() && !contenu.value.trim()) return toast('Note vide'); burEdition = null; noterBureau('notes', { id: n.id, cle: src.value, titre: titre.value.trim(), contenu: contenu.value, date: n.date || isoMaintenant().slice(0, 10) }) } }, 'Enregistrer'),
        el('button', { type: 'button', class: 'mini', onclick: () => { if (!bureauLocal().notes[n.id]?.le) delete bureauLocal().notes[n.id]; burEdition = null; afficherProjets() } }, 'Annuler')))
  }
  return el('button', { type: 'button', class: 'carte note-bur', onclick: () => { burEdition = { k: 'notes', id: n.id }; afficherProjets() } },
    el('b', {}, (n.epingle ? '📌 ' : '') + (n.titre || 'Sans titre')),
    el('div', { class: 'petit' }, [jm(n.date), avecSource ? nomSource(n.cle) : ''].filter(Boolean).join(' · ')),
    n.contenu ? el('div', { class: 'petit extrait' }, n.contenu.slice(0, 160)) : null)
}
function nouvelleNote(cle) {
  const id = nouvelId('note')
  bureauLocal().notes[id] = { id, cle, titre: '', contenu: '', date: isoMaintenant().slice(0, 10), le: '' }
  burEdition = { k: 'notes', id }
  afficherProjets()
}

function ficheProjet(p) {
  const statuts = bureauMac().statuts
  const nom = inp('text', p.nom), structure = inp('text', p.structure, { placeholder: 'compagnie, organisateur…' }), debut = inp('date', p.debut), fin = inp('date', p.fin), notes = inp('textarea', p.notes, { rows: 4 })
  const st = el('select', {}, ...statuts.map((s) => el('option', { value: s }, s)))
  st.value = p.statut || 'Option'
  const enregistrer = () => {
    if (!nom.value.trim()) return toast('Le projet doit avoir un nom')
    if (debut.value && fin.value && fin.value < debut.value) return toast('La fin est avant le début')
    burProjet = p.id
    noterBureau('projets', { id: p.id, nom: nom.value.trim(), structure: structure.value.trim(), statut: st.value, debut: debut.value, fin: fin.value, notes: notes.value })
    toast(p.nouveau ? 'Projet créé : il arrive dans RG à la prochaine synchro' : 'Projet modifié')
  }
  const tachesP = fusion('taches').filter((t) => t.cle === p.id)
  const notesP = fusion('notes').filter((n) => n.cle === p.id)
  return [
    el('button', { type: 'button', class: 'bouton discret retour-liste', onclick: () => { burProjet = ''; burEdition = null; afficherProjets() } }, '← Tous les projets'),
    el('div', { class: 'carte edition-bur' },
      champ('Nom du projet', nom), champ('Structure', structure), champ('Statut', st),
      el('div', { class: 'champs-outil' }, el('label', { class: 'champ-outil' }, el('span', { class: 'petit' }, 'Début'), debut), el('label', { class: 'champ-outil' }, el('span', { class: 'petit' }, 'Fin'), fin)),
      champ('Notes', notes),
      el('button', { type: 'button', class: 'bouton principal', onclick: enregistrer }, p.nouveau ? 'Créer le projet' : 'Enregistrer')),
    ...(p.nouveau ? [] : [
      el('h3', { class: 'titre-outil' }, 'To-do du projet'), ajoutTache(p.id), ...listeTaches(tachesP, false),
      el('h3', { class: 'titre-outil' }, 'Notes du projet'), el('button', { type: 'button', class: 'bouton', onclick: () => nouvelleNote(p.id) }, '＋ Nouvelle note'), ...notesP.map((n) => carteNote(n, false)),
    ]),
  ]
}

function afficherProjets() {
  if (!$('#vue-projets')) return
  $('#bur-etat').textContent = etat.bureauAEnvoyer ? '● à envoyer au Mac' : ''
  const modes = [{ id: 'projets', l: 'Projets' }, { id: 'todo', l: 'To-do' }, { id: 'notes', l: 'Notes' }]
  $('#bur-modes').replaceChildren(el('div', { class: 'choix-outil c3' }, ...modes.map((m) => el('button', { type: 'button', class: m.id === burMode ? 'actif' : '', onclick: () => { burMode = m.id; burEdition = null; afficherProjets() } }, el('b', {}, m.l)))))
  const corps = []
  if (!etat.dispos?.bureau) corps.push(el('p', { class: 'carte petit' }, "Les projets, la to-do et les notes de RG arrivent avec vos dispos (RG 1.66 ou plus, synchronisation en ligne ou 📱 Mes dispos → téléphone). Ce que vous créez ici part vers RG à la synchronisation."))
  if (burMode === 'projets') {
    const p = burProjet === 'nouveau' ? null : projetsEffectifs().find((x) => x.id === burProjet)
    if (burProjet === 'nouveau') corps.push(...ficheProjet({ id: nouvelId('prj'), nouveau: true, nom: '', structure: '', statut: 'Option', debut: '', fin: '', notes: '' }))
    else if (p) corps.push(...ficheProjet(p))
    else {
      const ordre = ['En cours', 'Confirmé', 'Option', 'Terminé']
      const liste = projetsEffectifs().sort((a, b) => ordre.indexOf(a.statut) - ordre.indexOf(b.statut) || (a.debut || '9999').localeCompare(b.debut || '9999'))
      const ouvertes = fusion('taches').filter((t) => t.statut !== 'fait')
      corps.push(el('button', { type: 'button', class: 'bouton principal', onclick: () => { burProjet = 'nouveau'; afficherProjets() } }, '＋ Nouveau projet'),
        ...liste.map((x) => {
          const n = ouvertes.filter((t) => t.cle === x.id).length
          return el('button', { type: 'button', class: 'carte projet-bur', onclick: () => { burProjet = x.id; burEdition = null; afficherProjets(); window.scrollTo(0, 0) } },
            el('div', { class: 'tete' }, el('b', {}, x.nom), el('span', { class: 'statut-bur s-' + (x.statut || '').normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase() }, x.statut)),
            el('div', { class: 'petit' }, [datesProjet(x), x.structure, n ? `${n} tâche(s)` : '', x.local ? 'créé ici, pas encore dans RG' : ''].filter(Boolean).join(' · ')))
        }))
    }
  } else if (burMode === 'todo') {
    const f = selectSources(burFiltre, true)
    f.addEventListener('change', () => { burFiltre = f.value; afficherProjets() })
    const liste = fusion('taches').filter((t) => !burFiltre || t.cle === burFiltre)
    corps.push(champ('Afficher', f), ajoutTache(null), ...listeTaches(liste, !burFiltre))
  } else {
    const f = selectSources(burFiltre, true)
    f.addEventListener('change', () => { burFiltre = f.value; afficherProjets() })
    const liste = fusion('notes').filter((n) => !burFiltre || n.cle === burFiltre).filter((n) => n.titre || n.contenu || (burEdition?.id === n.id)).sort((a, b) => (b.epingle ? 1 : 0) - (a.epingle ? 1 : 0) || msB(b.le || b.maj) - msB(a.le || a.maj))
    corps.push(champ('Afficher', f), el('button', { type: 'button', class: 'bouton principal', onclick: () => nouvelleNote(burFiltre || 'general') }, '＋ Nouvelle note'), ...liste.map((n) => carteNote(n, !burFiltre)))
  }
  $('#bur-corps').replaceChildren(...corps.filter(Boolean))
}

function afficherContacts() {
  const d = etat.donnees
  const groupes = new Map()
  for (const p of d.presents) {
    if (!groupes.has(p.groupe)) groupes.set(p.groupe, [])
    groupes.get(p.groupe).push(p)
  }
  const now = isoMaintenant()
  const estAujourdhui = now.slice(0, 10) === d.jour
  $('#presents').replaceChildren(
    ...(d.presents.length ? [...groupes].flatMap(([g, l]) => [
      el('div', { class: 'groupe' }, g),
      ...l.map((p) =>
        el('div', { class: 'ligne personne' + (estAujourdhui && p.fin <= now ? ' passe' : '') },
          el('div', { class: 'corps' }, el('b', {}, p.nom), ' ', el('span', { class: 'petit' }, p.role), el('div', { class: 'petit' }, `${heure(p.debut)} – ${fin(p)}${p.regime ? ' · ' + p.regime : ''}`)),
          p.tel ? el('a', { class: 'tel', href: telLien(p.tel) }, p.tel) : null,
        ),
      ),
    ]) : [el('div', { class: 'vide' }, 'Personne de convoqué.')]),
  )
  const blocs = []
  for (const l of d.lieux) {
    blocs.push(el('div', { class: 'groupe' }, l.nom), el('div', { class: 'petit', style: 'margin:0 4px 4px' }, l.adresse || ''))
    for (const c of l.contacts) blocs.push(contact(c.nom, c.fonction, c.tel))
  }
  if (d.production.length) {
    blocs.push(el('div', { class: 'groupe' }, 'Production'))
    for (const c of d.production) blocs.push(contact(c.nom, c.fonction, c.tel))
  }
  if (d.compagnies.length) {
    blocs.push(el('div', { class: 'groupe' }, 'Compagnies'))
    for (const c of d.compagnies) blocs.push(contact(c.referent ? `${c.nom} — ${c.referent}` : c.nom, c.role, c.tel))
  }
  $('#contacts').replaceChildren(...(blocs.length ? blocs : [el('div', { class: 'vide' }, 'Aucun contact.')]))
  $('#regie').textContent = d.regie?.nom ? `Régie générale : ${d.regie.nom}${d.regie.tel ? ' · ' + d.regie.tel : ''}` : ''
}
const contact = (nom, fonction, tel) =>
  el('div', { class: 'ligne personne' },
    el('div', { class: 'corps' }, el('b', {}, nom), ' ', el('span', { class: 'petit' }, fonction || '')),
    tel ? el('a', { class: 'tel', href: telLien(tel) }, tel) : null,
  )

// ---------- Dispos : mes occupations, bilan intermittence, options, mes heures ----------
const isoJour = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const plusJours = (iso, n) => {
  const d = new Date(iso + 'T12:00')
  d.setDate(d.getDate() + n)
  return isoJour(d)
}
const ecartJours = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 86400000)
const fmtJour = (iso, opts = { weekday: 'long', day: 'numeric', month: 'long' }) => {
  const s = new Date(iso + 'T12:00').toLocaleDateString('fr-FR', opts)
  return s[0].toUpperCase() + s.slice(1)
}
const GENRES = {
  convocation: { label: 'Convoqué', couleur: '#b8452f', dur: true },
  projet: { label: 'Projet', couleur: '#b8452f', dur: true },
  contrat: { label: 'Contrat', couleur: '#b8452f', dur: true },
  confirme: { label: 'Confirmé', couleur: '#2e7d4f', dur: true },
  option: { label: 'Option', couleur: '#b7791f' },
  locale: { label: 'Option (iPhone)', couleur: '#b7791f' },
  rdv: { label: 'Rendez-vous', couleur: '#1f5fa8' },
  perso: { label: 'Perso', couleur: '#546e7a' },
}
const STATUTS = { option: 'Option', confirmee: 'Confirmée', levee: 'Levée' }
let moisAffiche = isoJour().slice(0, 7)
let jourChoisi = isoJour()

function chargerDispos(d, auto = false) {
  // Ce qui est déjà passé au Mac et revenu dans le fichier n'est plus gardé ici
  // Option déjà envoyée : retirée d'ici si le Mac l'affiche lui-même, la connaît (piste confirmée, sans suite…)
  // ou l'a supprimée ; gardée tant que le Mac ne l'a pas encore importée
  const revenues = new Set((d.items || []).map((x) => x.oppId).filter(Boolean))
  const connues = new Set([...(d.pistes || []), ...(d.pistesSupprimees || [])])
  etat.options = etat.options.filter((o) => !(o.exporte && (revenues.has(o.id) || connues.has(o.id) || o.statut === 'levee' || o.origine === 'mac')))
  const aemConnues = new Set((d.aem || []).map((a) => a.id))
  etat.aemRecues = etat.aemRecues.filter((a) => !a.exporte || aemConnues.has(a.id))
  oublierScansConnus(d.parc)
  oublierBureauConnu(d.bureau)
  const premiere = !etat.dispos
  etat.dispos = d
  etat.disposOuvert = true
  sauver()
  if (auto) {
    if (premiere) toast('Dispos reçues du Mac')
    return rafraichir()
  }
  fermerMenu()
  vue = 'dispos'
  toast(`Dispos chargées : ${d.items.length} occupation(s) sur 13 mois`)
  afficher()
}

// Occupations = fichier du Mac + options posées ou modifiées ici (une option du Mac modifiée ici remplace celle du fichier)
function occupations() {
  const remplacees = new Set(etat.options.filter((o) => o.origine === 'mac').map((o) => o.id + '|' + o.dateId))
  const l = (etat.dispos?.items || []).filter((x) => !(x.oppId && remplacees.has(x.oppId + '|' + x.dateId))).map((x) => ({ ...x }))
  for (const o of etat.options) {
    if (o.statut === 'levee') continue
    l.push({ genre: o.statut === 'confirmee' ? 'confirme' : 'locale', debut: o.debut, fin: o.fin || o.debut, titre: o.libelle || o.organisme || 'Option', detail: [o.organisme, o.contact, o.tel].filter(Boolean).join(' · '), option: o })
  }
  return l
}
const duJour = (l, j) => l.filter((x) => x.debut <= j && (x.fin || x.debut) >= j)
const ordre = (x) => (GENRES[x.genre]?.dur ? 0 : x.genre === 'option' || x.genre === 'locale' ? 1 : 2)
const periode = (d, f) => (f && f !== d ? `du ${fmtJour(d, { day: 'numeric', month: 'short' })} au ${fmtJour(f, { day: 'numeric', month: 'short' })}` : fmtJour(d, { weekday: 'short', day: 'numeric', month: 'short' }))
const periodeLongue = (d, f) => (f && f !== d ? `du ${fmtJour(d, { day: 'numeric', month: 'long' })} au ${fmtJour(f, { day: 'numeric', month: 'long' })}` : `le ${fmtJour(d, { weekday: 'long', day: 'numeric', month: 'long' }).toLowerCase()}`)

function afficherDispos() {
  const l = occupations()
  const auj = isoJour()
  // Fichier ancien
  const vieux = $('#dispos-vieux')
  const age = etat.dispos ? ecartJours(etat.dispos.genere.slice(0, 10), auj) : 0
  vieux.hidden = !(etat.dispos && age > 7)
  if (!vieux.hidden) vieux.replaceChildren(el('b', {}, `Dispos d'il y a ${age} jours`), el('div', { class: 'petit' }, `Préparées le ${fmtJour(etat.dispos.genere.slice(0, 10), { day: 'numeric', month: 'long' })} : ce qui a changé depuis (projets, rendez-vous, calendriers) n'apparaît pas. Sur le Mac : Bureau → Intermittence → 📱 Mes dispos → iPhone.`))
  afficherInter(auj)
  // Calendrier du mois
  const [a, m] = moisAffiche.split('-').map(Number)
  const premier = `${moisAffiche}-01`
  const nbJours = new Date(a, m, 0).getDate()
  const decalage = (new Date(premier + 'T12:00').getDay() + 6) % 7
  $('#mois-titre').textContent = new Date(premier + 'T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
  const cels = []
  for (let i = 0; i < decalage; i++) cels.push(el('span', { class: 'jour-cel hors' }))
  for (let n = 1; n <= nbJours; n++) {
    const j = `${moisAffiche}-${pad(n)}`
    const x = duJour(l, j)
    const cls = ['jour-cel']
    if (j < auj) cls.push('passe')
    if (j === auj) cls.push('aujourdhui')
    if (j === jourChoisi) cls.push('choisi')
    if (x.some((y) => GENRES[y.genre]?.dur)) cls.push('occupe')
    if (x.some((y) => y.genre === 'option' || y.genre === 'locale')) cls.push('option')
    const rdv = x.some((y) => y.genre === 'rdv' || y.genre === 'perso')
    cels.push(el('button', { type: 'button', class: cls.join(' '), 'aria-label': fmtJour(j), onclick: () => { jourChoisi = j; afficherDispos() } }, String(n), rdv ? el('span', { class: 'point' }) : null))
  }
  $('#grille').replaceChildren(...cels)
  // Détail du jour choisi
  $('#jour-titre').textContent = fmtJour(jourChoisi)
  const x = duJour(l, jourChoisi).sort((p, q) => ordre(p) - ordre(q))
  $('#jour-detail').replaceChildren(...(x.length ? x.map(ligneOccupation) : [el('div', { class: 'carte libre' }, '✓ Libre')]))
  // Options saisies ou modifiées ici
  const aEnvoyer = etat.options.filter((o) => !o.exporte).length
  $('#options-etat').textContent = aEnvoyer ? `● ${aEnvoyer} à envoyer (⋯ → Sync)` : ''
  $('#options').replaceChildren(
    ...(etat.options.length
      ? [...etat.options].sort((p, q) => p.debut.localeCompare(q.debut)).map(ligneOption)
      : [el('div', { class: 'petit', style: 'margin:0 4px' }, 'Aucune. « Poser une option » pendant un appel : elle partira au Mac au prochain Sync.')]),
  )
  afficherMesHeures()
  $('#dispos-info').textContent = !etat.dispos
    ? "Pour voir vos occupations ici : sur le Mac, Bureau → Intermittence → « Mes dispos → iPhone », puis ouvrez le fichier ici (⋯ → Charger un fichier RG)."
    : etat.dispos.moiDansAnnuaire ? '' : "Vos convocations jour par jour n'apparaissent pas : sur le Mac, choisissez « Moi dans l'annuaire » (Bureau → Intermittence)."
}

function afficherInter(auj) {
  const it = etat.dispos?.intermittence
  const carte = $('#dispo-inter')
  const recues = new Set(etat.aemRecues.map((a) => a.id))
  const aem = (etat.dispos?.aem || []).filter((a) => !recues.has(a.id))
  carte.hidden = !it && !aem.length
  if (carte.hidden) return
  const enfants = [el('div', { class: 'etiquette' }, 'Intermittence')]
  if (it) {
    const manque = Math.max(0, it.seuil - it.total)
    const pct = (h) => Math.min(100, (h / it.seuil) * 100)
    const jours = it.dateAnniversaire ? ecartJours(auj, it.dateAnniversaire) : null
    carte.className = 'carte inter' + (manque ? '' : ' ok')
    enfants.push(
      el('div', { class: 'chiffres' }, el('b', {}, fmtH(it.total)), el('span', { class: 'petit' }, `/ ${it.seuil} h`), manque ? null : el('span', { class: 'petit' }, ' ✓ seuil atteint')),
      el('div', { class: 'jauge' }, el('div', { class: 'acquis', style: `width:${pct(it.acquis)}%` }), el('div', { class: 'prevu', style: `width:${Math.max(0, pct(it.total) - pct(it.acquis))}%` })),
      el('div', { class: 'petit' }, `${fmtH(it.acquis)} acquises${it.prevu ? ` · ${fmtH(it.prevu)} prévues` : ''}`),
    )
    if (manque) enfants.push(el('div', { class: 'petit' }, el('b', {}, `Il manque ${fmtH(manque)}`), it.dateAnniversaire ? ` avant le ${fmtJour(it.dateAnniversaire, { day: 'numeric', month: 'long', year: 'numeric' })}${jours !== null ? ` (dans ${jours} j)` : ''}` : ' sur les 12 derniers mois'))
  }
  if (aem.length) {
    enfants.push(el('div', { class: 'aem' },
      el('div', { class: 'etiquette', style: 'color:#b7791f' }, `⚠ ${aem.length} AEM à réclamer`),
      ...aem.map((a) => el('div', { class: 'aem-ligne' },
        el('span', {}, el('b', {}, a.employeur), ` · fini le ${fmtJour(a.fin, { day: 'numeric', month: 'short' })}`),
        el('button', { type: 'button', class: 'mini', onclick: () => { etat.aemRecues.push({ id: a.id, exporte: false }); sauver(); afficher(); toast('AEM notée reçue : envoyez au Mac (⋯ → Sync)') } }, 'Reçue ✓'),
      )),
    ))
  }
  carte.replaceChildren(...enfants)
}

function ligneOccupation(x) {
  const g = GENRES[x.genre] || GENRES.perso
  // Option venue du Mac (piste du Bureau) : modifiable ici (dates, confirmée, levée)
  const modifiable = x.oppId && x.genre === 'option'
  return el('div', { class: 'ligne occ', style: `--c:${g.couleur}` },
    el('div', { class: 'corps' },
      el('div', { class: 'genre' }, g.label + (x.horaires ? ' · ' + x.horaires : '')),
      el('b', {}, x.titre),
      x.detail ? el('div', { class: 'petit' }, x.detail) : null,
      x.fin && x.fin !== x.debut ? el('div', { class: 'petit' }, periode(x.debut, x.fin)) : null,
    ),
    x.option ? el('button', { type: 'button', class: 'mini', onclick: () => ouvrirOption(null, x.option) }, 'Modifier') : null,
    modifiable ? el('button', { type: 'button', class: 'mini', onclick: () => ouvrirOption(null, { id: x.oppId, dateId: x.dateId, origine: 'mac', statut: 'option', debut: x.debut, fin: x.fin, organisme: x.organisme || '', libelle: x.libelle || x.titre, contact: '', tel: '', notes: '' }, true) }, 'Modifier') : null,
  )
}

// SMS pré-rempli selon le statut de l'option
function texteSms(o) {
  const nom = etat.dispos?.nom || ''
  const bonjour = `Bonjour${o.contact ? ' ' + o.contact.split(' ')[0] : ''},`
  const quoi = o.libelle ? ` pour ${o.libelle}` : ''
  const p = periodeLongue(o.debut, o.fin)
  const t = o.statut === 'confirmee'
    ? `${bonjour} je vous confirme ma venue ${p}${quoi}. Pouvez-vous m'envoyer le contrat et les infos pratiques ?`
    : o.statut === 'levee'
      ? `${bonjour} je dois malheureusement lever l'option ${p}${quoi}. Désolé, au plaisir de travailler ensemble une prochaine fois.`
      : `${bonjour} suite à notre appel, je pose une option ${p}${quoi}. Tenez-moi au courant pour la confirmation.`
  return t + (nom ? ` ${nom}` : '')
}
const smsLien = (o) => `sms:${String(o.tel || '').replace(/[^\d+]/g, '')}&body=${encodeURIComponent(texteSms(o))}`

function ligneOption(o) {
  const statut = o.statut || 'option'
  return el('div', { class: 'ligne occ' + (statut === 'levee' ? ' levee' : ''), style: `--c:${statut === 'confirmee' ? '#2e7d4f' : statut === 'levee' ? '#7a8793' : '#b7791f'}` },
    el('div', { class: 'corps', onclick: () => ouvrirOption(null, o) },
      el('div', { class: 'genre' }, `${STATUTS[statut]}${o.origine === 'mac' ? ' · piste du Mac' : ''} · ${o.exporte ? 'envoyée' : 'à envoyer'}`),
      el('b', {}, o.libelle || o.organisme || 'Option'),
      el('div', { class: 'petit' }, periode(o.debut, o.fin) + (o.organisme && o.libelle ? ' · ' + o.organisme : '')),
      o.contact || o.tel ? el('div', { class: 'petit' }, [o.contact, o.tel].filter(Boolean).join(' · ')) : null,
    ),
    el('div', { class: 'boutons-occ' },
      o.tel ? el('a', { href: telLien(o.tel), 'aria-label': 'Appeler' }, '☎︎') : null,
      o.tel ? el('a', { href: smsLien(o), 'aria-label': 'SMS' }, '💬') : null,
      el('button', { type: 'button', 'aria-label': 'Modifier', onclick: () => ouvrirOption(null, o) }, '✎'),
    ),
  )
}

$('#mois-prec').addEventListener('click', () => changerMois(-1))
$('#mois-suiv').addEventListener('click', () => changerMois(1))
function changerMois(n) {
  const [a, m] = moisAffiche.split('-').map(Number)
  const d = new Date(a, m - 1 + n, 1, 12)
  moisAffiche = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
  afficherDispos()
}
// Balayage gauche / droite sur le calendrier
let toucheX = null
$('#grille').addEventListener('touchstart', (e) => (toucheX = e.touches[0].clientX), { passive: true })
$('#grille').addEventListener('touchend', (e) => {
  if (toucheX === null) return
  const dx = e.changedTouches[0].clientX - toucheX
  toucheX = null
  if (Math.abs(dx) > 60) changerMois(dx < 0 ? 1 : -1)
})
$('#btn-ouvrir-dispos').addEventListener('click', () => {
  etat.disposOuvert = true
  sauver()
  vue = 'dispos'
  afficher()
})

// --- Poser / modifier une option ---
let optionEditee = null // option existante (ou copie d'une option du Mac) en cours de modification
let statutChoisi = 'option'
function ouvrirOption(debut, o = null, nouvelleDepuisMac = false) {
  $('#form-option').reset()
  optionEditee = o ? { o, nouvelleDepuisMac } : null
  statutChoisi = o?.statut || 'option'
  $('#opt-titre').textContent = o ? (o.origine === 'mac' ? 'Option (piste du Mac)' : "Modifier l'option") : 'Poser une option'
  $('#opt-statut').hidden = !o
  document.querySelectorAll('.opt-local').forEach((n) => (n.hidden = o?.origine === 'mac'))
  $('#opt-debut').value = o ? o.debut : debut || jourChoisi
  $('#opt-fin').value = o ? o.fin || o.debut : debut || jourChoisi
  if (o) for (const k of ['organisme', 'libelle', 'contact', 'tel', 'notes']) $('#opt-' + k).value = o[k] || ''
  majStatut()
  majConflits()
  $('#feuille-option').hidden = false
}
function majStatut() {
  document.querySelectorAll('#opt-statut .sev').forEach((b) => b.classList.toggle('actif', b.dataset.statut === statutChoisi))
}
document.querySelectorAll('#opt-statut .sev').forEach((b) => b.addEventListener('click', () => { statutChoisi = b.dataset.statut; majStatut() }))
function majConflits() {
  const d = $('#opt-debut').value
  let f = $('#opt-fin').value
  const zone = $('#opt-conflits')
  if (!d) return zone.replaceChildren()
  if (!f || f < d) f = d
  const soi = optionEditee?.o
  const x = occupations().filter((y) => y.debut <= f && (y.fin || y.debut) >= d && !(soi && (y.option === soi || (y.oppId && y.oppId === soi.id && y.dateId === soi.dateId))))
  const vus = new Set()
  const uniques = x.filter((y) => { const k = y.genre + y.titre; if (vus.has(k)) return false; vus.add(k); return true }).sort((p, q) => ordre(p) - ordre(q))
  zone.replaceChildren(
    ...(uniques.length
      ? uniques.map((y) => el('div', { class: 'conflit' + (GENRES[y.genre]?.dur ? ' dur' : '') }, `${GENRES[y.genre]?.dur ? '⛔' : '⚠'} ${GENRES[y.genre]?.label || ''} : ${y.titre}${y.debut === y.fin || !y.fin ? ' (' + fmtJour(y.debut, { day: 'numeric', month: 'short' }) + ')' : ' (' + periode(y.debut, y.fin) + ')'}`))
      : [el('div', { class: 'dispo-ok' }, etat.dispos ? '✓ Libre sur cette période' : 'Aucune occupation connue (dispos non chargées)')]),
  )
}
$('#opt-debut').addEventListener('change', () => {
  if (!$('#opt-fin').value || $('#opt-fin').value < $('#opt-debut').value) $('#opt-fin').value = $('#opt-debut').value
  majConflits()
})
$('#opt-fin').addEventListener('change', majConflits)
$('#btn-option').addEventListener('click', () => ouvrirOption())
$('#btn-option-jour').addEventListener('click', () => ouvrirOption(jourChoisi))
$('#btn-annuler-option').addEventListener('click', () => ($('#feuille-option').hidden = true))
$('#feuille-option').addEventListener('click', (ev) => ev.target.id === 'feuille-option' && ($('#feuille-option').hidden = true))
$('#form-option').addEventListener('submit', (ev) => {
  ev.preventDefault()
  const debut = $('#opt-debut').value
  let finO = $('#opt-fin').value
  if (!debut) return toast('Indiquez la date.')
  if (!finO || finO < debut) finO = debut
  const v = (id) => $(id).value.trim()
  const maintenant = new Date().toISOString()
  const champs = { debut, fin: finO, statut: statutChoisi, maj: maintenant, exporte: false }
  let o
  if (optionEditee) {
    o = optionEditee.o
    if (o.origine !== 'mac') Object.assign(champs, { organisme: v('#opt-organisme'), libelle: v('#opt-libelle'), contact: v('#opt-contact'), tel: v('#opt-tel'), notes: v('#opt-notes') })
    Object.assign(o, champs)
    if (optionEditee.nouvelleDepuisMac) etat.options.push(o)
  } else {
    if (!v('#opt-organisme') && !v('#opt-libelle')) return toast("Indiquez l'employeur ou l'objet de l'option.")
    o = { id: nouvelId('opp'), ...champs, organisme: v('#opt-organisme'), libelle: v('#opt-libelle'), contact: v('#opt-contact'), tel: v('#opt-tel'), notes: v('#opt-notes'), cree: maintenant }
    etat.options.push(o)
  }
  etat.disposOuvert = true
  sauver()
  $('#feuille-option').hidden = true
  jourChoisi = debut
  moisAffiche = debut.slice(0, 7)
  afficher()
  toast(`Option ${statutChoisi === 'confirmee' ? 'confirmée' : statutChoisi === 'levee' ? 'levée' : 'enregistrée'} : envoyez au Mac (⋯ → Sync)${o.tel && optionEditee ? ' · 💬 pour prévenir par SMS' : ''}`)
})

// ---------- Mes heures (pour moi, sur n'importe quel contrat) ----------
// { id, jour, debut 'HH:MM', fin 'HH:MM' ('' = en cours), pauseMin, employeur, projetId, note, exporte }
const hmMaintenant = () => isoMaintenant().slice(11, 16)
const dureeMh = (x) => {
  if (!x.fin) return 0
  let m = (+x.fin.slice(0, 2) * 60 + +x.fin.slice(3)) - (+x.debut.slice(0, 2) * 60 + +x.debut.slice(3))
  if (m <= 0) m += 1440
  return Math.max(0, m - (Number(x.pauseMin) || 0)) / 60
}
// Choix « Pour » : projets RG récents (pointage du projet), employeurs connus, autre
function choixPour() {
  const l = []
  for (const p of etat.dispos?.projets || []) l.push({ v: 'p:' + p.id, label: `${p.nom} (RG)`, projetId: p.id, employeur: p.nom })
  const vus = new Set()
  for (const e of [...(etat.dispos?.employeurs || []), ...etat.mesHeures.filter((x) => !x.projetId).map((x) => x.employeur)]) {
    if (!e || vus.has(e)) continue
    vus.add(e)
    l.push({ v: 'e:' + e, label: e, employeur: e })
  }
  l.push({ v: 'autre', label: 'Autre employeur…' })
  return l
}
function remplirPour(sel, valeur) {
  const l = choixPour()
  sel.replaceChildren(...l.map((c) => el('option', { value: c.v }, c.label)))
  sel.value = l.some((c) => c.v === valeur) ? valeur : l[0].v
  return l
}
const libellePour = (x) => (x.projetId ? (etat.dispos?.projets || []).find((p) => p.id === x.projetId)?.nom || x.employeur || 'Projet RG' : x.employeur || '—')
function resoudrePour(v, autre) {
  const c = choixPour().find((y) => y.v === v)
  if (v === 'autre' || !c) return { projetId: '', employeur: autre.trim() }
  return { projetId: c.projetId || '', employeur: c.employeur }
}

function afficherMesHeures() {
  const enCours = etat.mesHeures.find((x) => !x.fin)
  remplirPour($('#mh-pour'), enCours ? (enCours.projetId ? 'p:' + enCours.projetId : 'e:' + enCours.employeur) : etat.mhPour)
  $('#mh-pour').disabled = !!enCours
  $('#mh-encours').textContent = enCours ? `● Arrivé à ${enCours.debut.replace(':', ' h ')} — ${libellePour(enCours)}` : ''
  $('#mh-pointer').textContent = enCours ? `■ Départ (${hmMaintenant().replace(':', ' h ')})` : '▶ Arrivée maintenant'
  const aEnvoyer = etat.mesHeures.filter((x) => x.fin && !x.exporte).length
  $('#mh-etat').textContent = aEnvoyer ? `● ${aEnvoyer} à envoyer (⋯ → Sync)` : ''
  const limite = plusJours(isoJour(), -30)
  const l = etat.mesHeures.filter((x) => x.jour >= limite).sort((a, b) => b.jour.localeCompare(a.jour) || b.debut.localeCompare(a.debut))
  const semaine = plusJours(isoJour(), -((new Date().getDay() + 6) % 7))
  const totalSemaine = etat.mesHeures.filter((x) => x.jour >= semaine).reduce((t, x) => t + dureeMh(x), 0)
  $('#mh-liste').replaceChildren(
    ...(l.length ? [el('div', { class: 'petit', style: 'margin:0 4px' }, `Cette semaine : ${fmtH(totalSemaine)}`)] : []),
    ...l.map((x) => el('div', { class: 'ligne mh', onclick: () => ouvrirHeure(x) },
      el('span', { class: 'h' }, fmtJour(x.jour, { weekday: 'short', day: 'numeric', month: 'short' })),
      el('div', { class: 'corps' },
        el('b', {}, libellePour(x)),
        el('div', { class: 'petit' }, `${x.debut.replace(':', ' h ')} – ${x.fin ? x.fin.replace(':', ' h ') : 'en cours'}${x.pauseMin ? ` · pause ${x.pauseMin} min` : ''}${x.fin ? ` · ${fmtH(dureeMh(x))}` : ''}${x.fin && !x.exporte ? ' · ● à envoyer' : ''}`),
      ),
    )),
  )
}
$('#mh-pour').addEventListener('change', () => {
  etat.mhPour = $('#mh-pour').value
  sauver()
})
$('#mh-pointer').addEventListener('click', () => {
  const enCours = etat.mesHeures.find((x) => !x.fin)
  if (enCours) {
    enCours.fin = hmMaintenant()
    enCours.exporte = false
    toast(`Départ noté : ${fmtH(dureeMh(enCours))}`)
  } else {
    let pour = resoudrePour($('#mh-pour').value, '')
    if ($('#mh-pour').value === 'autre') {
      const e = prompt('Employeur ?')
      if (!e || !e.trim()) return
      pour = { projetId: '', employeur: e.trim() }
      etat.mhPour = 'e:' + pour.employeur
    }
    etat.mesHeures.push({ id: nouvelId('mh'), jour: isoJour(), debut: hmMaintenant(), fin: '', pauseMin: 0, ...pour, note: '', exporte: false })
    toast('Arrivée notée')
  }
  sauver()
  afficherDispos()
})
let heureEditee = null
function ouvrirHeure(x = null) {
  heureEditee = x
  $('#form-heure').reset()
  $('#fh-titre').textContent = x ? 'Modifier mes heures' : 'Saisir mes heures'
  $('#fh-jour').value = x ? x.jour : isoJour()
  remplirPour($('#fh-pour'), x ? (x.projetId ? 'p:' + x.projetId : 'e:' + x.employeur) : $('#mh-pour').value)
  $('#fh-autre-l').hidden = $('#fh-pour').value !== 'autre'
  $('#fh-debut').value = x ? x.debut : ''
  $('#fh-fin').value = x ? x.fin : ''
  $('#fh-pause').value = x && x.pauseMin ? x.pauseMin : ''
  $('#fh-note').value = x ? x.note || '' : ''
  $('#fh-supprimer').hidden = !x
  $('#feuille-heure').hidden = false
}
$('#fh-pour').addEventListener('change', () => ($('#fh-autre-l').hidden = $('#fh-pour').value !== 'autre'))
$('#mh-saisir').addEventListener('click', () => ouvrirHeure())
$('#fh-annuler').addEventListener('click', () => ($('#feuille-heure').hidden = true))
$('#feuille-heure').addEventListener('click', (ev) => ev.target.id === 'feuille-heure' && ($('#feuille-heure').hidden = true))
$('#fh-supprimer').addEventListener('click', () => {
  if (!heureEditee || !confirm(heureEditee.exporte ? 'Supprimer de l’iPhone ? (Déjà envoyées : elles restent dans RG, à supprimer là-bas.)' : 'Supprimer ces heures ?')) return
  etat.mesHeures = etat.mesHeures.filter((x) => x !== heureEditee)
  sauver()
  $('#feuille-heure').hidden = true
  afficherDispos()
})
$('#form-heure').addEventListener('submit', (ev) => {
  ev.preventDefault()
  const pour = resoudrePour($('#fh-pour').value, $('#fh-autre').value)
  if (!pour.projetId && !pour.employeur) return toast("Indiquez l'employeur.")
  const champs = { jour: $('#fh-jour').value, debut: $('#fh-debut').value, fin: $('#fh-fin').value, pauseMin: Math.max(0, Number($('#fh-pause').value) || 0), note: $('#fh-note').value.trim(), ...pour, exporte: false }
  if (!champs.jour || !champs.debut) return toast("Indiquez le jour et l'heure d'arrivée.")
  if (!champs.fin && etat.mesHeures.some((x) => !x.fin && x !== heureEditee)) return toast('Un pointage est déjà en cours : indiquez le départ.')
  if (heureEditee) Object.assign(heureEditee, champs)
  else etat.mesHeures.push({ id: nouvelId('mh'), ...champs })
  sauver()
  $('#feuille-heure').hidden = true
  afficherDispos()
  toast('Heures enregistrées : envoyez au Mac (⋯ → Sync)')
})

// ---------- Journées disponibles : reçues de RG (prochaines journées), choix de la journée affichée ----------
const cleJ = (x) => (x ? (x.projet?.id || x.projetId) + '|' + x.jour : '')
const aujourdhui = () => isoMaintenant().slice(0, 10)
const aDesJournees = () => !!etat.donnees || (etat.journees || []).length > 0
function ajouterAuCatalogue(d) {
  etat.journees = [...(etat.journees || []).filter((x) => cleJ(x) !== cleJ(d)), d].sort((a, b) => a.jour.localeCompare(b.jour))
}
// Fichier « journees » : les prochaines journées des projets en cours ou à venir
function recevoirJournees(L) {
  etat.journees = (L.journees || []).map((j) => ({ ...j, genere: L.genere }))
  if (etat.choixJour && (etat.choixJour.jour < aujourdhui() || !etat.journees.some((x) => cleJ(x) === cleJ(etat.choixJour)))) etat.choixJour = null
  const cible = etat.journees.find((x) => cleJ(x) === cleJ(etat.choixJour || L.defaut)) || etat.journees[0]
  sauverSansEnvoi()
  if (!cible) return rafraichir()
  return appliquerJournee(cible, true)
}
// Fichier « jourj » : journée envoyée depuis Jour J sur l'ordinateur (choisie là-bas : affichée)
function recevoirJourj(d) {
  ajouterAuCatalogue(d)
  if (cleJ(d) !== etat.dernierJourj) {
    const ok = appliquerJournee(d, true)
    if (ok === false) return false
    etat.dernierJourj = cleJ(d)
    etat.choixJour = { projetId: d.projet.id, jour: d.jour }
    return sauverSansEnvoi()
  }
  if (cleJ(d) === cleJ(etat.donnees)) return appliquerJournee(d, true)
  sauverSansEnvoi()
}
function choisirJournee(k) {
  const d = (etat.journees || []).find((x) => cleJ(x) === k)
  if (!d || k === cleJ(etat.donnees)) return
  if (appliquerJournee(d) === false) return
  etat.choixJour = { projetId: d.projet.id, jour: d.jour }
  sauver()
}
const JOUR_J = [
  { id: 'maintenant', ico: '⏱', label: 'Maintenant', sous: (d) => `${d.deroule.length} au déroulé` },
  { id: 'main', ico: '📋', label: 'Main courante', sous: () => { const n = etat.messages.filter((m) => m.origine === 'iphone' && !m.exporte).length; return `${etat.messages.length} message(s)` + (n ? ` · ${n} à envoyer` : '') } },
  { id: 'consignes', ico: '📣', label: 'Consignes', sous: () => { const l = consignesDuProjet(); const c = l[0]; return c ? `vu ${vusDe(c).vus}/${vusDe(c).total} · dernière à ${heure(c.quand)}` : `${liensDuProjet().length} personne(s) avec un lien` }, si: () => liensDuProjet().length },
  { id: 'heures', ico: '🕘', label: 'Heures', sous: (d) => `${d.pointage?.equipe?.length || 0} personne(s)` + (etat.pointageAEnvoyer ? ' · à envoyer' : '') },
  { id: 'materiel', ico: '📦', label: 'Matériel', sous: (d) => `${d.materiel.lignes.length} ligne(s)`, si: (d) => d.materiel?.lignes?.length },
  { id: 'contacts', ico: '☎︎', label: 'Contacts', sous: (d) => `${d.presents.length} présent(s)` },
]
const TIMERS = { id: 'timers', ico: '⏲', label: 'Timers', sous: () => { const n = window.nbTimers?.() || 0; return n ? `${n} en cours` : 'Horloge, chronos, comptes à rebours' } }
function afficherJourJ() {
  const d = etat.donnees
  const auj = aujourdhui()
  const liste = [...(etat.journees || []).filter((x) => x.jour >= auj || cleJ(x) === cleJ(d))]
  if (d && !liste.some((x) => cleJ(x) === cleJ(d))) liste.push(d)
  liste.sort((a, b) => a.jour.localeCompare(b.jour) || a.projet.nom.localeCompare(b.projet.nom, 'fr'))
  const jourCourt = (j) => {
    if (j === auj) return "Aujourd'hui"
    const s = new Date(j + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
    return s[0].toUpperCase() + s.slice(1)
  }
  const choix = $('#jj-journees')
  choix.replaceChildren(...liste.map((x) => el('button', { type: 'button', class: 'journee-choix' + (cleJ(x) === cleJ(d) ? ' actif' : '') + (x.jour < auj ? ' passee' : ''), onclick: () => choisirJournee(cleJ(x)) }, el('b', {}, jourCourt(x.jour)), el('span', {}, x.projet.nom))))
  $('#jj-aucune').hidden = !!liste.length
  const menu = $('#jj-menu')
  menu.replaceChildren()
  const bouton = (x) => el('button', { type: 'button', onclick: () => changerVue(x.id) }, el('span', { class: 'ico' }, x.ico), el('b', {}, x.label), el('span', { class: 'petit' }, x.sous(d)))
  if (d) menu.append(...JOUR_J.filter((x) => !x.si || x.si(d)).map(bouton))
  menu.append(bouton(TIMERS))
}
document.querySelectorAll('[data-retour-jourj]').forEach((b) => b.addEventListener('click', () => changerVue('jourj')))
document.querySelectorAll('[data-retour-timers]').forEach((b) => b.addEventListener('click', () => changerVue(vueAvantTimers)))
window.ouvrirTimers = () => changerVue('timers')

// ---------- Fermer la journée chargée ----------
function fermerJournee() {
  if (!etat.donnees) return
  const nonEnvoyes = etat.messages.filter((m) => m.origine === 'iphone' && !m.exporte).length
  const avert = [nonEnvoyes ? `${nonEnvoyes} message(s)` : '', etat.pointageAEnvoyer ? 'des heures pointées' : '', etat.matAEnvoyer ? 'le pointage du matériel' : ''].filter(Boolean).join(' et ')
  if (avert && !confirm(`${avert} pas encore envoyé(s) au Mac seront perdus. Fermer quand même ? (Sinon : ⋯ → Sync d'abord.)`)) return
  Object.assign(etat, { donnees: null, messages: [], plages: [], supprimees: [], pointageAEnvoyer: false, matPointages: {}, matAnnules: {}, matAEnvoyer: false, disposOuvert: true })
  sauver()
  nettoyerPhotos()
  fermerMenu()
  vue = 'dispos'
  afficher()
  toast('Journée fermée')
}
document.querySelectorAll('[data-fermer-journee]').forEach((b) => b.addEventListener('click', fermerJournee))

// ---------- Menu ----------
const fermerMenu = () => ($('#menu').hidden = true)
$('#btn-menu').addEventListener('click', () => {
  const enLigne = !!etat.relais
  $('#btn-sync').textContent = enLigne ? '⇅ Synchroniser maintenant' : '⇅ Sync : envoyer au Mac'
  $('#btn-sync').disabled = !enLigne && !etat.donnees && !etat.options.some((o) => !o.exporte) && !etat.mesHeures.some((x) => x.fin && !x.exporte) && !etat.aemRecues.some((a) => !a.exporte)
  $('#bloc-en-ligne').hidden = !enLigne
  $('#texte-sync').hidden = enLigne
  if (enLigne) {
    const e = etat.relaisEtat || {}
    $('#etat-en-ligne').textContent = `En ligne avec RG (${etat.relais.url.replace(/^https?:\/\//, '')}) : ${e.erreur ? '⚠ ' + e.erreur : e.derniere ? 'synchronisé à ' + new Date(e.derniere).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : 'en attente'}. Vos saisies partent toutes seules ; RG les reçoit s'il est ouvert.`
  }
  $('#btn-fermer-journee-menu').hidden = !etat.donnees
  $('#menu').hidden = false
})
$('#btn-fermer-menu').addEventListener('click', fermerMenu)
$('#menu').addEventListener('click', (ev) => ev.target.id === 'menu' && fermerMenu())
$('#btn-sync').addEventListener('click', () => {
  fermerMenu()
  if (etat.relais) tourEnLigne(true)
  else synchroniser()
})
$('#btn-airdrop').addEventListener('click', () => {
  fermerMenu()
  synchroniser()
})
$('#btn-desactiver-relais').addEventListener('click', () => {
  if (!confirm('Désactiver la synchronisation en ligne sur cet iPhone ? (Pour la réactiver : renvoyez une journée ou vos dispos depuis RG.)')) return
  etat.relais = null
  sauverSansEnvoi()
  fermerMenu()
  majPastille()
})

// ---------- Horloge et hors connexion ----------
afficher()
setInterval(() => {
  if (!etat.donnees) return
  afficherMaintenant()
  if (vue === 'contacts') afficherContacts()
}, 15000)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return
  if (etat.donnees) afficherMaintenant()
  tourEnLigne()
})
// ---------- Installation sur l'écran d'accueil et liaison avec RG ----------
const estIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const estAndroid = /Android/i.test(navigator.userAgent)
const installee = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
const masque = (k) => {
  try {
    return localStorage.getItem(k) === '1'
  } catch (e) {
    return false
  }
}
const masquer = (k) => {
  try {
    localStorage.setItem(k, '1')
  } catch (e) {
    // mémoire indisponible : la carte reviendra au prochain lancement
  }
}
let invitationInstall = null // Android (Chrome, Edge, Samsung Internet) : installation en un geste
const lienLiaison = () =>
  etat.relais ? new URL(`./#relais=${encodeURIComponent(etat.relais.url)}&cle=${encodeURIComponent(etat.relais.secret)}`, location.href).href : ''
// iPhone : l'app ajoutée à l'écran d'accueil a sa propre mémoire, séparée de Safari.
// Pour qu'elle soit reliée à RG dès son ouverture, la page garde le lien de liaison dans
// son adresse (le # n'est jamais envoyé au serveur) et n'a pas de manifeste (voir index.html) :
// iOS crée alors l'icône sur l'adresse complète au lieu du start_url du manifeste.
function garderLiaisonPourIOS() {
  if (!estIOS || installee() || !etat.relais) return
  const lien = lienLiaison()
  if (location.href !== lien) history.replaceState(null, '', lien)
  document.querySelectorAll('link[rel="manifest"]').forEach((l) => l.remove())
}
function majInstallation() {
  const voir = !installee() && !masque('rg-jourj-installer-masque')
  $('#installer').hidden = !voir
  if (voir) {
    $('#installer-ios').hidden = !estIOS
    $('#installer-android').hidden = !estAndroid
    $('#btn-installer').hidden = !invitationInstall
    $('#installer-autre').hidden = estIOS || estAndroid
    $('#installer-liaison').hidden = !(estIOS && etat.relais)
  }
  $('#relier').hidden = !(installee() && !etat.relais && !masque('rg-jourj-relier-masque'))
  garderLiaisonPourIOS()
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  invitationInstall = e
  majInstallation()
})
window.addEventListener('appinstalled', () => {
  invitationInstall = null
  masquer('rg-jourj-installer-masque')
  majInstallation()
})
$('#btn-installer').addEventListener('click', async () => {
  if (!invitationInstall) return
  invitationInstall.prompt()
  await invitationInstall.userChoice.catch(() => null)
  invitationInstall = null
  majInstallation()
})
$('#btn-installer-plus-tard').addEventListener('click', () => {
  masquer('rg-jourj-installer-masque')
  majInstallation()
})
$('#btn-copier-liaison').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(lienLiaison())
    toast('Liaison copiée : collez-la dans l’app installée si elle la demande')
  } catch (e) {
    toast('Copie impossible')
  }
})
// Lien d'association : …/#relais=<adresse>&cle=<clé>, collé ou ouvert (QR code de RG)
function relierDepuis(texte, silencieux = false) {
  const t = String(texte || '')
  const i = t.indexOf('#')
  const p = new URLSearchParams(i >= 0 ? t.slice(i + 1) : '')
  if (!p.get('relais') || !p.get('cle')) {
    if (!silencieux) toast('Lien d’association non reconnu : copiez-le de nouveau dans RG')
    return
  }
  associer({ url: p.get('relais'), secret: p.get('cle') })
  majInstallation()
}
$('#btn-relier').addEventListener('click', () => relierDepuis($('#lien-liaison').value))
$('#btn-coller-liaison').addEventListener('click', async () => {
  try {
    relierDepuis(await navigator.clipboard.readText())
  } catch (e) {
    toast('Collage impossible : collez le lien dans le champ')
  }
})
$('#btn-relier-plus-tard').addEventListener('click', () => {
  masquer('rg-jourj-relier-masque')
  majInstallation()
})
if (location.hash.includes('relais=')) {
  const lien = location.href
  // Sur iPhone dans Safari, l'adresse garde la liaison pour l'app installée ; ailleurs, on l'efface
  if (!(estIOS && !installee())) history.replaceState(null, '', location.pathname)
  relierDepuis(lien, true)
}
majInstallation()
setInterval(() => document.visibilityState === 'visible' && tourEnLigne(), 15000)
afficherAlertes()
setInterval(afficherAlertes, 60000) // une alerte de plus de 24 h disparaît
window.addEventListener('online', () => tourEnLigne())
majPastille()
tourEnLigne()
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {})
