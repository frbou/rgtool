import { reactive } from 'vue'
import { api } from './api.js'

// Envoi d'e-mails par le serveur SMTP de la personne (réglé dans Paramètres → Envoi des e-mails),
// fait par le serveur local de RG : Mac, Windows et Linux. Le mot de passe reste dans data/smtp.json.
export const smtp = reactive({ charge: false, pret: false, reglages: {}, motDePasseEnregistre: false })
export async function chargerSmtp() {
  Object.assign(smtp, await api.smtp(), { charge: true })
}

// Réglages habituels des messageries (à vérifier auprès de la vôtre)
export const FOURNISSEURS_SMTP = [
  { nom: 'Hostinger', hote: 'smtp.hostinger.com', port: 465, securite: 'ssl' },
  { nom: 'Gmail', hote: 'smtp.gmail.com', port: 465, securite: 'ssl', note: "Mot de passe d'application (compte Google → Sécurité → validation en deux étapes → Mots de passe des applications)" },
  { nom: 'iCloud', hote: 'smtp.mail.me.com', port: 587, securite: 'starttls', note: "Mot de passe pour app (compte Apple → Connexion et sécurité → Mots de passe pour app)" },
  { nom: 'Orange', hote: 'smtp.orange.fr', port: 465, securite: 'ssl' },
  { nom: 'Free', hote: 'smtp.free.fr', port: 465, securite: 'ssl' },
  { nom: 'SFR', hote: 'smtp.sfr.fr', port: 465, securite: 'ssl' },
  { nom: 'OVH', hote: 'ssl0.ovh.net', port: 465, securite: 'ssl' },
]
