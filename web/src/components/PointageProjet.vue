<script setup>
import { computed, ref, watch } from 'vue'
import { state, isoLocal, toast } from '../state.js'
import { personnes, equipeDe, nomComplet, agrege, chargerEquipesAgregees } from '../annuaire.js'
import { nouvelId } from '../collection.js'
import { planningDe, calculerControles, ensembleEmbauches, fmtH, fmtHeureCourt, niveauDuree } from '../planning.js'
import {
  pointageDe, agregePointage, chargerPointagesAgreges, jourDe, dureePlage, versEvenements, prevuParJour, finDepuisHeure,
} from '../pointage.js'
import { csvPointage, telecharger, nomFichier } from '../exports.js'
import { lireRetourIphone, importerRetourIphone, resumeImport } from '../iphone.js'

const props = defineProps({ projet: Object })
const planning = computed(() => planningDe(props.projet.id))
const equipe = computed(() => equipeDe(props.projet.id))
const pointage = computed(() => pointageDe(props.projet.id))
const jour = ref('')

watch(
  () => props.projet.id,
  async () => {
    jour.value = ''
    await Promise.all([
      planning.value.charger(),
      equipe.value.charger(),
      pointage.value.charger(),
      personnes.etat.charge ? null : personnes.charger(),
      chargerPointagesAgreges(),
      chargerEquipesAgregees(),
    ])
    jour.value = jourParDefaut()
  },
  { immediate: true },
)

const aujourdhui = isoLocal()
const plages = computed(() => pointage.value.etat.doc.items)
const affectation = (pid) => equipe.value.etat.doc.items.find((a) => a.personneId === pid)
const idsEquipe = computed(() => new Set(equipe.value.etat.doc.items.map((a) => a.personneId)))
const nom = (pid) => nomComplet(personnes.trouver(pid))
const trierParNom = (a, b) => nom(a).localeCompare(nom(b), 'fr')

// Prévu : convocations des embauchés du projet (hors repas)
const prevu = computed(() => prevuParJour(planning.value.etat.doc.items, idsEquipe.value))
const reelParCle = computed(() => {
  const m = new Map()
  for (const x of plages.value) {
    const k = x.personneId + '|' + jourDe(x)
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(x)
  }
  for (const l of m.values()) l.sort((a, b) => a.debut.localeCompare(b.debut))
  return m
})
const totalReel = (liste) => (liste || []).reduce((s, x) => s + dureePlage(x), 0)

