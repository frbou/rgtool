<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { state, isoLocal, ajouterJours } from '../state.js'
import { personnes, nomComplet, agrege, chargerEquipesAgregees } from '../annuaire.js'
import { agregePlanning, chargerPlanningsAgreges, fmtH, seuilJourRouge } from '../planning.js'
import { agregePointage, chargerPointagesAgreges } from '../pointage.js'
import { lundiDe, joursEntre, numeroSemaine, fmtJourCourt, dureeMaxSemaine, heuresParPersonne, retenu, journeesParPersonne, reglesJournee, moyenneGlissante } from '../heures.js'
import { csv, telecharger } from '../exports.js'
import { classeur, TYPE_XLSX } from '../xlsx.js'
import { feuillesHeures } from '../exportsExcel.js'

// Suivi des heures de toute l'équipe embauchée, tous projets confondus :
// prévu (planning) et réel (pointage), par semaine ou par mois.
const route = useRoute()
const router = useRouter()
const charge = ref(false)
onMounted(async () => {
  await Promise.all([chargerPlanningsAgreges(), chargerPointagesAgreges(), chargerEquipesAgregees(), personnes.etat.charge ? null : personnes.charger()])
  charge.value = true
})

const mode = computed({
  get: () => (route.query.mode === 'mois' ? 'mois' : 'semaine'),
  set: (v) => router.replace({ query: { ...route.query, mode: v } }),
})
const reference = computed({
  get: () => route.query.du || isoLocal(),
  set: (v) => router.replace({ query: { ...route.query, du: v } }),
})
const tous = ref(false)

