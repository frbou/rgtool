// Accès à l'API du serveur local. Toutes les erreurs remontent avec un
// message en français et le code HTTP (409 = modifié ailleurs entre-temps).

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

// Appelé quand le serveur répond « verrouillé » (données RH chiffrées)
export const surveillance = { verrou: null }

async function call(method, path, body) {
  let res
  try {
    res = await fetch('/api' + path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, "Le serveur RG ne répond pas. Relancez l'application depuis la clé.")
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 423) surveillance.verrou?.()
  if (!res.ok) throw new ApiError(res.status, data.erreur || `Erreur ${res.status}`)
  return data
}

export const api = {
  sante: () => call('GET', '/sante'),
  soutien: () => call('GET', '/soutien'),
  saveSoutien: (d) => call('PUT', '/soutien', d),
  retirerSoutien: () => call('DELETE', '/soutien'),
  soutienRappel: () => call('POST', '/soutien/rappel'),
  fabriquerSoutien: (d) => call('POST', '/soutien/fabriquer', d),
  invitationLocale: () => call('GET', '/invitation-locale'),
  oublierInvitationLocale: () => call('DELETE', '/invitation-locale'),
  config: () => call('GET', '/config'),
  saveConfig: (d) => call('PUT', '/config', d),

  projets: () => call('GET', '/projets'),
  projet: (id) => call('GET', `/projets/${id}`),
  creerProjet: (d) => call('POST', '/projets', d),
  saveProjet: (d) => call('PUT', `/projets/${d.id}`, d),
  dupliquerProjet: (id, nom) => call('POST', `/projets/${id}/dupliquer`, { nom }),
  supprimerProjet: (id) => call('DELETE', `/projets/${id}`),

  fichier: (id, nom) => call('GET', `/projets/${id}/fichiers/${nom}`),
  saveFichier: (id, nom, d) => call('PUT', `/projets/${id}/fichiers/${nom}`, d),
  global: (nom) => call('GET', `/global/${nom}`),
  saveGlobal: (nom, d) => call('PUT', `/global/${nom}`, d),

  taches: () => call('GET', '/taches'),
  agrege: (nom) => call('GET', `/agrege/${nom}`),
  agendaExterne: () => call('GET', '/agenda-externe'),
  synchroniserAgendaExterne: () => call('POST', '/agenda-externe/synchroniser'),
  contactsMac: (liste, contacts) => call('POST', '/contacts-mac', { liste, contacts }),
  smtp: () => call('GET', '/smtp'),
  saveSmtp: (r) => call('PUT', '/smtp', r),
  supprimerSmtp: () => call('DELETE', '/smtp'),
  envoyerEmails: (messages) => call('POST', '/emails', { messages }),
  ouvrirEmail: (m) => call('POST', '/ouvrir-email', m),

  // Nextcloud : partage des documents avec les régisseurs
  nextcloud: () => call('GET', '/nextcloud'),
  nextcloudReglages: (d) => call('PUT', '/nextcloud/reglages', d),
  nextcloudConnexion: (url) => call('POST', '/nextcloud/connexion', { url }),
  nextcloudDeconnexion: () => call('POST', '/nextcloud/deconnexion'),
  partage: (id) => call('GET', `/nextcloud/projets/${id}`),
  partageDossier: (id) => call('POST', `/nextcloud/projets/${id}/dossier`),
  partageCopier: (id, noms) => call('POST', `/nextcloud/projets/${id}/copier`, { noms }),
  partageImporter: (id, nom) => call('POST', `/nextcloud/projets/${id}/importer`, { nom }),
  partageSupprimerFichier: (id, nom) => call('DELETE', `/nextcloud/projets/${id}/fichiers?nom=${encodeURIComponent(nom)}`),
  partageAcces: (id, d) => call('POST', `/nextcloud/projets/${id}/acces`, d),
  partageDroit: (id, aid, ecriture) => call('PUT', `/nextcloud/projets/${id}/acces/${aid}`, { ecriture }),
  partageRenvoyer: (id, aid) => call('POST', `/nextcloud/projets/${id}/acces/${aid}/renvoyer`),
  partageRetirer: (id, aid) => call('DELETE', `/nextcloud/projets/${id}/acces/${aid}`),
  async partageEnvoyer(id, fichier) {
    const res = await fetch(`/api/nextcloud/projets/${id}/fichiers`, {
      method: 'POST',
      headers: { 'X-Nom-Fichier': encodeURIComponent(fichier.name) },
      body: fichier,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, data.erreur || `Erreur ${res.status}`)
    return data
  },

  // Partage par dossier synchronisé (Google Drive, OneDrive, Dropbox, iCloud…)
  dossierSync: () => call('GET', '/dossier-sync'),
  dossierSyncReglages: (d) => call('PUT', '/dossier-sync', d),
  dossierSyncChoisir: () => call('POST', '/dossier-sync/choisir'),
  syncProjet: (id) => call('GET', `/dossier-sync/projets/${id}`),
  syncDossier: (id) => call('POST', `/dossier-sync/projets/${id}/dossier`),
  syncCopier: (id, noms) => call('POST', `/dossier-sync/projets/${id}/copier`, { noms }),
  syncImporter: (id, nom) => call('POST', `/dossier-sync/projets/${id}/importer`, { nom }),
  syncSupprimer: (id, nom) => call('DELETE', `/dossier-sync/projets/${id}/fichiers?nom=${encodeURIComponent(nom)}`),
  syncOuvrir: (id) => call('POST', `/dossier-sync/projets/${id}/ouvrir`),
  syncInvites: (id, invites) => call('PUT', `/dossier-sync/projets/${id}/invites`, { invites }),
  syncUrlFichier: (id, nom) => `/api/dossier-sync/projets/${id}/fichier?nom=${encodeURIComponent(nom)}`,
  async syncEnvoyer(id, fichier) {
    const res = await fetch(`/api/dossier-sync/projets/${id}/fichiers`, {
      method: 'POST',
      headers: { 'X-Nom-Fichier': encodeURIComponent(fichier.name) },
      body: fichier,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, data.erreur || `Erreur ${res.status}`)
    return data
  },

  miseAJour: (d) => call('POST', '/maj', d),
  etatMiseAJour: () => call('GET', '/maj'),
  securite: () => call('GET', '/securite'),
  actionSecurite: (action, corps) => call('POST', `/securite/${action}`, corps),

  documents: (portee, id) => call('GET', `/documents/${portee}/${id}`),
  dossierProjet: (id) => call('GET', `/projets/${id}/dossier`),
  ouvrirDossierProjet: (id) => call('POST', `/projets/${id}/dossier/ouvrir`),
  urlDocument: (portee, id, nom) => `/api/documents/${portee}/${id}/${encodeURIComponent(nom)}`,
  supprimerDocument: (portee, id, nom) => call('DELETE', `/documents/${portee}/${id}/${encodeURIComponent(nom)}`),
  partagerDocument: (id, nom, partage) => call('POST', `/projets/${id}/documents/${encodeURIComponent(nom)}/partage`, { partage }),
  async envoyerDocument(portee, id, fichier, partage = false) {
    const res = await fetch(`/api/documents/${portee}/${id}`, {
      method: 'POST',
      headers: { 'X-Nom-Fichier': encodeURIComponent(fichier.name), ...(partage ? { 'X-Partage': '1' } : {}) },
      body: fichier,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, data.erreur || `Erreur ${res.status}`)
    return data
  },

  sauvegardes: () => call('GET', '/sauvegardes'),
  sauvegarder: () => call('POST', '/sauvegardes'),
  emplacementSauvegardes: () => call('GET', '/sauvegardes/emplacement'),
  ouvrirEmplacementSauvegardes: () => call('POST', '/sauvegardes/emplacement/ouvrir'),
  restaurerSauvegarde: (nom) => call('POST', `/sauvegardes/restaurer?nom=${encodeURIComponent(nom)}`),
  // Zip choisi sur le disque (sauvegarde téléchargée auparavant)
  restaurerFichierSauvegarde: async (fichier) => {
    let res
    try {
      res = await fetch('/api/sauvegardes/restaurer', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: fichier })
    } catch {
      throw new ApiError(0, "Le serveur RG ne répond pas. Relancez l'application depuis la clé.")
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new ApiError(res.status, data.erreur || `Erreur ${res.status}`)
    return data
  },
  quitter: () => call('POST', '/quitter'),
}
