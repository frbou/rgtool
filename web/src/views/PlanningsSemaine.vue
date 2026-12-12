<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { state, isoLocal, ajouterJours, toast, marquerEcriture } from '../state.js'
import { api } from '../api.js'
import { personnes, nomComplet, lieux, agrege, chargerEquipesAgregees } from '../annuaire.js'
import { agregePlanning, chargerPlanningsAgreges, horsTravail, heures, fmtH, fmtHeureCourt, fmtFinCourt, nomLieuEvenement, ensembleEmbauches } from '../planning.js'
import { lundiDe, numeroSemaine, fmtJourLong, fmtJourCourt, convocations } from '../heures.js'
import { ics, telecharger, nomFichier } from '../exports.js'

// Planning de la semaine de chaque personne, tous projets confondus, prêt à
// envoyer : e-mail pré-rempli (app Mail), texte à copier (SMS, WhatsApp),
// agenda .ics à joindre, ou impression (une page par personne → PDF).
const route = useRoute()
const router = useRouter()
const charge = ref(false)
onMounted(async () => {
  await Promise.all([
    chargerPlanningsAgreges(), chargerEquipesAgregees(),
    personnes.etat.charge ? null : personnes.charger(), lieux.etat.charge ? null : lieux.charger(),
  ])
  charge.value = true
})

const lundi = computed({
  get: () => lundiDe(route.query.du || isoLocal()),
  set: (v) => router.replace({ query: { ...route.query, du: v } }),
})
const dimanche = computed(() => ajouterJours(lundi.value, 6))
const libelleSemaine = computed(() => `du ${fmtJourLong(lundi.value).toLowerCase()} au ${fmtJourLong(dimanche.value).toLowerCase()}`)
const accueillis = ref(false)
const prepares = ref(new Set()) // personnes dont le planning a été envoyé / copié (pour cette session)
const seul = ref(null) // impression d'une seule personne

// --- Personnes convoquées dans la semaine ---
const embauches = computed(() => ensembleEmbauches(agrege.equipes))
const fiches = computed(() => {
  const ids = new Set()
  for (const s of agregePlanning.sources) {
    if (s.statut === 'Archivé') continue
    for (const e of s.doc.items || []) {
      const j = e.debut?.slice(0, 10)
      if (j && j >= lundi.value && j <= dimanche.value) for (const pid of e.convoques || []) ids.add(pid)
    }
  }
  return [...ids]
    .filter((pid) => personnes.trouver(pid) && (accueillis.value || embauches.value.has(pid)))
    .map((pid) => {
      const p = personnes.trouver(pid)
      const liste = convocations(agregePlanning.sources, pid, lundi.value, dimanche.value)
      const jours = []
      for (const x of liste) {
        const j = x.e.debut.slice(0, 10)
        if (!jours.length || jours.at(-1).jour !== j) jours.push({ jour: j, items: [] })
        jours.at(-1).items.push(x)
      }
      const total = liste.filter((x) => !horsTravail(x.e)).reduce((s, x) => s + heures(x.e.debut, x.e.fin), 0)
      return { p, jours, liste, total, projets: [...new Set(liste.map((x) => x.s.nom))], embauche: embauches.value.has(pid) }
    })
    .sort((a, b) => nomComplet(a.p).localeCompare(nomComplet(b.p), 'fr'))
})

// --- Message d'accompagnement (enregistré dans les paramètres) ---
const MESSAGE_DEFAUT = "Bonjour {prénom},\n\nVoici ton planning pour la semaine {semaine}.\n\n{planning}\n\nN'hésite pas à m'appeler pour toute question.\nBonne semaine,\n\n{signature}"
const message = ref('')
const messageOuvert = ref(false)
watch(() => state.config, (c) => (message.value = c?.messages?.planningSemaine || MESSAGE_DEFAUT), { immediate: true })
async function enregistrerMessage() {
  try {
    const c = await api.saveConfig({ ...state.config, messages: { ...(state.config.messages || {}), planningSemaine: message.value } })
    state.config = c
    marquerEcriture()
    toast('Message enregistré')
  } catch (e) {
    toast(e.status === 409 ? 'Paramètres modifiés ailleurs : rechargez la page.' : e.message, 'erreur')
  }
}

