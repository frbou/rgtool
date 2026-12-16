// Outils de calcul (menu Outils) : sûreté (contrôle d'accès), SSIAP (ERP type L), DPS (grille RNMSC).
// Règles et valeurs par défaut reprises de calculateurs en ligne utilisés sur le terrain.
// Ce sont des aides : la composition définitive relève de la commission de sécurité / de l'autorité de police.

// ---------------------------------------------------------------- Sûreté
// Temps de passage par personne (s/pax), par type de contrôle : prudent (min), moyen (avg), optimiste (max)
export const TEMPS_SURETE = {
  sac: { min: 9, avg: 7, max: 6 },
  palp: { min: 24, avg: 16, max: 12 },
  both: { min: 24, avg: 18, max: 14 },
}
export const TYPES_SURETE = [
  { id: 'sac', label: 'Sac', icone: '🎒', long: 'Contrôle sac' },
  { id: 'palp', label: 'Palpation', icone: '🤲', long: 'Palpation seule' },
  { id: 'both', label: 'Palp + Sac', icone: '🔒', long: 'Palpation + sac' },
]
export const SCENARIOS_SURETE = [
  { id: 'min', label: 'Prudent', icone: '⚠' },
  { id: 'avg', label: 'Moyen', icone: '◎' },
  { id: 'max', label: 'Optimiste', icone: '✓' },
]
export const debitParHeure = (tps) => Math.round(3600 / tps)

// durée (min) = effectif × tps ÷ (files × 60) ; files = effectif × tps ÷ (60 × durée) ; effectif = files × 60 × durée ÷ tps
// cible : 'D' (durée), 'F' (files), 'E' (effectif). Renvoie null si les deux autres valeurs manquent.
export function calculSurete(cible, { E, F, D }, tps) {
  const ok = (v) => v > 0 && isFinite(v)
  if (!ok(tps)) return null
  if (cible === 'D') return ok(E) && ok(F) ? (E * tps) / (F * 60) : null
  if (cible === 'F') return ok(E) && ok(D) ? (E * tps) / (60 * D) : null
  if (cible === 'E') return ok(F) && ok(D) ? (F * 60 * D) / tps : null
  return null
}
// Arrondi à l'affichage : files au-dessus (on n'ouvre pas une demi-file), effectif à l'unité, durée au dixième
export function arrondiSurete(cible, v) {
  if (v === null || !(v > 0) || !isFinite(v)) return null
  if (cible === 'F') return Math.ceil(v)
  if (cible === 'E') return Math.round(v)
  return Math.round(v * 10) / 10
}

// ---------------------------------------------------------------- SSIAP (ERP type L, art. L 14 : §1 spectacles, §2 projection, §3 autres)
export function categorieTypeL(effectif) {
  if (effectif > 1500) return 1
  if (effectif > 700) return 2
  if (effectif > 300) return 3
  if (effectif > 50) return 4
  return 5
}
export const LIBELLE_CATEGORIE = ['', '1re catégorie', '2e catégorie', '3e catégorie', '4e catégorie', '5e catégorie']

// Questions posées pour les 2e, 3e et 4e catégories (salle de spectacles)
export const SCENES_SSIAP = [
  { id: 'integre', titre: 'Intégré à la salle', sous: 'Scène dans le volume de la salle' },
  { id: 'adosse', titre: 'Adossé à la salle', sous: 'Scène contiguë, ouverte sur la salle' },
  { id: 'isolable', titre: 'Isolable', sous: 'Séparé de la salle (mur, rideau de fer)' },
  { id: 'aucun', titre: "Pas d'espace scénique", sous: 'Aire de jeu, salle sans scène' },
]
export const DECORS_SSIAP = [
  { id: 'm1', titre: 'Décors M1', sous: 'Ou mieux (B-s2,d0, A…)' },
  { id: 'm2', titre: 'Décors M2', sous: 'Ou C-s2,d0, ou bois M3' },
  { id: 'aucun', titre: 'Pas de décors', sous: '' },
]
// L 14 §1 : configuration aggravée si espace scénique intégré ou adossé ET décors M2 / C-s2,d0 / bois M3
export function configSSIAP(scene, decors) {
  if (!scene) return ''
  if (scene === 'integre' || scene === 'adosse') return decors ? (decors === 'm2' ? 'scene' : 'autres') : ''
  return 'autres'
}

