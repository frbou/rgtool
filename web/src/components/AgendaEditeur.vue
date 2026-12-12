<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { state, ajouterJours } from '../state.js'
import { personnes, nomComplet, lieux, structures } from '../annuaire.js'
import { heures, fmtH } from '../planning.js'
import { typesAgenda, avecCompteRendu } from '../agenda.js'
import { notesDe, noteVide, trameReunion } from '../notes.js'
import ChoixPersonne from './ChoixPersonne.vue'

// Fenêtre d'un rendez-vous de l'agenda personnel.
const props = defineProps({ rdv: Object }) // copie modifiable ; id vide = nouveau
const emit = defineEmits(['enregistrer', 'supprimer', 'dupliquer', 'fermer'])

const r = ref(JSON.parse(JSON.stringify(props.rdv)))
r.value.personnes ||= []
const estNouveau = !props.rdv.id

const date = ref(r.value.debut.slice(0, 10))
const dateFin = ref(r.value.journee ? ajouterJours(r.value.fin.slice(0, 10), -1) : r.value.debut.slice(0, 10))
const hDebut = ref(r.value.journee ? '09:00' : r.value.debut.slice(11, 16))
const hFin = ref(r.value.journee ? '10:00' : r.value.fin.slice(11, 16))
const lendemain = computed(() => hFin.value <= hDebut.value)
const debut = computed(() => (r.value.journee ? `${date.value}T00:00` : `${date.value}T${hDebut.value}`))
const fin = computed(() =>
  r.value.journee
    ? `${ajouterJours(dateFin.value >= date.value ? dateFin.value : date.value, 1)}T00:00`
    : `${lendemain.value ? ajouterJours(date.value, 1) : date.value}T${hFin.value}`,
)
const nbJours = computed(() => Math.round(heures(debut.value, fin.value) / 24))

const titreAuto = ref(!r.value.titre || r.value.titre === r.value.type)
function changerType() {
  if (titreAuto.value) r.value.titre = r.value.type
  if (/cong|personnel/i.test(r.value.type) && estNouveau) r.value.journee = true
}

