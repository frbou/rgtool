<script setup>
import { ref } from 'vue'
import { toast } from '../state.js'
import { agregePlanning, chargerPlanningsAgreges } from '../planning.js'
import { agenda, chargerExterne, calendriersConfigures } from '../agenda.js'
import { opportunites } from '../bureau.js'
import { intermittence, reglages } from '../intermittence.js'
import { envoyerDisposIphone } from '../dispos.js'
import { relaisActif } from '../relais.js'
import { lireRetourIphone, importerRetourIphone, resumeImport } from '../iphone.js'

// « Mes dispos » sur l'iPhone : envoi du fichier par AirDrop, import des options posées sur l'iPhone.
const occupe = ref(false)
async function preparer(airdrop = false) {
  occupe.value = true
  try {
    await Promise.all([
      chargerPlanningsAgreges(),
      agenda.etat.charge ? null : agenda.charger(),
      opportunites.etat.charge ? null : opportunites.charger(),
      intermittence.etat.charge ? null : intermittence.charger(),
      calendriersConfigures().length ? chargerExterne().catch(() => null) : null,
    ])
    const d = await envoyerDisposIphone(agregePlanning.sources, airdrop === true)
    if (d && !reglages().personneId) toast('Astuce : choisissez « Moi dans le répertoire » (Bureau → Intermittence) pour envoyer aussi vos convocations jour par jour.')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    occupe.value = false
  }
}
async function importer(ev) {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  try {
    const d = await lireRetourIphone(f)
    toast(resumeImport(await importerRetourIphone(null, d)))
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
</script>

<template>
  <button class="btn" :disabled="occupe" title="Vos occupations des 13 prochains mois et votre bilan intermittence, pour l'app mobile RGtool Jour J (onglet Dispos), par AirDrop" @click="preparer">📱 Mes dispos → téléphone</button>
  <button v-if="relaisActif()" class="btn discret" :disabled="occupe" title="Envoyer aussi le fichier par AirDrop" @click="preparer(true)">AirDrop</button>
  <label class="btn fichier-iphone" title="Fichier « RG téléphone » reçu par AirDrop : les options posées sur le téléphone deviennent des pistes">
    📱 Importer depuis le téléphone<input type="file" accept=".json,application/json" @change="importer" />
  </label>
</template>

<style scoped>
.fichier-iphone { position: relative; overflow: hidden; cursor: pointer; }
.fichier-iphone input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
</style>