// Configurations au choix pour les 2e, 3e et 4e catégories
export const CONFIGS_SSIAP = [
  {
    id: 'scene',
    titre: 'Scène intégrée ou adossée',
    sous: 'Décors M2 / C-s2,d0 / bois M3',
    ssi2: [
      { n: 1, qui: 'Agent SSI', detail: '1 agent de sécurité incendie' },
      { n: 2, qui: 'Désignés', detail: "2 personnes désignées · peuvent être employées à d'autres tâches" },
    ],
    ssi34: [{ n: 2, qui: 'Désignés', detail: "2 personnes désignées · peuvent être employées à d'autres tâches" }],
    rep: [{ n: 1, qui: 'SSIAP 1', detail: 'Agent de représentation' }],
  },
  {
    id: 'autres',
    titre: 'Autres établissements',
    sous: 'Sans espace scénique intégré ou adossé avec décors',
    ssi2: [{ n: 1, qui: 'Désigné', detail: "1 personne désignée · peut être employée à d'autres tâches" }],
    ssi34: [{ n: 1, qui: 'Désigné', detail: "1 personne désignée · peut être employée à d'autres tâches" }],
    rep: [],
  },
]

export const ACTIVITES_SSIAP = [
  { id: 'spectacle', titre: 'Salle de spectacles', sous: 'L 14 §1' },
  { id: 'projection', titre: 'Salle de projection', sous: 'L 14 §2' },
  { id: 'autre', titre: 'Autre établissement de type L', sous: 'Conférences, réunions… · L 14 §3' },
]
const DESIGNE = [{ n: 1, qui: 'Désigné', detail: "1 personne désignée · peut être employée à d'autres tâches" }]

// → { categorie, libelle, ssi: [{n, qui, detail}], rep: [...], choix: bool (configuration à choisir), horsChamp }
export function serviceSSIAP(effectif, configId, activite = 'spectacle') {
  const categorie = categorieTypeL(effectif)
  if (!(effectif > 0)) return null
  if (categorie === 5) return { categorie, horsChamp: true, ssi: [], rep: [] }
  if (activite === 'projection' || activite === 'autre') {
    const p = activite === 'projection'
    const lib = p ? 'Salle de projection' : 'Autre établissement de type L'
    if (categorie > 1) return { categorie, libelle: `${LIBELLE_CATEGORIE[categorie]} · ${lib}`, ssi: DESIGNE, rep: [] }
    if (effectif > 3000)
      return {
        categorie, libelle: `1re catégorie · plus de 3 000 personnes · ${lib}`, rep: [],
        ssi: [
          { n: 1, qui: 'SSIAP 2', detail: p ? "Chef d'équipe — seul à ne pas pouvoir être employé à d'autres tâches (L 14 §2)" : "Chef d'équipe — ne doit pas être distrait de ses missions (MS 46 §1)" },
          { n: '≥ 2', qui: 'SSIAP 1', detail: p ? "Agents de sécurité incendie — 3 personnes au moins dont le chef d'équipe (MS 46 §1) ; peuvent être employés à d'autres tâches (L 14 §2)" : "Agents de sécurité incendie — 3 personnes au moins dont le chef d'équipe ; 1 agent au moins non distrait de ses missions (MS 46 §1)" },
        ],
      }
    return {
      categorie, libelle: `1re catégorie · 1 501 à 3 000 personnes · ${lib}`, rep: [],
      ssi: [{ n: '', qui: p ? 'Désignés' : 'Agents SSI', detail: p ? "Personnes désignées selon MS 46 (§1 a : choisies par l'exploitant, entraînées aux moyens de secours et à l'évacuation), pouvant toutes être employées à d'autres tâches (L 14 §2) — nombre non fixé par le texte" : "Agents de sécurité incendie pouvant, par dérogation à MS 46 §2, être employés à d'autres tâches" }],
    }
  }
  if (categorie === 1) {
    if (effectif > 3000) {
      const agents = 2 + (effectif > 6000 ? Math.ceil((effectif - 6000) / 3000) : 0)
      return {
        categorie,
        libelle: '1re catégorie · plus de 3 000 personnes',
        ssi: [
          { n: 1, qui: 'SSIAP 2', detail: "Chef d'équipe — ne doit pas être distrait de ses missions spécifiques (MS 46 §1)" },
          { n: '≥ 2', qui: 'SSIAP 1', detail: "Agents de sécurité incendie — 3 personnes au moins présentes simultanément dont le chef d'équipe, effectif adapté à l'importance de l'établissement ; 1 agent au moins ne doit pas être distrait de ses missions, les autres peuvent faire de la maintenance technique en liaison permanente avec le poste de sécurité (MS 46 §1)" },
        ],
        rep: [
          { n: 1, qui: 'SSIAP 2', detail: 'Chef du service de représentation' },
          { n: agents, qui: 'SSIAP 1', detail: '2 SSIAP 1, majorés d\'1 SSIAP 1 par fraction supplémentaire de 3 000 pers. à partir de 6 000' },
        ],
      }
    }
    return {
      categorie,
      libelle: '1re catégorie · 1 501 à 3 000 personnes',
      ssi: [
        { n: 1, qui: 'SSIAP 2', detail: "Chef d'équipe" },
        { n: '≥ 2', qui: 'SSIAP 1', detail: "Agents de sécurité incendie — 3 personnes au moins présentes simultanément dont le chef d'équipe (MS 46 §1) ; tous peuvent, par dérogation (L 14 §1), être employés à d'autres tâches" },
      ],
      rep: [{ n: 1, qui: 'SSIAP 1', detail: 'Agent de représentation' }],
    }
  }
  const c = CONFIGS_SSIAP.find((x) => x.id === configId)
  if (!c) return { categorie, choix: true, ssi: [], rep: [] }
  return { categorie, libelle: `${LIBELLE_CATEGORIE[categorie]} · ${c.titre} · ${c.sous}`, ssi: categorie === 2 ? c.ssi2 : c.ssi34, rep: c.rep }
}

