import { api } from './api.js'
import { creerCollection } from './collection.js'

// VHSS (violences et harcèlement sexistes et sexuels) et accueil des PSH (personnes en situation de handicap).
// La procédure (arbre de décision), les numéros et les listes sont définis ici une seule fois :
// RG les affiche dans l'onglet VHSS et les envoie, chiffrés, dans chaque lien de saisie de la main courante.
// Trame tirée des recommandations publiques (ministère de la Culture, CNM, Artcena : écouter, croire,
// mettre en sécurité, orienter, documenter) : à adapter avec le ou la référent·e VHSS de la structure.
//
// projets/<id>/vhss.json : { reglages: {referentNom, referentTel, refuge, accueilPsh, eas},
//   items: [signalement { id, quand, cree, auteur, profil, lieu, natures [], danger, concerne, misEnCause,
//     description, actions [], souhaits, texte, statut 'ouvert'|'clos', suivi [{le, texte}] }] }
// Fichier à part : jamais dans la main courante (seulement une ligne neutre), ni dans les exports, ni sur le téléphone.
const vhss = {}
export function vhssDe(projetId) {
  vhss[projetId] ||= creerCollection({
    charger: () => api.fichier(projetId, 'vhss'),
    enregistrer: (d) => api.saveFichier(projetId, 'vhss', d),
  })
  return vhss[projetId]
}

export const NUMEROS = [
  { n: '17', l: 'Police secours — danger immédiat' },
  { n: '112', l: 'Urgences (tous pays européens)' },
  { n: '15', l: 'SAMU — blessure, malaise, suspicion de drogue (verre, piqûre)' },
  { n: '114', l: 'Urgences par SMS — personne sourde, malentendante ou qui ne peut pas parler' },
  { n: '3919', l: 'Violences Femmes Info — gratuit, anonyme, 24 h/24' },
  { n: '119', l: 'Enfance en danger — si la victime est mineure' },
  { n: '01 87 20 30 90', l: 'Cellule d’écoute VHSS du spectacle (Audiens) — professionnel·les du spectacle, en semaine' },
]

export const NATURES_VHSS = [
  'Propos ou comportement sexiste',
  'Harcèlement (insistance, poursuite, messages)',
  'Exhibition',
  'Attouchement, agression sexuelle',
  'Viol ou tentative',
  'Suspicion de drogue (verre, piqûre)',
  'Autre',
]
export const PERSONNES_VHSS = ['Public', 'Équipe technique', 'Artiste', 'Bénévole', 'Prestataire', 'Inconnue', 'Autre']
export const ACTIONS_VHSS = [
  'Mise à l’abri / à l’écart',
  'Sécurité prévenue',
  'Secours appelés (15)',
  'Police appelée (17)',
  'Référent·e VHSS prévenu·e',
  'Numéros utiles donnés',
  'Personne raccompagnée / confiée à un proche',
  'Personne mise en cause écartée',
]

export const BESOINS_PSH = [
  'Fauteuil roulant / mobilité réduite',
  'Malvoyance, cécité',
  'Malentendance, surdité',
  'Handicap mental ou cognitif',
  'Handicap psychique',
  'Accompagnant·e',
  'Chien guide ou d’assistance',
  'Place adaptée (PMR, assise, proche sortie)',
  'Boucle magnétique / gilet vibrant / audiodescription',
  'Aide à l’évacuation',
  'Autre',
]
export const CONSEILS_PSH = [
  'Demande d’abord si la personne souhaite de l’aide, et comment : c’est elle qui sait.',
  'Parle à la personne elle-même, pas à son accompagnant·e.',
  'Ne touche ni le fauteuil, ni la canne, ni le chien sans son accord.',
  'Malvoyance : présente-toi, propose ton bras, décris le chemin (marches, portes).',
  'Malentendance : mets-toi face à elle, à la lumière, articule sans crier ; écris si besoin.',
  'Handicap mental ou psychique : phrases courtes, calme, laisse-lui le temps.',
  'Évacuation : une personne qui ne peut pas descendre seule est signalée à la sécurité avec sa position exacte ; espace d’attente sécurisé : {eas}.',
  'Point d’accueil PSH : {accueilPsh}.',
]

