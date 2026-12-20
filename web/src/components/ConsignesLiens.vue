<script setup>
import { computed, ref } from 'vue'
import { toast, isoLocal } from '../state.js'
import { relais } from '../relais.js'
import { liensMc, lienOuvert, envoyerConsigne, retirerConsigne, etatVu, MAX_CONSIGNE } from '../liensMainCourante.js'

// Consignes de la régie vers les personnes qui ont un lien de saisie : bandeau bleu sur leur page,
// « Vu » tracé ici (heure de lecture par personne). Aussi envoyables depuis l'app mobile.
const props = defineProps({ projet: Object, liens: Array })

const ouverts = computed(() => props.liens.filter((l) => lienOuvert(l)))
const profils = computed(() => [...new Set(ouverts.value.map((l) => l.profil))].sort((a, b) => a.localeCompare(b, 'fr')))
const texte = ref('')
const choisis = ref(new Set())
const enCours = ref(false)
const serveurAncien = computed(() => relais.versionServeur && relais.versionServeur < 14)

const tous = computed(() => ouverts.value.length && ouverts.value.every((l) => choisis.value.has(l.id)))
function basculerTous() {
  choisis.value = tous.value ? new Set() : new Set(ouverts.value.map((l) => l.id))
}
function basculerProfil(p) {
  const ids = ouverts.value.filter((l) => l.profil === p).map((l) => l.id)
  const s = new Set(choisis.value)
  const tousLa = ids.every((id) => s.has(id))
  for (const id of ids) tousLa ? s.delete(id) : s.add(id)
  choisis.value = s
}
const profilActif = (p) => ouverts.value.filter((l) => l.profil === p).every((l) => choisis.value.has(l.id))
function basculer(id) {
  const s = new Set(choisis.value)
  s.has(id) ? s.delete(id) : s.add(id)
  choisis.value = s
}