// MS 46 §3 : convention exploitant ↔ organisateur possible (hors 1re catégorie, sans hébergement,
// alarme générale sans surveillance humaine, effectif total ≤ 300)
export const conventionMS46Possible = (effectif) => effectif > 0 && effectif <= 300

// ---------------------------------------------------------------- DPS (RNMSC, arrêté du 7 novembre 2006)
export const P2_DPS = [
  { v: 0.25, label: 'Public assis — spectacle, cérémonie, réunion, restauration, rendez-vous sportif…' },
  { v: 0.3, label: 'Public debout statique — exposition, foire, salon, comice agricole…' },
  { v: 0.35, label: 'Public debout avec public statique — fête foraine, sportif avec protection…' },
  { v: 0.4, label: 'Public debout dynamique — concert, danse, feria, carnaval, multi-jours avec hébergement…' },
]
export const E1_DPS = [
  { v: 0.25, label: 'Structures permanentes / voies publiques / accès aisés' },
  { v: 0.3, label: 'Structures non permanentes (tribunes, chapiteaux…) / espaces naturels ≤ 2 ha / brancardage 150–300 m / pente > 100 m' },
  { v: 0.35, label: 'Espaces naturels 2–5 ha / brancardage 300–600 m / pente > 150 m / autres accès difficiles' },
  { v: 0.4, label: 'Espaces naturels > 5 ha / brancardage > 600 m / pente > 300 m / talus, escaliers, voies non carrossables / progression difficile' },
]
export const E2_DPS = [
  { v: 0.25, label: '≤ 10 minutes' },
  { v: 0.3, label: '> 10 min et ≤ 20 minutes' },
  { v: 0.35, label: '> 20 min et ≤ 30 minutes' },
  { v: 0.4, label: '> 30 minutes' },
]
export const SEUILS_DPS = [
  { ris: '≤ 0,25', type: "À la diligence de l'autorité de police", nb: '—' },
  { ris: '0,25 – 1,125', type: 'PAPS', nb: '2' },
  { ris: '1,125 – 12', type: 'DPS-PE', nb: '4 à 12' },
  { ris: '12 – 36', type: 'DPS-ME', nb: '14 à 36' },
  { ris: '> 36', type: 'DPS-GE', nb: '> 36' },
]
export const effectifPondere = (p1) => (p1 <= 100000 ? p1 : 100000 + (p1 - 100000) / 2)

const COMPO_PE = {
  4: { eq: '1 équipe de base', binomes: 0, chef2e: false, lots: '1 lot A' },
  6: { eq: '1 équipe de base', binomes: 1, chef2e: false, lots: '1 lot A + 1 lot B' },
  8: { eq: '1 équipe de base + 1 équipe', binomes: 1, chef2e: true, lots: '1 lot A + 1 lot B + 1 lot C' },
  10: { eq: '1 équipe de base + 1 équipe', binomes: 1, chef2e: true, lots: '1 lot A + 1 lot B + 1 lot C' },
  12: { eq: '1 équipe de base + 1 équipe', binomes: 2, chef2e: true, lots: '1 lot A + 2 lots B + 1 lot C' },
}

