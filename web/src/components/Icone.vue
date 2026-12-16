<script setup>
// Icônes du menu : traits simples, couleur du texte (currentColor).
defineProps({ nom: String, taille: { type: Number, default: 18 } })
const ICONES = {
  accueil: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="4" rx="1.5"/><rect x="13" y="10" width="7" height="10" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/>',
  bureau: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',
  agenda: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  jourj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  projets: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  planning: '<path d="M4 6h10M4 12h16M4 18h7"/>',
  individuel: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  heures: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M10 2h4"/>',
  todo: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
  notes: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  annuaire: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.6a5 5 0 0 1 5 5.4"/>',
  compagnies: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5l-5.3 2.9 1.2-6-4.5-4.1 6-.7z"/>',
  lieux: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  archives: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
  parametres: '<path d="M18.70 9.38 L21.45 10.31 L21.45 13.69 L18.70 14.62 L18.60 14.89 L19.88 17.49 L17.49 19.88 L14.89 18.60 L14.62 18.70 L13.69 21.45 L10.31 21.45 L9.38 18.70 L9.11 18.60 L6.51 19.88 L4.12 17.49 L5.40 14.89 L5.30 14.62 L2.55 13.69 L2.55 10.31 L5.30 9.38 L5.40 9.11 L4.12 6.51 L6.51 4.12 L9.11 5.40 L9.38 5.30 L10.31 2.55 L13.69 2.55 L14.62 5.30 L14.89 5.40 L17.49 4.12 L19.88 6.51 L18.60 9.11Z" stroke-linejoin="round"/><circle cx="12" cy="12" r="3"/>',
  aide: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17.5v.01"/>',
  sauver: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3"/><rect x="8" y="13" width="8" height="6"/>',
  quitter: '<path d="M12 3v8"/><path d="M6.3 6.6a8 8 0 1 0 11.4 0"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  parc: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v1M14 20h1M17 20h4v-3"/>',
  materiel: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M8 8V5h8v3M3 13h18M10 13v2h4v-2"/>',
  outils: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3.5 17.3a1.8 1.8 0 0 0 2.6 2.6l5.8-5.8a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  surete: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  ssiap: '<path d="M12 3c1 3 4 4.5 4 8.5a4 4 0 0 1-8 0c0-1.8.8-3 1.8-4 .2 1.5 1 2.3 2 2.5C11 8 11.5 5.5 12 3z"/><path d="M7 21h10"/>',
  degagements: '<path d="M4 20V4h9v16"/><path d="M13 12h7M17 9l3 3-3 3M10 12h.01"/>',
  structures: '<path d="M3 21h18M5 21V9h14v12M5 9l7-5 7 5M5 15h14M9 9v12M15 9v12"/>',
  dps: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M12 10.5v6M9 13.5h6"/>',
  rh: '<rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="2.2"/><path d="M5.8 17c.6-1.6 1.8-2.4 3.2-2.4s2.6.8 3.2 2.4M15 11h3M15 15h3M9 6V4h6v2"/>',
  contrat: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 17c1-1.5 2-1.5 2.5 0s1.5 1.5 2.5 0"/>',
}
</script>

<template>
  <svg
    class="icone"
    :width="taille"
    :height="taille"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    v-html="ICONES[nom] || ''"
  />
</template>

<style scoped>
.icone { flex: none; }
</style>
