<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import qrcode from 'qrcode-generator'
import { toast } from '../state.js'
import { relais, relaisActif, urlLienMc } from '../relais.js'
import { liensMc, lienOuvert, finParDefaut, creerLienMc, changerFinMc, retirerLienMc } from '../liensMainCourante.js'
import { vhssDe, reglagesAffiche, AFFICHE_DEFAUT, MODELES_AFFICHE, FORMATS_AFFICHE, COULEURS_AFFICHE } from '../vhss.js'
import { telecharger, nomFichier } from '../exports.js'
import AfficheVhss from './AfficheVhss.vue'

// Page publique de signalement VHSS (une par projet) et son affiche à QR code, personnalisable :
// le public et les participant·es alertent l'équipe ou signalent, sans nom ; arrive dans l'onglet VHSS.
const props = defineProps({ projet: Object, refuge: String })
onMounted(() => {
  if (!liensMc.etat.charge) liensMc.charger()
})
const lien = computed(() => liensMc.etat.doc.items.find((l) => l.projetId === props.projet.id && l.type === 'public') || null)
const ouvert = computed(() => lien.value && lienOuvert(lien.value))
const serveurAncien = computed(() => relais.versionServeur && relais.versionServeur < 15)
const url = computed(() => (lien.value ? urlLienMc(lien.value.lien) : ''))
const code = computed(() => {
  if (!url.value) return null
  const q = qrcode(0, 'M')
  q.addData(url.value)
  q.make()
  return q
})
const qr = computed(() => (code.value ? code.value.createSvgTag({ cellSize: 6, margin: 0, scalable: true }) : ''))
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

// --- QR code seul, pour une affiche faite ailleurs (Canva, Word…) ---
const base = () => nomFichier(`QR signalement VHSS ${props.projet.nom}`)
function qrSvg() {
  const svg = code.value.createSvgTag({ cellSize: 10, margin: 4, scalable: true })
  telecharger(base() + '.svg', svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'), 'image/svg+xml')
}
function qrPng() {
  const q = code.value
  const n = q.getModuleCount()
  const c = 24
  const m = 4
  const cv = document.createElement('canvas')
  cv.width = cv.height = (n + 2 * m) * c
  const g = cv.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, cv.width, cv.height)
  g.fillStyle = '#000'
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + m) * c, (y + m) * c, c, c)
  cv.toBlob((b) => telecharger(base() + '.png', b, 'image/png'), 'image/png')
}

// --- Affiche personnalisée (réglages dans vhss.json → reglages.affiche) ---
const doc = computed(() => vhssDe(props.projet.id))
const a = ref(reglagesAffiche())
watch(() => doc.value.etat.charge && doc.value.etat.doc.reglages?.affiche, () => {
  a.value = reglagesAffiche(doc.value.etat.doc.reglages?.affiche || {})
}, { immediate: true })
const perso = ref(false)
const enregistrement = ref(false)
async function enregistrerAffiche() {
  enregistrement.value = true
  try {
    const d = doc.value
    if (!d.etat.charge) await d.charger()
    d.etat.doc.reglages = { ...(d.etat.doc.reglages || {}), affiche: reglagesAffiche(a.value) }
    await d.sauver()
    toast('Affiche enregistrée.', 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    enregistrement.value = false
  }
}
function remettre() {
  a.value = { ...AFFICHE_DEFAUT, logo: a.value.logo }
}
// Logo : réduit à 600 px (PNG, ou JPEG s'il reste trop lourd)
function choisirLogo(ev) {
  const f = ev.target.files?.[0]
  ev.target.value = ''
  if (!f) return
  const img = new Image()
  const u = URL.createObjectURL(f)
  img.onload = () => {
    const k = Math.min(1, 600 / Math.max(img.width, img.height))
    const cv = document.createElement('canvas')
    cv.width = Math.round(img.width * k)
    cv.height = Math.round(img.height * k)
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height)
    let d = cv.toDataURL('image/png')
    if (d.length > 380000) d = cv.toDataURL('image/jpeg', 0.85)
    URL.revokeObjectURL(u)
    if (d.length > 400000) return toast('Image trop lourde, même réduite.', 'erreur')
    a.value.logo = d
  }
  img.onerror = () => {
    URL.revokeObjectURL(u)
    toast('Image illisible (PNG ou JPEG).', 'erreur')
  }
  img.src = u
}
const propre = computed(() => reglagesAffiche(a.value))
const unite = computed(() => (propre.value.format === 'A3' ? '1.4142mm' : propre.value.format === 'A6' ? '0.5mm' : '1mm'))

