<script setup>
// Paramètres → Phases des projets : noms des 4 phases (groupes d'onglets du projet) et phases en plus pour les tâches
import { computed } from 'vue'
import { PHASES_DEFAUT, phasesDe } from '../phases.js'

const props = defineProps({ f: Object })
const liste = computed(() => phasesDe(props.f))
const estBase = (id) => PHASES_DEFAUT.some((p) => p.id === id)
const edit = () => (props.f.phasesProjet ||= JSON.parse(JSON.stringify(phasesDe(props.f))))
function renommer(id, nom) {
  const p = edit().find((x) => x.id === id) || (edit().push({ id, nom }), edit().at(-1))
  p.nom = nom.trim() || PHASES_DEFAUT.find((d) => d.id === id)?.nom || p.nom
}
const ajouter = () => edit().push({ id: 'ph' + Date.now().toString(36), nom: 'Nouvelle phase' })
const supprimer = (id) => {
  const l = edit()
  l.splice(l.findIndex((x) => x.id === id), 1)
}
</script>

<template>
  <section id="phases" class="panneau">
    <div class="titre-bloc">
      <h2>Phases des projets</h2>
      <button type="button" class="btn" @click="ajouter">+ Phase</button>
    </div>
    <p class="muted small">Chaque tâche d'un projet a une phase (sans phase : la deuxième, préparation) et une durée ; l'onglet Gantt du projet les montre sur une frise. Les quatre premières phases regroupent aussi les onglets du projet ; une phase ajoutée sert seulement à classer les tâches.</p>
    <div v-for="(p, i) in liste" :key="p.id" class="phase">
      <span class="n">{{ i + 1 }}</span>
      <input :value="p.nom" :aria-label="`Nom de la phase ${i + 1}`" @change="renommer(p.id, $event.target.value)" />
      <span v-if="estBase(p.id)" class="small muted">groupe d'onglets</span>
      <button v-else type="button" class="btn discret mini danger" @click="supprimer(p.id)">Supprimer</button>
    </div>
  </section>
</template>

<style scoped>
.phase { display: flex; align-items: center; gap: 10px; padding: 6px 0; }
.phase input { max-width: 340px; }
.n { width: 22px; height: 22px; border-radius: 50%; background: var(--soft); display: grid; place-items: center; font-size: 12px; font-weight: 600; flex: none; }
.phase .small { min-width: 120px; }
</style>
