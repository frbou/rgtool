<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { isoLocal, toast } from '../state.js'
import { nouvelId } from '../collection.js'
import { journalDe, SEVERITES, severite, servicesJournal, iconeService } from '../journal.js'
import { csv, telecharger, nomFichier } from '../exports.js'
import { lireRetourIphone, importerRetourIphone, resumeImport } from '../iphone.js'
import { api } from '../api.js'
import AccesMainCourante from './AccesMainCourante.vue'
import { liensMc } from '../liensMainCourante.js'

// Main courante d'un projet : saisie rapide (service, sévérité, texte,
// horodatage automatique) et liste filtrable. En mode compact (page Jour J),
// seuls les messages du jour affiché sont listés.
const props = defineProps({
  projet: Object, // { id, nom }
  jour: String, // compact : jour affiché (AAAA-MM-JJ)
  compact: Boolean,
})
const journal = computed(() => journalDe(props.projet.id))
watch(() => props.projet.id, () => journal.value.charger(), { immediate: true })

// --- Saisie ---
const pad = (n) => String(n).padStart(2, '0')
const heureMaintenant = () => {
  const d = new Date()
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
let dernierService = 'Général'
try {
  dernierService = localStorage.getItem('rg-journal-service') || 'Général'
} catch {}
const saisie = ref({ date: props.jour || isoLocal(), heure: heureMaintenant(), service: dernierService, severite: 'info', texte: '' })
const heureManuelle = ref(false) // l'heure suit l'horloge tant qu'on ne la modifie pas
const minuterie = setInterval(() => {
  if (!heureManuelle.value) saisie.value.heure = heureMaintenant()
}, 20000)
onUnmounted(() => clearInterval(minuterie))
watch(() => props.jour, (j) => j && (saisie.value.date = j))
const champTexte = ref(null)
onMounted(() => props.compact || champTexte.value?.focus())

async function ajouter() {
  const texte = saisie.value.texte.trim()
  if (!texte) return
  const heure = heureManuelle.value ? saisie.value.heure : heureMaintenant()
  journal.value.etat.doc.items.push({
    id: nouvelId('jrn'),
    quand: `${saisie.value.date}T${heure}`,
    service: saisie.value.service,
    severite: saisie.value.severite,
    texte,
    cree: new Date().toISOString(),
  })
  await journal.value.sauver()
  saisie.value.texte = ''
  saisie.value.severite = 'info'
  heureManuelle.value = false
  saisie.value.heure = heureMaintenant()
  try {
    localStorage.setItem('rg-journal-service', saisie.value.service)
  } catch {}
  champTexte.value?.focus()
}

// --- Liens de saisie (invité·es) : panneau ouvert d'office s'il y a déjà des liens pour ce projet ---
const voirLiens = ref(false)
onMounted(async () => {
  if (props.compact) return
  if (!liensMc.etat.charge) await liensMc.charger().catch(() => {})
  voirLiens.value = liensMc.etat.doc.items.some((l) => l.projetId === props.projet.id)
})

// --- Liste et filtres ---
const filtreService = ref('')
const filtreSeverite = ref('')
const filtrePsh = ref(false) // besoins PSH encore à traiter
const recherche = ref('')
const messages = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  return journal.value.etat.doc.items
    .filter((m) => !props.compact || m.quand.slice(0, 10) === props.jour)
    .filter((m) => !filtreService.value || m.service === filtreService.value)
    .filter((m) => !filtreSeverite.value || m.severite === filtreSeverite.value)
    .filter((m) => !filtrePsh.value || (m.psh && m.psh.statut !== 'pris'))
    .filter((m) => !q || m.texte.toLowerCase().includes(q))
    .sort((a, b) => b.quand.localeCompare(a.quand) || (b.cree || '').localeCompare(a.cree || ''))
})
const parJour = computed(() => {
  const g = []
  for (const m of messages.value) {
    const j = m.quand.slice(0, 10)
    if (!g.length || g.at(-1).jour !== j) g.push({ jour: j, messages: [] })
    g.at(-1).messages.push(m)
  }
  return g
})
const compte = (v) => journal.value.etat.doc.items.filter((m) => m.severite === v && (!props.compact || m.quand.slice(0, 10) === props.jour)).length
const servicesUtilises = computed(() => [...new Set([...servicesJournal(), ...journal.value.etat.doc.items.map((m) => m.service)])])
const fmtJour = (iso) => {
  const s = new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return s[0].toUpperCase() + s.slice(1)
}
const fmtHeure = (iso) => iso.slice(11, 16).replace(':', ' h ')

