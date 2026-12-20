<script setup>
import { computed, ref, watch } from 'vue'
import { toast } from '../state.js'
import { nouvelId } from '../collection.js'
import { journalDe } from '../journal.js'
import { vhssDe, BESOINS_PSH, CONSEILS_PSH, remplir, textePsh } from '../vhss.js'
import { relaisActif } from '../relais.js'
import { republierLiensProjet } from '../liensMainCourante.js'

// Onglet PSH du projet (personnes en situation de handicap) : réglages de l'accueil (repris sur la page
// des liens de saisie), bonnes pratiques et besoins reçus ou saisis (messages de la main courante portant `psh`).
// Les réglages sont rangés avec ceux de la procédure VHSS (vhss.json → reglages) : un seul envoi vers les liens.
const props = defineProps({ projet: Object })
const reglagesDoc = computed(() => vhssDe(props.projet.id))
const journal = computed(() => journalDe(props.projet.id))
watch(() => props.projet.id, () => { reglagesDoc.value.charger(); journal.value.charger() }, { immediate: true })

// --- Réglages ---
const reglages = ref({ accueilPsh: '', eas: '' })
watch(() => reglagesDoc.value.etat.charge, (c) => {
  if (!c) return
  const r = reglagesDoc.value.etat.doc.reglages || {}
  reglages.value = { accueilPsh: r.accueilPsh || '', eas: r.eas || '' }
}, { immediate: true })
const enregistrement = ref(false)
async function enregistrerReglages() {
  enregistrement.value = true
  try {
    reglagesDoc.value.etat.doc.reglages = {
      ...(reglagesDoc.value.etat.doc.reglages || {}),
      accueilPsh: reglages.value.accueilPsh.trim().slice(0, 200),
      eas: reglages.value.eas.trim().slice(0, 200),
    }
    await reglagesDoc.value.sauver()
    const n = relaisActif() ? await republierLiensProjet(props.projet) : 0
    toast(n ? `Réglages enregistrés : ${n} lien(s) de saisie mis à jour.` : 'Réglages enregistrés.', 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    enregistrement.value = false
  }
}
const conseils = computed(() => CONSEILS_PSH.map((c) => remplir(c, reglagesDoc.value.etat.doc.reglages || {})))

// --- Besoins ---
const filtre = ref('a_traiter')
const besoins = computed(() =>
  journal.value.etat.doc.items
    .filter((m) => m.psh)
    .filter((m) => filtre.value === 'tous' || (filtre.value === 'evacuation' ? m.psh.evacuation : m.psh.statut !== 'pris'))
    .sort((a, b) => b.quand.localeCompare(a.quand)),
)
const compte = (f) => journal.value.etat.doc.items.filter((m) => m.psh && (f === 'evacuation' ? m.psh.evacuation : m.psh.statut !== 'pris')).length
function basculer(m) {
  journal.value.modifier(m.id, { psh: { ...m.psh, statut: m.psh.statut === 'pris' ? 'a_traiter' : 'pris', le: new Date().toISOString() } })
}
function supprimer(m) {
  journal.value.supprimer(m.id, 'Besoin PSH supprimé')
}

const nouveau = ref(null)
const pad = (n) => String(n).padStart(2, '0')
function commencer() {
  const d = new Date()
  nouveau.value = { quand: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`, besoins: [], lieu: '', texte: '' }
}
const basculerBesoin = (v) => {
  const l = nouveau.value.besoins
  l.includes(v) ? l.splice(l.indexOf(v), 1) : l.push(v)
}
async function ajouter() {
  const n = nouveau.value
  if (!n.besoins.length && !n.texte.trim()) return toast('Choisissez au moins un besoin.', 'erreur')
  const psh = { besoins: n.besoins, lieu: n.lieu.trim(), evacuation: n.besoins.includes('Aide à l’évacuation'), statut: 'a_traiter' }
  journal.value.etat.doc.items.push({
    id: nouvelId('jrn'),
    quand: n.quand,
    service: 'Accueil public',
    severite: psh.evacuation ? 'incident' : 'suivre',
    texte: textePsh(psh, n.texte.trim()),
    psh,
    cree: new Date().toISOString(),
  })
  await journal.value.sauver()
  nouveau.value = null
  toast('Besoin ajouté (aussi dans la main courante).', 'ok')
}
const detail = (m) => m.texte.split('\n').slice(1).join('\n')
const fmt = (iso) => new Date(iso + ':00').toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const imprimer = () => window.print()
</script>

<template>
  <div class="psh">
    <div class="colonnes no-print">
      <section class="panneau">
        <h3>Réglages de l’accueil</h3>
        <p class="muted small">Repris dans les bonnes pratiques et sur la page des liens de saisie (onglet ♿ PSH).</p>
        <form class="reglages" @submit.prevent="enregistrerReglages">
          <label>Point d’accueil PSH <input v-model="reglages.accueilPsh" placeholder="Ex. : billetterie, gilet bleu" maxlength="200" /></label>
          <label>Espace d’attente sécurisé (évacuation) <input v-model="reglages.eas" placeholder="Ex. : palier escalier B, 1er étage" maxlength="200" /></label>
          <button class="btn primaire" :disabled="enregistrement || !reglagesDoc.etat.charge">Enregistrer</button>
        </form>
      </section>
      <section class="panneau">
        <h3>Bonnes pratiques d’accueil</h3>
        <ul class="conseils"><li v-for="(c, i) in conseils" :key="i">{{ c }}</li></ul>
      </section>
    </div>

    <section class="panneau">
      <div class="titre-liste">
        <h3>Besoins <span class="print-only">— {{ projet.nom }}</span></h3>
        <div class="filtres no-print">
          <button class="compteur" :class="{ actif: filtre === 'a_traiter' }" @click="filtre = 'a_traiter'">À prendre en charge <b>{{ compte('a_traiter') }}</b></button>
          <button class="compteur evac" :class="{ actif: filtre === 'evacuation' }" @click="filtre = 'evacuation'">Aide à l’évacuation <b>{{ compte('evacuation') }}</b></button>
          <button class="compteur" :class="{ actif: filtre === 'tous' }" @click="filtre = 'tous'">Tous</button>
          <button class="btn" @click="imprimer">Imprimer</button>
          <button v-if="!nouveau" class="btn" @click="commencer">＋ Nouveau besoin</button>
        </div>
      </div>

      <form v-if="nouveau" class="saisie no-print" @submit.prevent="ajouter">
        <div class="puces"><button v-for="v in BESOINS_PSH" :key="v" type="button" :class="{ actif: nouveau.besoins.includes(v) }" @click="basculerBesoin(v)">{{ v }}</button></div>
        <div class="ligne">
          <label>Quand <input v-model="nouveau.quand" type="datetime-local" required /></label>
          <label class="large">Où (placement, accès, rang) <input v-model="nouveau.lieu" maxlength="300" /></label>
        </div>
        <label>Précisions <textarea v-model="nouveau.texte" rows="2" maxlength="4000" placeholder="Ex. : réservation de M. X, arrive à 20 h avec un accompagnant"></textarea></label>
        <div class="boutons"><button type="button" class="btn" @click="nouveau = null">Annuler</button><button class="btn primaire">Ajouter</button></div>
      </form>

      <p v-if="journal.etat.charge && !besoins.length" class="muted small">
        {{ filtre === 'tous' ? 'Aucun besoin pour l’instant : ils arrivent des liens de saisie (onglet ♿ PSH) ou se saisissent ici.' : 'Rien dans cette liste.' }}
      </p>
      <table v-else class="liste">
        <tbody>
          <tr v-for="m in besoins" :key="m.id" :class="{ pris: m.psh.statut === 'pris', evac: m.psh.evacuation }">
            <td class="quand">{{ fmt(m.quand) }}</td>
            <td>
              <b>{{ m.psh.besoins.join(', ') || 'Besoin' }}</b>
              <span v-if="m.psh.evacuation" class="evacuation"> · évacuation</span>
              <div v-if="m.psh.lieu">📍 {{ m.psh.lieu }}</div>
              <div v-if="detail(m)" class="pre small">{{ detail(m) }}</div>
            </td>
            <td class="small muted">{{ m.auteur ? '🔗 ' + m.auteur : 'Régie' }}</td>
            <td class="boutons-besoin">
              <button class="btn mini etat no-print" :class="{ ok: m.psh.statut === 'pris' }" @click="basculer(m)">{{ m.psh.statut === 'pris' ? '✓ pris en charge' : '♿ à prendre en charge' }}</button>
              <span class="print-only">{{ m.psh.statut === 'pris' ? 'pris en charge' : 'à prendre en charge' }}</span>
              <button class="btn discret mini danger no-print" aria-label="Supprimer" @click="supprimer(m)">✕</button>
            </td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>

<style scoped>
.colonnes { display: grid; grid-template-columns: minmax(260px, 1fr) 1.4fr; gap: 12px; margin-bottom: 12px; }
@media (max-width: 900px) { .colonnes { grid-template-columns: 1fr; } }
.panneau { padding: 12px 14px; }
.colonnes > .panneau { margin: 0; }
.panneau h3 { font-size: 15px; margin: 0 0 6px; }
.reglages { display: flex; flex-direction: column; gap: 8px; }
.reglages label, .saisie label { display: flex; flex-direction: column; gap: 3px; font-size: 13px; }
.conseils { margin: 0; padding-left: 18px; font-size: 13.5px; }
.conseils li { margin: 5px 0; }
.titre-liste { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.filtres { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.compteur { border: 1px solid var(--line); border-left: 4px solid #1f5fa8; background: var(--panel); color: var(--ink); border-radius: 6px; padding: 5px 9px; font: inherit; font-size: 12.5px; cursor: pointer; }
.compteur.evac { border-left-color: #b7791f; }
.compteur.actif { background: #1f5fa8; color: #fff; }
.compteur.evac.actif { background: #b7791f; }
.saisie { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--line); border-radius: 8px; padding: 10px; margin-bottom: 10px; }
.puces { display: flex; flex-wrap: wrap; gap: 5px; }
.puces button { border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 99px; padding: 4px 10px; font: inherit; font-size: 12.5px; cursor: pointer; }
.puces button.actif { background: #1f5fa8; border-color: #1f5fa8; color: #fff; }
.ligne { display: flex; gap: 8px; flex-wrap: wrap; }
.ligne .large { flex: 1; min-width: 200px; }
.boutons { display: flex; gap: 6px; justify-content: flex-end; }
.liste { width: 100%; border-collapse: collapse; }
.liste td { padding: 7px 6px; border-top: 1px solid var(--line); vertical-align: top; }
.liste tr.evac td:first-child { box-shadow: inset 4px 0 #b7791f; }
.liste tr.pris { opacity: 0.6; }
.quand { white-space: nowrap; font-variant-numeric: tabular-nums; }
.evacuation { color: #b7791f; font-weight: 700; }
.boutons-besoin { text-align: right; white-space: nowrap; }
.mini { font-size: 12px; padding: 3px 8px; }
.etat { border-color: #1f5fa8; color: #1f5fa8; }
.etat.ok { border-color: var(--line); color: var(--muted, #777); }
.pre { white-space: pre-wrap; }
.print-only { display: none; }
@media print { .print-only { display: inline; } }
</style>
