<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { toast } from '../state.js'
import { relaisActif } from '../relais.js'
import { TYPES_TIMER, DUREES_RAPIDES, nouveauTimer, valeur, etatTimer, progression, basculer, reinitialiser, ajouterTemps, toucher, formatDuree, formatChrono, showEnCours, dureeShow, EVENEMENTS_TIMER, journalParJour, heureSeconde } from '../timers.js'
import { tm, ajouterTimer, modifierTimer, supprimerTimer, basculerShow, effacerJournal as viderJournal, signalerFins, synchroniserTimers } from '../timersEtat.js'

// Timers du Jour J : horloge à la seconde, Show start / stop, chronomètres, comptes à rebours (durée ou jusqu'à
// une heure) avec libellé, journal de toutes les actions. État dans timersEtat.js : gardé dans ce navigateur et
// synchronisé avec l'app mobile (synchronisation en ligne active).
const timers = computed(() => tm.timers)
const show = computed(() => tm.show)
const journal = computed(() => tm.journal)
const jours = computed(() => journalParJour(tm.journal))
const jourLong = (j) => {
  const s = new Date(j + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return s[0].toUpperCase() + s.slice(1)
}
function effacerJournal() {
  if (!confirm('Effacer le journal des timers ? (sur le téléphone aussi)')) return
  viderJournal()
}
const enLigne = computed(() => relaisActif())

const maintenant = ref(Date.now())
let tic = null
let echange = null
onMounted(() => {
  tic = setInterval(() => {
    maintenant.value = Date.now()
    const finis = signalerFins(maintenant.value)
    for (const t of finis) toast(`⏰ ${t?.libelle} : terminé`, 'erreur')
    if (finis.length) sonner()
  }, 250)
  // page ouverte : échange avec le téléphone toutes les 5 s
  const ech = () => synchroniserTimers().catch(() => {})
  ech()
  echange = setInterval(ech, 5000)
})
onUnmounted(() => {
  clearInterval(tic)
  clearInterval(echange)
})

const pad = (n) => String(n).padStart(2, '0')
const horloge = computed(() => {
  const d = new Date(maintenant.value)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
})

// Saisie
const type = ref('rebours')
const libelle = ref('')
const duree = ref('')
const heure = ref('')
function ajouter(val) {
  const v = val ?? (type.value === 'heure' ? heure.value : duree.value)
  const t = nouveauTimer(val != null ? 'rebours' : type.value, libelle.value, v, Date.now())
  if (!t) return toast(type.value === 'heure' ? 'Indiquez une heure (ex. 20:30).' : 'Durée non comprise : 5, 1:30, 90s, 1h30…', 'erreur')
  ajouterTimer(t)
  libelle.value = ''
  duree.value = ''
}
const basculerTimer = (t) => modifierTimer(t.id, basculer, t.depart != null ? 'pause' : 'demarrage')
const remettre = (t) => modifierTimer(t.id, reinitialiser, 'remise')
const changerTemps = (t, ms) => modifierTimer(t.id, (x, n) => ajouterTemps(x, ms, n), 'temps', ms)
const retirer = (t) => supprimerTimer(t)
function renommer(t, texte) {
  const lib = String(texte || '').trim().slice(0, 80)
  if (lib && lib !== t.libelle) modifierTimer(t.id, (x, n) => toucher({ ...x, libelle: lib }, n))
}
const affichage = (t) => (t.type === 'chrono' ? formatChrono(valeur(t, maintenant.value)) : formatDuree(valeur(t, maintenant.value)))
const cible = (t) => {
  if (t.type !== 'heure') return ''
  const d = new Date(t.fin)
  return `à ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// Son de fin (le navigateur l'autorise après un premier clic sur la page)
let audio = null
function sonner() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)()
    if (audio.state === 'suspended') audio.resume()
    for (let i = 0; i < 3; i++) {
      const o = audio.createOscillator()
      const g = audio.createGain()
      o.frequency.value = 880
      g.gain.setValueAtTime(0.0001, audio.currentTime + i * 0.35)
      g.gain.exponentialRampToValueAtTime(0.3, audio.currentTime + i * 0.35 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + i * 0.35 + 0.25)
      o.connect(g).connect(audio.destination)
      o.start(audio.currentTime + i * 0.35)
      o.stop(audio.currentTime + i * 0.35 + 0.3)
    }
  } catch (e) {
    // pas de son possible : l'affichage rouge et la notification suffisent
  }
}
</script>

<template>
  <section class="panneau timers">
    <div class="tete">
      <h2>Timers</h2>
      <div class="show" :class="{ encours: showEnCours(show) }">
        <span class="lbl-show">Show :</span>
        <span class="duree-show">{{ show ? formatChrono(dureeShow(show, maintenant)) : '0:00' }}</span>
        <button class="btn" :class="showEnCours(show) ? 'stop' : 'primaire'" @click="basculerShow">{{ showEnCours(show) ? '■ Show stop' : '▶ Show start' }}</button>
      </div>
      <div class="horloge-s" aria-label="Heure">{{ horloge }}</div>
    </div>

    <div v-if="timers.length" class="liste">
      <div v-for="t in timers" :key="t.id" class="timer" :class="[t.type, etatTimer(t, maintenant)]">
        <input class="libelle" :value="t.libelle" aria-label="Libellé" @change="renommer(t, $event.target.value)" />
        <div class="valeur">{{ affichage(t) }}</div>
        <div class="sous small">
          <template v-if="t.type === 'chrono'">chronomètre</template>
          <template v-else-if="t.type === 'heure'">{{ cible(t) }}</template>
          <template v-else>sur {{ formatDuree(t.duree) }}</template>
          <template v-if="etatTimer(t, maintenant) === 'fini'"> · terminé</template>
          <template v-else-if="etatTimer(t, maintenant) === 'pause'"> · en pause</template>
        </div>
        <div v-if="t.type !== 'chrono'" class="barre"><i :style="{ width: progression(t, maintenant) * 100 + '%' }"></i></div>
        <div class="actions">
          <button v-if="t.type !== 'heure'" class="btn" :title="t.depart != null ? 'Pause' : 'Démarrer'" @click="basculerTimer(t)">{{ t.depart != null ? '⏸' : '▶' }}</button>
          <button v-if="t.type !== 'heure'" class="btn discret" title="Remettre à zéro" @click="remettre(t)">↺</button>
          <template v-if="t.type !== 'chrono'">
            <button class="btn discret" title="Retirer une minute" @click="changerTemps(t, -60000)">−1</button>
            <button class="btn discret" title="Ajouter une minute" @click="changerTemps(t, 60000)">+1</button>
          </template>
          <button class="btn discret suppr" title="Supprimer" @click="retirer(t)">✕</button>
        </div>
      </div>
    </div>

    <form class="ajout" @submit.prevent="ajouter()">
      <select v-model="type" aria-label="Type">
        <option v-for="x in TYPES_TIMER" :key="x.id" :value="x.id">{{ x.label }}</option>
      </select>
      <input v-model="libelle" class="lib" placeholder="Libellé (Entracte, Ouverture des portes…)" maxlength="80" aria-label="Libellé" />
      <input v-if="type === 'rebours'" v-model="duree" class="court" placeholder="Durée : 15, 1:30, 1h" aria-label="Durée" />
      <input v-else-if="type === 'heure'" v-model="heure" type="time" class="court" aria-label="Heure" />
      <button class="btn primaire" type="submit">＋ Ajouter</button>
      <span class="rapides">
        <button v-for="m in DUREES_RAPIDES" :key="m" type="button" class="btn discret" :title="`Compte à rebours de ${m} min`" @click="ajouter(m * 60000)">{{ m }} min</button>
      </span>
    </form>
    <p class="small muted">Durée : « 15 » = 15 min, « 1:30 » = 1 min 30, « 1h30 », « 90s ». Un compte à rebours terminé sonne, passe en rouge et continue en négatif (dépassement). Les timers restent dans ce navigateur, même après un rechargement.
      <template v-if="enLigne"> 📱 Synchronisés avec l'app mobile<template v-if="tm.erreur"> — <span class="erreur-sync">{{ tm.erreur }}</span></template><template v-else-if="tm.enLigne"> (à {{ heureSeconde(Date.parse(tm.enLigne)) }})</template>.</template>
      <template v-else> Pour les partager avec l'app mobile : Paramètres → Synchronisation en ligne.</template></p>
  </section>

  <!-- Journal des timers, en bas de la page Jour J -->
  <Teleport defer to="#journal-timers">
    <section class="panneau journal-timers">
      <div class="tete">
        <h2>Journal des timers</h2>
        <button v-if="journal.length" class="btn discret" @click="effacerJournal">Effacer</button>
      </div>
      <p v-if="!journal.length" class="small muted">Chaque action (Show start / stop, ajout, démarrage, pause, fin, suppression…) s'inscrit ici avec son heure.</p>
      <div v-for="g in jours" :key="g.jour" class="jour-journal">
        <div class="lbl">{{ jourLong(g.jour) }}</div>
        <div v-for="e in g.entrees" :key="e.id" class="entree" :class="e.type">
          <span class="h">{{ heureSeconde(e.quand) }}</span>
          <b>{{ e.libelle }}</b>
          <span class="type">{{ EVENEMENTS_TIMER[e.type] }}</span>
          <span class="small muted">{{ e.detail }}</span>
        </div>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
.timers { padding: 16px 20px; margin-bottom: 14px; }
.tete { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 6px; }
h2 { margin: 0 0 10px; }
.show { display: flex; align-items: center; gap: 10px; margin-left: auto; border: 1px solid var(--line); border-radius: 10px; padding: 6px 8px 6px 14px; }
.show.encours { border-color: var(--accent); }
.lbl-show { font-weight: 700; }
.duree-show { font-size: 30px; font-weight: 700; font-variant-numeric: tabular-nums; min-width: 4.2ch; }
.show .btn.stop { background: #c0392b; border-color: #c0392b; color: #fff; }
.journal-timers { padding: 16px 20px; margin-top: 14px; }
.jour-journal { margin-top: 8px; }
.lbl { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.entree { display: grid; grid-template-columns: 80px 200px 130px 1fr; gap: 10px; padding: 5px 0; border-top: 1px solid var(--line); align-items: baseline; }
.entree .h { font-variant-numeric: tabular-nums; font-weight: 600; }
.entree.fin .type, .entree.show-stop .type { color: #c0392b; font-weight: 700; }
.entree.show-start .type { color: var(--accent); font-weight: 700; }
.erreur-sync { color: #c0392b; }
.horloge-s { font-size: 40px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; line-height: 1; }
.liste { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; margin: 8px 0 14px; }
.timer { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; background: var(--panel); }
.timer .libelle { border: 0; background: transparent; font-weight: 700; font-size: 15px; padding: 0; color: var(--ink); }
.timer .valeur { font-size: 42px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.05; letter-spacing: -0.02em; }
.timer .sous { color: var(--muted); }
.timer.pause .valeur { opacity: 0.55; }
.timer.fini { border-color: #c0392b; background: rgba(192, 57, 43, 0.1); }
.timer.fini .valeur { color: #c0392b; animation: pulse 1s ease-in-out infinite alternate; }
@keyframes pulse { from { color: #c0392b; } to { color: #6e1c13; } }
.barre { height: 5px; border-radius: 3px; background: var(--line); overflow: hidden; }
.barre i { display: block; height: 100%; background: var(--accent); }
.timer.fini .barre i { background: #c0392b; }
.actions { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
.actions .suppr { margin-left: auto; }
.ajout { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.ajout select { width: auto; }
.ajout .lib { flex: 1; min-width: 220px; }
.ajout .court { width: 170px; }
.rapides { display: inline-flex; gap: 4px; flex-wrap: wrap; }
@media print { .timers { display: none; } }
@media (max-width: 700px) { .entree { grid-template-columns: 70px 1fr; } }
</style>