// → { P, i, ris, intervenants, niveau 0–4, libelle, composition [[clé, valeur]], alertes [] }
export function calculDPS({ p1, p2, e1, e2 }) {
  const P = effectifPondere(p1 || 0)
  const i = Math.round((p2 + e1 + e2) * 1000) / 1000
  const ris = i * (P / 1000)
  let intervenants = 0
  if (ris > 0.25 && ris <= 1.125) intervenants = 2
  else if (ris > 1.125 && ris <= 4) intervenants = 4
  else if (ris > 4) intervenants = Math.ceil(ris) % 2 === 0 ? Math.ceil(ris) : Math.ceil(ris) + 1
  let niveau, libelle
  if (ris <= 0.25) [niveau, libelle] = [0, "RIS ≤ 0,25 — à la diligence de l'autorité de police"]
  else if (ris <= 1.125) [niveau, libelle] = [1, "PAPS — Point d'alerte et de premiers secours"]
  else if (ris <= 12) [niveau, libelle] = [2, 'DPS-PE — Dispositif de petite envergure']
  else if (ris <= 36) [niveau, libelle] = [3, 'DPS-ME — Dispositif de moyenne envergure']
  else [niveau, libelle] = [4, 'DPS-GE — Dispositif de grande envergure']

  const c = []
  if (niveau === 0) {
    c.push(['Dispositif', 'Aucun DPS obligatoire'], ['Note', "Vérifier avec l'autorité de police si un PAPS reste conseillé"])
  } else if (niveau === 1) {
    c.push(['Type', "PAPS — Point d'alerte et de premiers secours"], ['Intervenants', '2 (1 équipier secouriste + 1 équipier ou secouriste)'], ['Matériel', '1 lot C + 1 DAE (défibrillateur automatisé externe)'], ['Commandement', '1 des 2 équipiers désigné chef'], ['Nota', 'Aucun stagiaire ni mineur dans un PAPS'])
  } else if (niveau === 2) {
    const x = COMPO_PE[Math.min(intervenants, 12)] || COMPO_PE[12]
    c.push(['Type', 'DPS-PE — 1 poste de secours'], ['Intervenants secouristes', `${intervenants} (RIS arrondi au pair supérieur)`], ['Équipes', x.eq])
    if (x.binomes) c.push(['Binôme(s)', `${x.binomes} binôme(s) de 2 secouristes`])
    if (x.chef2e) c.push(["Chef d'équipe", '1 (pour la 2e équipe)'])
    c.push(['Matériel', x.lots], ['Commandement', 'Chef de poste'])
  } else if (niveau === 3) {
    c.push(['Type', 'DPS-ME — Dispositif de moyenne envergure'], ['Intervenants secouristes', `${intervenants}`], ['Postes de secours', `${intervenants <= 24 ? 2 : 3} postes`], ['LAT', '2 logisticiens administratifs et techniques minimum'], ['Commandement', 'Chef de section'], ['Note', 'Peut nécessiter plusieurs associations agréées'])
  } else {
    c.push(['Type', 'DPS-GE — Dispositif de grande envergure'], ['Intervenants secouristes', `${intervenants}`], ['Secteurs', `${Math.max(2, Math.ceil(intervenants / 36))} minimum (chaque secteur = DPS-PE ou DPS-ME)`], ['Postes de secours', '≥ 4 répartis sur ≥ 2 secteurs'], ['LAT', '2 minimum par secteur'], ['Commandement', 'Chef de dispositif → chefs de secteur → chefs de poste'], ['PCO', 'Poste de commandement opérationnel obligatoire'])
  }
  const alertes = []
  if (p1 > 100000) alertes.push('Public de plus de 100 000 personnes : coefficient modérateur appliqué (pondération RNMSC).')
  if (e2 >= 0.35) alertes.push('Délai des secours de plus de 20 min : si les structures fixes sont à plus de 30 min, un DPS-PE est obligatoire a minima (pas de simple PAPS).')
  if (niveau >= 3) alertes.push(`${niveau === 3 ? 'DPS-ME' : 'DPS-GE'} : peut nécessiter plusieurs associations agréées de sécurité civile et un coordinateur inter-associatif.`)
  return { P, i, ris, intervenants, niveau, libelle, composition: c, alertes }
}

// ---------------------------------------------------------------- Dégagements (CO 38, unités de passage)
// Largeur d'un dégagement de n unités de passage : 1 UP = 0,90 m, 2 UP = 1,40 m, n ≥ 3 : n × 0,60 m (CO 36)
export const largeurUP = (n) => (n <= 0 ? 0 : n === 1 ? 0.9 : n === 2 ? 1.4 : Math.round(n * 60) / 100)