// --- Modification ---
const edition = ref(null) // copie du message modifié
function modifier(m) {
  edition.value = { ...m, date: m.quand.slice(0, 10), heure: m.quand.slice(11, 16) }
}
async function valider() {
  const e = edition.value
  if (!e.texte.trim()) return
  journal.value.modifier(e.id, { quand: `${e.date}T${e.heure}`, service: e.service, severite: e.severite, texte: e.texte.trim() })
  edition.value = null
}
// Besoin PSH reçu d'un lien : à traiter → pris en charge (et retour)
const pshATraiter = computed(() => journal.value.etat.doc.items.filter((m) => m.psh && m.psh.statut !== 'pris').length)
function basculerPsh(m) {
  journal.value.modifier(m.id, { psh: { ...m.psh, statut: m.psh.statut === 'pris' ? 'a_traiter' : 'pris', le: new Date().toISOString() } })
}
function supprimer(m) {
  journal.value.supprimer(m.id, 'Message de la main courante supprimé')
}

// --- Import depuis l'iPhone (app RG Jour J, fichier reçu par AirDrop) : messages et heures ---
async function importerIphone(ev) {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  try {
    const d = await lireRetourIphone(f)
    if (d.projet?.id && d.projet.id !== props.projet.id && !confirm(`Ce fichier concerne « ${d.projet.nom} », pas « ${props.projet.nom} ». L'importer ici quand même ?`)) return
    toast(resumeImport(await importerRetourIphone(props.projet.id, d)))
  } catch (e) {
    toast(e.message, 'erreur')
  }
}

// --- Exports ---
const imprimer = () => window.print()
function exporter() {
  const l = [['Date', 'Heure', 'Corps de métier', 'Sévérité', 'Message', 'Auteur']]
  for (const m of [...messages.value].reverse()) l.push([m.quand.slice(0, 10), m.quand.slice(11, 16), m.service, severite(m.severite).label, m.texte, m.auteur || ''])
  if (l.length === 1) return toast('Aucun message à exporter.', 'erreur')
  telecharger(`main-courante-${nomFichier(props.projet.nom)}.csv`, csv(l), 'text/csv')
}
</script>

