<script setup>
import { LIENS_DON, PRIX_SOUTIEN } from '../soutien.js'

// Rappel mensuel « Soutenir RGtool » : fermable, réapparaît 30 jours plus tard,
// jamais avec une clé Soutien active.
const emit = defineEmits(['fermer', 'cle'])
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')" @keydown.esc="emit('fermer')">
    <div class="modale soutien-modale" role="dialog" aria-label="Soutenir RGtool">
      <h2><span class="coeur-titre">♥&#xFE0E;</span> Soutenir RGtool</h2>
      <p>RGtool est <b>libre et gratuit</b>, fait par un régisseur pour les régisseurs, sans publicité ni collecte de données.</p>
      <p>S'il vous fait gagner du temps, un soutien de <b>{{ PRIX_SOUTIEN }}</b> aide à le faire vivre : corrections, nouvelles fonctions, signature des programmes.
        En retour, vous recevez une <b>clé Soutien</b> qui retire ce rappel et la mention « Réalisé avec RGtool » sur les plannings et feuilles de route imprimés.</p>
      <div v-if="LIENS_DON.length" class="dons">
        <a v-for="l in LIENS_DON" :key="l.nom" class="btn primaire" :href="l.url" target="_blank" rel="noopener">{{ l.nom }} <span class="small">· {{ l.detail }}</span></a>
      </div>
      <p v-else class="small muted">Les liens de soutien seront bientôt disponibles.</p>
      <div class="actions">
        <button class="btn discret" @click="emit('cle')">J'ai une clé Soutien</button>
        <button class="btn" @click="emit('fermer')">Plus tard</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.coeur-titre { color: var(--accent); }
.soutien-modale { width: min(540px, 100%); }
.soutien-modale p { margin: 0 0 10px; }
.dons { display: flex; gap: 8px; flex-wrap: wrap; margin: 14px 0 6px; }
.dons .small { opacity: 0.85; font-weight: normal; }
</style>