// Nombre et largeur des dégagements d'un niveau ou d'un local selon son effectif (CO 38) :
// → { nb, up, accessoire, texte, variantes [], repartition [UP par dégagement] }
export function degagementsCO38(effectif) {
  const e = Math.max(0, Math.round(effectif || 0))
  if (e === 0) return null
  if (e <= 19) return { nb: 1, up: 1, repartition: [1], texte: '1 dégagement de 1 UP (0,90 m)', variantes: [] }
  if (e <= 50)
    return {
      nb: 2, up: 2, accessoire: true, repartition: [1, 0],
      texte: "2 dégagements donnant sur l'extérieur ou sur des locaux différents non en cul-de-sac, dont l'un d'au moins 1 UP (0,90 m)",
      variantes: ["En étage : 1 escalier d'au moins 1 UP, complété par un dégagement accessoire (0,60 m minimum) si le plancher bas du dernier niveau accessible au public est à plus de 8 m du sol"],
    }
  if (e <= 100)
    return { nb: 2, up: 2, repartition: [1, 1], texte: '2 dégagements de 1 UP (0,90 m)', variantes: ['ou 1 dégagement de 2 UP (1,40 m) complété par un dégagement accessoire'] }
  // Plus de 100 : 2 dégagements jusqu'à 500, + 1 par 500 ou fraction au-delà ; 1 UP par 100 ou fraction, + 1 UP au-dessous de 501
  const nb = e <= 500 ? 2 : 2 + Math.ceil((e - 500) / 500)
  const up = Math.ceil(e / 100) + (e <= 500 ? 1 : 0)
  return { nb, up, repartition: repartirUP(up, nb), texte: `${nb} dégagements, ${up} UP au total`, variantes: [] }
}
// Répartition proposée : au plus égale entre les dégagements (plus larges d'abord), au moins 1 UP chacun
export function repartirUP(up, nb) {
  const base = Math.floor(up / nb)
  return Array.from({ length: nb }, (_, i) => Math.max(1, base + (i < up % nb ? 1 : 0)))
}

// Balcon de 300 personnes au plus (art. L 20 §4) : 2 dégagements de 2 UP (≤ 200) ou de 3 UP (201 à 300)
export function degagementsBalcon(effectif) {
  const e = Math.max(0, Math.round(effectif || 0))
  if (e === 0 || e > 300) return null
  const n = e <= 200 ? 2 : 3
  return { nb: 2, up: 2 * n, repartition: [n, n], texte: `2 dégagements de ${n} UP chacun (balcon, L 20 §4)`, variantes: [] }
}

// Établissement de plusieurs salles : chaque salle (local) selon son effectif, chaque niveau selon le cumul
// de ses salles, l'établissement (sorties sur l'extérieur) selon l'effectif total.
// salles : [{ nom, niveau (nombre, 0 = rez-de-chaussée, < 0 = sous-sol), effectif, balcon }]
// Plusieurs salles de spectacle (hors balcons) : chaque salle de plus de 200 personnes doit avoir au moins
// un dégagement de 2 UP débouchant sur l'extérieur (art. L 23 §2).
export function degagementsEtablissement(salles) {
  const l = salles.filter((s) => s.effectif > 0)
  const total = l.reduce((t, s) => t + s.effectif, 0)
  const calcSalle = (s) => (s.balcon && degagementsBalcon(s.effectif)) || degagementsCO38(s.effectif)
  const niveaux = [...new Set(l.map((s) => Number(s.niveau) || 0))].sort((a, b) => a - b)
  return {
    total,
    salles: l.map((s) => ({ ...s, calc: calcSalle(s), balconPlus300: !!s.balcon && s.effectif > 300, plus200: !s.balcon && s.effectif > 200 && l.filter((x) => !x.balcon).length > 1 })),
    niveaux: niveaux.length > 1 || l.length > 1 ? niveaux.map((n) => {
      const ici = l.filter((s) => (Number(s.niveau) || 0) === n)
      const eff = ici.reduce((t, s) => t + s.effectif, 0)
      // un seul local sur le niveau (ex. balcon) : ses propres règles
      return { niveau: n, effectif: eff, calc: ici.length === 1 ? calcSalle(ici[0]) : degagementsCO38(eff) }
    }) : [],
    etablissement: degagementsCO38(total),
  }
}
export const nomNiveau = (n) => (n === 0 ? 'Rez-de-chaussée' : n > 0 ? `Étage ${n}` : `Sous-sol ${-n}`)

// ---------------------------------------------------------------- Ensembles démontables
// Arrêté du 25 juillet 2022 modifié (dernière modification : arrêté du 13 mai 2025, en vigueur le 12 juin 2025).
// OP = ossature destinée à supporter des personnes ; OS = ossature d'équipements scéniques (art. 2 et 4).
export const TYPES_ED = [
  { id: 'scene', nom: 'Scène / podium', famille: 'OP', regle: 'scene' },
  { id: 'plateforme', nom: 'Plateforme publique', famille: 'OP', regle: 'scene' },
  { id: 'tribune', nom: 'Tribune / gradins', famille: 'OP', regle: 'tribune' },
  { id: 'tour', nom: 'Tour (régie, caméra…)', famille: 'OP', regle: 'tribune' },
  { id: 'escalier', nom: 'Escalier ou rampe', famille: 'OP', regle: 'tribune' },
  { id: 'passerelle', nom: 'Passerelle', famille: 'OP', regle: 'passerelle' },
  { id: 'os', nom: 'Ossature scénique (couverture de scène, portique, totem, gril, poutres, tour de levage, support son / lumière / vidéo / décor)', famille: 'OS' },
]
export const typeED = (id) => TYPES_ED.find((t) => t.id === id) || TYPES_ED[0]

