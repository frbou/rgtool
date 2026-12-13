<script setup>
import { ref as refAccueil } from 'vue'
const mobileAccueil = refAccueil(false) // premier lancement avec licence active : QR de l'app mobile
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { state, STATUT_CLASSES, formatPeriode, isoLocal, ajouterJours } from '../state.js'
import NouveauProjet from '../components/NouveauProjet.vue'
import PremierLancement from '../components/PremierLancement.vue'
import QrTelephone from '../components/QrTelephone.vue'
import TacheLigne from '../components/TacheLigne.vue'
import { toutes, grouper, chargerTaches } from '../taches.js'
import { agregePlanning, chargerPlanningsAgreges, calculerControles, fmtH, isoMinute, ensembleEmbauches, fmtHeureCourt } from '../planning.js'
import { api } from '../api.js'
import { agrege, chargerEquipesAgregees, alerteAdmin, alertesHabilitations, personnes, nomComplet, nomStructure, trouverSpectacle, structures } from '../annuaire.js'
import { onMounted } from 'vue'
import { postesARappeler } from '../postes.js'
import { relancesAFaire, echeancesProches } from '../bureau.js'
import { intermittence, aemManquantes, alerteSeuil } from '../intermittence.js'
import { chargerPointagesAgreges } from '../pointage.js'
import { agenda, couleurAgenda, externe, chargerExterne, calendrierDe, calendriersConfigures } from '../agenda.js'

const progAgregee = ref([])