// Arbre de décision : nœud = question (choix) ou fiche (étapes + choix pour continuer).
// actions : 'alerte' (bouton « Alerter la régie »), 'numeros' (liste des numéros), 'tracer' (formulaire).
export const ARBRE_VHSS = {
  debut: 'danger',
  noeuds: {
    danger: {
      q: 'Quelqu’un est-il en danger en ce moment ?',
      choix: [{ l: 'Oui, danger immédiat', vers: 'urgence', fort: true }, { l: 'Non, ou je ne sais pas', vers: 'qui' }],
    },
    urgence: {
      titre: 'Danger immédiat',
      etapes: [
        'Appelle le 17 (ou le 112). Blessure, malaise, verre ou piqûre suspects : le 15. Si tu ne peux pas parler : SMS au 114.',
        'N’interviens pas seul·e : appelle la sécurité ou un·e collègue.',
        'Mets la personne à l’abri : {refuge}. Ne la laisse pas seule.',
      ],
      actions: ['alerte'],
      choix: [{ l: 'La personne est en sécurité', vers: 'qui' }],
    },
    qui: {
      q: 'Qui te parle, ou qu’as-tu vu ?',
      choix: [{ l: 'La personne concernée vient me voir', vers: 'ecoute' }, { l: 'Je suis témoin, ou quelqu’un me rapporte des faits', vers: 'temoin' }],
    },
    ecoute: {
      titre: 'Accueillir la parole',
      etapes: [
        'Propose un endroit calme, à l’écart : {refuge}. Elle peut garder une personne de confiance avec elle.',
        'Écoute sans juger et sans poser de questions sur les détails. Dis : « Je te crois », « Ce n’est pas ta faute », « Tu as bien fait d’en parler ».',
        'Demande ce dont elle a besoin : être raccompagnée, appeler un proche, voir un secouriste, porter plainte… C’est elle qui décide.',
        'Ne confronte jamais toi-même la personne mise en cause.',
      ],
      choix: [{ l: 'Continuer', vers: 'misEnCause' }],
    },
    temoin: {
      titre: 'Si tu es témoin',
      etapes: [
        'Ne reste pas seul·e : préviens la sécurité ou la régie.',
        'Si tu peux le faire sans risque, va vers la personne visée (« Tout va bien ? ») ou crée une diversion.',
        'Propose-lui ton aide et ton témoignage ; respecte ce qu’elle souhaite.',
        'Note l’heure, le lieu et une description. Ne filme pas et ne diffuse aucune image.',
      ],
      choix: [{ l: 'Continuer', vers: 'misEnCause' }],
    },
    misEnCause: {
      q: 'La personne mise en cause est-elle encore sur place ?',
      choix: [{ l: 'Oui', vers: 'present' }, { l: 'Non, ou je ne sais pas', vers: 'orienter' }],
    },
    present: {
      titre: 'Personne mise en cause sur place',
      etapes: [
        'Signale-la à la sécurité (description, endroit) : c’est la sécurité qui intervient, pas toi.',
        'Veille à ce qu’elle ne puisse pas approcher la personne concernée.',
        'Nouvelle menace ou violence : 17.',
      ],
      actions: ['alerte'],
      choix: [{ l: 'Continuer', vers: 'orienter' }],
    },
    orienter: {
      titre: 'Prévenir et orienter',
      etapes: [
        'Préviens le ou la référent·e VHSS : {referent}.',
        'Donne les numéros utiles à la personne concernée (ci-dessous).',
        'Porter plainte est son choix, maintenant ou plus tard. Garder les preuves (messages, vêtements, noms de témoins) l’aidera si elle le décide.',
      ],
      actions: ['numeros'],
      choix: [{ l: 'Tracer le signalement', vers: 'tracer', fort: true }],
    },
    tracer: {
      titre: 'Tracer le signalement',
      etapes: [
        'Note seulement les faits, avec tes mots ou ceux de la personne, sans interpréter.',
        'Pas de nom sans l’accord de la personne concernée. Ce signalement est confidentiel : seule la régie le lit.',
      ],
      actions: ['tracer'],
      choix: [],
    },
  },
}

// Remplit {refuge}, {referent}, {eas}, {accueilPsh} avec les réglages du projet
const DEFAUTS = {
  refuge: 'un endroit calme, à l’écart du public',
  referent: 'demande ses coordonnées à la régie',
  eas: 'demande à la sécurité',
  accueilPsh: 'demande à la régie',
}
export function remplir(texte, r = {}) {
  const v = { ...DEFAUTS }
  if (r.refuge?.trim()) v.refuge = r.refuge.trim()
  if (r.referentNom?.trim() || r.referentTel?.trim()) v.referent = [r.referentNom, r.referentTel].map((x) => (x || '').trim()).filter(Boolean).join(', ')
  if (r.eas?.trim()) v.eas = r.eas.trim()
  if (r.accueilPsh?.trim()) v.accueilPsh = r.accueilPsh.trim()
  return String(texte).replace(/\{(refuge|referent|eas|accueilPsh)\}/g, (_, k) => v[k])
}

// Contenu envoyé (chiffré) à la page de saisie : arbre et conseils déjà remplis
export function contenuPage(reglages = {}) {
  const noeuds = {}
  for (const [id, n] of Object.entries(ARBRE_VHSS.noeuds)) {
    noeuds[id] = { ...n, q: n.q && remplir(n.q, reglages), titre: n.titre && remplir(n.titre, reglages), etapes: (n.etapes || []).map((e) => remplir(e, reglages)) }
  }
  return {
    arbre: { debut: ARBRE_VHSS.debut, noeuds },
    numeros: NUMEROS,
    natures: NATURES_VHSS,
    personnes: PERSONNES_VHSS,
    actionsVhss: ACTIONS_VHSS,
    besoinsPsh: BESOINS_PSH,
    conseilsPsh: CONSEILS_PSH.map((c) => remplir(c, reglages)),
    referentTel: (reglages.referentTel || '').trim(),
  }
}

