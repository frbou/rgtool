// Onglet Outils de l'app RGtool Jour J : sûreté, SSIAP, DPS, dégagements, structures (ensembles démontables).
// Calculs = outils.js, copie exacte de web/src/outils.js (recopiée par build.sh) : mêmes règles que RG.
// Disponible en permanence, sans journée ni dispos ; réglages gardés dans le téléphone.
import * as O from './outils.js'

const CLE = 'rg-jourj-outils'
const DEF = {
  outil: 'surete',
  s: { type: 'both', cible: 'D', E: 5000, F: 8, D: null },
  temps: JSON.parse(JSON.stringify(O.TEMPS_SURETE)),
  ss: { jauge: null, activite: 'spectacle', scene: '', decors: '' },
  d: { p1: 1000, p2: 0.35, e1: 0.3, e2: 0.3 },
  salles: [{ nom: 'Salle', niveau: 0, effectif: null, balcon: false }],
  ed: { pleinAir: true, suspendus: false, prolongee: false, kVA: null, ensembles: [{ nom: 'Scène', type: 'scene', hauteur: null, portee: null, capacite: null, surface: null }] },
}
let st = JSON.parse(JSON.stringify(DEF))
try {
  const x = JSON.parse(localStorage.getItem(CLE) || 'null')
  if (x) st = { ...st, ...x, s: { ...st.s, ...x.s }, temps: { ...st.temps, ...x.temps }, ss: { ...st.ss, ...x.ss }, d: { ...st.d, ...x.d }, ed: { ...st.ed, ...x.ed } }
} catch (e) {}
const garder = () => {
  try {
    localStorage.setItem(CLE, JSON.stringify(st))
  } catch (e) {}
}

const $ = (s) => document.querySelector(s)
const el = (tag, attrs = {}, ...enfants) => {
  const n = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v)
    else if (k === 'value') n.value = v ?? ''
    else if (k === 'checked') n.checked = !!v
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v)
  }
  for (const e of enfants.flat()) if (e !== null && e !== undefined && e !== false) n.append(e.nodeType ? e : document.createTextNode(e))
  return n
}
// replaceChildren écrirait « null » pour une partie absente : on ne garde que les nœuds
const remplir = (n, ...l) => n.replaceChildren(...l.flat().filter((x) => x !== null && x !== undefined && x !== false))
const fr = (n, dec = 0) => (n === null || n === undefined || !isFinite(n) ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec }))
const num = (v) => (v === '' || v === null || v === undefined ? null : Number(String(v).replace(',', '.')))
const virgule = (v) => v.toFixed(2).replace('.', ',')
// Choix en boutons (comme les étapes du matériel)
const choix = (liste, actuel, fn, cols = 3) =>
  el('div', { class: 'choix-outil c' + cols }, ...liste.map((x) => el('button', { type: 'button', class: x.id === actuel ? 'actif' : '', onclick: () => fn(x.id) }, el('b', {}, x.label), x.sous ? el('span', { class: 'petit' }, x.sous) : null)))
// Champ nombre : met à jour l'état et seulement les résultats (le clavier reste ouvert)
const champNombre = (label, valeur, fn, unite = '') =>
  el('label', { class: 'champ-outil' }, el('span', { class: 'petit' }, label), el('input', { type: 'number', inputmode: 'numeric', min: '0', value: valeur, oninput: (ev) => { fn(num(ev.target.value)); garder(); resultats() } }), unite ? el('span', { class: 'petit' }, unite) : null)
const ligne = (a, b) => el('div', { class: 'ligne-outil' }, el('b', {}, a), el('span', {}, b))

const OUTILS = [
  { id: 'surete', label: 'Sûreté', sous: "Files, durée d'entrée", ico: '🛂' },
  { id: 'ssiap', label: 'SSIAP', sous: 'Incendie · type L', ico: '🧯' },
  { id: 'dps', label: 'DPS', sous: 'Secours · RNMSC', ico: '⛑️' },
  { id: 'degagements', label: 'Dégagements', sous: 'Unités de passage', ico: '🚪' },
  { id: 'structures', label: 'Structures', sous: 'Ensembles démontables', ico: '🏗️' },
]
// Page d'accueil (un bouton par outil) ou page d'un outil ; l'onglet rouvre toujours l'accueil
let ouvert = null

