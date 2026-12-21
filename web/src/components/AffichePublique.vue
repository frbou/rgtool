<script setup>
import { computed, onMounted, ref } from 'vue'
import qrcode from 'qrcode-generator'
import { toast } from '../state.js'
import { relais, relaisActif, urlLienMc } from '../relais.js'
import { liensMc, lienOuvert, finParDefaut, creerLienMc, changerFinMc, retirerLienMc } from '../liensMainCourante.js'

// Page publique de signalement VHSS (une par projet) et son affiche à QR code :
// le public et les participant·es alertent l'équipe ou signalent, sans nom ; arrive dans l'onglet VHSS.
const props = defineProps({ projet: Object, refuge: String })
onMounted(() => {
  if (!liensMc.etat.charge) liensMc.charger()
})
const lien = computed(() => liensMc.etat.doc.items.find((l) => l.projetId === props.projet.id && l.type === 'public') || null)
const ouvert = computed(() => lien.value && lienOuvert(lien.value))
const serveurAncien = computed(() => relais.versionServeur && relais.versionServeur < 15)
const url = computed(() => (lien.value ? urlLienMc(lien.value.lien) : ''))
const qr = computed(() => {
  if (!url.value) return ''
  const q = qrcode(0, 'M')
  q.addData(url.value)
  q.make()
  return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true })
})
const enCours = ref(false)
async function agir(fn, ok) {
  enCours.value = true
  try {
    await fn()
    if (ok) toast(ok, 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    enCours.value = false
  }
}
const creer = () => agir(() => creerLienMc({ projet: props.projet, nom: 'Page publique VHSS', profil: 'Accueil public', fin: finParDefaut(props.projet), type: 'public' }), 'Page publique créée : imprimez l\'affiche.')
const changerFin = (fin) => fin && agir(() => changerFinMc(lien.value, props.projet.nom, fin), 'Date de fin enregistrée.')
function retirer() {
  if (!confirm('Retirer la page publique ? Les affiches déjà posées ne mèneront plus nulle part (les signalements reçus restent).')) return
  agir(() => retirerLienMc(lien.value), 'Page publique retirée.')
}
async function copier() {
  try {
    await navigator.clipboard.writeText(url.value)
    toast('Lien copié.', 'ok')
  } catch {
    toast('Copie impossible : sélectionnez le lien à la main.', 'erreur')
  }
}
function imprimer() {
  document.documentElement.classList.add('impression-affiche')
  const fin = () => {
    document.documentElement.classList.remove('impression-affiche')
    window.removeEventListener('afterprint', fin)
  }
  window.addEventListener('afterprint', fin)
  setTimeout(() => window.print(), 50)
}
</script>

<template>
  <section class="panneau publique">
    <h3>📢 Page publique et affiche à QR code</h3>
    <p class="muted small">Pour le public et les participant·es : une affiche (toilettes, bar, loges, entrée) mène à une page où l'on alerte l'équipe (« j'ai besoin d'aide maintenant », avec le lieu) ou l'on signale, sans nom. Les alertes arrivent en urgence dans la main courante et sur le téléphone de la régie ; les signalements ici, confidentiels. Envois limités à 6 par heure et par connexion.</p>
    <p v-if="!relaisActif()" class="avert small">Il faut la synchronisation en ligne (Paramètres → Synchronisation en ligne).</p>
    <p v-else-if="serveurAncien" class="avert small">La page publique a besoin de l'index.php version 15 (le vôtre : {{ relais.versionServeur }}) : téléchargez-le à nouveau dans Paramètres → Synchronisation en ligne et redéposez-le.</p>
    <template v-else>
      <button v-if="!lien" class="btn primaire" :disabled="enCours" @click="creer">Créer la page publique</button>
      <div v-else class="contenu">
        <div class="qr" v-html="qr"></div>
        <div class="infos">
          <p><b>{{ ouvert ? 'Page ouverte' : 'Page close' }}</b> jusqu'au <input type="date" :value="lien.fin" @change="changerFin($event.target.value)" /></p>
          <p class="small muted">{{ lien.recus ? `${lien.recus} envoi(s) reçu(s)` : 'Aucun envoi reçu' }}<template v-if="!refuge"> · lieu sûr non renseigné (réglages ci-dessus) : il s'affiche sur la page et l'affiche</template></p>
          <div class="boutons">
            <button class="btn primaire" @click="imprimer">🖨 Imprimer l'affiche</button>
            <a class="btn" :href="url" target="_blank" rel="noopener">Voir la page ↗</a>
            <button class="btn" @click="copier">Copier le lien</button>
            <button class="btn danger" :disabled="enCours" @click="retirer">Retirer</button>
          </div>
        </div>
      </div>
    </template>

    <!-- Affiche A4 (imprimée seule) -->
    <div v-if="lien" class="affiche">
      <p class="sur">{{ projet.nom }}</p>
      <h1>Violences sexistes et sexuelles</h1>
      <p class="accroche">Ici, on ne laisse pas faire.</p>
      <p class="consigne">Tu es victime ou témoin ?<br />Scanne pour <b>prévenir l'équipe</b> ou <b>signaler</b>, sans donner ton nom.</p>
      <div class="qr-affiche" v-html="qr"></div>
      <p v-if="refuge" class="refuge">Lieu sûr : <b>{{ refuge }}</b><br />Tu peux aussi aller vers n'importe quel membre de l'équipe.</p>
      <div class="numeros-affiche">
        <div><b>17 · 112</b><span>danger immédiat</span></div>
        <div><b>114</b><span>par SMS</span></div>
        <div><b>3919</b><span>écoute gratuite et anonyme</span></div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.publique h3 { font-size: 15px; margin: 0 0 6px; }
.avert { background: #fff6e0; border: 1px solid #f0d58c; border-radius: 8px; padding: 8px 10px; }
.contenu { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.qr { width: 150px; background: #fff; padding: 6px; border-radius: 8px; border: 1px solid var(--line); }
.qr :deep(svg) { width: 100%; height: auto; display: block; }
.infos { flex: 1; min-width: 260px; }
.infos input[type='date'] { width: auto; display: inline-block; }
.boutons { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.affiche { display: none; }
</style>

<style>
@media print {
  html.impression-affiche body * { visibility: hidden !important; }
  html.impression-affiche .affiche, html.impression-affiche .affiche * { visibility: visible !important; }
  html.impression-affiche .affiche { display: flex !important; position: fixed; inset: 0; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 12mm; background: #fff; color: #1b1d21; font-family: -apple-system, 'Segoe UI', Roboto, sans-serif; }
  html.impression-affiche .affiche .sur { font-size: 16pt; color: #555; margin: 0; }
  html.impression-affiche .affiche h1 { font-size: 34pt; margin: 4mm 0 0; color: #6b2fa0; line-height: 1.1; }
  html.impression-affiche .affiche .accroche { font-size: 20pt; font-weight: 700; margin: 3mm 0 8mm; }
  html.impression-affiche .affiche .consigne { font-size: 18pt; margin: 0 0 6mm; line-height: 1.35; }
  html.impression-affiche .affiche .qr-affiche { width: 95mm; }
  html.impression-affiche .affiche .qr-affiche svg { width: 100%; height: auto; display: block; }
  html.impression-affiche .affiche .refuge { font-size: 15pt; margin: 7mm 0 0; background: #f3eafa; border-radius: 4mm; padding: 3mm 6mm; }
  html.impression-affiche .affiche .numeros-affiche { display: flex; gap: 10mm; margin-top: 9mm; }
  html.impression-affiche .affiche .numeros-affiche div { font-size: 13pt; }
  html.impression-affiche .affiche .numeros-affiche b { display: block; font-size: 26pt; color: #c0392b; }
  html.impression-affiche .affiche .numeros-affiche span { display: block; }
}
</style>
