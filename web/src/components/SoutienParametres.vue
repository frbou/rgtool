<script setup>
import { nextTick, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { toast } from '../state.js'
import { soutien, LIENS_DON, PRIX_SOUTIEN, enregistrerCleSoutien, retirerCleSoutien } from '../soutien.js'

const cle = ref('')
const section = ref(null)
const route = useRoute()
// Lien « ♥ soutenir » du menu ou « J'ai une clé Soutien » : amène à cette section
function montrer() {
  if (route.hash !== '#soutien') return
  // après le chargement des autres sections, qui décale la page
  nextTick(() =>
    setTimeout(() => {
      section.value?.scrollIntoView({ block: 'start' })
      section.value?.querySelector('input')?.focus({ preventScroll: true })
    }, 400),
  )
}
onMounted(montrer)
watch(() => route.fullPath, montrer)
const enCours = ref(false)
const dateFr = (iso) => (iso ? new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '')

async function valider() {
  enCours.value = true
  try {
    await enregistrerCleSoutien(cle.value)
    cle.value = ''
    toast(soutien.actif ? `Merci ${soutien.nom} ! Clé Soutien activée.` : 'Clé enregistrée, mais elle a expiré.', soutien.actif ? 'ok' : 'erreur')
  } catch (e) {
    toast(e.status === 400 ? 'Clé Soutien non valide : vérifiez qu’elle est copiée en entier.' : e.message, 'erreur')
  }
  enCours.value = false
}
async function retirer() {
  if (!confirm('Retirer la clé Soutien de cet ordinateur ?')) return
  await retirerCleSoutien().catch((e) => toast(e.message, 'erreur'))
}
</script>

<template>
  <section id="soutien" ref="section" class="panneau">
    <h2><span class="coeur-titre">♥&#xFE0E;</span> Soutenir RGtool</h2>
    <p v-if="soutien.actif" class="small">
      <span class="ok">✓ Clé Soutien active</span> · {{ soutien.nom }}<template v-if="soutien.fin"> · jusqu'au {{ dateFr(soutien.fin) }}</template><template v-else> · sans limite</template>.
      Merci ! <button class="btn discret" @click="retirer">Retirer la clé</button>
    </p>
    <template v-else>
      <p class="small muted">
        RGtool est libre et gratuit (licence GPL). Un soutien de {{ PRIX_SOUTIEN }} aide à le faire vivre ; vous recevez une clé Soutien qui retire le rappel mensuel et la mention « Réalisé avec RGtool » sur les plannings et feuilles de route imprimés.
        <span v-if="soutien.expiree" class="err">Votre clé a expiré le {{ dateFr(soutien.fin) }}.</span>
      </p>
      <div v-if="LIENS_DON.length" class="ligne">
        <a v-for="l in LIENS_DON" :key="l.nom" class="btn" :href="l.url" target="_blank" rel="noopener">{{ l.nom }}</a>
      </div>
      <form class="ligne" @submit.prevent="valider">
        <input v-model="cle" placeholder="Collez votre clé Soutien (RGS1.…)" aria-label="Clé Soutien" spellcheck="false" autocomplete="off" />
        <button class="btn primaire" :disabled="!cle.trim() || enCours">Activer</button>
      </form>
    </template>
  </section>
</template>

<style scoped>
.coeur-titre { color: var(--accent); }
.ligne { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.ligne input { flex: 1; min-width: 260px; font-family: ui-monospace, monospace; font-size: 12px; }
</style>
