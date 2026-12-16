<script setup>
// Paramètres → Types de manifestation : types d'ERP qui conviennent et démarches à mettre dans la to-do
import { computed } from 'vue'
import { PROFILS_DEFAUT, profilsDe, tachesEnTexte, tachesDepuisTexte } from '../profils.js'
import { TYPES_ERP } from '../annuaire.js'

const props = defineProps({ f: Object })
const liste = computed(() => profilsDe(props.f))
// Les types proposés restent ceux de RG tant que rien n'est modifié ici
const edit = () => (props.f.profilsEvenement ||= JSON.parse(JSON.stringify(PROFILS_DEFAUT)))
const modifier = (i, champ, v) => {
  const p = edit()[i]
  if (champ === 'types') p.types = String(v).split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean)
  else if (champ === 'taches') p.taches = tachesDepuisTexte(v, p.taches)
  else p[champ] = v
}
const ajouter = () => edit().push({ id: 'p' + Date.now().toString(36), nom: 'Nouveau type', types: [], taches: [] })
const supprimer = (i) => edit().splice(i, 1)
const remettre = () => {
  if (confirm('Remettre les types de manifestation proposés par RG ? Vos modifications de cette liste seront perdues.')) delete props.f.profilsEvenement
}
const codes = TYPES_ERP.map((t) => t.code).join(', ')
</script>

<template>
  <section id="manifestations" class="panneau">
    <div class="titre-bloc">
      <h2>Types de manifestation</h2>
      <button type="button" class="btn" @click="ajouter">+ Type</button>
    </div>
    <p class="muted small">Choisi sur le projet (Infos). RG ajoute à sa to-do les démarches du type, avec une échéance comptée avant le début, et une <b>demande GN 6</b> (utilisation exceptionnelle des locaux, au maire, 2 mois avant) pour chaque lieu dont le type d'ERP — ou un type annexe — n'est pas dans la liste, ou qui n'est pas un ERP. Les lieux en plein air sur le domaine public (fiche du lieu) ajoutent la demande d'occupation de l'espace public. Chaque tâche n'est proposée qu'une fois par projet.</p>
    <div v-for="(p, i) in liste" :key="p.id" class="profil">
      <div class="grille">
        <label class="champ"><span>Nom</span><input :value="p.nom" @change="modifier(i, 'nom', $event.target.value)" /></label>
        <label class="champ" :title="'Codes : ' + codes"><span>Types d'ERP qui conviennent</span><input :value="(p.types || []).join(', ')" placeholder="Ex. L, CTS" @change="modifier(i, 'types', $event.target.value)" /></label>
        <label class="champ large"><span>Démarches à la to-do (une par ligne : « jours avant ; tâche »)</span><textarea :value="tachesEnTexte(p.taches)" rows="2" placeholder="Aucune. Ex. : 30 ; Déclaration SACEM" @change="modifier(i, 'taches', $event.target.value)"></textarea></label>
      </div>
      <button type="button" class="btn discret danger mini" @click="supprimer(i)">Supprimer ce type</button>
    </div>
    <p class="muted small">
      Délais indicatifs, à vérifier auprès de la mairie ou de la préfecture : buvette (débit de boissons temporaire) 15 jours, déclaration d'une manifestation de plus de 1 500 personnes 1 mois (souvent 2 au-delà de 5 000).
      <button v-if="f.profilsEvenement" type="button" class="btn discret mini" @click="remettre">Remettre les types proposés</button>
    </p>
  </section>
</template>

<style scoped>
.profil { border-top: 1px solid var(--ligne); padding: 12px 0; }
.profil .btn { margin-top: 6px; }
</style>