<template>
  <div class="journal" :class="{ compact }">
    <form class="panneau saisie no-print" @submit.prevent="ajouter">
      <div class="ligne-haut">
        <div class="services" role="group" aria-label="Corps de métier concerné">
          <button
            v-for="s in servicesJournal()"
            :key="s"
            type="button"
            class="service"
            :class="{ actif: saisie.service === s }"
            :title="s"
            @click="saisie.service = s"
          >
            <span class="ico">{{ iconeService(s) }}</span><span class="nom-service">{{ s }}</span>
          </button>
        </div>
      </div>
      <div class="ligne-bas">
        <div class="quand">
          <input v-if="!compact" v-model="saisie.date" type="date" aria-label="Date" class="date" />
          <input v-model="saisie.heure" type="time" aria-label="Heure" class="heure" @input="heureManuelle = true" />
          <button v-if="heureManuelle" type="button" class="btn discret mini" title="Revenir à l'heure actuelle" @click="heureManuelle = false; saisie.heure = heureMaintenant()">maintenant</button>
        </div>
        <div class="severites" role="group" aria-label="Sévérité">
          <button
            v-for="s in SEVERITES"
            :key="s.v"
            type="button"
            class="sev"
            :class="{ actif: saisie.severite === s.v }"
            :style="{ '--c': s.couleur }"
            @click="saisie.severite = s.v"
          >{{ s.label }}</button>
        </div>
        <input ref="champTexte" v-model="saisie.texte" class="texte" placeholder="Message… (Entrée pour ajouter)" aria-label="Message" />
        <button class="btn primaire" :disabled="!saisie.texte.trim()">Ajouter</button>
      </div>
    </form>

    <AccesMainCourante v-if="!compact && voirLiens" :projet="projet" />

    <div v-if="!compact" class="filtres no-print">
      <select v-model="filtreService" aria-label="Filtrer par corps de métier">
        <option value="">Tous les corps de métier</option>
        <option v-for="s in servicesUtilises" :key="s" :value="s">{{ iconeService(s) }} {{ s }}</option>
      </select>
      <div class="compteurs">
        <button v-for="s in SEVERITES" :key="s.v" type="button" class="compteur" :class="{ actif: filtreSeverite === s.v }" :style="{ '--c': s.couleur }" @click="filtreSeverite = filtreSeverite === s.v ? '' : s.v">
          {{ s.label }} <b>{{ compte(s.v) }}</b>
        </button>
      </div>
      <button v-if="pshATraiter || filtrePsh" type="button" class="compteur psh" :class="{ actif: filtrePsh }" title="Besoins de personnes en situation de handicap pas encore pris en charge" @click="filtrePsh = !filtrePsh">♿ à traiter <b>{{ pshATraiter }}</b></button>
      <input v-model="recherche" type="search" placeholder="Rechercher…" aria-label="Rechercher" class="recherche" />
      <label v-if="!compact" class="btn fichier-iphone" title="Fichier envoyé par l'app mobile RGtool Jour J (menu ⋯ → Sync), reçu par AirDrop : messages et heures réelles">📱 Importer depuis le téléphone<input type="file" accept=".json,application/json" @change="importerIphone" /></label>
      <button class="btn" :class="{ actif: voirLiens }" title="Liens personnels pour que la sécurité, les bénévoles… écrivent dans la main courante depuis leur téléphone" @click="voirLiens = !voirLiens">🔗 Liens de saisie</button>
      <button class="btn" @click="exporter">CSV</button>
      <button class="btn" @click="imprimer">Imprimer</button>
    </div>

    <div class="print-only entete-print"><b>Main courante — {{ projet.nom }}</b></div>

    <p v-if="journal.etat.charge && !messages.length" class="muted small vide">
      {{ journal.etat.doc.items.length ? 'Aucun message ne correspond.' : 'Aucun message pour l\'instant : choisissez le corps de métier, la sévérité, écrivez et Entrée.' }}
    </p>

    <section v-for="g in parJour" :key="g.jour" class="jour">
      <h3 v-if="!compact">{{ fmtJour(g.jour) }} <span class="muted small">({{ g.messages.length }})</span></h3>
      <div v-for="m in g.messages" :key="m.id" class="message" :style="{ '--c': severite(m.severite).couleur }">
        <template v-if="edition?.id === m.id">
          <div class="edition">
            <input v-model="edition.date" type="date" aria-label="Date" />
            <input v-model="edition.heure" type="time" aria-label="Heure" />
            <select v-model="edition.service" aria-label="Corps de métier"><option v-for="s in servicesUtilises" :key="s">{{ s }}</option></select>
            <select v-model="edition.severite" aria-label="Sévérité"><option v-for="s in SEVERITES" :key="s.v" :value="s.v">{{ s.label }}</option></select>
            <textarea v-model="edition.texte" rows="2" aria-label="Message"></textarea>
            <div class="boutons">
              <button class="btn" @click="edition = null">Annuler</button>
              <button class="btn primaire" @click="valider">Enregistrer</button>
            </div>
          </div>
        </template>
        <template v-else>
          <span class="h">{{ fmtHeure(m.quand) }}</span>
          <span class="ico" :title="m.service">{{ iconeService(m.service) }}</span>
          <div class="corps">
            <div class="meta"><span class="pastille">{{ severite(m.severite).label }}</span><span class="small muted">{{ m.service }}</span><span v-if="m.origine === 'iphone'" class="small muted" title="Saisi sur l'iPhone"> · 📱</span><span v-if="m.auteur" class="small auteur" title="Saisi par lien personnel"> · 🔗 {{ m.auteur }}</span>
              <button v-if="m.psh" type="button" class="btn discret mini psh-etat no-print" :class="{ pris: m.psh.statut === 'pris' }" @click="basculerPsh(m)">{{ m.psh.statut === 'pris' ? '✓ pris en charge' : '♿ à prendre en charge' }}</button>
              <router-link v-if="m.psh" :to="`/projets/${projet.id}/psh`" class="small no-print">→ onglet PSH</router-link>
              <router-link v-if="m.categorie === 'vhss'" :to="`/projets/${projet.id}/vhss`" class="small no-print">→ onglet VHSS</router-link></div>
            <div class="txt">{{ m.texte }}</div>
            <a v-if="m.photo" class="photo-mc" :href="api.urlDocument('projets', projet.id, m.photo)" target="_blank" rel="noopener" title="Photo prise sur l'iPhone (aussi dans les documents du projet)"><img :src="api.urlDocument('projets', projet.id, m.photo)" alt="Photo" loading="lazy" /></a>
          </div>
          <span class="actions no-print">
            <button class="btn discret mini" aria-label="Modifier" @click="modifier(m)">✎</button>
            <button class="btn discret mini danger" aria-label="Supprimer" @click="supprimer(m)">✕</button>
          </span>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.saisie { padding: 12px 14px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 10px; }
