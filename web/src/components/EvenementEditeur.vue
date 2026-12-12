<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { state, ajouterJours } from '../state.js'
import { nomComplet, lieux, CATEGORIES, structures, membresIds, trouverSpectacle, fmtDuree } from '../annuaire.js'
import { PUBLICS, publicParDefaut, heures, fmtH, horsTravail, LIEUX_REPAS } from '../planning.js'
import { notesDe, noteVide, estReunion, trameReunion } from '../notes.js'
import { nouveauPoste, affecter } from '../postes.js'

const props = defineProps({
  evenement: Object, // copie modifiable ; id vide = nouvel événement
  projet: Object,
  equipe: Array, // [{ a, p, groupe, accueilli }] : embauchés + personnes accueillies
  spectacles: { type: Array, default: () => [] }, // spectacles programmés [{ sp, st, prog }]
})
const emit = defineEmits(['enregistrer', 'supprimer', 'dupliquer', 'fermer'])

const e = ref(JSON.parse(JSON.stringify(props.evenement)))
const estNouveau = !props.evenement.id

// Date + heures éditées séparément ; une fin avant le début = le lendemain.
const date = ref(e.value.debut.slice(0, 10))
const hDebut = ref(e.value.debut.slice(11, 16))
const hFin = ref(e.value.fin.slice(11, 16))
const lendemain = computed(() => hFin.value <= hDebut.value)
const debut = computed(() => `${date.value}T${hDebut.value}`)
const fin = computed(() => `${lendemain.value ? ajouterJours(date.value, 1) : date.value}T${hFin.value}`)
const duree = computed(() => (date.value && hDebut.value && hFin.value ? heures(debut.value, fin.value) : 0))

const titreAuto = ref(!e.value.titre || e.value.titre === e.value.type)
watch(
  () => e.value.type,
  (t, avant) => {
    if (titreAuto.value) e.value.titre = t
    if (estNouveau && e.value.public === publicParDefaut(avant)) {
      e.value.public = publicParDefaut(t)
      convoquerSelon(e.value.public)
    }
  },
)

// Repas : lieu = Catering ou Extérieur. Reprend un ancien repas placé dans
// une salle du répertoire nommée ainsi ; nouveau repas → Catering.
function lieuRepasParDefaut() {
  if (!horsTravail(e.value) || e.value.lieuRepas) return
  const nom = (lieux.trouver(e.value.lieuId)?.nom || '').trim().toLowerCase()
  const trouve = LIEUX_REPAS.find((x) => x.toLowerCase() === nom)
  if (trouve) e.value.lieuRepas = trouve
  else if (estNouveau) e.value.lieuRepas = LIEUX_REPAS[0]
}
lieuRepasParDefaut()
watch(() => e.value.type, lieuRepasParDefaut)

// Lieux : ceux du projet en premier
const lieuxProjet = computed(() => (props.projet.lieux || []).map((id) => lieux.trouver(id)).filter(Boolean))
const autresLieux = computed(() => lieux.etat.doc.items.filter((l) => !(props.projet.lieux || []).includes(l.id)))

// Convocations
// Groupes : catégories du personnel embauché, puis une ligne par compagnie accueillie
const groupes = computed(() => {
  const m = new Map()
  for (const x of props.equipe) {
    const g = x.groupe || x.p?.categorie || 'Autre'
    if (!m.has(g)) m.set(g, { c: g, accueilli: !!x.accueilli, membres: [] })
    m.get(g).membres.push(x)
  }
  return [...m.values()]
})
function basculer(pid) {
  const i = e.value.convoques.indexOf(pid)
  if (i >= 0) e.value.convoques.splice(i, 1)
  else e.value.convoques.push(pid)
}
function convoquerSelon(pub) {
  const cat = { technique: 'Technique', artistique: 'Artistique' }[pub]
  e.value.convoques = props.equipe.filter((x) => x.p && (!cat || x.p.categorie === cat || (pub === 'tous'))).map((x) => x.p.id)
}
function convoquerCategorie(c) {
  const ids = props.equipe.filter((x) => (x.groupe || x.p?.categorie) === c).map((x) => x.p.id)
  const tous = ids.every((id) => e.value.convoques.includes(id))
  e.value.convoques = tous ? e.value.convoques.filter((id) => !ids.includes(id)) : [...new Set([...e.value.convoques, ...ids])]
}
onMounted(() => {
  if (estNouveau && !e.value.convoques.length) convoquerSelon(e.value.public)
})

// Compagnie / groupe concerné (facultatif)
e.value.structureId ||= ''
const compagniesProjet = computed(() => (props.projet.structures || []).map((id) => structures.trouver(id)).filter(Boolean))
const compagnie = computed(() => structures.trouver(e.value.structureId))
const membresCompagnie = computed(() => {
  const ids = new Set(membresIds(compagnie.value))
  return props.equipe.filter((x) => ids.has(x.p.id)).map((x) => x.p.id)
})
function convoquerCompagnie() {
  e.value.convoques = [...new Set([...e.value.convoques, ...membresCompagnie.value])]
}

