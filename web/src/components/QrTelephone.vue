<script setup>
import { computed } from 'vue'
import qrcode from 'qrcode-generator'
import { toast } from '../state.js'
import { lienAssociation, relaisActif } from '../relais.js'

// QR code à scanner avec l'appareil photo du téléphone (iPhone ou Android) :
// ouvre l'app RGtool Jour J déjà reliée à RG (synchronisation en ligne active),
// sinon simplement l'app, à installer sur l'écran d'accueil.
const emit = defineEmits(['fermer'])
const props = defineProps({ accueil: Boolean }) // premier lancement avec licence active
const APP = 'https://frbou.github.io/rg-jourj/'
const relie = computed(() => relaisActif())
const lien = computed(() => (relie.value ? lienAssociation() : APP))
const svg = computed(() => {
  const qr = qrcode(0, 'M')
  qr.addData(lien.value)
  qr.make()
  return qr.createSvgTag({ cellSize: 5, margin: 4, scalable: true })
})
async function copier() {
  try {
    await navigator.clipboard.writeText(lien.value)
    toast(relie.value ? 'Lien copié. Il contient la clé : ne l’envoyez qu’à vous-même.' : 'Adresse de l’app copiée')
  } catch {
    toast('Copie impossible', 'erreur')
  }
}
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')" @keydown.esc="emit('fermer')">
    <div class="modale qr-modale" role="dialog" aria-label="QR code pour le téléphone">
      <h2>{{ props.accueil ? 'Votre licence est active : installez l’app mobile' : 'Installer l\'app sur le téléphone' }}</h2>
      <p v-if="props.accueil" class="small">RGtool Jour J, sur votre téléphone : déroulé du jour, main courante, contacts, pointage des heures, vos dispos. Scannez ce code maintenant (ou plus tard : Paramètres → Synchronisation en ligne → 📱 QR code).</p>
      <div class="qr-bloc">
        <div class="qr" v-html="svg"></div>
        <div class="consignes small">
          <p v-if="relie"><b>Déjà relié à RG</b> : la journée, vos dispos et la main courante passeront toutes seules entre le téléphone et RG.</p>
          <p v-else class="muted">La synchronisation en ligne n'est pas activée : ce code ouvre seulement l'app. Activez-la ci-dessous pour un code qui relie aussi le téléphone à RG.</p>
          <p><b>iPhone</b> : ouvrez l'<b>Appareil photo</b>, visez le code, touchez le lien qui apparaît (Safari s'ouvre). Puis <b>Partager</b> ⬆︎ → <b>Sur l'écran d'accueil</b> → <b>Ajouter</b>.</p>
          <p><b>Android</b> : ouvrez l'<b>Appareil photo</b> (ou Google Lens), visez le code, touchez le lien (Chrome s'ouvre). Puis le bouton <b>Installer RGtool Jour J</b> de la page, ou menu ⋮ → <b>Installer l'application</b>.</p>
          <p v-if="relie" class="attention">Ce code contient la clé de vos données : ne le photographiez pas et ne le partagez pas.</p>
        </div>
      </div>
      <div class="actions">
        <button class="btn" @click="copier">Copier le lien</button>
        <button class="btn primaire" @click="emit('fermer')">{{ props.accueil ? 'Plus tard' : 'Fermer' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.qr-modale { width: min(640px, 100%); }
.qr-bloc { display: flex; gap: 20px; align-items: flex-start; flex-wrap: wrap; }
.qr { width: 220px; flex: none; background: #fff; padding: 8px; border-radius: 8px; line-height: 0; }
.qr :deep(svg) { width: 100%; height: auto; }
.consignes { flex: 1; min-width: 240px; }
.consignes p { margin: 0 0 8px; }
.attention { color: var(--warn); }
</style>