let resultats = () => {}
function afficher() {
  const v = $('#vue-outils')
  if (!v) return
  const corps = $('#outils-corps')
  const o = OUTILS.find((x) => x.id === ouvert)
  const entete = v.querySelector('.entete-liste')
  if (entete) entete.hidden = !!o
  if (!o) {
    resultats = () => {}
    remplir($('#outils-choix'), el('div', { class: 'menu-outils' }, ...OUTILS.map((x) => el('button', { type: 'button', onclick: () => { ouvrirOutil(x.id) } }, el('span', { class: 'ico' }, x.ico), el('b', {}, x.label), el('span', { class: 'petit' }, x.sous))),
      el('button', { type: 'button', onclick: () => window.ouvrirTimers?.() }, el('span', { class: 'ico' }, '⏲'), el('b', {}, 'Timers'), el('span', { class: 'petit' }, 'Horloge, chronos, comptes à rebours'))))
    remplir(corps)
    return
  }
  remplir($('#outils-choix'),
    el('button', { type: 'button', class: 'retour-outils', onclick: () => { ouvert = null; afficher(); window.scrollTo(0, 0) } }, '‹ Tous les outils'),
    el('div', { class: 'titre-page-outil' }, `${o.ico} ${o.label}`),
    el('p', { class: 'petit' }, o.sous))
  const res = el('div', { class: 'res-outil' })
  const f = { surete, ssiap, dps, degagements, structures }[o.id]
  remplir(corps, ...f(res), res)
  resultats()
}
function ouvrirOutil(id) {
  ouvert = id
  st.outil = id
  garder()
  afficher()
  window.scrollTo(0, 0)
}

// ---------- Sûreté
function surete(res) {
  const s = st.s
  const t = () => st.temps[s.type]
  const CH = [
    { id: 'E', label: 'Effectif', unite: 'personnes' },
    { id: 'F', label: 'Files', unite: 'files' },
    { id: 'D', label: 'Durée', unite: 'minutes' },
  ]
  const calc = (tps) => O.arrondiSurete(s.cible, O.calculSurete(s.cible, s, tps))
  const fmt = (v) => (v === null ? '—' : s.cible === 'D' ? `${fr(v, 1)} min` : s.cible === 'F' ? `${v} file${v > 1 ? 's' : ''}` : `${fr(v)} pers.`)
  resultats = () => {
    const v = calc(t().avg)
    remplir(res, 
      el('div', { class: 'gros-outil' }, el('span', { class: 'petit' }, CH.find((c) => c.id === s.cible).label + ' (moyen)'), el('b', {}, fmt(v))),
      v === null ? el('p', { class: 'petit' }, 'Renseignez les deux autres valeurs.') : null,
      el('div', { class: 'carte' }, ...O.SCENARIOS_SURETE.map((sc) => ligne(`${sc.icone} ${sc.label}`, `${fmt(calc(t()[sc.id]))} · ${t()[sc.id]} s/pers. · ${O.debitParHeure(t()[sc.id])} p/h`))),
    )
  }
  return [
    choix(O.TYPES_SURETE.map((x) => ({ id: x.id, label: `${x.icone} ${x.label}`, sous: `${O.debitParHeure(st.temps[x.id].avg)} p/h/file` })), s.type, (id) => { s.type = id; garder(); afficher() }),
    el('p', { class: 'petit' }, 'Valeur à calculer :'),
    choix(CH.map((c) => ({ id: c.id, label: c.label })), s.cible, (id) => { s.cible = id; garder(); afficher() }),
    el('div', { class: 'champs-outil' }, ...CH.filter((c) => c.id !== s.cible).map((c) => champNombre(c.label, s[c.id], (x) => (s[c.id] = x), c.unite))),
    el('details', { class: 'carte reglages-outil' },
      el('summary', {}, 'Temps de passage par personne'),
      el('p', { class: 'petit' }, 'Secondes par personne pour « ' + O.TYPES_SURETE.find((x) => x.id === s.type).long + ' », à adapter à vos conditions réelles.'),
      el('div', { class: 'champs-outil' }, ...O.SCENARIOS_SURETE.map((sc) => champNombre(sc.label, st.temps[s.type][sc.id], (x) => (st.temps[s.type][sc.id] = x || O.TEMPS_SURETE[s.type][sc.id]), 's'))),
      el('button', { type: 'button', class: 'mini', onclick: () => { st.temps = JSON.parse(JSON.stringify(O.TEMPS_SURETE)); garder(); afficher() } }, '↺ Valeurs par défaut')),
  ]
}