// Spectacle concerné (représentation, raccord, montage…)
e.value.spectacleId ||= ''
const spectaclesProjet = computed(() => props.spectacles)
const spectacle = computed(() => trouverSpectacle(e.value.spectacleId))
watch(
  () => e.value.spectacleId,
  (id) => {
    const x = trouverSpectacle(id)
    if (!x) return
    e.value.structureId = x.st.id
    if (titreAuto.value && ['Représentation', 'Raccord', 'Répétition'].includes(e.value.type)) e.value.titre = e.value.type === 'Représentation' ? x.sp.titre : `${e.value.type} ${x.sp.titre}`
    // Durée du spectacle (+ entracte) pour une représentation
    if (e.value.type === 'Représentation' && x.sp.duree && hDebut.value) {
      const [h, m] = hDebut.value.split(':').map(Number)
      const tot = h * 60 + m + x.sp.duree + (x.sp.entracte || 0)
      hFin.value = `${String(Math.floor(tot / 60) % 24).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`
    }
  },
)
const distribution = computed(() => {
  const ids = new Set((spectacle.value?.sp.distribution || []).map((d) => d.personneId))
  return props.equipe.filter((x) => ids.has(x.p.id)).map((x) => x.p.id)
})
function convoquerDistribution() {
  e.value.convoques = [...new Set([...e.value.convoques, ...distribution.value])]
}

// --- Compte rendu (événements de type réunion) : une note du projet liée à l'événement ---
const notes = computed(() => notesDe(props.projet.id))
if (!notes.value.etat.charge) notes.value.charger()
const noteReunion = computed(() => (e.value.id ? notes.value.etat.doc.items.find((n) => n.evenementId === e.value.id) : null))
async function prendreNotes() {
  const participants = e.value.convoques.map((id) => props.equipe.find((x) => x.p.id === id)?.p).filter(Boolean).map(nomComplet)
  const n = noteVide({
    titre: e.value.titre || e.value.type,
    date: date.value,
    evenementId: e.value.id,
    contenu: trameReunion({ ...e.value, debut: debut.value }, { lieu: lieux.trouver(e.value.lieuId)?.nom || '', participants }),
  })
  notes.value.etat.doc.items.push(n)
  await notes.value.sauver()
}
let minuterieNote = null
function noteModifiee() {
  noteReunion.value.modifie = new Date().toISOString()
  clearTimeout(minuterieNote)
  minuterieNote = setTimeout(() => notes.value.sauver(), 700)
}
onBeforeUnmount(() => {
  if (minuterieNote) {
    clearTimeout(minuterieNote)
    notes.value.sauver()
  }
})

// --- Postes non nominatifs (« 2 × Régie lumière ») ---
e.value.postes ||= []
const nouvelleFonction = ref('')
const nombrePostes = ref(1)
function ajouterPostes() {
  const f = nouvelleFonction.value.trim()
  if (!f) return
  for (let i = 0; i < Math.max(1, Number(nombrePostes.value) || 1); i++) e.value.postes.push(nouveauPoste(f))
  nouvelleFonction.value = ''
  nombrePostes.value = 1
}
function retirerPoste(i) {
  const p = e.value.postes[i]
  if (p.personneId) affecter(e.value, p, '')
  e.value.postes.splice(i, 1)
}
// Personnes proposées pour un poste : celles dont le métier ou la fonction correspond, puis les autres
const pourPoste = (poste) =>
  [...props.equipe].sort((a, b) => {
    const ok = (x) => ((x.p.metiers || []).includes(poste.fonction) || x.a.fonction === poste.fonction ? 0 : 1)
    return ok(a) - ok(b) || nomComplet(a.p).localeCompare(nomComplet(b.p), 'fr')
  })
const correspond = (x, poste) => (x.p.metiers || []).includes(poste.fonction) || x.a.fonction === poste.fonction
const nbLibres = computed(() => e.value.postes.filter((p) => !p.personneId).length)