// Catégorie (art. 4) — hauteurs calage compris.
// OP : hauteur de chute (plancher → zone d'impact) ; OS : point le plus haut (depuis la surface d'appui,
// ou jusqu'au sol / plancher surplombé pour une structure suspendue).
export function categorieED({ type, hauteur, portee }) {
  const t = typeED(type)
  const h = Number(hauteur)
  if (!(h > 0)) return null
  if (t.famille === 'OS') return h < 3.5 ? 'OS1' : h < 6.2 ? 'OS2' : 'OS3'
  if (t.regle === 'passerelle' && Number(portee) > 3) return 'OP3'
  const s2 = t.regle === 'scene' ? 2 : 3.5 // scènes et plateformes : OP3 dès 2 m ; tribunes, tours, escaliers, rampes, passerelles : 3,50 m
  return h < 1.2 ? 'OP1' : h < s2 ? 'OP2' : 'OP3'
}

// Capacité d'accueil (art. 5) : sièges + 2 personnes par mètre de banc ou gradin + 3 personnes par m² debout
// (hors dégagements) + personnel déclaré.
export function capaciteED({ sieges = 0, bancsMl = 0, deboutM2 = 0, personnel = 0 } = {}) {
  const n = (v) => Math.max(0, Number(v) || 0)
  return n(sieges) + Math.floor(n(bancsMl) * 2) + Math.floor(n(deboutM2) * 3) + n(personnel)
}

// OP2 de moins de 300 personnes ou de moins de 500 m² : technicien compétent au lieu d'un organisme accrédité (art. 38 §4, 40 3°)
export const petitOP2 = (cat, capacite, surface) => cat === 'OP2' && ((Number(capacite) > 0 && Number(capacite) < 300) || (Number(surface) > 0 && Number(surface) < 500))

export const INTERVENANTS_ED = {
  fabricant: 'Fabricant',
  installateur: 'Installateur',
  CT: 'Contrôleur technique agréé (missions A1 et D) ou organisme accrédité pour le contrôle de la conception',
  OA: 'Organisme accrédité (vérification du montage et inspection en exploitation, ISO/IEC 17020 type A ou C, sans avoir participé au montage)',
  TC: 'Technicien compétent (formation adaptée ; certificat de compétence ensembles démontables présumé suffisant)',
}

// Contrôles à prévoir (art. 37, 38, 40 ; synthèse de l'annexe VII)
export function controlesED(cat, petit = false) {
  if (!cat) return []
  const leger = cat === 'OP1' || cat === 'OS1'
  const parOA = cat === 'OP3' || cat === 'OS3' || (cat === 'OP2' && !petit)
  const conception = leger
    ? { qui: 'fabricant', texte: 'Déclaration du fabricant attestant la solidité et la stabilité' }
    : { qui: 'CT', texte: 'Avis sur modèle type (configuration prévue par la notice) ou avis sur dossier technique, avant la première implantation' }
  return [
    { id: 'conception', etape: 'Conception', art: 'art. 37', ...conception },
    { id: 'attestation', etape: 'Après montage', art: 'art. 38 §3, annexe V', qui: 'installateur', texte: 'Attestation de bon montage (deux exemplaires originaux)' },
    leger
      ? { id: 'verification', etape: 'Vérification du montage', art: 'art. 38 §4', qui: null, texte: 'Rapport de vérification non exigé' }
      : { id: 'verification', etape: 'Vérification du montage', art: 'art. 38 §4, annexe VI', qui: parOA ? 'OA' : 'TC', texte: 'Rapport de vérification après montage (solidité et stabilité notamment ; peut être commun à des ensembles identiques)' },
    { id: 'avantPublic', etape: 'Avant toute admission du public', art: 'art. 40 1°', qui: 'TC', texte: "Inspection visuelle de l'état de conservation → avis sur l'exploitation porté au dossier de sécurité (échafaudages : moises et contreventements selon les plans « file par file »)" },
    { id: 'modification', etape: 'Après réparation ou modification', art: 'art. 40 2°', qui: leger ? 'fabricant' : 'CT', texte: leger ? "Attestation de solidité et de stabilité du fabricant (à défaut : contrôle par un organisme agréé ou accrédité)" : 'Contrôle de la solidité et de la stabilité → rapport conclusif (annexe III)' },
    { id: 'annuel', etape: 'Tous les 12 mois', art: 'art. 40 3°', qui: parOA ? 'OA' : 'TC', texte: "Inspection en exploitation → rapport (annexe VI) avec avis sur l'exploitation, état de conservation et mesures correctives" },
  ]
}