const nomLieu = (id) => (id ? lieux.trouver(id)?.nom || '' : '')
const finTexte = (e) => fmtFinCourt(e.debut, e.fin)
function textePlanning(f) {
  const multi = f.projets.length > 1
  const blocs = f.jours.map((j) => {
    const lignes = j.items.map(({ e, s }) => {
      const quoi = [e.titre || e.type, multi ? s.nom : '', nomLieuEvenement(e)].filter(Boolean).join(' · ')
      return `  ${fmtHeureCourt(e.debut)} – ${finTexte(e)}  ${quoi}${e.notes ? '\n      ' + e.notes.replace(/\n/g, ' ') : ''}`
    })
    return `${fmtJourLong(j.jour)}\n${lignes.join('\n')}`
  })
  if (!multi && f.projets.length) blocs.unshift(`Projet : ${f.projets[0]}`)
  blocs.push(`Total : ${fmtH(f.total)} de travail (repas non compris).`)
  return blocs.join('\n\n')
}
function signature() {
  const id = state.config?.identite || {}
  return [id.nom, id.fonction, id.telephone, id.email].filter(Boolean).join('\n')
}
function texteComplet(f) {
  return message.value
    .replaceAll('{prénom}', f.p.prenom || nomComplet(f.p))
    .replaceAll('{prenom}', f.p.prenom || nomComplet(f.p))
    .replaceAll('{semaine}', libelleSemaine.value)
    .replaceAll('{planning}', textePlanning(f))
    .replaceAll('{signature}', signature())
}
const objet = () => `Planning semaine ${numeroSemaine(lundi.value)} (${fmtJourCourt(lundi.value)} – ${fmtJourCourt(dimanche.value)})`
const marquer = (f) => (prepares.value = new Set([...prepares.value, f.p.id]))

function envoyer(f) {
  if (!f.p.email) return toast(`Pas d'e-mail pour ${nomComplet(f.p)} : complétez sa fiche, ou utilisez « Copier ».`, 'erreur')
  const corps = texteComplet(f).replace(/\n/g, '\r\n')
  window.location.href = `mailto:${encodeURIComponent(f.p.email)}?subject=${encodeURIComponent(objet())}&body=${encodeURIComponent(corps)}`
  marquer(f)
}
async function copier(f) {
  try {
    await navigator.clipboard.writeText(texteComplet(f))
    toast(`Planning de ${nomComplet(f.p)} copié`)
    marquer(f)
  } catch {
    toast('Copie impossible : sélectionnez le texte à la main.', 'erreur')
  }
}
function agenda(f) {
  const evts = f.liste.map(({ e, s }) => ({ e, projet: { cle: s.cle, nom: s.nom } }))
  telecharger(`planning-${nomFichier(nomComplet(f.p))}-S${numeroSemaine(lundi.value)}.ics`, ics(`Planning ${nomComplet(f.p)}`, evts, personnes.etat.doc.items), 'text/calendar')
}
function imprimer(f) {
  seul.value = f ? f.p.id : null
  setTimeout(() => {
    window.print()
    seul.value = null
  }, 50)
}
</script>