// Période affichée : une semaine, ou les semaines complètes couvrant le mois
const periode = computed(() => {
  if (mode.value === 'semaine') {
    const du = lundiDe(reference.value)
    return { du, au: ajouterJours(du, 6), titre: `Semaine ${numeroSemaine(du)} — du ${fmtJourCourt(du)} au ${fmtJourCourt(ajouterJours(du, 6))}` }
  }
  const [a, m] = reference.value.split('-').map(Number)
  const premier = `${a}-${String(m).padStart(2, '0')}-01`
  const dernier = isoLocal(new Date(a, m, 0, 12))
  const titre = new Date(premier + 'T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
  return { du: lundiDe(premier), au: ajouterJours(lundiDe(dernier), 6), premier, dernier, titre: titre[0].toUpperCase() + titre.slice(1) }
})
function decaler(sens) {
  if (mode.value === 'semaine') reference.value = ajouterJours(lundiDe(reference.value), 7 * sens)
  else {
    const [a, m] = reference.value.split('-').map(Number)
    reference.value = isoLocal(new Date(a, m - 1 + sens, 1, 12))
  }
}
const aujourdhui = () => (reference.value = isoLocal())

const jours = computed(() => joursEntre(periode.value.du, periode.value.au))
const semaines = computed(() => {
  const out = []
  for (let i = 0; i < jours.value.length; i += 7) out.push({ du: jours.value[i], au: jours.value[i + 6], n: numeroSemaine(jours.value[i]) })
  return out
})
const colonnes = computed(() => (mode.value === 'semaine' ? jours.value.map((j) => ({ du: j, au: j, cle: j })) : semaines.value.map((s) => ({ ...s, cle: s.du }))))

// Personnel embauché : sur au moins un projet non archivé
const embauches = computed(() => {
  const ids = new Map()
  for (const src of agrege.equipes) {
    if (src.statut === 'Archivé') continue
    for (const a of src.doc.items || []) {
      if (!ids.has(a.personneId)) ids.set(a.personneId, [])
      ids.get(a.personneId).push({ a, src })
    }
  }
  return ids
})
const donnees = computed(() => heuresParPersonne(agregePlanning.sources, agregePointage.sources, periode.value.du, periode.value.au))

const maxJour = () => Number(state.config?.regles?.dureeMaxJourHeures) || 10
// Au-delà de la durée maximale (10 h) : orange, limite atteinte ; rouge au-delà de seuilJourRouge (12 h)
const maxJourRouge = seuilJourRouge
// Amplitude, repos quotidien et pauses par personne et par jour
const journees = computed(() => journeesParPersonne(agregePlanning.sources, agregePointage.sources, periode.value.du, periode.value.au))
const regles = computed(() => reglesJournee())
// Moyenne hebdomadaire sur N semaines consécutives (0 = pas de contrôle)
const moyenne = computed(() => {
  const r = state.config?.regles || {}
  const nb = (v, d) => (v === undefined || v === null || v === '' ? d : Number(v) || 0)
  return { h: nb(r.moyenneSemaineHeures, 44), n: Math.round(nb(r.moyenneSemaineNb, 12)) }
})
const donneesLongues = computed(() =>
  moyenne.value.h && moyenne.value.n > 1 ? heuresParPersonne(agregePlanning.sources, agregePointage.sources, ajouterJours(periode.value.du, -7 * (moyenne.value.n - 1)), periode.value.au) : null,
)
// Moyenne des N semaines qui finissent avec la semaine du lundi donné (semaines sans heures comptées à 0)
const moyenneSemaines = (pid, lundi) => moyenneGlissante(donneesLongues.value?.get(pid), lundi, moyenne.value.n)
const hm = (d) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
const jourCourt = (j) => new Date(j + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })
// Problèmes d'une journée : [{ niveau: 'ko'|'reduit', texte }]
function problemesJour(j, x) {
  const out = []
  const r = regles.value
  if (x.reposEtat !== 'ok') out.push({ niveau: x.reposEtat, texte: `repos ${fmtH(x.repos)} ${jourCourt(j)}${x.reposEtat === 'reduit' ? ' (réduit)' : ''}` })
  if (x.ampEtat !== 'ok') out.push({ niveau: x.ampEtat, texte: `amplitude ${fmtH(x.amplitude)} ${jourCourt(j)}${x.ampEtat === 'reduit' ? ' (repos réduit)' : ''}` })
  if (x.pause) out.push({ niveau: 'ko', texte: `pause manquante ${jourCourt(j)} : ${fmtH(x.pause.travail)} d'affilée dès ${hm(x.pause.debut)}` })
  return out
}
const lignes = computed(() => {
  const out = []
  for (const [pid, affs] of embauches.value) {
    const parJour = donnees.value.get(pid) || new Map()
    const jx = journees.value.get(pid) || new Map()
    const cellules = colonnes.value.map((col) => {
      let prevu = 0, reel = 0, ret = 0, pointe = 0, travail = 0, joursLongs = 0, joursTropLongs = 0
      const projets = new Set()
      for (const j of joursEntre(col.du, col.au)) {
        const c = parJour.get(j)
        if (!c) continue
        prevu += c.prevu
        if (c.pointe) { reel += c.reel; pointe++ }
        ret += retenu(c)
        if (retenu(c) > 0) travail++
        if (retenu(c) > maxJourRouge() + 1e-9) joursTropLongs++
        else if (retenu(c) > maxJour() + 1e-9) joursLongs++
        c.projets.forEach((p) => projets.add(p))
      }
      const semaineTropLongue = mode.value === 'mois' && ret > dureeMaxSemaine() + 1e-9
      const problemes = joursEntre(col.du, col.au).flatMap((j) => (jx.get(j) ? problemesJour(j, jx.get(j)) : []))
      return { col, prevu, reel, retenu: ret, pointe, travail, joursLongs, joursTropLongs, semaineTropLongue, depasse: joursTropLongs > 0 || semaineTropLongue, limite: joursLongs > 0, projets: [...projets], j: mode.value === 'semaine' ? jx.get(col.du) : null, problemes }
    })
    // Totaux sur les jours de la période (en mode mois : les jours du mois seulement)
    let prevu = 0, reel = 0, prevuPointe = 0, ret = 0, jTravail = 0, jPointes = 0, aPointer = 0
    const auj = isoLocal()
    for (const [j, c] of parJour) {
      if (mode.value === 'mois' && (j < periode.value.premier || j > periode.value.dernier)) continue
      prevu += c.prevu
      ret += retenu(c)
      if (retenu(c) > 0) jTravail++
      if (c.pointe) { reel += c.reel; prevuPointe += c.prevu; jPointes++ }
      else if (c.prevu > 0 && j <= auj) aPointer++
    }
    if (!tous.value && !prevu && !reel) continue
    // Cachets saisis sur la période (équipes des projets)
    let cachets = 0
    const du = mode.value === 'mois' ? periode.value.premier : periode.value.du
    const au = mode.value === 'mois' ? periode.value.dernier : periode.value.au
    for (const { a } of affs) for (const c of a.cachets || []) if (c.date >= du && c.date <= au) cachets += Number(c.nombre) || 0
    const alertes = []
    const nbTrop = cellules.reduce((n, c) => n + c.joursTropLongs, 0)
    if (nbTrop) alertes.push(`${nbTrop} jour(s) > ${maxJourRouge()} h`)
    const nbJours = cellules.reduce((n, c) => n + c.joursLongs, 0)
    if (mode.value === 'semaine' && ret > dureeMaxSemaine() + 1e-9) alertes.push(`${fmtH(ret)} sur la semaine (> ${dureeMaxSemaine()} h)`)
    const nbSemaines = cellules.filter((c) => c.semaineTropLongue).length
    if (nbSemaines) alertes.push(`${nbSemaines} semaine(s) > ${dureeMaxSemaine()} h`)
    // Repos, amplitude, pauses (en mode mois : jours du mois seulement)
    const problemes = []
    for (const [j, x] of jx) {
      if (mode.value === 'mois' && (j < periode.value.premier || j > periode.value.dernier)) continue
      problemes.push(...problemesJour(j, x))
    }
    const ko = problemes.filter((x) => x.niveau === 'ko')
    const infos = problemes.filter((x) => x.niveau !== 'ko')
    const resumer = (l, mot) => (l.length > 4 ? [`${l.length} ${mot}`] : l.map((x) => x.texte))
    alertes.push(...resumer(ko.filter((x) => x.texte.startsWith('repos')), 'repos quotidiens trop courts'))
    alertes.push(...resumer(ko.filter((x) => x.texte.startsWith('amplitude')), 'amplitudes trop longues'))
    alertes.push(...resumer(ko.filter((x) => x.texte.startsWith('pause')), 'journées sans pause suffisante'))
    const avertissements = [...(nbJours ? [`${nbJours} jour(s) > ${maxJour()} h (limite)`] : []), ...resumer(infos, 'repos réduits')]
    // Moyenne hebdomadaire glissante, pour chaque semaine affichée
    const moyennes = donneesLongues.value ? semaines.value.map((w) => ({ w, h: moyenneSemaines(pid, w.du) })) : []
    const moyTrop = moyennes.filter((m) => m.h > moyenne.value.h + 1e-9)
    if (moyTrop.length) alertes.push(...(moyTrop.length > 3 ? [`moyenne > ${moyenne.value.h} h sur ${moyenne.value.n} sem. (${moyTrop.length} semaines)`] : moyTrop.map((m) => `moyenne ${fmtH(m.h)} sur ${moyenne.value.n} sem. (fin S${m.w.n})`)))
    const p = personnes.trouver(pid)
    out.push({
      pid, p, fonction: [...new Set(affs.map((x) => x.a.fonction).filter(Boolean))].join(', '),
      cellules, prevu, reel, prevuPointe, retenu: ret, jTravail, jPointes, aPointer, cachets, alertes, avertissements,
      semaineTropLongue: mode.value === 'semaine' && ret > dureeMaxSemaine() + 1e-9,
      moyenne: mode.value === 'semaine' && moyennes.length ? moyennes[0].h : null,
    })
  }
  return out.sort((a, b) => nomComplet(a.p).localeCompare(nomComplet(b.p), 'fr'))
})
const totaux = computed(() =>
  lignes.value.reduce(
    (t, l) => ({ prevu: t.prevu + l.prevu, reel: t.reel + l.reel, prevuPointe: t.prevuPointe + l.prevuPointe, retenu: t.retenu + l.retenu, cachets: t.cachets + l.cachets }),
    { prevu: 0, reel: 0, prevuPointe: 0, retenu: 0, cachets: 0 },
  ),
)
const fmtEcart = (h) => (Math.abs(h) < 1 / 120 ? '=' : (h > 0 ? '+' : '−') + fmtH(Math.abs(h)))
const classeEcart = (h) => (Math.abs(h) < 1 / 120 ? '' : h > 0 ? 'plus' : 'moins')
const titreCellule = (c) =>
  [
    c.projets.join(', '),
    c.prevu ? 'Prévu ' + fmtH(c.prevu) : '',
    c.pointe ? 'Réel ' + fmtH(c.reel) + (mode.value === 'mois' ? ` (${c.pointe} j pointé(s))` : '') : c.prevu ? 'Pas encore pointé' : '',
    c.j ? `De ${hm(c.j.debut)} à ${hm(c.j.fin)} : amplitude ${fmtH(c.j.amplitude)}` : '',
    c.j && c.j.repos != null ? `Repos depuis la veille : ${fmtH(c.j.repos)}` : '',
    ...c.problemes.map((x) => '⚠ ' + x.texte),
  ]
    .filter(Boolean)
    .join('\n')