// Dégagements d'un ensemble démontable recevant des personnes (art. 16) :
// UP de 0,60 m pour 150 personnes en plein air, pour 100 personnes en construction close et couverte.
export function degagementsED(capacite, pleinAir = true) {
  const e = Math.max(0, Math.round(Number(capacite) || 0))
  if (!e) return null
  const parUP = pleinAir ? 150 : 100
  return {
    nb: e > 500 ? 3 : e > 19 ? 2 : 1,
    up: Math.ceil(e / parUP),
    parUP,
    issues: e <= 100 ? 'au moins 1 UP par issue' : 'issues de 2 à 8 UP',
  }
}

// Exigences complémentaires selon la catégorie et le type → [{ art, texte }]
export function exigencesED(e, { pleinAir = true, prolongee = false } = {}) {
  const t = typeED(e.type)
  const cat = categorieED(e)
  if (!cat) return []
  const h = Number(e.hauteur) || 0
  const l = []
  const leger = cat === 'OP1' || cat === 'OS1'
  if (leger) l.push({ art: 'art. 7 §2', texte: 'Étude de la capacité portante du sol non exigée ; informations sur le sol transmises à l\'installateur.' })
  else if (cat === 'OP2' || cat === 'OS2') l.push({ art: 'art. 7 §2', texte: 'Capacité portante du sol : données chiffrées, ou contrainte au sol limitée à 1 bar (1 daN/cm²), ou étude des appuis ; descentes de charges et répartition transmises au vérificateur.' })
  else l.push({ art: 'art. 7 §2', texte: 'Capacité portante du sol : données chiffrées ou étude des appuis ; descentes de charges et répartition transmises au vérificateur.' })
  if (pleinAir && ['OP3', 'OS2', 'OS3'].includes(cat)) l.push({ art: 'art. 32 §2', texte: "Anémomètre au point le plus haut de l'ossature, relié à un affichage permanent pour l'organisateur ; évacuation à la vitesse de vent d'exploitation de la notice ou de la note de calcul." })
  else if (pleinAir) l.push({ art: 'art. 32', texte: "Veille météo (vent, précipitations) ; évacuation à la vitesse de vent d'exploitation de la notice du fabricant." })
  if (t.famille === 'OP') {
    if (h >= 1 || (t.id === 'tribune' && h >= 0.5)) l.push({ art: 'art. 20', texte: `Garde-corps rigides d'au moins 1 m${t.regle === 'scene' ? ' (pas exigés côté public pour une scène et ses escaliers)' : ''}${t.id === 'tribune' ? ' ; tribune : dès 0,50 m pour la première rangée, 1,10 m à l\'arrière depuis l\'assise si elle est à moins de 0,30 m' : ''}.` })
    else if (h >= 0.25) l.push({ art: 'art. 20', texte: 'Dispositif de protection ou d\'alerte contre les chutes (plancher à 0,25 m ou plus de la zone d\'impact).' })
    l.push({ art: 'art. 18', texte: 'Dessous rendu inaccessible au public et libre de tout potentiel calorifique (sauf équipements techniques nécessaires).' })
    l.push({ art: 'art. 12', texte: 'Planchers antidérapants et jointifs, classés au moins Cfl-s1 / M3 (revêtement Dfl-s1 / M4), ossature C-s3, d0 / M2.' })
  }
  if (t.id === 'tribune') {
    const r = pleinAir ? '20 m (40 sièges) entre deux dégagements, 10 m (20 sièges) entre un dégagement et une paroi' : '10 m (20 sièges) entre deux dégagements, 5 m (10 sièges) entre un dégagement et une paroi (construction close et couverte)'
    l.push({ art: 'art. 13, 14, 20 §4', texte: `Nez de gradins à 35° au plus ; passage entre rangées : gabarit 0,35 × 1,20 × 0,20 m ; rangs de ${r} ; épingles de préhension si la pente dépasse 25°.` })
  }
  if (t.id === 'escalier' || t.id === 'tribune') l.push({ art: 'art. 19', texte: 'Escaliers liaisonnés à la structure, volées droites de 25 marches au plus et pente ≤ 38°, pas de marche isolée, vide entre marches ≤ 11 cm, mains courantes des deux côtés dès 2 UP.' })
  if (t.id === 'passerelle') l.push({ art: 'art. 28', texte: "Occultée par un bardage d'au moins 2 m (C-s3, d0 / M2 ou bois M3) pour ne pas servir d'espace d'observation." })
  if (t.famille === 'OS') l.push({ art: 'art. 26, 27', texte: 'Accroches : note de calcul des points pris sur un bâtiment, sécurités secondaires, palans selon art. 26 §6 et vérifiés (arrêté du 1er mars 2004) ; habillages et décors prévus par la notice ou avis joint au dossier ; couverture C-s3, d0 / M2.' })
  if (prolongee) l.push({ art: 'art. 44, 45', texte: "Implantation prolongée (plus de 12 mois hors montage et démontage) : examen de l'état de conservation à chaque inspection annuelle (conformité, art. 7, dossier de sécurité à jour)." })
  return l
}