.services { display: flex; flex-wrap: wrap; gap: 5px; }
.service { border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 99px; padding: 4px 10px 4px 7px; font: inherit; font-size: 12.5px; cursor: pointer; display: inline-flex; gap: 5px; align-items: center; }
.service.actif { border-color: var(--ink); background: var(--ink); color: var(--bg); }
.service .ico { font-size: 15px; line-height: 1; }
.compact .nom-service { display: none; }
.compact .service.actif .nom-service { display: inline; }
.ligne-bas { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.quand { display: flex; gap: 6px; align-items: center; }
.date { width: 150px; }
.heure { width: 110px; }
.severites { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.sev { border: 0; background: var(--panel); color: var(--ink); padding: 7px 10px; font: inherit; font-size: 13px; cursor: pointer; border-left: 1px solid var(--line); }
.sev:first-child { border-left: 0; }
.sev.actif { background: var(--c); color: #fff; font-weight: 600; }
.texte { flex: 1; min-width: 220px; }
.mini { font-size: 12px; padding: 3px 8px; }
.filtres { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
.filtres select { width: auto; }
.compteurs { display: inline-flex; gap: 5px; }
.compteur { border: 1px solid var(--line); border-left: 4px solid var(--c); background: var(--panel); color: var(--ink); border-radius: 6px; padding: 5px 9px; font: inherit; font-size: 12.5px; cursor: pointer; }
.compteur.actif { background: var(--c); color: #fff; }
.recherche { width: 200px; margin-left: auto; }
.vide { margin: 10px 4px; }
.jour { margin-bottom: 14px; }
.jour h3 { font-size: 14px; margin: 0 0 6px; }
.message { display: grid; grid-template-columns: 64px 28px 1fr auto; gap: 8px; align-items: start; background: var(--panel); border: 1px solid var(--line); border-left: 4px solid var(--c); border-radius: 8px; padding: 8px 10px; margin-bottom: 6px; }
.message .h { font-weight: 700; font-variant-numeric: tabular-nums; padding-top: 1px; }
.message .ico { font-size: 18px; line-height: 1.2; }
.meta { display: flex; gap: 8px; align-items: center; }
.pastille { font-size: 11px; font-weight: 700; color: #fff; background: var(--c); border-radius: 99px; padding: 1px 8px; }
.txt { white-space: pre-wrap; margin-top: 2px; }
.auteur { font-weight: 600; }
.psh-etat { margin-left: 4px; border: 1px solid #1f5fa8; color: #1f5fa8; }
.psh-etat.pris { border-color: var(--line); color: var(--muted, #777); }
.compteur.psh { --c: #1f5fa8; }
.photo-mc img { display: block; max-width: 220px; max-height: 160px; border-radius: 6px; margin-top: 6px; border: 1px solid var(--ligne, #ddd); }
.actions { display: flex; gap: 2px; opacity: 0.5; }
.message:hover .actions { opacity: 1; }
.edition { grid-column: 1 / -1; display: grid; grid-template-columns: 150px 110px 1fr 140px; gap: 6px; }
.edition textarea { grid-column: 1 / -1; }
.edition .boutons { grid-column: 1 / -1; display: flex; justify-content: flex-end; gap: 6px; }
.print-only { display: none; }
@media print {
  .print-only { display: block; margin-bottom: 10px; }
  .message { break-inside: avoid; }
}
.fichier-iphone { position: relative; overflow: hidden; cursor: pointer; }
.fichier-iphone input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
</style>