// Agenda personnel : rendez-vous d'aujourd'hui et des 7 prochains jours
const rdvProchains = computed(() => {
  const auj = isoLocal()
  const limite = ajouterJours(auj, 7)
  const cals = new Set(calendriersConfigures().map((c) => c.id))
  return [...agenda.etat.doc.items, ...externe.items.filter((x) => cals.has(x.calId))]
    .filter((r) => r.fin.slice(0, 10) >= auj && r.debut.slice(0, 10) <= limite)
    .sort((a, b) => a.debut.localeCompare(b.debut))
    .slice(0, 8)
})
const quandRdv = (r) => {
  const j = r.debut.slice(0, 10) === isoLocal() ? "Aujourd'hui" : new Date(r.debut.slice(0, 10) + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
  return r.journee ? j : `${j}, ${fmtHeureCourt(r.debut)}`
}
onMounted(() =>
  Promise.all([
    chargerTaches(),
    agenda.charger(),
    calendriersConfigures().length ? chargerExterne().catch(() => null) : null,
    chargerEquipesAgregees(),
    chargerPlanningsAgreges(),
    intermittence.charger().catch(() => null),
    chargerPointagesAgreges(),
    api.agrege('programmation').then((r) => (progAgregee.value = r)),
  ]),
)

const route = useRoute()
const router = useRouter()
const creation = ref(false)
const voirArchives = computed({
  get: () => route.query.archives === '1',
  set: (v) => router.replace({ query: v ? { archives: '1' } : {} }),
})

const aujourdhui = isoLocal()

const projets = computed(() =>
  state.projets
    .filter((p) => voirArchives.value || p.statut !== 'Archivé')
    .slice()
    .sort((a, b) => (a.debut || '9999').localeCompare(b.debut || '9999')),
)

const compteurs = computed(() => {
  const c = { 'En cours': 0, Confirmé: 0, Option: 0 }
  for (const p of state.projets) if (p.statut in c) c[p.statut]++
  return c
})

const prochain = computed(() =>
  state.projets
    .filter((p) => p.statut !== 'Archivé' && p.statut !== 'Terminé' && p.debut && p.debut >= aujourdhui)
    .sort((a, b) => a.debut.localeCompare(b.debut))[0],
)

// Tâches à traiter : en retard, aujourd'hui, 7 prochains jours (projets actifs)
const g = computed(() => grouper(toutes.value.filter((x) => x.s.statut !== 'Archivé')))
const aTraiter = computed(() => [...g.value.retard, ...g.value.aujourdhui, ...g.value.semaine])

// Alertes administratives : contrat / DPAE en attente sur les projets actifs
const alertesAdmin = computed(() => {
  const out = []
  for (const s of agrege.equipes) {
    if (s.statut === 'Archivé' || s.statut === 'Terminé') continue
    const projet = { debut: s.debut, fin: s.fin }
    for (const a of s.doc.items || []) {
      const al = alerteAdmin(a, projet)
      if (al) out.push({ s, a, al, p: personnes.trouver(a.personneId) })
    }
  }
  return out
})
// Contrôles de planning à venir (conflits, durée, repos)
const alertesPlanning = computed(() => {
  const auj = isoLocal()
  const c = calculerControles(agregePlanning.sources, { embauches: ensembleEmbauches(agrege.equipes) })
  const nom = (pid) => nomComplet(personnes.trouver(pid))
  const out = []
  for (const k of c.conflits) if (k.a.e.fin.slice(0, 10) >= auj) out.push({ rouge: true, date: k.a.e.debut, texte: `${nom(k.pid)} — conflit « ${k.a.e.titre} » / « ${k.b.e.titre} »`, x: k.a })
  for (const d of c.duree) if (d.jour >= auj) out.push({ date: d.jour, texte: `${nom(d.pid)} — ${fmtH(d.heures)} de travail le ${fmtDate(d.jour)}`, x: d.items[0] })
  for (const r of c.repos) if (isoMinute(r.fin).slice(0, 10) >= auj) out.push({ date: isoMinute(r.deb), texte: `${nom(r.pid)} — repos quotidien insuffisant (amplitude ${fmtH(r.amplitude)})`, x: r.items[0] })
  return out.sort((a, b) => a.date.localeCompare(b.date))
})

// Contrats de spectacles non signés à l'approche de la première représentation
// Rappel : postes non nominatifs encore libres à l'approche de l'événement
const alertesPostes = computed(() => postesARappeler(agregePlanning.sources))
// Bureau : relances de pistes (3 jours) et échéances administratives (14 jours)
const alertesRelances = computed(() => relancesAFaire(3))
const alertesEcheances = computed(() => echeancesProches(14))
const toutesAlertes = ref(false)
// Nombre d'alertes affichées dans « À traiter maintenant »
const nbAlertes = computed(() =>
  alertesAdmin.value.length + alertesHabilitations.value.length + Math.min(alertesPlanning.value.length, 6) + alertesContrats.value.length +
  alertesPostes.value.length + alertesRelances.value.length + alertesEcheances.value.length + (aemManquantes.value.length ? 1 : 0) + (alerteSeuil.value ? 1 : 0),
)

const alertesContrats = computed(() => {
  const limite = ajouterJours(isoLocal(), state.config?.regles?.alerteContratCessionJours ?? 30)
  const auj = isoLocal()
  const out = []
  for (const src of progAgregee.value) {
    if (src.statut === 'Archivé' || src.statut === 'Terminé') continue
    const evts = agregePlanning.sources.find((x) => x.cle === src.cle)?.doc.items || []
    for (const x of src.doc.items || []) {
      if (['Signé', 'Facturé', 'Payé', 'Annulé'].includes(x.statut)) continue
      const d = evts.filter((e) => e.spectacleId === x.spectacleId && e.type === 'Représentation').map((e) => e.debut.slice(0, 10)).sort()[0]
      if (!d || d > limite || d < auj) continue
      const t = trouverSpectacle(x.spectacleId)
      out.push({ src, x, d, titre: t?.sp.titre || 'Spectacle', cie: t?.st.nom || structures.trouver(x.structureId)?.nom || '' })
    }
  }
  return out.sort((a, b) => a.d.localeCompare(b.d))
})

const fmtDate = (d) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })

function joursAvant(date) {
  const ms = new Date(date + 'T12:00') - new Date(aujourdhui + 'T12:00')
  return Math.round(ms / 86400000)
}
</script>