// Lieu : répertoire ou adresse libre
const lieuxTries = computed(() => [...lieux.etat.doc.items].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')))
const autreAdresse = ref(!!r.value.lieuLibre && !r.value.lieuId)

// Avec qui
const retirerPersonne = (pid) => (r.value.personnes = r.value.personnes.filter((x) => x !== pid))
const structuresTriees = computed(() => [...structures.etat.doc.items].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')))
const projetsTries = computed(() => state.projets.filter((p) => p.statut !== 'Archivé' || p.id === r.value.projetId))

// --- Compte rendu : note rangée dans le projet lié, sinon dans les notes générales ---
const cleNotes = computed(() => r.value.projetId || 'general')
const noteRdv = computed(() => {
  if (!r.value.id) return null
  for (const cle of new Set([cleNotes.value, 'general', props.rdv.projetId || 'general'])) {
    const c = notesDe(cle)
    if (!c.etat.charge) c.charger()
    const n = c.etat.doc.items.find((x) => x.agendaId === r.value.id)
    if (n) return { n, cle }
  }
  return null
})
function participants() {
  const noms = r.value.personnes.map((id) => nomComplet(personnes.trouver(id)))
  if (r.value.structureId) noms.push(structures.trouver(r.value.structureId)?.nom || '')
  if (r.value.avec) noms.push(r.value.avec)
  return noms.filter(Boolean)
}
async function prendreNotes() {
  const lieu = r.value.lieuId ? lieux.trouver(r.value.lieuId)?.nom : r.value.lieuLibre
  const n = noteVide({ titre: r.value.titre || r.value.type, date: date.value, agendaId: r.value.id, contenu: trameReunion({ ...r.value, debut: debut.value }, { lieu, participants: participants() }) })
  const c = notesDe(cleNotes.value)
  c.etat.doc.items.push(n)
  await c.sauver()
}
let minuterie = null
function noteModifiee() {
  noteRdv.value.n.modifie = new Date().toISOString()
  clearTimeout(minuterie)
  const cle = noteRdv.value.cle
  minuterie = setTimeout(() => {
    minuterie = null
    notesDe(cle).sauver()
  }, 700)
}
onBeforeUnmount(() => {
  if (minuterie) {
    clearTimeout(minuterie)
    notesDe(noteRdv.value?.cle || 'general').sauver()
  }
})

function valider() {
  if (!date.value || (!r.value.journee && (!hDebut.value || !hFin.value))) return
  const x = { ...r.value, titre: (r.value.titre || '').trim() || r.value.type, debut: debut.value, fin: fin.value }
  if (autreAdresse.value) x.lieuId = ''
  else x.lieuLibre = ''
  emit('enregistrer', x)
}
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')" @keydown.esc="emit('fermer')">
    <form class="modale large" @submit.prevent="valider">
      <h2>{{ estNouveau ? 'Nouveau rendez-vous' : 'Rendez-vous' }}</h2>
      <div class="grille">
        <label class="champ">
          <span>Type</span>
          <select v-model="r.type" @change="changerType">
            <option v-for="t in typesAgenda()" :key="t">{{ t }}</option>
            <option v-if="!typesAgenda().includes(r.type)">{{ r.type }}</option>
          </select>
        </label>
        <label class="champ">
          <span>Titre</span>
          <input v-model="r.titre" placeholder="Ex. Rendez-vous direction du théâtre" @input="titreAuto = false" />
        </label>
        <label class="champ"><span>{{ r.journee ? 'Du' : 'Date' }}</span><input v-model="date" type="date" required /></label>
        <div v-if="!r.journee" class="champ">
          <span>Horaires</span>
          <div class="heures">
            <input v-model="hDebut" type="time" required aria-label="Début" />
            <span>→</span>
            <input v-model="hFin" type="time" required aria-label="Fin" />
          </div>
          <small class="muted">{{ fmtH(heures(debut, fin)) }}<template v-if="lendemain"> · se termine le lendemain</template></small>
        </div>
        <label v-else class="champ"><span>Au (inclus)</span><input v-model="dateFin" type="date" :min="date" /><small class="muted">{{ nbJours }} jour(s)</small></label>
        <label class="case"><input v-model="r.journee" type="checkbox" /> Journée(s) entière(s)</label>
      </div>

      <div class="grille bloc">
        <label v-if="!autreAdresse" class="champ">
          <span>Lieu</span>
          <select v-model="r.lieuId">
            <option value="">—</option>
            <option v-for="l in lieuxTries" :key="l.id" :value="l.id">{{ l.nom }}{{ l.ville ? ' — ' + l.ville : '' }}</option>
          </select>
        </label>
        <label v-else class="champ"><span>Adresse</span><input v-model="r.lieuLibre" placeholder="Café, bureau, visio…" /></label>
        <label class="case"><input v-model="autreAdresse" type="checkbox" /> Autre adresse (hors répertoire)</label>
        <label class="champ">
          <span>Projet lié (facultatif)</span>
          <select v-model="r.projetId">
            <option value="">— Aucun —</option>
            <option v-for="p in projetsTries" :key="p.id" :value="p.id">{{ p.nom }}</option>
          </select>
        </label>
      </div>

      <div class="avec">
        <span class="lbl">Avec</span>
        <div class="puces">
          <span v-for="pid in r.personnes" :key="pid" class="puce">{{ nomComplet(personnes.trouver(pid)) }} <button type="button" aria-label="Retirer" @click="retirerPersonne(pid)">✕</button></span>
          <ChoixPersonne :exclure="r.personnes" categorie="Production" libelle="+ Une personne du répertoire…" @choisir="(id) => r.personnes.push(id)" />
        </div>
        <div class="grille">
          <label class="champ">
            <span>Structure (compagnie, lieu, producteur…)</span>
            <select v-model="r.structureId">
              <option value="">—</option>
              <option v-for="s in structuresTriees" :key="s.id" :value="s.id">{{ s.nom }}</option>
            </select>
          </label>
          <label class="champ"><span>Client / interlocuteur (texte libre)</span><input v-model="r.avec" placeholder="Ex. Ville de Saint-Aubin, service culturel" /></label>
        </div>
      </div>

      <label class="champ"><span>Notes</span><textarea v-model="r.notes" rows="2" placeholder="Ordre du jour, documents à apporter, code d'accès…"></textarea></label>

      <div v-if="avecCompteRendu(r)" class="compte-rendu">
        <div class="titre-cr">
          <span class="lbl">Compte rendu</span>
          <router-link v-if="noteRdv" :to="{ path: noteRdv.cle === 'general' ? '/notes' : `/projets/${noteRdv.cle}/notes`, query: { note: noteRdv.n.id } }" class="btn discret mini">Ouvrir dans les notes</router-link>
        </div>
        <p v-if="estNouveau" class="muted small">Enregistrez d'abord le rendez-vous, puis rouvrez-le pour prendre des notes.</p>
        <template v-else-if="noteRdv">
          <textarea v-model="noteRdv.n.contenu" rows="10" aria-label="Compte rendu" @input="noteModifiee"></textarea>
          <small class="muted">Enregistré automatiquement dans les notes {{ noteRdv.cle === 'general' ? 'générales' : 'du projet' }}.</small>
        </template>
        <template v-else>
          <button type="button" class="btn" @click="prendreNotes">Prendre des notes</button>
          <small class="muted"> Crée une note (participants, ordre du jour, décisions, actions) dans les notes {{ r.projetId ? 'du projet lié' : 'générales' }}.</small>
        </template>
      </div>

      <div class="actions">
        <template v-if="!estNouveau">
          <button type="button" class="btn discret danger" @click="emit('supprimer', r.id)">Supprimer</button>
          <button type="button" class="btn" @click="emit('dupliquer', { ...r, debut, fin })">Dupliquer la semaine suivante</button>
        </template>
        <span class="espace"></span>
        <button type="button" class="btn" @click="emit('fermer')">Annuler</button>
        <button class="btn primaire">Enregistrer</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.modale.large { width: min(720px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; }
.heures { display: flex; align-items: center; gap: 6px; }
.heures input { width: auto; flex: 1; }
.case { display: flex; align-items: center; gap: 8px; font-size: 13.5px; align-self: end; padding-bottom: 8px; }
.case input { width: auto; }
.bloc { margin-top: 14px; }
.avec { margin: 16px 0 12px; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 10px; }
.lbl { font-size: 12.5px; font-weight: 600; color: var(--muted); }
.puces { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.puce { display: inline-flex; align-items: center; gap: 6px; background: var(--accent-soft); border-radius: 99px; padding: 3px 6px 3px 12px; font-size: 13px; }
.puce button { border: 0; background: none; color: var(--muted); cursor: pointer; font-size: 11px; }
.compte-rendu { margin: 14px 0; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; background: var(--soft); }
.titre-cr { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; }
.compte-rendu textarea { margin: 4px 0; line-height: 1.5; }
.mini { font-size: 12px; padding: 3px 8px; }
.espace { flex: 1; }
.actions { align-items: center; }
</style>