async function envoyer() {
  const liste = ouverts.value.filter((l) => choisis.value.has(l.id))
  if (!texte.value.trim() || !liste.length) return
  enCours.value = true
  try {
    const r = await envoyerConsigne({ projet: props.projet, texte: texte.value, liens: liste })
    texte.value = ''
    toast(`Consigne envoyée à ${Object.keys(r.consigne.envois).length} personne(s)` + (r.refus ? ` (${r.refus} refus du serveur)` : '') + '.', r.refus ? 'erreur' : 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    enCours.value = false
  }
}

const consignes = computed(() => (liensMc.etat.doc.consignes || []).filter((c) => c.projetId === props.projet.id).sort((a, b) => b.quand.localeCompare(a.quand)))
const ouverte = ref('')
const nomLien = (id) => liensMc.etat.doc.items.find((l) => l.id === id)?.nom || 'lien retiré'
const destinataires = (c) => Object.entries(c.envois || {}).map(([id, e]) => ({ id, nom: nomLien(id), vu: e.vu })).sort((a, b) => (a.vu ? 1 : 0) - (b.vu ? 1 : 0) || a.nom.localeCompare(b.nom, 'fr'))
const heure = (iso) => (iso ? iso.slice(11, 16).replace(':', ' h ') : '')
const quand = (iso) => {
  const d = new Date(iso.slice(0, 10) + 'T12:00')
  const auj = isoLocal()
  return (iso.slice(0, 10) === auj ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' · ') + heure(iso)
}
async function retirer(c) {
  if (!confirm('Retirer cette consigne des pages des personnes ? (elle reste ici, barrée)')) return
  try {
    await retirerConsigne(c)
    toast('Consigne retirée.', 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
</script>

<template>
  <div class="consignes">
    <h4>📣 Consignes aux personnes <span class="muted small">— bandeau bleu sur leur page, « vu » tracé ici</span></h4>
    <p v-if="serveurAncien" class="avert small">Les consignes ont besoin de l'index.php version 14 (le vôtre : {{ relais.versionServeur }}) : téléchargez-le à nouveau dans Paramètres → Synchronisation en ligne et redéposez-le.</p>
    <p v-else-if="!ouverts.length" class="muted small">Créez d'abord un lien (ouvert) pour envoyer une consigne.</p>
    <form v-else class="saisie" @submit.prevent="envoyer">
      <textarea v-model="texte" :maxlength="MAX_CONSIGNE" rows="2" placeholder="Ex. : ouverture des portes retardée à 20 h 15, garder l'entrée côté parc fermée" aria-label="Consigne"></textarea>
      <div class="dest">
        <button type="button" class="puce" :class="{ actif: tous }" @click="basculerTous">Tous ({{ ouverts.length }})</button>
        <button v-for="p in profils" :key="p" type="button" class="puce" :class="{ actif: profilActif(p) }" @click="basculerProfil(p)">{{ p }}</button>
        <span class="sep"></span>
        <button v-for="l in ouverts" :key="l.id" type="button" class="puce nom" :class="{ actif: choisis.has(l.id) }" @click="basculer(l.id)">{{ l.nom }}</button>
      </div>
      <button class="btn primaire" :disabled="enCours || !texte.trim() || !choisis.size">📣 Envoyer à {{ choisis.size }} personne(s)</button>
    </form>

    <ul v-if="consignes.length" class="historique">
      <li v-for="c in consignes" :key="c.id" :class="{ retiree: c.retiree }">
        <div class="ligne" @click="ouverte = ouverte === c.id ? '' : c.id">
          <span class="h">{{ quand(c.quand) }}</span>
          <span class="t">{{ c.texte }}</span>
          <span class="vu" :class="{ complet: etatVu(c).vus === etatVu(c).total }">{{ c.retiree ? 'retirée' : `vu ${etatVu(c).vus}/${etatVu(c).total}` }}</span>
          <span v-if="c.origine === 'telephone'" class="muted small" title="Envoyée depuis l'app mobile">📱</span>
        </div>
        <div v-if="ouverte === c.id" class="detail">
          <span v-for="d in destinataires(c)" :key="d.id" class="qui" :class="{ ok: d.vu }">{{ d.vu ? '✓' : '○' }} {{ d.nom }}<template v-if="d.vu"> · {{ heure(d.vu) }}</template></span>
          <button v-if="!c.retiree" type="button" class="btn discret mini danger" @click="retirer(c)">Retirer des pages</button>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.consignes { margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--line); }
.consignes h4 { font-size: 13px; margin: 0 0 6px; }
.saisie textarea { width: 100%; box-sizing: border-box; }
.dest { display: flex; flex-wrap: wrap; gap: 5px; margin: 6px 0; align-items: center; }
.puce { font-size: 12px; padding: 3px 9px; border-radius: 99px; border: 1px solid var(--line); background: transparent; color: inherit; cursor: pointer; }
.puce.actif { background: #1f5fa8; border-color: #1f5fa8; color: #fff; }
.sep { width: 1px; height: 18px; background: var(--line); margin: 0 3px; }
.historique { list-style: none; padding: 0; margin: 10px 0 0; }
.historique li { border-top: 1px solid var(--line); padding: 5px 0; }
.ligne { display: flex; gap: 10px; align-items: baseline; cursor: pointer; font-size: 13px; }
.ligne .h { white-space: nowrap; color: var(--muted, #888); font-variant-numeric: tabular-nums; }
.ligne .t { flex: 1; white-space: pre-wrap; }
.ligne .vu { white-space: nowrap; font-size: 12px; padding: 1px 8px; border-radius: 99px; background: color-mix(in srgb, #1f5fa8 18%, transparent); }
.ligne .vu.complet { background: color-mix(in srgb, #2e7d4f 25%, transparent); }
.retiree .t { text-decoration: line-through; opacity: 0.6; }
.detail { display: flex; flex-wrap: wrap; gap: 6px 12px; padding: 5px 0 2px 56px; font-size: 12px; align-items: center; }
.qui { opacity: 0.7; }
.qui.ok { opacity: 1; color: #2e7d4f; }
.mini { font-size: 12px; padding: 3px 8px; }
.avert { background: #fff6e0; border: 1px solid #f0d58c; border-radius: 6px; padding: 6px 10px; color: #6b4e00; }
</style>