<template>
  <div class="plannings">
    <div class="entete no-print">
      <div>
        <h1>Plannings individuels</h1>
        <p class="muted small">Le planning de la semaine de chaque personne, tous projets confondus, à envoyer par e-mail, SMS ou à imprimer.</p>
      </div>
      <button class="btn" :disabled="!fiches.length" @click="imprimer(null)">Imprimer tout / PDF</button>
    </div>

    <div class="barre-outils no-print">
      <button class="btn" aria-label="Semaine précédente" @click="lundi = ajouterJours(lundi, -7)">‹</button>
      <button class="btn" @click="lundi = lundiDe(isoLocal())">Cette semaine</button>
      <button class="btn" @click="lundi = ajouterJours(lundiDe(isoLocal()), 7)">Semaine prochaine</button>
      <button class="btn" aria-label="Semaine suivante" @click="lundi = ajouterJours(lundi, 7)">›</button>
      <b class="titre-periode">Semaine {{ numeroSemaine(lundi) }} — {{ libelleSemaine }}</b>
      <label class="small muted option"><input type="checkbox" v-model="accueillis" /> Inclure les personnes accueillies (compagnies)</label>
    </div>

    <details class="panneau message no-print" :open="messageOuvert" @toggle="messageOuvert = $event.target.open">
      <summary>Message d'accompagnement</summary>
      <p class="small muted">Balises remplacées pour chaque personne : <code>{prénom}</code>, <code>{semaine}</code>, <code>{planning}</code>, <code>{signature}</code> (vos coordonnées, dans Paramètres).</p>
      <textarea v-model="message" rows="9"></textarea>
      <div class="actions-msg">
        <button class="btn discret" @click="message = MESSAGE_DEFAUT">Texte par défaut</button>
        <button class="btn primaire" @click="enregistrerMessage">Enregistrer le message</button>
      </div>
    </details>

    <div v-if="charge && !fiches.length" class="panneau vide no-print">
      <p>Personne n'est convoqué cette semaine.</p>
      <p class="small">Les convocations viennent du planning des projets (hors projets archivés).</p>
    </div>

    <div class="cartes">
      <section v-for="f in fiches" :key="f.p.id" class="panneau carte" :class="{ cache: seul && seul !== f.p.id }">
        <div class="haut">
          <div>
            <h2>{{ nomComplet(f.p) }} <span v-if="prepares.has(f.p.id)" class="fait no-print">✓ préparé</span></h2>
            <div class="small muted">
              <template v-if="f.projets.length === 1">{{ f.projets[0] }} · </template>{{ f.p.email || 'pas d\'e-mail' }}<template v-if="f.p.telephone"> · {{ f.p.telephone }}</template>
              <template v-if="!f.embauche"> · accueilli(e)</template>
            </div>
          </div>
          <div class="boutons no-print">
            <button class="btn primaire" :disabled="!f.p.email" :title="f.p.email ? 'Ouvre Mail avec le message prêt' : 'Pas d\'e-mail dans la fiche'" @click="envoyer(f)">Envoyer</button>
            <button class="btn" title="Copier le texte (SMS, WhatsApp…)" @click="copier(f)">Copier</button>
            <button class="btn" title="Fichier agenda à joindre" @click="agenda(f)">.ics</button>
            <button class="btn" title="Imprimer ce planning" @click="imprimer(f)">Imprimer</button>
          </div>
        </div>
        <div class="print-only entete-print">
          <b>{{ state.config.identite?.nom }}</b> — {{ state.config.identite?.fonction }} · Planning semaine {{ numeroSemaine(lundi) }}, {{ libelleSemaine }}
        </div>
        <div v-for="j in f.jours" :key="j.jour" class="jour">
          <h3>{{ fmtJourLong(j.jour) }}</h3>
          <table>
            <colgroup><col class="c-h" /><col /><col class="c-lieu" /><col v-if="f.projets.length > 1" class="c-projet" /></colgroup>
            <tbody>
              <tr v-for="{ e, s } in j.items" :key="s.cle + e.id" :class="{ repas: horsTravail(e) }">
                <td class="h">{{ fmtHeureCourt(e.debut) }} – {{ finTexte(e) }}</td>
                <td>{{ e.titre || e.type }}<div v-if="e.notes" class="small muted">{{ e.notes }}</div></td>
                <td class="small">{{ nomLieuEvenement(e) }}</td>
                <td v-if="f.projets.length > 1" class="small muted">{{ s.nom }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="total"><b>{{ fmtH(f.total) }}</b> de travail sur la semaine <span class="small muted">(repas non compris)</span></p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.entete { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
.entete h1 { margin-bottom: 4px; }
.barre-outils { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; flex-wrap: wrap; }
.titre-periode { margin-left: 8px; }
.option { margin-left: auto; display: inline-flex; gap: 6px; align-items: center; }
.option input { width: auto; }
.message { padding: 12px 16px; margin-bottom: 14px; }
.message summary { cursor: pointer; font-weight: 600; }
.message textarea { margin-top: 8px; font-family: inherit; }
.actions-msg { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
.cartes { display: grid; gap: 14px; }
.carte { padding: 16px 20px; }
.haut { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; margin-bottom: 8px; flex-wrap: wrap; }
.haut h2 { margin: 0 0 2px; }
.boutons { display: flex; gap: 6px; flex-wrap: wrap; }
.fait { font-size: 12px; color: var(--ok); font-weight: 600; margin-left: 6px; }
.jour { margin-top: 10px; }
.jour h3 { font-size: 13.5px; margin: 0 0 4px; }
.jour table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.c-h { width: 140px; }
.c-lieu { width: 32%; }
.c-projet { width: 22%; }
.jour td { padding: 4px 8px 4px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
.jour td.h { white-space: nowrap; font-variant-numeric: tabular-nums; }
tr.repas td { color: var(--muted); }
.total { margin: 10px 0 0; }
.print-only { display: none; }
@media print {
  .print-only { display: block; }
  .entete-print { font-size: 11px; color: #555; margin-bottom: 6px; }
  .carte { break-after: page; border: 0; box-shadow: none; padding: 0; }
  .carte:last-child { break-after: auto; }
  .cache { display: none; }
}
</style>