const enTete = (col) =>
  mode.value === 'semaine'
    ? new Date(col.du + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })
    : `S${col.n} · ${new Date(col.du + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`

function exporter() {
  const l = [['Personne', 'Fonction', 'Date', 'Projets', 'Heures prévues', 'Heures réelles', 'Pointé', 'Écart (h)', 'Début', 'Fin', 'Amplitude (h)', 'Repos avant (h)', 'Pause manquante']]
  const du = mode.value === 'mois' ? periode.value.premier : periode.value.du
  const au = mode.value === 'mois' ? periode.value.dernier : periode.value.au
  const r = (h) => Math.round(h * 100) / 100
  for (const x of lignes.value) {
    const parJour = donnees.value.get(x.pid) || new Map()
    const jx = journees.value.get(x.pid) || new Map()
    for (const j of joursEntre(du, au)) {
      const c = parJour.get(j)
      if (!c) continue
      const d = jx.get(j)
      l.push([nomComplet(x.p), x.fonction, j, [...c.projets].join(', '), r(c.prevu), c.pointe ? r(c.reel) : '', c.pointe ? 'oui' : 'non', c.pointe ? r(c.reel - c.prevu) : '',
        d ? hm(d.debut) : '', d ? hm(d.fin) : '', d ? r(d.amplitude) : '', d && d.repos != null ? r(d.repos) : '', d?.pause ? `${r(d.pause.travail)} h d'affilée` : ''])
    }
  }
  telecharger(`heures-equipe-${du}-${au}.csv`, csv(l), 'text/csv')
}
// Excel : onglet Récapitulatif (le tableau affiché, heures en décimal) + onglet Détail par jour (comme le CSV)
function exporterExcel() {
  const du = mode.value === 'mois' ? periode.value.premier : periode.value.du
  const au = mode.value === 'mois' ? periode.value.dernier : periode.value.au
  const r = (h) => Math.round(h * 100) / 100
  const fmtD = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
  const lg = lignes.value.map((l) => ({
    nom: nomComplet(l.p),
    fonction: l.fonction,
    cellules: l.cellules.map((c) => ({ h: r(c.retenu), pointe: c.pointe > 0, etat: c.depasse ? 'depasse' : c.limite ? 'limite' : '' })),
    total: r(l.retenu),
    totalDepasse: l.semaineTropLongue,
    moyenne: l.moyenne == null ? null : r(l.moyenne),
    moyenneDepasse: l.moyenne != null && l.moyenne > moyenne.value.h + 1e-9,
    prevu: r(l.prevu),
    reel: r(l.reel),
    ecart: l.jPointes ? r(l.reel - l.prevuPointe) : null,
    jours: l.jTravail,
    joursPointes: l.jPointes,
    cachets: l.cachets,
    alertes: [...l.alertes.map((a) => '⚠ ' + a), ...l.avertissements, ...(l.aPointer ? [`${l.aPointer} jour(s) à pointer`] : [])],
  }))
  const detail = []
  for (const x of lignes.value) {
    const parJour = donnees.value.get(x.pid) || new Map()
    const jx = journees.value.get(x.pid) || new Map()
    for (const j of joursEntre(du, au)) {
      const c = parJour.get(j)
      if (!c) continue
      const d = jx.get(j)
      detail.push({
        nom: nomComplet(x.p), fonction: x.fonction, date: j, projets: [...c.projets].join(', '), prevu: r(c.prevu), reel: c.pointe ? r(c.reel) : null,
        debut: d ? hm(d.debut) : '', fin: d ? hm(d.fin) : '', amplitude: d ? r(d.amplitude) : null, ampEtat: d?.ampEtat, repos: d && d.repos != null ? r(d.repos) : null, reposEtat: d?.reposEtat,
        pause: d?.pause ? `${String(r(d.pause.travail)).replace('.', ',')} h d'affilée` : '',
      })
    }
  }
  const f = feuillesHeures({
    titre: `Heures de l'équipe — ${mode.value === 'mois' ? new Date(du + 'T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : `semaine du ${fmtD(du)}`}`,
    colonnes: colonnes.value.map(enTete),
    lignes: lg,
    totaux: { retenu: r(totaux.value.retenu), prevu: r(totaux.value.prevu), reel: r(totaux.value.reel), cachets: totaux.value.cachets },
    detail,
    libelleTotal: mode.value === 'semaine' ? 'Semaine' : 'Total',
    moyenne: mode.value === 'semaine' && moyenne.value.h && moyenne.value.n ? `Moy. ${moyenne.value.n} sem.` : null,
  })
  telecharger(`heures-equipe-${du}-${au}.xlsx`, classeur(f), TYPE_XLSX)
}
</script>