// Jours : ceux du planning (embauchés) et ceux déjà pointés
const jours = computed(() => {
  const m = new Map()
  const noter = (j) => m.get(j) || m.set(j, { jour: j, aPointer: 0, pointes: 0 }).get(j)
  for (const x of prevu.value.values()) {
    const j = noter(x.jour)
    if (reelParCle.value.has(x.pid + '|' + x.jour)) j.pointes++
    else j.aPointer++
  }
  for (const k of reelParCle.value.keys()) noter(k.split('|')[1])
  return [...m.values()]
    .map((j) => ({ ...j, etat: j.aPointer === 0 ? 'fait' : j.jour <= aujourdhui ? 'retard' : 'futur' }))
    .sort((a, b) => a.jour.localeCompare(b.jour))
})
function jourParDefaut() {
  const l = jours.value
  if (!l.length) {
    // Aucune convocation : aujourd'hui s'il est dans les dates du projet, sinon le début
    const { debut, fin } = props.projet
    return debut && (aujourdhui < debut || (fin && aujourdhui > fin)) ? debut : aujourdhui
  }
  return (l.find((j) => j.jour === aujourdhui) || l.find((j) => j.etat === 'retard') || l.find((j) => j.jour > aujourdhui) || l.at(-1)).jour
}
const joursEnRetard = computed(() => jours.value.filter((j) => j.etat === 'retard').length)
const libJour = (j, long) => {
  const s = new Date(j + 'T12:00').toLocaleDateString('fr-FR', long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' })
  return long ? s[0].toUpperCase() + s.slice(1) : s
}

// --- Journée sélectionnée ---
const lignesJour = computed(() => {
  if (!jour.value) return []
  const pids = new Set(idsEquipe.value)
  for (const x of prevu.value.values()) if (x.jour === jour.value) pids.add(x.pid)
  for (const x of plages.value) if (jourDe(x) === jour.value) pids.add(x.personneId)
  const lignes = [...pids].sort(trierParNom).map((pid) => {
    const p = prevu.value.get(pid + '|' + jour.value)
    const reel = reelParCle.value.get(pid + '|' + jour.value) || []
    const hReel = totalReel(reel)
    return { pid, prevu: p, reel, libre: !p && !reel.length, hPrevu: p?.h || 0, hReel, ecart: reel.length ? hReel - (p?.h || 0) : null }
  })
  return [...lignes.filter((l) => !l.libre), ...lignes.filter((l) => l.libre)]
})

function plageDepuis(pid, e) {
  return { id: nouvelId('ptg'), personneId: pid, debut: e.debut, fin: e.fin, pauseMin: 0, evenementId: e.id, note: '' }
}
function reprendrePrevu(ligne) {
  pointage.value.annulable(`${nom(ligne.pid)} pointé(e) d'après le prévu`, () => {
    for (const e of ligne.prevu?.evenements || []) plages.value.push(plageDepuis(ligne.pid, e))
  })
}
function reprendreJournee() {
  const aPointer = lignesJour.value.filter((l) => !l.reel.length && l.prevu)
  if (!aPointer.length) return toast('Tout le monde est déjà pointé ce jour-là.')
  pointage.value.annulable(`${aPointer.length} personne(s) pointée(s) d'après le prévu : corrigez les écarts`, () => {
    for (const l of aPointer) for (const e of l.prevu.evenements) plages.value.push(plageDepuis(l.pid, e))
  })
}
function ajouterPlage(pid) {
  // À la suite de la dernière plage du jour, sinon à 9 h ; 3 h par défaut
  const derniere = (reelParCle.value.get(pid + '|' + jour.value) || []).at(-1)
  const debut = derniere && derniere.fin.slice(0, 10) === jour.value ? derniere.fin : jour.value + 'T09:00'
  const fin = finDepuisHeure(debut, addHeures(debut.slice(11, 16), 3))
  plages.value.push({ id: nouvelId('ptg'), personneId: pid, debut, fin, pauseMin: 0, evenementId: '', note: '' })
  pointage.value.sauver()
}
function addHeures(hhmm, n) {
  const [h, m] = hhmm.split(':').map(Number)
  return String((h + n) % 24).padStart(2, '0') + ':' + String(m).padStart(2, '0')
}
function majDebut(x, hhmm) {
  if (!hhmm) return
  const finH = x.fin.slice(11, 16)
  x.debut = jour.value + 'T' + hhmm
  x.fin = finDepuisHeure(x.debut, finH)
  pointage.value.sauver()
}
function majFin(x, hhmm) {
  if (!hhmm) return
  x.fin = finDepuisHeure(x.debut, hhmm)
  pointage.value.sauver()
}
function majChamp(x, champ, v) {
  x[champ] = champ === 'pauseMin' ? Math.max(0, Number(v) || 0) : v
  pointage.value.sauver()
}
function supprimerPlage(x) {
  pointage.value.supprimer(x.id, `Plage ${x.debut.slice(11, 16)}–${x.fin.slice(11, 16)} de ${nom(x.personneId)} supprimée`)
}
const lendemain = (x) => x.fin.slice(0, 10) !== x.debut.slice(0, 10)
const fmtEcart = (h) => (Math.abs(h) < 1 / 120 ? '=' : (h > 0 ? '+' : '−') + fmtH(Math.abs(h)))
const classeEcart = (h) => (h === null || Math.abs(h) < 1 / 120 ? '' : h > 0 ? 'plus' : 'moins')

// --- Contrôles sur les heures réelles (tous projets, embauchés) ---
const controles = computed(() => {
  const local = { rev: 0, items: versEvenements(plages.value) }
  const sources = agregePointage.sources.map((s) =>
    s.cle === props.projet.id ? { ...s, statut: props.projet.statut, doc: local } : { ...s, doc: { items: versEvenements(s.doc.items || []) } },
  )
  if (!sources.some((s) => s.cle === props.projet.id)) sources.push({ cle: props.projet.id, nom: props.projet.nom, statut: props.projet.statut, doc: local })
  return calculerControles(sources, { embauches: ensembleEmbauches(agrege.equipes, equipe.value.etat.doc.items) })
})
const alertes = computed(() => {
  const c = controles.value
  const ici = (x) => x.s.cle === props.projet.id
  const out = []
  for (const k of c.conflits.filter((k) => ici(k.a) || ici(k.b))) {
    const moi = ici(k.a) ? k.a : k.b
    const autre = ici(k.a) ? k.b : k.a
    out.push({ niveau: 'rouge', pid: k.pid, jour: jourDe(moi.e), texte: `${nom(k.pid)} : deux plages se chevauchent${autre.s.cle !== props.projet.id ? ' (avec ' + autre.s.nom + ')' : ''}` })
  }
  for (const d of c.duree.filter((d) => d.items.some(ici))) {
    out.push({ niveau: niveauDuree(d.heures), pid: d.pid, jour: d.jour, texte: `${nom(d.pid)} : ${fmtH(d.heures)} réellement travaillées (max ${state.config.regles.dureeMaxJourHeures} h)` })
  }
  for (const r of c.repos.filter((r) => r.items.some(ici))) {
    out.push({ niveau: 'orange', pid: r.pid, jour: isoLocal(r.deb), texte: `${nom(r.pid)} : amplitude réelle de ${fmtH(r.amplitude)}, repos de ${state.config.regles.reposQuotidienHeures} h non respecté` })
  }
  for (const d of (c.dureeDerogation || []).filter((d) => d.items.some(ici))) {
    out.push({ niveau: 'info', pid: d.pid, jour: d.jour, texte: `${nom(d.pid)} : ${fmtH(d.heures)} réellement travaillées, durée portée à ${state.config.regles.dureeMaxDerogationHeures} h` })
  }
  for (const r of (c.reposReduit || []).filter((r) => r.items.some(ici))) {
    out.push({ niveau: 'info', pid: r.pid, jour: isoLocal(r.deb), texte: `${nom(r.pid)} : repos réduit (amplitude réelle ${fmtH(r.amplitude)}), ${fmtH(r.recuperer)} à récupérer` })
  }
  return out.sort((a, b) => a.jour.localeCompare(b.jour))
})
const alertesDuJour = computed(() => new Set(alertes.value.filter((a) => a.jour === jour.value && a.niveau !== 'info').map((a) => a.pid)))
const joursAlerte = computed(() => new Set(alertes.value.filter((a) => a.niveau !== 'info').map((a) => a.jour)))

// --- Récapitulatif du projet ---
const recap = computed(() => {
  const m = new Map()
  const ligne = (pid) => m.get(pid) || m.set(pid, { pid, prevu: 0, reel: 0, prevuPointe: 0, jours: 0, aPointer: 0 }).get(pid)
  for (const pid of idsEquipe.value) ligne(pid)
  for (const x of prevu.value.values()) {
    const r = ligne(x.pid)
    r.prevu += x.h
    if (reelParCle.value.has(x.pid + '|' + x.jour)) r.prevuPointe += x.h
    else if (x.jour <= aujourdhui) r.aPointer++
  }
  for (const [k, l] of reelParCle.value) {
    const r = ligne(k.split('|')[0])
    r.reel += totalReel(l)
    r.jours++
  }
  return [...m.values()].sort((a, b) => trierParNom(a.pid, b.pid))
})
const totaux = computed(() => recap.value.reduce((t, r) => ({ prevu: t.prevu + r.prevu, reel: t.reel + r.reel, prevuPointe: t.prevuPointe + r.prevuPointe }), { prevu: 0, reel: 0, prevuPointe: 0 }))

// Heures pointées sur l'iPhone (app RGtool Jour J, fichier reçu par AirDrop) ; la main courante suit
async function importerIphone(ev) {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  try {
    const d = await lireRetourIphone(f)
    if (d.projet?.id && d.projet.id !== props.projet.id && !confirm(`Ce fichier concerne « ${d.projet.nom} », pas « ${props.projet.nom} ». L'importer ici quand même ?`)) return
    toast(resumeImport(await importerRetourIphone(props.projet.id, d)))
    if (d.jour) jour.value = d.jour
  } catch (e) {
    toast(e.message, 'erreur')
  }
}

function exporter() {
  if (!plages.value.length) return toast('Aucune heure pointée à exporter.', 'erreur')
  const contenu = csvPointage(props.projet.nom, reelParCle.value, prevu.value, personnes.etat.doc.items, (pid) => affectation(pid)?.fonction || '')
  telecharger(`heures-reelles-${nomFichier(props.projet.nom)}.csv`, contenu, 'text/csv')
}
</script>

<template>
  <div class="pointage">
    <div class="barre-outils no-print">
      <select v-model="jour" aria-label="Jour" class="choix-jour">
        <option v-if="!jours.length" value="">Aucun jour à pointer</option>
        <option v-if="jour && !jours.some((j) => j.jour === jour)" :value="jour">{{ libJour(jour) }} — hors planning</option>
        <option v-for="j in jours" :key="j.jour" :value="j.jour">
          {{ libJour(j.jour) }}{{ j.etat === 'fait' ? ' ✓' : j.etat === 'retard' ? ` — ${j.aPointer} à pointer` : '' }}{{ joursAlerte.has(j.jour) ? ' ⚠' : '' }}
        </option>
      </select>
      <input type="date" v-model="jour" aria-label="Autre jour" class="autre-jour" title="Pointer un jour hors planning" />
      <button class="btn" :disabled="!lignesJour.some((l) => !l.reel.length && l.prevu)" title="Crée les plages d'après le planning pour les personnes non pointées" @click="reprendreJournee">Reprendre le prévu</button>
      <label class="btn fichier-iphone" title="Fichier envoyé par l'app mobile RGtool Jour J (menu ⋯ → Sync), reçu par AirDrop : heures et main courante">📱 Importer depuis le téléphone<input type="file" accept=".json,application/json" @change="importerIphone" /></label>
      <button class="btn" title="Heures réelles par personne et par jour, pour Excel ou Numbers" @click="exporter">Heures réelles (CSV)</button>
      <span v-if="joursEnRetard" class="small retard">{{ joursEnRetard }} jour(s) passé(s) à pointer</span>
    </div>

    <p class="small muted rappel">Heures réellement travaillées par le personnel que vous salariez (onglet Équipe), comparées au planning. Les repas du planning ne comptent pas ; saisissez les pauses en minutes. Une heure de fin avant le début = le lendemain.</p>

    <div v-if="alertes.length" class="panneau alertes">
      <h3>Contrôles sur le réel <span class="muted">({{ alertes.length }})</span></h3>
      <button v-for="(a, i) in alertes" :key="i" class="alerte" @click="jour = a.jour">
        <span class="ico" :class="a.niveau">!</span>{{ libJour(a.jour) }} — {{ a.texte }}
      </button>
    </div>

    <div v-if="equipe.etat.charge && !idsEquipe.size" class="panneau vide">
      <p>Personne dans l'équipe embauchée de ce projet.</p>
      <p class="small">Le pointage concerne les personnes de l'onglet <router-link :to="`/projets/${projet.id}/equipe`">Équipe</router-link>.</p>
    </div>

    <div v-else-if="jour" class="panneau tableau">
      <h2>{{ libJour(jour, true) }}</h2>
      <p v-if="!lignesJour.length" class="muted small">Personne dans l'équipe.</p>
      <table v-else class="liste">
        <thead>
          <tr><th>Personne</th><th>Prévu</th><th>Réel</th><th class="droite">Prévu</th><th class="droite">Réel</th><th class="droite">Écart</th></tr>
        </thead>
        <tbody>
          <tr v-for="l in lignesJour" :key="l.pid" :class="{ libre: l.libre }">
            <td class="nom">
              <b>{{ nom(l.pid) }}</b>
              <div class="small muted">{{ affectation(l.pid)?.fonction }}</div>
              <div v-if="alertesDuJour.has(l.pid)" class="small alerte-ligne">⚠ voir contrôles</div>
            </td>
            <td class="prevu small">
              <div v-for="e in l.prevu?.evenements || []" :key="e.id">{{ fmtHeureCourt(e.debut) }}–{{ fmtHeureCourt(e.fin) }} <span class="muted">{{ e.titre || e.type }}</span></div>
              <span v-if="!l.prevu" class="muted">Non convoqué ce jour</span>
            </td>
            <td class="reel">
              <div v-for="x in l.reel" :key="x.id" class="plage">
                <input type="time" :value="x.debut.slice(11, 16)" aria-label="Début" @change="majDebut(x, $event.target.value)" />
                <span>–</span>
                <input type="time" :value="x.fin.slice(11, 16)" aria-label="Fin" @change="majFin(x, $event.target.value)" />
                <span v-if="lendemain(x)" class="small muted" title="Fin le lendemain">+1</span>
                <button class="btn suppr-plage" title="Supprimer cette plage (pointage fait par erreur)" aria-label="Supprimer la plage" @click="supprimerPlage(x)">✕</button>
                <label class="pause" title="Pause non travaillée (minutes)">
                  <input type="number" min="0" step="5" :value="x.pauseMin || 0" aria-label="Pause en minutes" @change="majChamp(x, 'pauseMin', $event.target.value)" />
                  <span class="small muted">min</span>
                </label>
                <input :value="x.note" placeholder="Note" class="note" aria-label="Note" @change="majChamp(x, 'note', $event.target.value)" />
              </div>
              <div class="ajouts">
                <button v-if="!l.reel.length && l.prevu" class="btn discret ajout" title="Pointer cette personne d'après le planning" @click="reprendrePrevu(l)">= prévu</button>
                <button class="btn discret ajout" @click="ajouterPlage(l.pid)">+ plage</button>
              </div>
            </td>
            <td class="droite nowrap">{{ l.prevu ? fmtH(l.hPrevu) : '—' }}</td>
            <td class="droite nowrap"><b v-if="l.reel.length">{{ fmtH(l.hReel) }}</b><span v-else class="muted">—</span></td>
            <td class="droite nowrap ecart" :class="classeEcart(l.ecart)">{{ l.ecart === null ? '' : fmtEcart(l.ecart) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="recap.length" class="panneau tableau">
      <h2>Récapitulatif du projet</h2>
      <table class="liste">
        <thead>
          <tr><th>Personne</th><th class="droite">Prévu</th><th class="droite">Jours pointés</th><th class="droite">Réel</th><th class="droite" title="Réel − prévu, sur les jours pointés">Écart</th><th>À pointer</th></tr>
        </thead>
        <tbody>
          <tr v-for="r in recap" :key="r.pid">
            <td><b>{{ nom(r.pid) }}</b> <span class="small muted">{{ affectation(r.pid)?.fonction }}</span></td>
            <td class="droite">{{ fmtH(r.prevu) }}</td>
            <td class="droite">{{ r.jours }}</td>
            <td class="droite"><b>{{ r.jours ? fmtH(r.reel) : '—' }}</b></td>
            <td class="droite ecart" :class="r.jours ? classeEcart(r.reel - r.prevuPointe) : ''">{{ r.jours ? fmtEcart(r.reel - r.prevuPointe) : '' }}</td>
            <td><span v-if="r.aPointer" class="retard small">{{ r.aPointer }} jour(s)</span></td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td class="muted small">{{ recap.length }} personne(s)</td>
            <td class="droite"><b>{{ fmtH(totaux.prevu) }}</b></td>
            <td></td>
            <td class="droite"><b>{{ fmtH(totaux.reel) }}</b></td>
            <td class="droite ecart" :class="classeEcart(totaux.reel - totaux.prevuPointe)">{{ fmtEcart(totaux.reel - totaux.prevuPointe) }}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>
      <p class="small muted">Suivi des heures, pas un calcul de paie : les majorations (nuit, dimanche, heures supplémentaires) restent à appliquer selon la convention.</p>
    </div>
  </div>
</template>

<style scoped>
.fichier-iphone { position: relative; overflow: hidden; cursor: pointer; }
.fichier-iphone input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.barre-outils { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
.choix-jour { width: auto; min-width: 260px; }
.autre-jour { width: 150px; }
.rappel { margin: 0 4px 14px; }
.retard { color: var(--err); font-weight: 600; }
.alertes { padding: 10px 14px; margin-bottom: 14px; border-color: #e7c07a; }
.alertes h3 { margin: 0 0 6px; }
.alerte { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; background: none; border: 0; padding: 5px 0; font: inherit; color: inherit; cursor: pointer; }
.alerte:hover { color: var(--accent); }
.ico { width: 18px; height: 18px; border-radius: 50%; display: inline-grid; place-items: center; font-size: 11px; font-weight: 800; color: #fff; flex: none; }
.ico.rouge { background: var(--err); }
.ico.orange { background: var(--warn); }
.ico.info { background: var(--muted); }
.tableau { padding: 14px 16px; overflow-x: auto; margin-bottom: 14px; }
.tableau h2 { margin-bottom: 8px; }
table.liste td { vertical-align: top; padding: 8px 8px 8px 0; }
table.liste th { padding: 6px 8px 6px 0; }
.nom { min-width: 150px; }
.alerte-ligne { color: var(--warn); }
.prevu { min-width: 170px; line-height: 1.7; }
.plage { display: flex; align-items: center; gap: 5px; margin-bottom: 4px; flex-wrap: wrap; }
.suppr-plage { color: var(--err); border-color: var(--err); padding: 3px 8px; font-weight: 700; }
.suppr-plage:hover { background: var(--err); color: #fff; }
.plage input[type='time'] { width: 104px; padding: 5px 6px; }
.pause { display: inline-flex; align-items: center; gap: 3px; }
.pause input { width: 62px; padding: 5px 6px; }
.note { width: 150px; min-width: 90px; flex: 1 1 120px; padding: 5px 8px; }
.ajouts { display: flex; gap: 4px; }
.ajouts .btn { font-size: 12.5px; padding: 3px 8px; }
.droite { text-align: right; }
.nowrap { white-space: nowrap; }
.ecart.plus { color: var(--warn); font-weight: 600; }
.ecart.moins { color: var(--ok); }
tr.libre td { padding-top: 4px; padding-bottom: 4px; }
tr.libre b, tr.libre .prevu { color: var(--muted); }
tfoot td { border-bottom: 0; padding-top: 10px; }
</style>