// Page publique de signalement (affiche avec QR code, pour le public et les participant·es) :
// pas d'arbre ni de numéro personnel du / de la référent·e, seulement le lieu refuge et les numéros nationaux.
export const NUMEROS_PUBLICS = NUMEROS.filter((x) => ['17', '112', '15', '114', '3919', '119'].includes(x.n))
export function contenuPublic(reglages = {}) {
  return { public: 'vhss', numeros: NUMEROS_PUBLICS, natures: NATURES_VHSS, refuge: (reglages.refuge || '').trim() }
}
export const ROLES_PUBLIC = { victime: 'Personne concernée', temoin: 'Témoin' }

// --- Messages reçus d'un lien (déchiffrés) : validation ---
const txt = (v, max) => String(v ?? '').trim().slice(0, max)
const parmi = (l, liste) => (Array.isArray(l) ? [...new Set(l.filter((x) => liste.includes(x)))] : [])

// Signalement VHSS → enregistrement du fichier vhss (auteur et profil pris du lien)
export function signalementDepuisLien(m, lien) {
  return {
    id: m.id,
    quand: m.quand,
    cree: m.cree,
    auteur: lien.nom,
    profil: lien.profil,
    lieu: txt(m.lieu, 300),
    natures: parmi(m.natures, NATURES_VHSS),
    danger: m.danger === true,
    concerne: PERSONNES_VHSS.includes(m.concerne) ? m.concerne : '',
    misEnCause: PERSONNES_VHSS.includes(m.misEnCause) ? m.misEnCause : '',
    description: txt(m.description, 1000),
    actions: parmi(m.actions, ACTIONS_VHSS),
    souhaits: txt(m.souhaits, 1000),
    texte: txt(m.texte, 4000),
    role: ROLES_PUBLIC[m.role] ? m.role : '',
    contact: txt(m.contact, 200),
    statut: 'ouvert',
    suivi: [],
  }
}
// Besoin PSH → champ `psh` d'un message de la main courante
export function pshDepuisLien(m) {
  return { besoins: parmi(m.besoins, BESOINS_PSH), lieu: txt(m.lieu, 300), evacuation: m.evacuation === true || (m.besoins || []).includes('Aide à l’évacuation'), statut: 'a_traiter' }
}
export const textePsh = (p, texte) => `♿ Besoin PSH${p.besoins.length ? ' : ' + p.besoins.join(', ') : ''}${p.lieu ? ' — ' + p.lieu : ''}${texte ? '\n' + texte : ''}`

// --- Affiche de la page publique (personnalisable) ---
// Inspirée des dispositifs des festivals (Safer, « Demande Angela », safe places) : slogan court, tutoiement,
// trois étapes, lieu sûr, code au bar, une ligne en anglais, numéros nationaux en bas.
export const MODELES_AFFICHE = [
  { id: 'festival', l: 'Festival (fond de couleur)' },
  { id: 'sobre', l: 'Sobre (fond blanc)' },
]
export const FORMATS_AFFICHE = [
  { id: 'A4', l: 'A4' },
  { id: 'A3', l: 'A3' },
  { id: 'A6', l: 'Étiquettes A6 (4 par feuille A4)' },
]
export const COULEURS_AFFICHE = ['#6b2fa0', '#c0392b', '#1f5fa8', '#1b1d21', '#0f7b6c', '#d35400']
export const AFFICHE_DEFAUT = {
  modele: 'festival',
  format: 'A4',
  couleur: '#6b2fa0',
  titre: 'Ici, on ne laisse pas faire.',
  accroche: 'Violences sexistes et sexuelles',
  texte: 'Tu es victime ou témoin ? Tu ne te sens pas en sécurité ?',
  etapes: true,
  angela: false,
  angelaTexte: 'Au bar, demande « Angela » : l\'équipe te met à l\'abri, sans question.',
  anglais: true,
  logo: '',
}
const COULEUR = /^#[0-9a-fA-F]{6}$/
const court = (v, max, defaut) => (typeof v === 'string' ? v.trim().slice(0, max) : defaut)
export function reglagesAffiche(a = {}) {
  const d = AFFICHE_DEFAUT
  return {
    modele: MODELES_AFFICHE.some((m) => m.id === a.modele) ? a.modele : d.modele,
    format: FORMATS_AFFICHE.some((m) => m.id === a.format) ? a.format : d.format,
    couleur: COULEUR.test(a.couleur || '') ? a.couleur : d.couleur,
    titre: court(a.titre, 80, d.titre),
    accroche: court(a.accroche, 80, d.accroche),
    texte: court(a.texte, 200, d.texte),
    etapes: a.etapes !== false,
    angela: a.angela === true,
    angelaTexte: court(a.angelaTexte, 160, d.angelaTexte),
    anglais: a.anglais !== false,
    logo: typeof a.logo === 'string' && /^data:image\/(png|jpeg);base64,/.test(a.logo) && a.logo.length <= 400000 ? a.logo : '',
  }
}