<template>
  <PremierLancement v-if="state.config && !state.config.identite?.nom" @termine="(r) => (mobileAccueil = r.licence)" />
  <QrTelephone v-if="mobileAccueil" accueil @fermer="mobileAccueil = false" />
  <div class="entete">
    <div>
      <h1>Tableau de bord</h1>
      <p class="muted">{{ new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) }}</p>
      <p class="compteurs small">
        <span><b>{{ compteurs['En cours'] }}</b> en cours</span>
        <span><b>{{ compteurs['Confirmé'] }}</b> confirmé(s)</span>
        <span><b>{{ compteurs['Option'] }}</b> en option</span>
        <router-link v-if="prochain" :to="`/projets/${prochain.id}`"><b class="accent">J–{{ joursAvant(prochain.debut) }}</b> {{ prochain.nom }}</router-link>
      </p>
    </div>
    <button class="btn primaire" @click="creation = true">+ Nouveau projet</button>
  </div>

  <template v-if="alertesAdmin.length || alertesHabilitations.length || alertesPlanning.length || alertesContrats.length || alertesPostes.length || alertesRelances.length || alertesEcheances.length || aemManquantes.length || alerteSeuil">
    <div class="titre-liste"><h2>À traiter maintenant <span class="nb-alertes">{{ nbAlertes }}</span></h2></div>
    <div class="panneau alertes" :class="{ replie: !toutesAlertes && nbAlertes > 8 }">
      <router-link v-if="alerteSeuil" to="/bureau/intermittence" class="alerte">
        <span class="ico" :class="alerteSeuil.restant <= 30 ? 'rouge' : 'orange'">⏳</span>
        <span><b>Intermittence : il manque {{ fmtH(Math.ceil(alerteSeuil.manque)) }}</b> pour les 507 h avant la date anniversaire ({{ fmtDate(alerteSeuil.da) }}, dans {{ alerteSeuil.restant }} j)</span>
        <span class="small muted">Bureau</span>
      </router-link>
      <router-link v-if="aemManquantes.length" to="/bureau/intermittence" class="alerte">
        <span class="ico orange">📄</span>
        <span><b>{{ aemManquantes.length }} attestation(s) employeur (AEM) à réclamer</b> — {{ aemManquantes.slice(0, 3).map((x) => x.employeur || 'sans employeur').join(', ') }}{{ aemManquantes.length > 3 ? '…' : '' }}</span>
        <span class="small muted">Bureau · Intermittence</span>
      </router-link>
      <router-link v-for="e in alertesEcheances" :key="'ech' + e.id" to="/bureau/admin" class="alerte">
        <span class="ico" :class="e.date <= aujourdhui ? 'rouge' : 'orange'">!</span>
        <span><b>{{ e.titre }}</b> — échéance {{ e.date < aujourdhui ? 'dépassée depuis le' : 'le' }} {{ fmtDate(e.date) }}</span>
        <span class="small muted">Bureau</span>
      </router-link>
      <router-link v-for="o in alertesRelances" :key="'opp' + o.id" :to="{ path: '/bureau/prospection', query: { piste: o.id } }" class="alerte">
        <span class="ico" :class="o.relance <= aujourdhui ? 'rouge' : 'orange'">⏰</span>
        <span><b>Relancer : {{ o.titre }}</b><template v-if="o.prochaineAction"> — {{ o.prochaineAction }}</template> ({{ fmtDate(o.relance) }})</span>
        <span class="small muted">Bureau · {{ o.type }}</span>
      </router-link>
      <router-link v-for="x in alertesPostes" :key="'pst' + x.s.cle + x.e.id" :to="`/projets/${x.s.cle}/affectations`" class="alerte">
        <span class="ico orange">!</span>
        <span><b>{{ x.libres.length }} poste(s) à pourvoir</b> — {{ x.e.titre || x.e.type }} le {{ fmtDate(x.jour) }} : {{ [...new Set(x.libres.map((p) => p.fonction))].join(', ') }}</span>
        <span class="small muted">{{ x.s.nom }}</span>
      </router-link>
      <router-link v-for="a in alertesContrats" :key="a.src.cle + a.x.id" :to="`/projets/${a.src.cle}/programmation`" class="alerte">
        <span class="ico rouge">!</span>
        <span><b>{{ a.titre }}</b> ({{ a.cie }}) — contrat {{ a.x.typeContrat.toLowerCase() }} « {{ a.x.statut }} », représentation le {{ fmtDate(a.d) }}</span>
        <span class="small muted">{{ a.src.nom }}</span>
      </router-link>
      <router-link v-for="(x, i) in alertesPlanning.slice(0, 5)" :key="'pl' + i" :to="{ path: `/projets/${x.x.s.cle}/planning`, query: { evt: x.x.e.id } }" class="alerte">
        <span class="ico" :class="x.rouge ? 'rouge' : 'orange'">!</span>
        <span><b>{{ x.texte.split(' — ')[0] }}</b> — {{ x.texte.split(' — ')[1] }}</span>
        <span class="small muted">{{ x.x.s.nom }}</span>
      </router-link>
      <router-link v-if="alertesPlanning.length > 5" to="/planning" class="alerte small muted">+ {{ alertesPlanning.length - 5 }} autre(s) contrôle(s) de planning</router-link>
      <router-link v-for="x in alertesAdmin" :key="x.s.cle + x.a.id" :to="`/projets/${x.s.cle}/equipe`" class="alerte">
        <span class="ico" :class="x.al.retard ? 'rouge' : 'orange'">!</span>
        <span><b>{{ nomComplet(x.p) }}</b> — {{ x.al.manque.join(' et ') }} en attente</span>
        <span class="small muted">{{ x.s.nom }}</span>
      </router-link>
      <router-link v-for="x in alertesHabilitations" :key="x.personne.id + x.habilitation.type + x.habilitation.expiration" :to="`/annuaire/${x.personne.id}`" class="alerte">
        <span class="ico" :class="x.etat === 'expiree' ? 'rouge' : 'orange'">⚠</span>
        <span><b>{{ nomComplet(x.personne) }}</b> — {{ x.habilitation.type }} {{ x.etat === 'expiree' ? 'expirée le' : 'expire le' }} {{ fmtDate(x.habilitation.expiration) }}</span>
        <span class="small muted">Répertoire</span>
      </router-link>
      <button v-if="nbAlertes > 8" class="btn discret voir-tout" @click="toutesAlertes = !toutesAlertes">{{ toutesAlertes ? 'Réduire' : `Voir les ${nbAlertes} alertes` }}</button>
    </div>
  </template>
  <div v-else class="panneau calme small"><span class="ico vert">✓</span> Rien d'urgent : aucune alerte de planning, d'équipe, d'habilitation ni d'administratif.</div>

  <template v-if="rdvProchains.length">
    <div class="titre-liste taches-titre">
      <h2>Agenda</h2>
      <router-link to="/agenda" class="small">Tout l'agenda →</router-link>
    </div>
    <div class="panneau rdv-liste">
      <router-link v-for="r in rdvProchains" :key="(r.calId || '') + r.id" :to="r.calId ? '/agenda' : { path: '/agenda', query: { evt: r.id } }" class="rdv">
        <i :style="{ background: r.calId ? calendrierDe(r.calId)?.couleur : couleurAgenda(r.type) }"></i>
        <b>{{ quandRdv(r) }}</b>
        <span>{{ r.titre || r.type }}</span>
      </router-link>
    </div>
  </template>

  <div class="titre-liste taches-titre">
    <h2>À faire cette semaine</h2>
    <router-link to="/taches" class="small muted">Toute la to-do →</router-link>
  </div>
  <div class="panneau taches">
    <div class="resume small">
      <span :class="{ alerte: g.retard.length }"><b>{{ g.retard.length }}</b> en retard</span>
      <span><b>{{ g.aujourdhui.length }}</b> aujourd'hui</span>
      <span><b>{{ g.semaine.length }}</b> dans les 7 jours</span>
    </div>
    <p v-if="!aTraiter.length" class="muted small rien">Rien d'urgent.</p>
    <TacheLigne v-for="x in aTraiter.slice(0, 10)" :key="x.t.id" :x="x" afficher-source />
    <router-link v-if="aTraiter.length > 10" to="/taches" class="small muted plus">+ {{ aTraiter.length - 10 }} autres</router-link>
  </div>

  <div class="titre-liste taches-titre">
    <h2>Projets</h2>
    <label class="bascule small"><input type="checkbox" v-model="voirArchives" /> Afficher les archivés</label>
  </div>

  <div v-if="!projets.length" class="panneau vide">
    <p>Aucun projet pour l'instant.</p>
    <button class="btn primaire" @click="creation = true">Créer le premier projet</button>
  </div>

  <div class="cartes">
    <router-link v-for="p in projets" :key="p.id" :to="`/projets/${p.id}`" class="panneau carte" :class="{ archive: p.statut === 'Archivé' }">
      <div class="bande" :style="{ background: p.couleur }"></div>
      <div class="haut">
        <span class="statut" :class="STATUT_CLASSES[p.statut]">{{ p.statut }}</span>
      </div>
      <h3>{{ p.nom }}</h3>
      <div class="muted small">{{ (p.structures || []).map(nomStructure).join(', ') || p.structure || 'Structure non renseignée' }}</div>
      <div class="periode small">{{ formatPeriode(p.debut, p.fin) }}</div>
    </router-link>
  </div>


  <NouveauProjet v-if="creation" @fermer="creation = false" />