function valider() {
  if (!date.value || !hDebut.value || !hFin.value) return
  const x = { ...e.value, titre: e.value.titre.trim() || e.value.type, debut: debut.value, fin: fin.value }
  if (!horsTravail(x)) delete x.lieuRepas
  else if (x.lieuRepas) x.lieuId = ''
  emit('enregistrer', x)
}
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')" @keydown.esc="emit('fermer')">
    <form class="modale large" @submit.prevent="valider">
      <h2>{{ estNouveau ? 'Nouvel événement' : 'Modifier l\'événement' }}</h2>
      <div class="grille">
        <label class="champ">
          <span>Type</span>
          <select v-model="e.type">
            <option v-for="t in state.config.listes.typesEvenement" :key="t">{{ t }}</option>
            <option v-if="!state.config.listes.typesEvenement.includes(e.type)">{{ e.type }}</option>
          </select>
        </label>
        <label class="champ">
          <span>Titre</span>
          <input v-model="e.titre" @input="titreAuto = false" />
        </label>
        <label class="champ"><span>Date</span><input v-model="date" type="date" required /></label>
        <div class="champ">
          <span>Horaires</span>
          <div class="heures">
            <input v-model="hDebut" type="time" required aria-label="Début" />
            <span>→</span>
            <input v-model="hFin" type="time" required aria-label="Fin" />
          </div>
          <small class="muted">{{ fmtH(duree) }}<template v-if="lendemain"> · se termine le lendemain</template><template v-if="horsTravail(e)"> · hors temps de travail</template></small>
        </div>
        <label v-if="horsTravail(e)" class="champ">
          <span>Lieu</span>
          <select v-model="e.lieuRepas">
            <option v-if="!e.lieuRepas" :value="undefined">{{ lieux.trouver(e.lieuId)?.nom || '—' }}</option>
            <option v-for="l in LIEUX_REPAS" :key="l" :value="l">{{ l }}</option>
          </select>
        </label>
        <label v-else class="champ">
          <span>Lieu</span>
          <select v-model="e.lieuId">
            <option value="">—</option>
            <optgroup v-if="lieuxProjet.length" label="Lieux du projet">
              <option v-for="l in lieuxProjet" :key="l.id" :value="l.id">{{ l.nom }}</option>
            </optgroup>
            <optgroup v-if="autresLieux.length" label="Autres lieux">
              <option v-for="l in autresLieux" :key="l.id" :value="l.id">{{ l.nom }}</option>
            </optgroup>
          </select>
        </label>
        <label v-if="spectaclesProjet.length" class="champ">
          <span>Spectacle</span>
          <select v-model="e.spectacleId">
            <option value="">—</option>
            <option v-for="x in spectaclesProjet" :key="x.sp.id" :value="x.sp.id">{{ x.sp.titre }} ({{ x.st.nom }}{{ x.sp.duree ? ', ' + fmtDuree(x.sp.duree) : '' }})</option>
          </select>
        </label>
        <label v-if="compagniesProjet.length" class="champ">
          <span>Compagnie / groupe</span>
          <select v-model="e.structureId">
            <option value="">—</option>
            <option v-for="c in compagniesProjet" :key="c.id" :value="c.id">{{ c.nom }}</option>
          </select>
        </label>
        <label class="champ">
          <span>Concerne (feuilles de route)</span>
          <select v-model="e.public">
            <option v-for="p in PUBLICS" :key="p.v" :value="p.v">{{ p.label }}</option>
          </select>
        </label>
      </div>

      <div class="postes">
        <div class="titre-conv">
          <span class="lbl">Postes à pourvoir <template v-if="e.postes.length">({{ e.postes.length - nbLibres }}/{{ e.postes.length }} pourvus)</template></span>
        </div>
        <p v-if="!e.postes.length" class="muted small">Préparez l'événement avec des fonctions, sans nommer personne (ex. 2 × Régie lumière) ; affectez ensuite dans l'onglet Affectations, qui propose les techniciens selon leurs compétences et disponibilités.</p>
        <div v-for="(p, i) in e.postes" :key="p.id" class="poste" :class="{ libre: !p.personneId }">
          <span class="fonction">{{ p.fonction }}</span>
          <select :value="p.personneId" aria-label="Personne affectée" @change="affecter(e, p, $event.target.value)">
            <option value="">— à pourvoir —</option>
            <option v-for="x in pourPoste(p)" :key="x.p.id" :value="x.p.id">{{ correspond(x, p) ? '✓ ' : '' }}{{ nomComplet(x.p) }}{{ x.a.fonction ? ' — ' + x.a.fonction : '' }}</option>
          </select>
          <button type="button" class="btn discret danger mini" aria-label="Retirer le poste" @click="retirerPoste(i)">✕</button>
        </div>
        <div class="ajout-poste">
          <input v-model.number="nombrePostes" type="number" min="1" max="20" aria-label="Nombre" class="nb" />
          <span>×</span>
          <input v-model="nouvelleFonction" list="fonctions-postes" placeholder="Fonction (ex. Régie lumière)" aria-label="Fonction" @keydown.enter.prevent="ajouterPostes" />
          <datalist id="fonctions-postes"><option v-for="m in state.config.listes.metiers" :key="m" :value="m" /></datalist>
          <button type="button" class="btn mini" :disabled="!nouvelleFonction.trim()" @click="ajouterPostes">+ Postes</button>
        </div>
      </div>

      <div class="convocations">
        <div class="titre-conv">
          <span class="lbl">Convoqués ({{ e.convoques.length }}/{{ equipe.length }})</span>
          <button v-if="spectacle && distribution.length" type="button" class="btn discret mini" @click="convoquerDistribution">Distribution de {{ spectacle.sp.titre }}</button>
          <button v-if="compagnie && membresCompagnie.length" type="button" class="btn discret mini" @click="convoquerCompagnie">Membres de {{ compagnie.nom }}</button>
          <button type="button" class="btn discret mini" @click="convoquerSelon('tous')">Tout le monde</button>
          <button type="button" class="btn discret mini" @click="e.convoques = []">Personne</button>
        </div>
        <p v-if="!equipe.length" class="muted small">Personne à convoquer : ajoutez du personnel dans l'onglet Équipe, ou des spectacles (et leurs personnes accueillies) dans l'onglet Programmation.</p>
        <div v-for="g in groupes" :key="g.c" class="groupe">
          <button type="button" class="cat" :class="{ accueil: g.accueilli }" @click="convoquerCategorie(g.c)" :title="(g.accueilli ? 'Compagnie accueillie — ' : '') + 'tout cocher / décocher : ' + g.c">{{ g.c }}</button>
          <label v-for="x in g.membres" :key="x.a.id" class="membre" :class="{ coche: e.convoques.includes(x.p.id) }">
            <input type="checkbox" :checked="e.convoques.includes(x.p.id)" @change="basculer(x.p.id)" />
            {{ nomComplet(x.p) }} <span class="muted small">{{ x.a.fonction }}</span>
          </label>
        </div>
      </div>

      <label class="champ"><span>Notes</span><textarea v-model="e.notes" rows="2" placeholder="Visible sur les feuilles de route"></textarea></label>

      <div v-if="estReunion(e)" class="compte-rendu">
        <div class="titre-conv">
          <span class="lbl">Compte rendu de réunion</span>
          <router-link v-if="noteReunion" :to="{ path: `/projets/${projet.id}/notes`, query: { note: noteReunion.id } }" class="btn discret mini">Ouvrir dans l'onglet Notes</router-link>
        </div>
        <p v-if="estNouveau" class="muted small">Enregistrez d'abord la réunion, puis rouvrez-la pour prendre des notes.</p>
        <template v-else-if="noteReunion">
          <textarea v-model="noteReunion.contenu" rows="10" aria-label="Compte rendu" @input="noteModifiee"></textarea>
          <small class="muted">Enregistré automatiquement dans les notes du projet, indépendamment du bouton Enregistrer.</small>
        </template>
        <button v-else type="button" class="btn" @click="prendreNotes">Prendre des notes</button>
        <small v-if="!estNouveau && !noteReunion" class="muted"> Crée une note avec les participants, l'ordre du jour, les décisions et les actions.</small>
      </div>

      <div class="actions">
        <template v-if="!estNouveau">
          <button type="button" class="btn discret danger" @click="emit('supprimer', e.id)">Supprimer</button>
          <button type="button" class="btn" @click="emit('dupliquer', { ...e, debut, fin })">Dupliquer le lendemain</button>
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
.convocations { margin: 18px 0 14px; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; }
.titre-conv { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
.lbl { font-size: 12.5px; font-weight: 600; color: var(--muted); margin-right: auto; }
.mini { font-size: 12px; padding: 3px 8px; }
.groupe { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 0; border-top: 1px solid var(--line); }
.cat.accueil { color: var(--accent); text-transform: none; letter-spacing: 0; }
.cat { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); background: none; border: 0; cursor: pointer; width: 88px; text-align: left; padding: 0; font-weight: 600; }
.membre { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); border-radius: 99px; padding: 3px 10px 3px 6px; cursor: pointer; font-size: 13px; }
.membre input { width: auto; margin: 0; }
.membre.coche { border-color: var(--accent); background: var(--accent-soft); }
.espace { flex: 1; }
.postes { margin: 18px 0 0; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; }
.poste { display: flex; gap: 8px; align-items: center; padding: 4px 0; border-top: 1px solid var(--line); }
.poste .fonction { flex: 1; font-weight: 600; }
.poste select { width: 260px; }
.poste.libre .fonction::after { content: ' à pourvoir'; color: var(--warn); font-weight: 500; font-size: 12px; }
.poste.libre select { border-color: var(--warn); }
.ajout-poste { display: flex; gap: 6px; align-items: center; margin-top: 8px; }
.ajout-poste .nb { width: 64px; }
.ajout-poste input:not(.nb) { flex: 1; }
.compte-rendu { margin: 14px 0; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; background: var(--soft); }
.compte-rendu textarea { margin: 4px 0; line-height: 1.5; }
.actions { align-items: center; }
</style>