// ---------- SSIAP
function ssiap(res) {
  const ss = st.ss
  const cat = () => (ss.jauge > 0 ? O.categorieTypeL(ss.jauge) : 0)
  const questions = el('div')
  const majQuestions = () => {
    const c = cat()
    remplir(questions, 
      ...(ss.activite === 'spectacle' && c >= 2 && c <= 4
        ? [
            el('p', { class: 'petit' }, 'Espace scénique :'),
            choix(O.SCENES_SSIAP.map((x) => ({ id: x.id, label: x.titre, sous: x.sous })), ss.scene, (id) => { ss.scene = id; garder(); afficher() }, 2),
            ...(ss.scene === 'integre' || ss.scene === 'adosse'
              ? [el('p', { class: 'petit' }, 'Décors :'), choix(O.DECORS_SSIAP.map((x) => ({ id: x.id, label: x.titre, sous: x.sous })), ss.decors, (id) => { ss.decors = id; garder(); afficher() })]
              : []),
          ]
        : []),
    )
  }
  let catAvant = cat()
  resultats = () => {
    if (cat() !== catAvant) {
      catAvant = cat()
      majQuestions()
    }
    const r = O.serviceSSIAP(ss.jauge, O.configSSIAP(ss.scene, ss.decors), ss.activite)
    const tab = (l) => el('div', { class: 'carte' }, ...l.map((x) => el('div', { class: 'ligne-outil' }, el('b', {}, `${x.n || '—'} × ${x.qui}`), el('span', { class: 'petit' }, x.detail))))
    remplir(res, 
      cat() ? el('div', { class: 'gros-outil' }, el('span', { class: 'petit' }, 'Catégorie (type L)'), el('b', {}, O.LIBELLE_CATEGORIE[cat()])) : el('p', { class: 'petit' }, 'Indiquez la jauge (effectif maximal admissible).'),
      r?.horsChamp ? el('p', { class: 'petit' }, "5e catégorie : l'article L 14 ne s'applique pas (dispositions PE).") : null,
      r?.choix ? el('p', { class: 'petit' }, "Choisissez l'espace scénique" + (ss.scene === 'integre' || ss.scene === 'adosse' ? ' et les décors.' : '.')) : null,
      r?.libelle ? el('h3', { class: 'titre-outil' }, 'Sécurité incendie · MS 46') : null,
      r?.libelle ? el('p', { class: 'petit' }, r.libelle) : null,
      r?.libelle ? tab(r.ssi) : null,
      r?.libelle && ss.activite === 'spectacle' ? el('h3', { class: 'titre-outil' }, 'Service de représentation · MS 48') : null,
      r?.libelle && ss.activite === 'spectacle' ? (r.rep.length ? tab(r.rep) : el('p', { class: 'petit' }, 'Aucun service de représentation requis pour cette configuration.')) : null,
      r?.libelle && O.conventionMS46Possible(ss.jauge) ? el('p', { class: 'carte petit' }, "ℹ Effectif ≤ 300 : le service de sécurité peut être confié à l'organisateur par une convention avec l'exploitant (MS 46 §3), si l'établissement est sans hébergement et dispose d'une alarme générale sans surveillance humaine.") : null,
      r?.libelle ? el('p', { class: 'petit' }, 'Toutes les personnes désignées doivent avoir reçu une formation sécurité incendie (L 14 §4). Composition modifiable après avis de la sous-commission départementale.') : null,
    )
  }
  majQuestions()
  return [
    choix(O.ACTIVITES_SSIAP.map((x) => ({ id: x.id, label: x.titre.replace('Autre établissement de type L', 'Autre type L'), sous: x.sous.replace('Conférences, réunions… · ', '') })), ss.activite, (id) => { ss.activite = id; garder(); afficher() }),
    el('div', { class: 'champs-outil' }, champNombre('Jauge', ss.jauge, (x) => (ss.jauge = x), 'personnes')),
    questions,
  ]
}

