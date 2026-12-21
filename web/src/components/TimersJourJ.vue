<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { toast } from '../state.js'
import { TYPES_TIMER, DUREES_RAPIDES, nouveauTimer, valeur, etatTimer, progression, basculer, reinitialiser, ajouterTemps, aSignaler, formatDuree, formatChrono, timersValides } from '../timers.js'

// Timers du Jour J : horloge à la seconde, chronomètres, comptes à rebours (durée ou jusqu'à une heure) avec libellé.
// Gardés dans ce navigateur (localStorage) : ils continuent après un rechargement de la page.
const CLE = 'rg-timers'
const timers = ref([])
try {
  timers.value = timersValides(JSON.parse(localStorage.getItem(CLE) || '[]'))
} catch (e) {
  timers.value = []
}
const garder = () => {
  try {
    localStorage.setItem(CLE, JSON.stringify(timers.value))
  } catch (e) {
    // stockage plein ou interdit : les timers restent pour cette page
  }
}

const maintenant = ref(Date.now())
let tic = null
onMounted(() => {
  tic = setInterval(() => {
    maintenant.value = Date.now()
    const r = aSignaler(timers.value, maintenant.value)
    if (r.fini.length) {
      timers.value = r.timers
      garder()
      for (const id of r.fini) toast(`⏰ ${timers.value.find((t) => t.id === id)?.libelle} : terminé`, 'erreur')
      sonner()
    }
  }, 250)
})
onUnmounted(() => clearInterval(tic))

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
  timers.value = [...timers.value, t]
  garder()
  libelle.value = ''
  duree.value = ''
}
function maj(t, f) {
  timers.value = timers.value.map((x) => (x.id === t.id ? f(x, Date.now()) : x))
  garder()
}
function retirer(t) {
  timers.value = timers.value.filter((x) => x.id !== t.id)
  garder()
}
function renommer(t, texte) {
  maj(t, (x) => ({ ...x, libelle: String(texte || '').trim().slice(0, 80) || x.libelle }))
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
          <button v-if="t.type !== 'heure'" class="btn" :title="t.depart != null ? 'Pause' : 'Démarrer'" @click="maj(t, basculer)">{{ t.depart != null ? '⏸' : '▶' }}</button>
          <button v-if="t.type !== 'heure'" class="btn discret" title="Remettre à zéro" @click="maj(t, reinitialiser)">↺</button>
          <template v-if="t.type !== 'chrono'">
            <button class="btn discret" title="Retirer une minute" @click="maj(t, (x, n) => ajouterTemps(x, -60000, n))">−1</button>
            <button class="btn discret" title="Ajouter une minute" @click="maj(t, (x, n) => ajouterTemps(x, 60000, n))">+1</button>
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
    <p class="small muted">Durée : « 15 » = 15 min, « 1:30 » = 1 min 30, « 1h30 », « 90s ». Un compte à rebours terminé sonne, passe en rouge et continue en négatif (dépassement). Les timers restent dans ce navigateur, même après un rechargement.</p>
  </section>
</template>

<style scoped>
.timers { padding: 16px 20px; margin-bottom: 14px; }
.tete { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
h2 { margin: 0 0 10px; }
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
</style>