// Pièces du dossier de sécurité de l'organisateur (art. 39, annexe IV) selon les catégories présentes
export function dossierSecuriteED(cats, { pleinAir = true, suspendus = false, kVA = 0 } = {}) {
  const lourd = cats.some((c) => !['OP1', 'OS1'].includes(c))
  const op = cats.some((c) => c.startsWith('OP'))
  const l = [
    'Identification de l\'organisateur, du rédacteur, de l\'installateur, de l\'organisme accrédité et du technicien compétent (+ justificatifs de qualification et attestations d\'accréditation)',
    'Adresse d\'implantation ; dans un bâtiment : usage, classement ERP et effectif autorisé',
    'Nature de l\'événement, effectif admissible, dates et durée, dates d\'implantation, durée du montage et du démontage',
    `Organisation de la sécurité : ${pleinAir ? 'veille météo, ' : ''}évacuation générale, alarme et alerte (art. 33), intervention de l'installateur ${pleinAir ? 'par mauvais temps' : 'en cas de besoin'}, service de sécurité`,
    'Plan des installations électriques avec les coupures d\'urgence (art. 29)',
    'Description de chaque ensemble démontable' + (op ? ', capacité d\'accueil (art. 5), mode d\'occupation, accessibilité et évacuation des personnes handicapées, adéquation des dégagements (art. 16)' : ''),
    'Informations sur le sol (art. 7)' + (lourd ? ' : descentes de charges, capacité portante, moyens de répartition' : ''),
    'Notices techniques des fabricants (art. 36)',
    lourd ? 'Avis sur modèle type ou sur dossier technique (art. 37)' : 'Déclarations des fabricants (art. 37 §3)',
    'Attestations de bon montage (art. 38)',
    ...(lourd ? ['Rapports de vérification après montage (art. 38)'] : []),
    'Avis de l\'inspection visuelle avant admission du public, puis rapports d\'inspection annuels (art. 40)',
    'Aménagements non prévus par la notice (habillages, décors…) : avis du fabricant / avis de solidité (art. 27)',
    'Restrictions d\'usage éventuelles',
    `Plans : ${pleinAir ? 'implantation, dégagements, constructions, voirie et accès des secours, points d\'eau incendie, barrages des fluides, accès aux infrastructures' : 'implantation, dégagements vers l\'extérieur, installations techniques et de sécurité du bâtiment'}`,
  ]
  if (suspendus) l.push('Accroches et levage : note de calcul des points de fixation pris sur le bâtiment et examen d\'adéquation, analyse de l\'installateur sur les points de levage au-dessus des personnes, dernières vérifications des palans (art. 11, 26)')
  const n = Number(kVA) || 0
  l.push(n > 36 ? 'Rapport de vérification des installations électriques par un organisme accrédité (plus de 36 kVA, art. 30 §1)' : 'Rapport de vérification des installations électriques par une personne qualifiée (36 kVA ou moins, art. 30 §2)')
  return l
}

// Hors champ de l'arrêté (art. 1 §2)
export const EXCLUS_ED = [
  'Scènes tractées à exploitation roulante (chars)',
  'Tribunes télescopiques (sauf leurs modalités de contrôle)',
  'Tribunes monoblocs dont le dernier plancher est à 1 m du sol au plus',
  'Ossature des chapiteaux, tentes et structures (CTS) et ensembles démontables des CTS inscrits au registre de sécurité',
  'Décors visés aux articles CTS 13 et CTS 43, décors de scène isolable, intégrée ou adossée (L 61, L 75, L 79)',
  'Ossature des structures gonflables',
  'Agrès acrobatiques et équipements de cascade, avec leurs accroches et supports',
  'Attractions et manèges forains, aires de jeux pour enfants',
]
