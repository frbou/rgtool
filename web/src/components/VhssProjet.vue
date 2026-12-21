<script setup>
import { computed, ref, watch } from 'vue'
import { state, toast } from '../state.js'
import { vhssDe, contenuPage, NATURES_VHSS, PERSONNES_VHSS, ACTIONS_VHSS, ROLES_PUBLIC } from '../vhss.js'
import { relaisActif } from '../relais.js'
import { republierLiensProjet } from '../liensMainCourante.js'
import AffichePublique from './AffichePublique.vue'

// Onglet VHSS du projet : réglages de la procédure (référent·e, lieu calme ; l'accueil PSH est dans l'onglet PSH),
// procédure en arbre de décision (la même que sur la page des liens de saisie) et signalements confidentiels.
const props = defineProps({ projet: Object })
const doc = computed(() => vhssDe(props.projet.id))
watch(() => props.projet.id, () => doc.value.charger(), { immediate: true })
const charge = computed(() => doc.value.etat.charge)
const items = computed(() => [...(doc.value.etat.doc.items || [])].sort((a, b) => b.quand.localeCompare(a.quand)))
const ouverts = computed(() => items.value.filter((x) => x.statut !== 'clos').length)

// --- Réglages ---
const reglages = ref({})
watch(charge, (c) => {
  if (!c) return
  const r = doc.value.etat.doc.reglages || {}
  reglages.value = { referentNom: r.referentNom || '', referentTel: r.referentTel || '', refuge: r.refuge || '' }
}, { immediate: true })
const enregistrement = ref(false)
async function enregistrerReglages() {
  enregistrement.value = true
  try {
    const r = { ...(doc.value.etat.doc.reglages || {}) } // garde les réglages de l'onglet PSH
    for (const k of ['referentNom', 'referentTel', 'refuge']) r[k] = String(reglages.value[k] || '').trim().slice(0, 200)
    doc.value.etat.doc.reglages = r
    await doc.value.sauver()
    const n = relaisActif() ? await republierLiensProjet(props.projet) : 0
    toast(n ? `Réglages enregistrés : ${n} lien(s) de saisie mis à jour.` : 'Réglages enregistrés.', 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    enregistrement.value = false
  }
}

// --- Procédure (aperçu, avec les réglages) ---
const contenu = computed(() => contenuPage(doc.value.etat.doc.reglages || {}))
const courant = ref('')
const pile = ref([])
const noeud = computed(() => contenu.value.arbre.noeuds[courant.value || contenu.value.arbre.debut])
function aller(v) {
  pile.value.push(courant.value || contenu.value.arbre.debut)
  courant.value = v
}
function retour() {
  courant.value = pile.value.pop() || ''
}
function recommencer() {
  pile.value = []
  courant.value = ''
}

// --- Signalements ---
const ouvert = ref(null) // id du signalement affiché
const nouveau = ref(null)
const pad = (n) => String(n).padStart(2, '0')
function commencer() {
  const d = new Date()
  nouveau.value = { quand: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`, lieu: '', natures: [], danger: false, concerne: '', misEnCause: '', description: '', actions: [], souhaits: '', texte: '' }
}
const basculer = (liste, v) => (liste.includes(v) ? liste.splice(liste.indexOf(v), 1) : liste.push(v))
async function ajouter() {
  const n = nouveau.value
  if (!n.texte.trim() && !n.natures.length) return toast('Indiquez au moins la nature des faits ou ce qui s’est passé.', 'erreur')
  doc.value.etat.doc.items.push({ ...n, id: 'vhss_' + Date.now().toString(36), cree: new Date().toISOString(), auteur: state.config?.identite?.nom || 'Régie', profil: 'Régie', statut: 'ouvert', suivi: [] })
  await doc.value.sauver()
  nouveau.value = null
  toast('Signalement enregistré.', 'ok')
}
const noteSuivi = ref('')
async function ajouterSuivi(s) {
  const t = noteSuivi.value.trim()
  if (!t) return
  s.suivi = [...(s.suivi || []), { le: new Date().toISOString(), texte: t }]
  noteSuivi.value = ''
  await doc.value.sauver()
}
async function changerStatut(s) {
  s.statut = s.statut === 'clos' ? 'ouvert' : 'clos'
  await doc.value.sauver()
}
function supprimer(s) {
  if (!confirm('Supprimer définitivement ce signalement ? (la ligne neutre de la main courante reste)')) return
  doc.value.supprimer(s.id, 'Signalement VHSS supprimé')
  ouvert.value = null
}
const imprimer = (s) => {
  ouvert.value = s.id
  setTimeout(() => window.print(), 50)
}
const fmt = (iso) => (iso ? new Date(iso.length === 16 ? iso + ':00' : iso).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
</script>

<template>
  <div class="vhss">
    <p class="avert no-print">
      🔒 <b>Confidentiel.</b> Les signalements restent dans ce fichier du projet : jamais dans la main courante (une ligne neutre seulement), ni dans les exports, ni sur le téléphone. Pas de nom sans l’accord de la personne concernée ; supprimez-les quand le suivi est terminé.
    </p>

    <div class="colonnes">
      <section class="panneau no-print">
        <h3>Réglages de la procédure</h3>
        <p class="muted small">Repris dans la procédure ci-contre et sur la page des liens de saisie (onglet 🛡 VHSS).</p>
        <form class="reglages" @submit.prevent="enregistrerReglages">
          <label>Référent·e VHSS <input v-model="reglages.referentNom" placeholder="Nom" maxlength="200" /></label>
          <label>Son téléphone <input v-model="reglages.referentTel" placeholder="06…" maxlength="40" /></label>
          <label>Lieu calme / refuge <input v-model="reglages.refuge" placeholder="Ex. : loge 2, à côté de la régie" maxlength="200" /></label>
          <button class="btn primaire" :disabled="enregistrement || !charge">Enregistrer</button>
        </form>
      </section>

      <section class="panneau procedure no-print">
        <h3>Procédure : réagir à une situation de VHSS</h3>
        <div class="nav">
          <button v-if="pile.length" class="btn discret mini" @click="retour">‹ Retour</button>
          <button v-if="courant" class="btn discret mini" @click="recommencer">Recommencer</button>
        </div>
        <div v-if="noeud" class="carte">
          <h4 v-if="noeud.titre">{{ noeud.titre }}</h4>
          <p v-if="noeud.q" class="q">{{ noeud.q }}</p>
          <ol v-if="noeud.etapes.length"><li v-for="(e, i) in noeud.etapes" :key="i">{{ e }}</li></ol>
          <p v-if="noeud.actions?.includes('alerte')" class="muted small">Sur la page de saisie : bouton « 🚨 Alerter la régie » (lieu seulement) → message urgent dans la main courante.</p>
          <ul v-if="noeud.actions?.includes('numeros')" class="numeros">
            <li v-if="contenu.referentTel"><b>{{ contenu.referentTel }}</b> Référent·e VHSS</li>
            <li v-for="x in contenu.numeros" :key="x.n"><b>{{ x.n }}</b> {{ x.l }}</li>
          </ul>
          <p v-if="noeud.actions?.includes('tracer')"><button class="btn" @click="commencer">＋ Tracer un signalement ici</button></p>
          <div class="choix">
            <button v-for="c in noeud.choix" :key="c.vers" class="btn" :class="{ primaire: c.fort }" @click="aller(c.vers)">{{ c.l }}</button>
          </div>
        </div>
        <p class="muted small">Trame tirée des recommandations publiques (ministère de la Culture, CNM, Artcena) : écouter, croire, mettre en sécurité, orienter, tracer. À relire avec votre référent·e VHSS.</p>
      </section>
    </div>

    <AffichePublique class="no-print-vhss" :projet="projet" :refuge="doc.etat.doc.reglages?.refuge || ''" />

    <section class="panneau">
      <div class="titre-liste no-print">
        <h3>Signalements <span class="muted small">({{ items.length }}, {{ ouverts }} en cours)</span></h3>
        <button v-if="!nouveau" class="btn" @click="commencer">＋ Nouveau signalement</button>
      </div>

      <form v-if="nouveau" class="saisie no-print" @submit.prevent="ajouter">
        <div class="ligne">
          <label>Quand <input v-model="nouveau.quand" type="datetime-local" required /></label>
          <label class="large">Où <input v-model="nouveau.lieu" maxlength="300" /></label>
          <label class="case"><input v-model="nouveau.danger" type="checkbox" /> danger immédiat</label>
        </div>
        <div class="puces"><span class="small">Nature :</span><button v-for="v in NATURES_VHSS" :key="v" type="button" :class="{ actif: nouveau.natures.includes(v) }" @click="basculer(nouveau.natures, v)">{{ v }}</button></div>
        <div class="ligne">
          <label>Personne concernée <select v-model="nouveau.concerne"><option value="">—</option><option v-for="v in PERSONNES_VHSS" :key="v">{{ v }}</option></select></label>
          <label>Personne mise en cause <select v-model="nouveau.misEnCause"><option value="">—</option><option v-for="v in PERSONNES_VHSS" :key="v">{{ v }}</option></select></label>
        </div>
        <label>Description de la personne mise en cause <textarea v-model="nouveau.description" rows="2" maxlength="1000" placeholder="Tenue, signes distinctifs — pas de nom sans accord"></textarea></label>
        <div class="puces"><span class="small">Fait :</span><button v-for="v in ACTIONS_VHSS" :key="v" type="button" :class="{ actif: nouveau.actions.includes(v) }" @click="basculer(nouveau.actions, v)">{{ v }}</button></div>
        <label>Souhaits de la personne concernée <textarea v-model="nouveau.souhaits" rows="2" maxlength="1000"></textarea></label>
        <label>Les faits <textarea v-model="nouveau.texte" rows="4" maxlength="4000"></textarea></label>
        <div class="boutons"><button type="button" class="btn" @click="nouveau = null">Annuler</button><button class="btn primaire">Enregistrer</button></div>
      </form>

      <p v-if="charge && !items.length && !nouveau" class="muted small no-print">Aucun signalement. Ceux tracés depuis les liens de saisie arrivent ici automatiquement.</p>
      <div v-for="s in items" :key="s.id" class="signalement" :class="{ clos: s.statut === 'clos', imprime: ouvert === s.id }">
        <button class="entete no-print" type="button" @click="ouvert = ouvert === s.id ? null : s.id">
          <span class="pastille" :class="s.statut === 'clos' ? 'gris' : 'violet'">{{ s.statut === 'clos' ? 'Clos' : 'En cours' }}</span>
          <b>{{ fmt(s.quand) }}</b><span v-if="s.lieu"> · {{ s.lieu }}</span>
          <span class="muted small"> · {{ s.natures.join(', ') || 'nature non précisée' }}</span>
          <span v-if="s.danger" class="danger small"> · danger immédiat</span>
          <span class="muted small droite">par {{ s.auteur }}<template v-if="s.profil && s.profil !== 'Régie'"> ({{ s.profil }})</template></span>
        </button>
        <div v-if="ouvert === s.id" class="detail">
          <h3 class="print-only">Signalement VHSS — {{ projet.nom }} — CONFIDENTIEL</h3>
          <dl>
            <dt>Quand</dt><dd>{{ fmt(s.quand) }}</dd>
            <dt>Où</dt><dd>{{ s.lieu || '—' }}</dd>
            <dt>Nature</dt><dd>{{ s.natures.join(', ') || '—' }}{{ s.danger ? ' · danger immédiat' : '' }}</dd>
            <dt v-if="s.role">Signalé par</dt><dd v-if="s.role">{{ ROLES_PUBLIC[s.role] }} (page publique)</dd>
            <dt>Personne concernée</dt><dd>{{ s.concerne || '—' }}</dd>
            <dt>Mise en cause</dt><dd>{{ s.misEnCause || '—' }}<div v-if="s.description" class="pre">{{ s.description }}</div></dd>
            <dt>Ce qui a été fait</dt><dd>{{ s.actions.join(', ') || '—' }}</dd>
            <dt>Souhaits</dt><dd class="pre">{{ s.souhaits || '—' }}</dd>
            <dt>Faits</dt><dd class="pre">{{ s.texte || '—' }}</dd>
            <dt v-if="s.contact">Contact laissé</dt><dd v-if="s.contact">{{ s.contact }}</dd>
            <dt>Tracé par</dt><dd>{{ s.auteur }}{{ s.profil ? ' (' + s.profil + ')' : '' }}, reçu le {{ fmt(s.cree) }}</dd>
            <dt>Suivi</dt>
            <dd>
              <div v-for="(x, i) in s.suivi || []" :key="i" class="suivi"><span class="muted small">{{ fmt(x.le) }}</span> {{ x.texte }}</div>
              <form class="ajout-suivi no-print" @submit.prevent="ajouterSuivi(s)"><input v-model="noteSuivi" placeholder="Note de suivi (référent·e prévenu·e, plainte, mesure…)" maxlength="2000" /><button class="btn">Ajouter</button></form>
            </dd>
          </dl>
          <div class="boutons no-print">
            <button class="btn" @click="changerStatut(s)">{{ s.statut === 'clos' ? 'Rouvrir' : 'Clore' }}</button>
            <button class="btn" @click="imprimer(s)">Imprimer</button>
            <button class="btn danger" @click="supprimer(s)">Supprimer</button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.avert { background: #f3eafa; border: 1px solid #d6bdf0; color: #4a1f70; border-radius: 8px; padding: 10px 12px; font-size: 13.5px; margin: 0 0 12px; }
.colonnes { display: grid; grid-template-columns: minmax(260px, 1fr) 1.4fr; gap: 12px; margin-bottom: 12px; }
@media (max-width: 900px) { .colonnes { grid-template-columns: 1fr; } }
.panneau { padding: 12px 14px; }
.colonnes > .panneau { margin: 0; }
.panneau h3 { font-size: 15px; margin: 0 0 6px; }
.reglages { display: flex; flex-direction: column; gap: 8px; }
.reglages label, .saisie label { display: flex; flex-direction: column; gap: 3px; font-size: 13px; }
.procedure .carte { border: 1px solid var(--line); border-left: 4px solid #6b2fa0; border-radius: 8px; padding: 10px 12px; margin: 6px 0; }
.carte h4 { margin: 0 0 6px; font-size: 15px; }
.carte .q { font-weight: 700; font-size: 15px; margin: 0 0 6px; }
.carte ol { padding-left: 20px; margin: 4px 0; }
.carte li { margin: 5px 0; }
.choix { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.nav { display: flex; gap: 6px; min-height: 24px; }
.numeros { list-style: none; padding: 0; margin: 6px 0; font-size: 13px; }
.numeros b { display: inline-block; min-width: 110px; color: #c0392b; }
.mini { font-size: 12px; padding: 3px 8px; }
.titre-liste { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.saisie { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--line); border-radius: 8px; padding: 10px; margin-bottom: 10px; }
.ligne { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-end; }
.ligne .large { flex: 1; min-width: 200px; }
.case { flex-direction: row !important; align-items: center; }
.case input { width: auto; }
.puces { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.puces button { border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 99px; padding: 4px 10px; font: inherit; font-size: 12.5px; cursor: pointer; }
.puces button.actif { background: #6b2fa0; border-color: #6b2fa0; color: #fff; }
.boutons { display: flex; gap: 6px; justify-content: flex-end; }
.signalement { border: 1px solid var(--line); border-left: 4px solid #6b2fa0; border-radius: 8px; margin-bottom: 6px; }
.signalement.clos { border-left-color: #999; opacity: 0.75; }
.entete { width: 100%; display: flex; gap: 6px; align-items: baseline; flex-wrap: wrap; background: none; border: 0; color: var(--ink); font: inherit; padding: 8px 10px; cursor: pointer; text-align: left; }
.droite { margin-left: auto; }
.pastille { font-size: 11px; font-weight: 700; color: #fff; border-radius: 99px; padding: 1px 8px; }
.pastille.violet { background: #6b2fa0; }
.pastille.gris { background: #888; }
.danger { color: #c0392b; font-weight: 600; }
.detail { padding: 0 12px 10px; }
dl { display: grid; grid-template-columns: 160px 1fr; gap: 6px 10px; margin: 6px 0; font-size: 13.5px; }
dt { font-weight: 600; color: var(--muted, #666); }
dd { margin: 0; }
.pre { white-space: pre-wrap; }
.suivi { margin-bottom: 4px; }
.ajout-suivi { display: flex; gap: 6px; margin-top: 4px; }
.print-only { display: none; }
@media print {
  .print-only { display: block; }
  .avert, .colonnes, .titre-liste, .signalement:not(.imprime) { display: none !important; }
  html:not(.impression-affiche) .no-print-vhss { display: none !important; }
  .signalement { border: 0; }
}
</style>