// ---------- DPS
function dps(res) {
  const d = st.d
  const sel = (label, liste, cle) =>
    el('label', { class: 'champ-outil large' }, el('span', { class: 'petit' }, label), el('select', { onchange: (ev) => { d[cle] = Number(ev.target.value); garder(); resultats() } }, ...liste.map((o) => el('option', { value: o.v, ...(o.v === d[cle] ? { selected: 'selected' } : {}) }, `${virgule(o.v)} · ${o.label}`))))
  resultats = () => {
    if (!(d.p1 > 0)) return remplir(res, el('p', { class: 'petit' }, "Indiquez l'effectif du public."))
    const r = O.calculDPS(d)
    remplir(res, 
      el('div', { class: 'gros-outil n' + r.niveau }, el('span', { class: 'petit' }, `RIS ${fr(r.ris, 2)} · ${r.intervenants || 0} intervenant(s)`), el('b', {}, r.libelle)),
      el('div', { class: 'carte' }, ligne('Indice i = P2 + E1 + E2', virgule(r.i)), ligne('Effectif pondéré P', fr(r.P)), ligne('RIS = i × P ÷ 1 000', fr(r.ris, 3))),
      ...r.alertes.map((a) => el('p', { class: 'carte petit alerte-outil' }, '⚠ ' + a)),
      el('div', { class: 'carte' }, ...r.composition.map(([k, v]) => ligne(k, v))),
    )
  }
  return [
    el('div', { class: 'champs-outil' }, champNombre('Public (P1)', d.p1, (x) => (d.p1 = x), 'personnes')),
    sel('Comportement du public (P2)', O.P2_DPS, 'p2'),
    sel('Environnement du site (E1)', O.E1_DPS, 'e1'),
    sel('Délai des secours publics (E2)', O.E2_DPS, 'e2'),
  ]
}

// ---------- Dégagements
function degagements(res) {
  const m = (v) => v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' m'
  const rep = (c) => (c ? c.repartition.map((n) => (n ? `${n} UP (${m(O.largeurUP(n))})` : 'accessoire (0,60 m min.)')).join(' + ') : '—')
  const salles = st.salles
  resultats = () => {
    const g = O.degagementsEtablissement(salles.map((x) => ({ ...x, effectif: Number(x.effectif) || 0, niveau: Number(x.niveau) || 0 })))
    if (!g.total) return remplir(res, el('p', { class: 'petit' }, 'Indiquez l’effectif de chaque salle.'))
    remplir(res, 
      el('div', { class: 'gros-outil' }, el('span', { class: 'petit' }, `Effectif total · ${O.LIBELLE_CATEGORIE[O.categorieTypeL(g.total)]} (type L)`), el('b', {}, `${fr(g.total)} pers.`)),
      el('h3', { class: 'titre-outil' }, "Sorties de l'établissement"),
      el('div', { class: 'carte' }, ligne('Dégagements', g.etablissement.texte), ligne('Répartition proposée', rep(g.etablissement)), ...g.etablissement.variantes.map((v) => ligne('Variante', v))),
      g.niveaux.length ? el('h3', { class: 'titre-outil' }, 'Par niveau') : null,
      g.niveaux.length ? el('div', { class: 'carte' }, ...g.niveaux.map((n) => ligne(`${O.nomNiveau(n.niveau)} · ${fr(n.effectif)} pers.`, n.calc ? `${n.calc.nb} dégagements, ${n.calc.up} UP · ${rep(n.calc)}` : '—'))) : null,
      el('h3', { class: 'titre-outil' }, 'Par salle'),
      el('div', { class: 'carte' }, ...g.salles.map((x) => ligne(`${x.nom} · ${fr(x.effectif)} pers.`, `${x.calc.texte} · ${rep(x.calc)}`))),
      ...g.salles.filter((x) => x.plus200).map((x) => el('p', { class: 'carte petit alerte-outil' }, `⚠ ${x.nom} : plusieurs salles et plus de 200 personnes dans celle-ci — au moins un dégagement de 2 UP (1,40 m) débouchant sur l'extérieur (L 23 §2).`)),
      ...g.salles.filter((x) => x.balconPlus300).map((x) => el('p', { class: 'carte petit alerte-outil' }, `⚠ ${x.nom} : balcon de plus de 300 personnes — L 20 §4 ne s'applique pas ; voir L 28, L 75 et L 79.`)),
      g.total <= 50 ? el('p', { class: 'carte petit' }, 'ℹ 5e catégorie (50 personnes ou moins) : règles allégées (PE) — de 20 à 50 personnes, un seul dégagement de 1,40 m sur l’extérieur suffit si le public n’a jamais plus de 25 m à parcourir.') : null,
      el('p', { class: 'petit' }, 'Répartition des UP = proposition ; distances, escaliers et cheminements non calculés (CO 36, CO 38, L 20 à L 25).'),
    )
  }
  const cartes = salles.map((x, i) =>
    el('div', { class: 'carte salle-outil' },
      el('input', { class: 'nom-salle', value: x.nom, oninput: (ev) => { x.nom = ev.target.value; garder(); resultats() } }),
      el('div', { class: 'champs-outil' },
        champNombre('Effectif', x.effectif, (v) => (x.effectif = v), 'pers.'),
        el('label', { class: 'champ-outil' }, el('span', { class: 'petit' }, 'Niveau'), el('select', { onchange: (ev) => { x.niveau = Number(ev.target.value); garder(); resultats() } }, ...[-2, -1, 0, 1, 2, 3, 4].map((n) => el('option', { value: n, ...(n === (Number(x.niveau) || 0) ? { selected: 'selected' } : {}) }, O.nomNiveau(n)))))),
      el('div', { class: 'actions-salle' },
        el('label', { class: 'case-outil' }, el('input', { type: 'checkbox', checked: x.balcon, onchange: (ev) => { x.balcon = ev.target.checked; garder(); resultats() } }), ' Balcon (L 20 §4)'),
        salles.length > 1 ? el('button', { type: 'button', class: 'lien-annuler', onclick: () => { salles.splice(i, 1); garder(); afficher() } }, '✕ Retirer') : null)))
  return [...cartes, el('button', { type: 'button', class: 'bouton', onclick: () => { salles.push({ nom: `Salle ${salles.length + 1}`, niveau: 0, effectif: null, balcon: false }); garder(); afficher() } }, '＋ Ajouter une salle')]
}

