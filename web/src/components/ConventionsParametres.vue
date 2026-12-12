<script setup>
import { computed, ref } from 'vue'
import { CONVENTIONS_PROPOSEES } from '../conventions.js'
import { state } from '../state.js'
import { lieux } from '../annuaire.js'

// Paramètres → Conventions collectives : seuils de chaque convention, choisie sur la fiche
// d'un lieu ou dans un projet. `f` = formulaire des Paramètres (f.conventions, enregistré avec lui).
const props = defineProps({ f: { type: Object, required: true } })
const ouverte = ref('')
const liste = computed(() => props.f.conventions || CONVENTIONS_PROPOSEES)
const copie = (x) => JSON.parse(JSON.stringify(x))
function modifier(id) {
  if (!props.f.conventions) props.f.conventions = copie(CONVENTIONS_PROPOSEES)
  ouverte.value = ouverte.value === id ? '' : id
}
const enCours = computed(() => (props.f.conventions || []).find((c) => c.id === ouverte.value))
function basculer(cle, t) {
  const r = enCours.value.regles
  const l = r[cle] || []
  r[cle] = l.includes(t) ? l.filter((x) => x !== t) : [...l, t]
}
function reinitialiser() {
  if (!confirm('Remettre les seuils proposés pour toutes les conventions ?')) return
  delete props.f.conventions
  ouverte.value = ''
}
// Où chaque convention est utilisée (lieux, projets)
function usages(id) {
  const nl = lieux.etat.doc.items.filter((l) => l.convention === id).length
  const np = (state.projets || []).filter((p) => p.convention === id && p.statut !== 'Archivé').length
  return [nl ? `${nl} lieu${nl > 1 ? 'x' : ''}` : '', np ? `${np} projet${np > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ')
}
const resume = (r) =>
  [
    `${r.dureeMaxJourHeures || 10} h/j${r.dureeMaxDerogationHeures ? ` (${r.dureeMaxDerogationHeures} h : ${(r.typesDureeDerogation || []).join(', ').toLowerCase() || '—'})` : ''}`,
    `repos ${r.reposQuotidienHeures || 11} h${r.reposReduitHeures ? ` (réduit ${r.reposReduitHeures} h)` : ''}`,
    r.amplitudeMaxHeures ? `amplitude ${r.amplitudeMaxHeures} h` : '',
    `${r.dureeMaxSemaineHeures || 48} h/sem.`,
    r.moyenneSemaineHeures ? `moy. ${r.moyenneSemaineHeures} h sur ${r.moyenneSemaineNb || 12} sem.` : '',
    r.pauseApresHeures ? `pause ${r.pauseMinutes || 20} min après ${r.pauseApresHeures} h` : '',
  ]
    .filter(Boolean)
    .join(' · ')
</script>

<template>
  <section id="conventions" class="panneau">
    <h2>Conventions collectives (par lieu ou par projet)</h2>
    <p class="small muted">
      Choisissez la convention sur la fiche d'un <b>lieu</b> (reprise par ses projets) ou dans un <b>projet</b> (prioritaire). Les contrôles de ce projet (durée, repos, amplitude, pauses) suivent alors ces seuils ; sans convention, les règles générales ci-dessus s'appliquent. Deux projets le même jour : la règle la plus stricte.
      La convention qui s'applique est celle de l'<b>employeur</b>. Seuils proposés <b>à vérifier</b> dans le texte de la convention et vos accords.
    </p>
    <table class="liste">
      <tbody>
        <template v-for="c in liste" :key="c.id">
          <tr>
            <td>
              <b>{{ c.nom }}</b>
              <div class="small">{{ resume(c.regles) }}</div>
              <div v-if="c.note" class="small muted">{{ c.note }}</div>
              <div v-if="usages(c.id)" class="small ok">Utilisée par {{ usages(c.id) }}</div>
            </td>
            <td class="actions nowrap"><button class="btn discret" @click="modifier(c.id)">{{ ouverte === c.id ? 'Fermer' : 'Modifier' }}</button></td>
          </tr>
          <tr v-if="ouverte === c.id && enCours">
            <td colspan="2">
              <div class="grille">
                <label class="champ large"><span>Nom</span><input v-model="enCours.nom" /></label>
                <label class="champ"><span>Repos quotidien (h)</span><input v-model.number="enCours.regles.reposQuotidienHeures" type="number" min="0" step="0.5" /></label>
                <label class="champ"><span>Repos réduit (h, 0 = non)</span><input v-model.number="enCours.regles.reposReduitHeures" type="number" min="0" step="0.5" /></label>
                <label class="champ"><span>Durée maximale par jour (h)</span><input v-model.number="enCours.regles.dureeMaxJourHeures" type="number" min="0" step="0.5" /></label>
                <label class="champ"><span>Durée portée à (h, 0 = non)</span><input v-model.number="enCours.regles.dureeMaxDerogationHeures" type="number" min="0" step="0.5" /></label>
                <label class="champ"><span>Amplitude maximale (h, 0 = 24 − repos)</span><input v-model.number="enCours.regles.amplitudeMaxHeures" type="number" min="0" step="0.5" /></label>
                <label class="champ"><span>Durée maximale par semaine (h)</span><input v-model.number="enCours.regles.dureeMaxSemaineHeures" type="number" min="0" step="0.5" /></label>
                <label class="champ"><span>Moyenne par semaine (h, 0 = non)</span><input v-model.number="enCours.regles.moyenneSemaineHeures" type="number" min="0" step="0.5" /></label>
                <label class="champ"><span>… sur (semaines)</span><input v-model.number="enCours.regles.moyenneSemaineNb" type="number" min="2" step="1" /></label>
                <label class="champ"><span>Pause après (h, 0 = non)</span><input v-model.number="enCours.regles.pauseApresHeures" type="number" min="0" step="0.5" /></label>
                <label class="champ"><span>Durée de la pause (min)</span><input v-model.number="enCours.regles.pauseMinutes" type="number" min="0" step="5" /></label>
              </div>
              <template v-if="enCours.regles.reposReduitHeures > 0">
                <p class="small">Repos réduit pour les journées qui comprennent :</p>
                <div class="puces"><button v-for="t in f.listes.typesEvenement || []" :key="t" class="puce" :class="{ choisie: (enCours.regles.typesReposReduit || []).includes(t) }" @click="basculer('typesReposReduit', t)">{{ t }}</button></div>
              </template>
              <template v-if="enCours.regles.dureeMaxDerogationHeures > 0">
                <p class="small">Durée portée à {{ enCours.regles.dureeMaxDerogationHeures }} h pour les journées qui comprennent :</p>
                <div class="puces"><button v-for="t in f.listes.typesEvenement || []" :key="t" class="puce" :class="{ choisie: (enCours.regles.typesDureeDerogation || []).includes(t) }" @click="basculer('typesDureeDerogation', t)">{{ t }}</button></div>
              </template>
              <label class="champ large"><span>Note</span><input v-model="enCours.note" /></label>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
    <p v-if="f.conventions" class="small"><button class="btn discret" @click="reinitialiser">Remettre les seuils proposés</button></p>
  </section>
</template>

<style scoped>
.puces { display: flex; flex-wrap: wrap; gap: 5px; }
.puce { border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 99px; padding: 3px 10px; font: inherit; font-size: 12.5px; cursor: pointer; }
.puce.choisie { background: var(--accent); border-color: var(--accent); color: #fff; }
.puce.libre { color: var(--muted); border-style: dashed; }
.puces { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 10px; }
td .grille { margin-top: 8px; }
</style>