<template>
  <div class="heures">
    <div class="entete">
      <div>
        <h1>Heures de l'équipe</h1>
        <p class="muted small">Personnel embauché, tous projets. Chaque case montre le réel s'il est pointé, sinon le prévu du planning (en gris). Repas exclus.</p>
      </div>
      <div class="exports">
        <button class="btn" @click="exporterExcel">⇩ Excel</button>
        <button class="btn" @click="exporter">Export CSV</button>
      </div>
    </div>

    <div class="barre-outils">
      <div class="bascule">
        <button :class="{ actif: mode === 'semaine' }" @click="mode = 'semaine'">Semaine</button>
        <button :class="{ actif: mode === 'mois' }" @click="mode = 'mois'">Mois</button>
      </div>
      <button class="btn" aria-label="Précédent" @click="decaler(-1)">‹</button>
      <button class="btn" @click="aujourdhui">Aujourd'hui</button>
      <button class="btn" aria-label="Suivant" @click="decaler(1)">›</button>
      <b class="titre-periode">{{ periode.titre }}</b>
      <label class="small muted tous"><input type="checkbox" v-model="tous" /> Afficher aussi les personnes sans heures</label>
    </div>

    <div v-if="charge && !lignes.length" class="panneau vide">
      <p>Aucune heure prévue ni pointée sur cette période.</p>
      <p class="small">Le suivi concerne les personnes de l'onglet Équipe de vos projets.</p>
    </div>

    <div v-else-if="charge" class="panneau tableau">
      <table class="liste">
        <thead>
          <tr>
            <th>Personne</th>
            <th v-for="col in colonnes" :key="col.cle" class="droite cellule" :class="{ auj: col.du === isoLocal(), jourcol: mode === 'semaine' }">{{ enTete(col) }}</th>
            <th class="droite sep" :title="mode === 'semaine' ? `Heures de la semaine (réel pointé, sinon prévu) ; seuil ${dureeMaxSemaine()} h` : 'Heures du mois (réel pointé, sinon prévu)'">{{ mode === 'semaine' ? 'Semaine' : 'Total' }}</th>
            <th class="droite">Prévu</th>
            <th class="droite">Réel</th>
            <th class="droite" title="Réel − prévu, sur les jours pointés">Écart</th>
            <th class="droite" title="Jours travaillés (jours pointés)">Jours</th>
            <th class="droite">Cachets</th>
            <th>Alertes</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="l in lignes" :key="l.pid">
            <td class="nom">
              <router-link :to="`/annuaire/${l.pid}`"><b>{{ nomComplet(l.p) }}</b></router-link>
              <div class="small muted">{{ l.fonction }}</div>
            </td>
            <td v-for="c in l.cellules" :key="c.col.cle" class="droite cellule" :class="{ auj: c.col.du === isoLocal() }" :title="titreCellule(c)">
              <span v-if="c.retenu" class="h" :class="{ prevu: !c.pointe, depasse: c.depasse, limite: !c.depasse && c.limite }">{{ fmtH(c.retenu) }}</span>
              <span v-else class="vide-c">·</span>
              <div v-if="c.j" class="detail">
                <span :class="c.j.ampEtat">ampl. {{ fmtH(c.j.amplitude) }}</span>
                <span v-if="c.j.repos != null" :class="c.j.reposEtat">repos {{ fmtH(c.j.repos) }}</span>
                <span v-if="c.j.pause" class="ko">⚠ pause</span>
              </div>
              <div v-else-if="c.problemes.length" class="detail"><span :class="c.problemes.some((x) => x.niveau === 'ko') ? 'ko' : 'reduit'">⚠ {{ c.problemes.length }}</span></div>
            </td>
            <td class="droite sep cellule">
              <b :class="{ depasse: l.semaineTropLongue }">{{ fmtH(l.retenu) }}</b>
              <div v-if="l.moyenne != null" class="detail" :title="`Moyenne des ${moyenne.n} semaines finissant avec celle-ci (semaines sans heures comptées à 0) ; seuil ${moyenne.h} h`">
                <span :class="{ ko: l.moyenne > moyenne.h + 1e-9 }">moy. {{ moyenne.n }} sem. {{ fmtH(l.moyenne) }}</span>
              </div>
            </td>
            <td class="droite">{{ fmtH(l.prevu) }}</td>
            <td class="droite"><b v-if="l.jPointes">{{ fmtH(l.reel) }}</b><span v-else class="muted">—</span></td>
            <td class="droite ecart" :class="l.jPointes ? classeEcart(l.reel - l.prevuPointe) : ''">{{ l.jPointes ? fmtEcart(l.reel - l.prevuPointe) : '' }}</td>
            <td class="droite nowrap">{{ l.jTravail }}<span class="small muted"> ({{ l.jPointes }})</span></td>
            <td class="droite">{{ l.cachets || '' }}</td>
            <td class="small alertes">
              <div v-for="a in l.alertes" :key="a" class="alerte">⚠ {{ a }}</div>
              <div v-for="a in l.avertissements" :key="a" class="info">{{ a }}</div>
              <div v-if="l.aPointer" class="apointer">{{ l.aPointer }} jour(s) à pointer</div>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td class="muted small">{{ lignes.length }} personne(s)</td>
            <td :colspan="colonnes.length"></td>
            <td class="droite sep"><b>{{ fmtH(totaux.retenu) }}</b></td>
            <td class="droite"><b>{{ fmtH(totaux.prevu) }}</b></td>
            <td class="droite"><b>{{ fmtH(totaux.reel) }}</b></td>
            <td class="droite ecart" :class="classeEcart(totaux.reel - totaux.prevuPointe)">{{ fmtEcart(totaux.reel - totaux.prevuPointe) }}</td>
            <td></td>
            <td class="droite"><b>{{ totaux.cachets || '' }}</b></td>
            <td></td>
          </tr>
        </tfoot>
      </table>
      <p class="small muted legende">
        <span class="ex prevu">8 h</span> prévu, pas encore pointé · <span class="ex">8 h</span> réel pointé · <span class="ex limite">11 h</span> au-delà de {{ maxJour() }} h par jour (limite) · <span class="ex depasse">13 h</span> au-delà de {{ maxJourRouge() }} h par jour ou {{ dureeMaxSemaine() }} h par semaine<template v-if="moyenne.h && moyenne.n > 1"> ; alerte si la moyenne sur {{ moyenne.n }} semaines consécutives dépasse {{ moyenne.h }} h</template>.
        <template v-if="mode === 'semaine'">Sous les heures : amplitude (début → fin de journée) et repos depuis la journée précédente, <span class="ko">en rouge</span> sous {{ regles.repos }} h de repos ou au-delà de {{ 24 - regles.repos }} h d'amplitude, <span class="reduit">en orange</span> si le repos réduit s'applique ; « ⚠ pause » : plus de {{ regles.pauseApres }} h de travail d'affilée sans pause de {{ regles.pauseMin }} min.</template>
        <template v-else>⚠ n : repos, amplitude ou pause à vérifier dans la semaine (survolez).</template>
        Seuils dans Paramètres. Le pointage se saisit dans l'onglet Pointage de chaque projet.
      </p>
    </div>
  </div>