// Impression dans un cadre à part : seule l'affiche, au bon format, sans le reste de RG
const zone = ref(null)
function imprimer() {
  if (!zone.value) return
  const css = []
  for (const f of document.styleSheets) {
    let regles = []
    try {
      regles = [...f.cssRules]
    } catch {
      continue // feuille d'une autre origine
    }
    for (const r of regles) if (r.cssText.includes('affiche-vhss')) css.push(r.cssText)
  }
  const planche = propre.value.format === 'A6'
  const page = propre.value.format === 'A3' ? 'A3' : 'A4'
  const f = document.createElement('iframe')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>Affiche</title><style>@page{size:${page} portrait;margin:0}html,body{margin:0;background:#fff}.planche{display:grid;grid-template-columns:105mm 105mm;grid-template-rows:148.5mm 148.5mm}${css.join('\n')}</style></head><body><div class="${planche ? 'planche' : ''}">${zone.value.innerHTML}</div></body></html>`
  f.onload = () => {
    setTimeout(() => {
      f.contentWindow.focus()
      f.contentWindow.print()
      setTimeout(() => f.remove(), 60000)
    }, 150)
  }
  document.body.append(f)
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
        <div class="qr-mini" v-html="qr"></div>
        <div class="infos">
          <p><b>{{ ouvert ? 'Page ouverte' : 'Page close' }}</b> jusqu'au <input type="date" :value="lien.fin" @change="changerFin($event.target.value)" /></p>
          <p class="small muted">{{ lien.recus ? `${lien.recus} envoi(s) reçu(s)` : 'Aucun envoi reçu' }}<template v-if="!refuge"> · lieu sûr non renseigné (réglages ci-dessus) : il s'affiche sur la page et l'affiche</template></p>
          <div class="boutons">
            <button class="btn primaire" @click="imprimer">🖨 Imprimer l'affiche ({{ propre.format === 'A6' ? '4 étiquettes A6' : propre.format }})</button>
            <button class="btn" :class="{ actif: perso }" @click="perso = !perso">🎨 Personnaliser</button>
            <a class="btn" :href="url" target="_blank" rel="noopener">Voir la page ↗</a>
            <button class="btn" @click="copier">Copier le lien</button>
          </div>
          <div class="boutons">
            <button class="btn discret mini" @click="qrPng">⇩ QR code (PNG)</button>
            <button class="btn discret mini" @click="qrSvg">⇩ QR code (SVG)</button>
            <span class="small muted">pour une affiche faite dans Canva, Word… (scannez-la avant d'imprimer en nombre)</span>
            <button class="btn danger mini" :disabled="enCours" @click="retirer">Retirer la page</button>
          </div>
        </div>
      </div>

      <div v-if="lien && perso" class="perso">
        <form class="reglages-affiche" @submit.prevent="enregistrerAffiche">
          <div class="ligne">
            <label>Modèle <select v-model="a.modele"><option v-for="m in MODELES_AFFICHE" :key="m.id" :value="m.id">{{ m.l }}</option></select></label>
            <label>Format <select v-model="a.format"><option v-for="m in FORMATS_AFFICHE" :key="m.id" :value="m.id">{{ m.l }}</option></select></label>
          </div>
          <div class="couleurs"><span class="small">Couleur</span>
            <button v-for="c in COULEURS_AFFICHE" :key="c" type="button" class="pastille-c" :class="{ actif: a.couleur === c }" :style="{ background: c }" :title="c" @click="a.couleur = c"></button>
            <input v-model="a.couleur" type="color" title="Autre couleur" />
          </div>
          <label>Bandeau <input v-model="a.accroche" maxlength="80" /></label>
          <label>Slogan <input v-model="a.titre" maxlength="80" /></label>
          <label>Phrase d'appel <input v-model="a.texte" maxlength="200" /></label>
          <label class="case"><input v-model="a.etapes" type="checkbox" /> Les 3 étapes (scanne, dis où tu es, l'équipe arrive)</label>
          <label class="case"><input v-model="a.angela" type="checkbox" /> Code « Angela » au bar <span class="muted small">(à convenir avec l'équipe du bar)</span></label>
          <input v-if="a.angela" v-model="a.angelaTexte" maxlength="160" />
          <label class="case"><input v-model="a.anglais" type="checkbox" /> Une ligne en anglais</label>
          <div class="ligne">
            <label class="fichier">Logo (PNG ou JPEG) <input type="file" accept="image/png,image/jpeg" @change="choisirLogo" /></label>
            <button v-if="a.logo" type="button" class="btn discret mini" @click="a.logo = ''">Retirer le logo</button>
          </div>
          <p class="muted small">Le lieu sûr vient des réglages de la procédure. Sur Safari, choisissez le papier {{ propre.format === 'A3' ? 'A3' : 'A4' }} dans la fenêtre d'impression, sans en-têtes ni pieds de page.</p>
          <div class="boutons">
            <button type="button" class="btn discret" @click="remettre">Textes par défaut</button>
            <button class="btn primaire" :disabled="enregistrement">Enregistrer l'affiche</button>
          </div>
        </form>
        <div class="apercu">
          <AfficheVhss :a="propre" :qr="qr" :projet="projet.nom" :refuge="refuge" :petit="propre.format === 'A6'" :style="{ '--u': '0.42mm' }" />
        </div>
      </div>
    </template>

    <!-- Impression seule -->
    <div v-if="lien" ref="zone" class="zone-impression-affiche">
      <template v-if="propre.format === 'A6'">
        <AfficheVhss v-for="i in 4" :key="i" :a="propre" :qr="qr" :projet="projet.nom" :refuge="refuge" petit :style="{ '--u': unite }" />
      </template>
      <AfficheVhss v-else :a="propre" :qr="qr" :projet="projet.nom" :refuge="refuge" :style="{ '--u': unite }" />
    </div>
  </section>
</template>

<style scoped>
.publique h3 { font-size: 15px; margin: 0 0 6px; }
.avert { background: #fff6e0; border: 1px solid #f0d58c; border-radius: 8px; padding: 8px 10px; }
.contenu { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.qr-mini { width: 130px; background: #fff; padding: 8px; border-radius: 8px; border: 1px solid var(--line); }
.qr-mini :deep(svg) { width: 100%; height: auto; display: block; }
.infos { flex: 1; min-width: 260px; }
.infos input[type='date'] { width: auto; display: inline-block; }
.boutons { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 6px; }
.mini { font-size: 12px; padding: 3px 8px; }
.btn.actif { outline: 2px solid var(--accent, #b8452f); }
.perso { display: grid; grid-template-columns: minmax(280px, 1fr) auto; gap: 18px; margin-top: 14px; border-top: 1px solid var(--line); padding-top: 14px; }
@media (max-width: 900px) { .perso { grid-template-columns: 1fr; } }
.reglages-affiche { display: flex; flex-direction: column; gap: 8px; }
.reglages-affiche label { display: flex; flex-direction: column; gap: 3px; font-size: 13px; }
.reglages-affiche .case { flex-direction: row; align-items: center; gap: 6px; }
.reglages-affiche .case input { width: auto; }
.ligne { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-end; }
.ligne label { flex: 1; min-width: 140px; }
.couleurs { display: flex; gap: 6px; align-items: center; }
.pastille-c { width: 24px; height: 24px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; padding: 0; }
.pastille-c.actif { border-color: var(--ink); box-shadow: 0 0 0 2px var(--panel); }
.couleurs input[type='color'] { width: 34px; height: 26px; padding: 0; border: 0; background: none; }
.fichier input { font-size: 12px; }
.apercu { box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25); border-radius: 4px; overflow: hidden; align-self: start; }
.zone-impression-affiche { display: none; }
</style>