// Ensembles démontables (arrêté du 25 juillet 2022 modifié le 13 mai 2025) : catégorie OP/OS, contrôles, exigences
const QUI_ED = { OA: 'Organisme accrédité', TC: 'Technicien compétent', CT: 'Contrôleur technique agréé / organisme accrédité', fabricant: 'Fabricant', installateur: 'Installateur' }
function structures(res) {
  const ed = st.ed
  const champDecimal = (label, valeur, fn, unite = '') =>
    el('label', { class: 'champ-outil' }, el('span', { class: 'petit' }, label), el('input', { type: 'number', inputmode: 'decimal', step: 'any', min: '0', value: valeur, oninput: (ev) => { fn(num(ev.target.value)); garder(); resultats() } }), unite ? el('span', { class: 'petit' }, unite) : null)
  const caseEd = (cle, texte) => el('label', { class: 'case-outil' }, el('input', { type: 'checkbox', checked: ed[cle], onchange: (ev) => { ed[cle] = ev.target.checked; garder(); resultats() } }), ' ' + texte)
  resultats = () => {
    const calc = ed.ensembles.map((x) => { const cat = O.categorieED(x); return { x, t: O.typeED(x.type), cat, petit: O.petitOP2(cat, x.capacite, x.surface) } }).filter((c) => c.cat)
    if (!calc.length) return remplir(res, el('p', { class: 'petit' }, 'Indiquez la hauteur de chaque ensemble (calage compris).'))
    const cats = calc.map((c) => c.cat)
    remplir(res,
      ...calc.map((c) => {
        const deg = c.t.famille === 'OP' ? O.degagementsED(c.x.capacite, ed.pleinAir) : null
        return [
          el('div', { class: 'gros-outil ' + (/1$/.test(c.cat) ? 'n1' : /3$/.test(c.cat) ? 'n3' : 'n2') }, el('span', { class: 'petit' }, `${c.x.nom} · ${c.t.nom.split(' (')[0]}`), el('b', {}, c.cat), c.petit ? el('span', { class: 'petit' }, 'moins de 300 pers. ou de 500 m² → technicien compétent') : null),
          el('div', { class: 'carte' }, ...O.controlesED(c.cat, c.petit).map((k) => ligne(`${k.etape} · ${k.qui ? QUI_ED[k.qui] : '—'}`, `${k.texte} (${k.art})`))),
          deg ? el('p', { class: 'carte petit' }, `Dégagements (art. 16) : au moins ${deg.nb}, ${deg.up} UP au total (0,60 m pour ${deg.parUP} pers. ; 1 UP = 0,90 m, 2 UP = 1,40 m), ${deg.issues}.`) : null,
          el('details', { class: 'carte reglages-outil' }, el('summary', {}, 'Exigences'), ...O.exigencesED(c.x, { pleinAir: ed.pleinAir, prolongee: ed.prolongee }).map((e) => el('p', { class: 'petit' }, `${e.art} — ${e.texte}`))),
        ]
      }).flat(),
      el('h3', { class: 'titre-outil' }, 'Dossier de sécurité (annexe IV)'),
      el('details', { class: 'carte reglages-outil' }, el('summary', {}, 'Pièces à rassembler'), ...O.dossierSecuriteED(cats, { pleinAir: ed.pleinAir, suspendus: ed.suspendus || cats.some((c) => c.startsWith('OS')), kVA: ed.kVA }).map((p) => el('p', { class: 'petit' }, '☐ ' + p))),
      el('details', { class: 'carte reglages-outil' }, el('summary', {}, 'Hors champ (art. 1 §2)'), ...O.EXCLUS_ED.map((p) => el('p', { class: 'petit' }, '· ' + p))),
      el('p', { class: 'petit' }, 'OP1 < 1,20 m de hauteur de chute ; OP2 < 3,50 m (scènes, plateformes : < 2 m) ; OP3 au-delà ou passerelle de plus de 3 m de portée. OS1 < 3,50 m, OS2 < 6,20 m, OS3 au-delà. Notice du fabricant, vérificateur et commission de sécurité font foi.'),
    )
  }
  const cartes = ed.ensembles.map((x, i) => {
    const t = O.typeED(x.type)
    return el('div', { class: 'carte salle-outil' },
      el('input', { class: 'nom-salle', value: x.nom, oninput: (ev) => { x.nom = ev.target.value; garder(); resultats() } }),
      el('label', { class: 'champ-outil large' }, el('span', { class: 'petit' }, 'Type'), el('select', { onchange: (ev) => { x.type = ev.target.value; garder(); afficher() } }, ...O.TYPES_ED.map((y) => el('option', { value: y.id, ...(y.id === x.type ? { selected: 'selected' } : {}) }, `${y.famille} · ${y.nom.split(' (')[0]}`)))),
      el('div', { class: 'champs-outil' },
        champDecimal(t.famille === 'OS' ? 'Point le plus haut' : 'Hauteur de chute', x.hauteur, (v) => (x.hauteur = v), 'm'),
        t.regle === 'passerelle' ? champDecimal('Portée', x.portee, (v) => (x.portee = v), 'm') : null,
        t.famille === 'OP' ? champNombre('Capacité', x.capacite, (v) => (x.capacite = v), 'pers.') : null,
        t.famille === 'OP' ? champNombre('Surface', x.surface, (v) => (x.surface = v), 'm²') : null),
      ed.ensembles.length > 1 ? el('div', { class: 'actions-salle' }, el('button', { type: 'button', class: 'lien-annuler', onclick: () => { ed.ensembles.splice(i, 1); garder(); afficher() } }, '✕ Retirer')) : null)
  })
  return [
    el('div', { class: 'carte' }, caseEd('pleinAir', 'En plein air'), caseEd('suspendus', 'Équipements suspendus / palans'), caseEd('prolongee', 'Implantation de plus de 12 mois'), el('div', { class: 'champs-outil' }, champNombre('Puissance électrique', ed.kVA, (v) => (ed.kVA = v), 'kVA'))),
    ...cartes,
    el('button', { type: 'button', class: 'bouton', onclick: () => { ed.ensembles.push({ nom: `Ensemble ${ed.ensembles.length + 1}`, type: 'scene', hauteur: null, portee: null, capacite: null, surface: null }); garder(); afficher() } }, '＋ Ajouter un ensemble'),
  ]
}

window.afficherOutils = () => { ouvert = null; afficher() }
if (!$('#vue-outils')?.hidden) afficher()