</template>

<style scoped>
.exports { display: flex; gap: 6px; }
.entete { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
.entete h1 { margin-bottom: 4px; }
.barre-outils { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; flex-wrap: wrap; }
.bascule { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; margin-right: 6px; }
.bascule button { border: 0; background: var(--panel); color: var(--ink); padding: 7px 12px; font: inherit; cursor: pointer; }
.bascule button + button { border-left: 1px solid var(--line); }
.bascule button.actif { background: var(--ink); color: var(--bg); }
.titre-periode { margin-left: 8px; }
.tous { margin-left: auto; display: inline-flex; gap: 6px; align-items: center; }
.tous input { width: auto; }
.tableau { padding: 10px 14px; overflow-x: auto; }
table.liste th, table.liste td { padding: 7px 8px; }
table.liste td.droite { white-space: nowrap; }
.nom { min-width: 160px; }
.nom a { text-decoration: none; }
.droite { text-align: right; }
.nowrap { white-space: nowrap; }
.cellule { white-space: nowrap; min-width: 58px; font-variant-numeric: tabular-nums; }
th.cellule.jourcol { text-transform: capitalize; }
.h.prevu { color: var(--muted); font-style: italic; }
.h.depasse, b.depasse, td.depasse { color: var(--err); font-weight: 700; }
.h.limite { color: var(--warn); font-weight: 700; }
.detail { display: flex; flex-direction: column; align-items: flex-end; font-size: 10.5px; line-height: 1.3; color: var(--muted); margin-top: 2px; }
.ko { color: var(--err); font-weight: 600; }
.reduit { color: var(--warn); }
.info { color: var(--warn); }
.cellule.auj { background: var(--accent-soft); }
.vide-c { color: var(--line); }
.sep { border-left: 1px solid var(--line); }
.ecart.plus { color: var(--warn); font-weight: 600; }
.ecart.moins { color: var(--ok); }
.alertes { min-width: 190px; max-width: 260px; }
.alertes > div { margin-bottom: 2px; }
.alerte { color: var(--err); }
.apointer { color: var(--warn); }
tfoot td { border-bottom: 0; padding-top: 10px; }
.legende { margin-top: 10px; }
.ex { font-variant-numeric: tabular-nums; }
.ex.prevu { color: var(--muted); font-style: italic; }
.ex.depasse { color: var(--err); font-weight: 700; }
.ex.limite { color: var(--warn); font-weight: 700; }
</style>
