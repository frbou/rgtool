<script setup>
import { computed, onMounted, ref } from 'vue'
import { toast, isoLocal } from '../state.js'
import { relais, relaisActif, urlLienMc } from '../relais.js'
import { liensMc, profilsMc, lienOuvert, finParDefaut, texteInvitationMc, creerLienMc, changerFinMc, changerPlanningMc, retirerLienMc, releverMainCourante, planningParDefaut, estPersonne } from '../liensMainCourante.js'
import { personnes, equipeDe, nomComplet } from '../annuaire.js'
import { planningDe } from '../planning.js'
import ConsignesLiens from './ConsignesLiens.vue'

// Liens personnels de saisie de la main courante (sécurité, bénévoles…) : écriture seule,
// page web servie par index.php ; le lien part par e-mail, SMS ou WhatsApp.
const props = defineProps({ projet: Object })

const equipe = equipeDe(props.projet.id)
const planning = planningDe(props.projet.id)
onMounted(() => {
  if (!liensMc.etat.charge) liensMc.charger()
  // Fiches proposées pour le rattachement : équipe et convoqués du projet (rien si le répertoire est verrouillé)
  if (!personnes.etat.charge) personnes.charger().catch(() => {})
  if (!equipe.etat.charge) equipe.charger().catch(() => {})
  if (!planning.etat.charge) planning.charger().catch(() => {})
})
const fiches = computed(() => {
  const ids = new Set((equipe.etat.doc?.items || []).map((a) => a.personneId))
  for (const e of planning.etat.doc?.items || []) for (const pid of e.convoques || []) ids.add(pid)
  return [...ids].map((pid) => personnes.trouver(pid)).filter(Boolean).map((p) => ({ id: p.id, nom: nomComplet(p) })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
})
const nomFiche = (pid) => fiches.value.find((f) => f.id === pid)?.nom || ''
const sansAccent = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
// Liens des personnes et écrans du PCO (la page publique VHSS se gère dans l'onglet VHSS)
const liens = computed(() => liensMc.etat.doc.items.filter((l) => l.projetId === props.projet.id && l.type !== 'public').sort((a, b) => (a.type ? 1 : 0) - (b.type ? 1 : 0) || a.nom.localeCompare(b.nom, 'fr')))
const liensPersonnes = computed(() => liens.value.filter(estPersonne))
const serveurSansEcran = computed(() => relais.versionServeur && relais.versionServeur < 15)
async function creerEcran() {
  enCours.value = true
  try {
    const n = liens.value.filter((l) => l.type === 'ecran').length
    dernier.value = await creerLienMc({ projet: props.projet, nom: n ? `Écran PCO ${n + 1}` : 'Écran PCO', profil: 'Écran', fin: finParDefaut(props.projet), type: 'ecran' })
    toast('Lien de l\'écran du PCO créé : ouvrez-le sur l\'ordinateur du PCO.', 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    enCours.value = false
  }
}
const serveurAncien = computed(() => relais.versionServeur && relais.versionServeur < 12)
const serveurSansPlanning = computed(() => relais.versionServeur && relais.versionServeur < 13)
const profils = profilsMc()

const saisie = ref({ nom: '', profil: profils[0], fin: finParDefaut(props.projet), planning: planningParDefaut(profils[0]), personneId: '' })
// Planning proposé selon le profil ; fiche reconnue au nom tapé
function profilChoisi() {
  saisie.value.planning = planningParDefaut(saisie.value.profil)
}
function nomTape() {
  const f = fiches.value.find((x) => sansAccent(x.nom) === sansAccent(saisie.value.nom))
  if (f) saisie.value.personneId = f.id
}
const enCours = ref(false)
const dernier = ref(null) // lien juste créé : boutons d'envoi mis en avant

async function creer() {
  if (!saisie.value.nom.trim()) return
  enCours.value = true
  try {
    dernier.value = await creerLienMc({ projet: props.projet, ...saisie.value, personneId: saisie.value.planning ? saisie.value.personneId : '' })
    saisie.value.nom = ''
    saisie.value.personneId = ''
    toast(`Lien créé pour ${dernier.value.nom} : envoyez-le.`, 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    enCours.value = false
  }
}

const url = (l) => urlLienMc(l.lien)
const texte = (l) => texteInvitationMc(l, props.projet.nom, url(l))
const sujet = () => `Main courante — ${props.projet.nom}`
const mail = (l) => `mailto:?subject=${encodeURIComponent(sujet())}&body=${encodeURIComponent(texte(l))}`
const sms = (l) => `sms:${/iPhone|Mac/.test(navigator.userAgent) ? '&' : '?'}body=${encodeURIComponent(texte(l))}`
const whatsapp = (l) => `https://wa.me/?text=${encodeURIComponent(texte(l))}`
async function copier(l) {
  try {
    await navigator.clipboard.writeText(texte(l))
    toast('Message et lien copiés.', 'ok')
  } catch {
    window.prompt('Copiez le lien :', url(l))
  }
}

async function prolonger(l, fin) {
  if (!fin) return
  try {
    await changerFinMc(l, props.projet.nom, fin)
    toast(fin < isoLocal() ? `Lien de ${l.nom} clos.` : `Lien de ${l.nom} valable jusqu'au ${fin.split('-').reverse().join('/')}.`, 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function changerPlanning(l, modif) {
  try {
    await changerPlanningMc(l, props.projet.nom, modif)
    if ('planning' in modif) toast(modif.planning ? `Planning visible sur le lien de ${l.nom}.` : `Planning retiré du lien de ${l.nom}.`, 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function retirer(l) {
  if (!confirm(`Retirer le lien de ${l.nom} ? Les derniers messages sont relevés, puis le lien ne fonctionne plus.`)) return
  try {
    await retirerLienMc(l)
    if (dernier.value?.id === l.id) dernier.value = null
    toast(`Lien de ${l.nom} retiré.`, 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function relever() {
  try {
    const n = await releverMainCourante()
    if (!n) toast('Aucun nouveau message.')
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
const fmt = (iso) => (iso ? new Date(iso.length === 10 ? iso + 'T12:00' : iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '')
</script>

<template>
  <section class="panneau acces no-print">
    <h3>🔗 Liens de saisie <span class="muted small">— la sécurité, les bénévoles… écrivent dans la main courante depuis leur téléphone</span></h3>
    <p v-if="!relaisActif()" class="muted small">
      Il faut la synchronisation en ligne (Paramètres → Synchronisation en ligne avec le téléphone) : la page de saisie est servie par votre index.php.
    </p>
    <template v-else>
      <p v-if="serveurAncien" class="avert small">Votre index.php est ancien (version {{ relais.versionServeur }}) : téléchargez-le à nouveau dans Paramètres → Synchronisation en ligne et redéposez-le sur l'hébergement.</p>
      <form class="nouveau" @submit.prevent="creer">
        <input v-model="saisie.nom" placeholder="Nom de la personne" aria-label="Nom" maxlength="120" @change="nomTape" />
        <select v-model="saisie.profil" aria-label="Profil" @change="profilChoisi">
          <option v-for="p in profils" :key="p">{{ p }}</option>
        </select>
        <label class="fin">jusqu'au <input v-model="saisie.fin" type="date" :min="isoLocal()" required /></label>
        <button class="btn primaire" :disabled="enCours || !saisie.nom.trim() || serveurAncien">Créer le lien</button>
        <button type="button" class="btn" :disabled="enCours || serveurSansEcran" title="Main courante en lecture seule, en grand, pour l'ordinateur qui la projette au PCO" @click="creerEcran">🖥 Écran PCO</button>
        <div class="option-planning">
          <label class="case"><input v-model="saisie.planning" type="checkbox" /> 📅 voit le planning</label>
          <select v-if="saisie.planning" v-model="saisie.personneId" aria-label="Fiche du répertoire">
            <option value="">sans fiche (pas d'horaires en évidence)</option>
            <option v-for="f in fiches" :key="f.id" :value="f.id">{{ f.nom }}</option>
          </select>
        </div>
      </form>
      <p class="muted small">Un lien par personne : elle écrit dans la main courante sans la lire. Ses messages arrivent ici avec son nom et le profil choisi (corps de métier). Hors réseau, ils attendent sur son téléphone. Avec 📅, elle voit aussi le déroulé des journées à venir (événements « tous » et ceux de son public : technique, ou artistique pour les artistes) ; rattachée à sa fiche, ses convocations sont en évidence. Les noms des convoqués n'y figurent pas ; les notes des événements, si.</p>
      <p v-if="serveurSansEcran && !serveurSansPlanning" class="avert small">L'écran du PCO a besoin de l'index.php version 15 (le vôtre : {{ relais.versionServeur }}) : téléchargez-le à nouveau dans Paramètres → Synchronisation en ligne et redéposez-le.</p>
      <p v-if="serveurSansPlanning" class="avert small">Le planning a besoin de l'index.php version 13 (le vôtre : {{ relais.versionServeur }}) : téléchargez-le à nouveau dans Paramètres → Synchronisation en ligne et redéposez-le.</p>

      <table v-if="liens.length" class="liste">
        <tbody>
          <tr v-for="l in liens" :key="l.id" :class="{ clos: !lienOuvert(l), neuf: dernier?.id === l.id }">
            <td>
              <b>{{ l.nom }}</b><div class="muted small">{{ l.type === 'ecran' ? '🖥 main courante en lecture seule' : l.profil }}</div>
              <label v-if="!l.type" class="case small"><input type="checkbox" :checked="!!l.planning" :disabled="!lienOuvert(l)" @change="changerPlanning(l, { planning: $event.target.checked })" /> 📅 planning</label>
              <select v-if="l.planning && !l.type" class="fiche" :value="l.personneId || ''" :disabled="!lienOuvert(l)" aria-label="Fiche du répertoire" @change="changerPlanning(l, { personneId: $event.target.value })">
                <option value="">sans fiche</option>
                <option v-if="l.personneId && !nomFiche(l.personneId)" :value="l.personneId">fiche rattachée</option>
                <option v-for="f in fiches" :key="f.id" :value="f.id">{{ f.nom }}</option>
              </select>
            </td>
            <td class="small">
              <template v-if="lienOuvert(l)">jusqu'au</template><template v-else>clos depuis le</template>
              <input type="date" :value="l.fin" class="date" aria-label="Fin" @change="prolonger(l, $event.target.value)" />
            </td>
            <td v-if="l.type === 'ecran'" class="small muted">mis à jour à chaque relevé (20 s)</td>
            <td v-else class="small muted">{{ l.recus ? `${l.recus} message(s)` : 'aucun message' }}<div v-if="l.dernier">dernier le {{ fmt(l.dernier) }}</div></td>
            <td class="envoi">
              <a v-if="l.type === 'ecran'" class="btn discret mini" :href="url(l)" target="_blank" rel="noopener">Ouvrir ↗</a>
              <a class="btn discret mini" :href="mail(l)">✉︎ E-mail</a>
              <a class="btn discret mini" :href="sms(l)">💬 SMS</a>
              <a class="btn discret mini" :href="whatsapp(l)" target="_blank" rel="noopener">WhatsApp</a>
              <button type="button" class="btn discret mini" @click="copier(l)">Copier</button>
              <button type="button" class="btn discret mini danger" title="Retirer ce lien" @click="retirer(l)">✕</button>
            </td>
          </tr>
        </tbody>
      </table>
      <div class="bas">
        <button type="button" class="btn discret mini" @click="relever">⟳ Relever maintenant</button>
        <span class="muted small">relevé automatique toutes les 20 s tant que RGtool est ouvert</span>
      </div>
      <ConsignesLiens v-if="liensPersonnes.length" :projet="projet" :liens="liensPersonnes" />
    </template>
  </section>
</template>

<style scoped>
.acces { padding: 12px 14px; margin-bottom: 12px; }
.acces h3 { font-size: 14px; margin: 0 0 8px; }
.nouveau { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.nouveau input:not([type='date']):not([type='checkbox']) { flex: 1; min-width: 180px; }
.nouveau select { width: auto; }
.fin { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; white-space: nowrap; }
.fin input, .date { width: 150px; }
.liste { width: 100%; border-collapse: collapse; margin-top: 8px; }
.liste td { padding: 6px 6px; border-top: 1px solid var(--line); vertical-align: middle; }
.liste tr.clos { opacity: 0.55; }
.liste tr.neuf td { background: color-mix(in srgb, var(--accent, #b8452f) 10%, transparent); }
.envoi { text-align: right; white-space: nowrap; }
.mini { font-size: 12px; padding: 3px 8px; }
.bas { display: flex; gap: 8px; align-items: center; margin-top: 8px; }
.option-planning { display: flex; gap: 8px; align-items: center; flex-basis: 100%; flex-wrap: wrap; }
.option-planning select { width: auto; max-width: 320px; }
.case { display: inline-flex; gap: 5px; align-items: center; white-space: nowrap; font-size: 13px; }
.case input { width: auto; margin: 0; }
.fiche { width: auto; max-width: 200px; font-size: 12px; padding: 2px 4px; margin-top: 2px; }
.avert { background: #fff6e0; border: 1px solid #f0d58c; border-radius: 6px; padding: 6px 10px; color: #6b4e00; }
</style>