</template>

<style scoped>
.rdv-liste { padding: 4px 14px; margin-bottom: 8px; }
.rdv { display: flex; gap: 10px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--line); text-decoration: none; color: inherit; }
.rdv:last-child { border-bottom: 0; }
.rdv:hover span { color: var(--accent); }
.rdv i { width: 9px; height: 9px; border-radius: 3px; flex: none; }
.rdv b { min-width: 170px; font-weight: 600; white-space: nowrap; }
.entete { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 20px; }
.entete p { margin: 4px 0 0; text-transform: capitalize; }
.compteurs { display: flex; gap: 16px; flex-wrap: wrap; margin: 6px 0 0; color: var(--muted); text-transform: none !important; }
.compteurs b { color: var(--ink); }
.compteurs a { color: var(--muted); text-decoration: none; }
.compteurs a:hover { color: var(--accent); }
.compteurs .accent { color: var(--accent); }
.nb-alertes { font-size: 12px; background: var(--err); color: #fff; border-radius: 99px; padding: 1px 8px; margin-left: 6px; vertical-align: 2px; }
.calme { display: flex; align-items: center; gap: 10px; padding: 10px 14px; color: var(--muted); }
.ico.vert { background: var(--ok); }
.alertes { margin-bottom: 4px; }
.alertes.replie .alerte:nth-of-type(n + 9) { display: none; }
.voir-tout { margin: 4px 0; }
.chiffre { display: flex; flex-direction: column; padding: 14px 18px; }
.chiffre b { font-size: 26px; line-height: 1.1; }
.chiffre span { color: var(--muted); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.prochain b { color: var(--accent); }
.titre-liste { display: flex; justify-content: space-between; align-items: baseline; }
.bascule { display: flex; align-items: center; gap: 6px; color: var(--muted); cursor: pointer; }
.bascule input { width: auto; }
.cartes { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 14px; }
.carte { position: relative; overflow: hidden; text-decoration: none; padding-top: 22px; transition: transform 0.1s, border-color 0.1s; }
.carte:hover { border-color: var(--muted); transform: translateY(-1px); }
.carte.archive { opacity: 0.6; }
.bande { position: absolute; left: 0; right: 0; top: 0; height: 5px; }
.haut { margin-bottom: 8px; }
.carte h3 { font-size: 15.5px; margin: 0 0 2px; }
.periode { margin-top: 12px; font-weight: 500; }
.taches-titre { margin-top: 28px; }
.taches { padding: 10px 14px; }
.resume { display: flex; gap: 18px; color: var(--muted); padding: 4px 8px 10px; border-bottom: 1px solid var(--line); }
.resume b { color: var(--ink); font-size: 15px; margin-right: 3px; }
.resume .alerte, .resume .alerte b { color: var(--err); }
.rien { padding: 8px; margin: 0; }
.plus { display: block; padding: 8px; }
.a-venir { margin-top: 18px; }
.alertes { padding: 6px 14px; }
.alerte { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--line); text-decoration: none; }
.alerte:last-child { border-bottom: 0; }
.alerte > span:nth-child(2) { flex: 1; }
.ico { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; font-weight: 800; color: #fff; flex: none; }
.ico.rouge { background: var(--err); }
.ico.orange { background: var(--warn); }
@media (max-width: 800px) { .chiffres { grid-template-columns: 1fr 1fr; } }
</style>
