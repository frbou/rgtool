<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icone from './components/Icone.vue'
import NouveauProjet from './components/NouveauProjet.vue'
import { state, chargerTout, toast, fermerToast, STATUT_CLASSES } from './state.js'
import { api, surveillance } from './api.js'
import { taches, toutes, chargerTaches } from './taches.js'
import { personnes, lieux, structures, alertesHabilitations } from './annuaire.js'
import { isoLocal } from './state.js'
import { opportunites, echeances, estOuverte } from './bureau.js'
import { chargerRelais, relais, versionPlusRecente, mettreAJour } from './relais.js'
import { soutien, chargerSoutien, rappelSoutienVu, doitRappeler } from './soutien.js'
import SoutienRappel from './components/SoutienRappel.vue'
import SauvegardesModale from './components/SauvegardesModale.vue'
import { demarrerSynchro } from './synchro.js'
import { nbReponsesNonVues } from './disponibilites.js'

const erreur = ref('')
const ferme = ref(false)

// Déverrouillage des données RH chiffrées
const verrouille = ref(false)
const phrase = ref('')
const deverrouillage = ref(false)
const erreurPhrase = ref('')
surveillance.verrou = () => (verrouille.value = true)

async function demarrer() {
  await chargerTout()
  await Promise.all([chargerTaches(), personnes.charger(), lieux.charger(), structures.charger(), opportunites.charger(), echeances.charger()])
  // Synchronisation en ligne avec l'iPhone (si activée dans Paramètres)
  chargerRelais().then(demarrerSynchro).catch(() => {})
  // Rappel « Soutenir » : une fois par mois au plus, jamais avec une clé Soutien
  chargerSoutien()
    .then(() => (rappelSoutien.value = doitRappeler(soutien, isoLocal())))
    .catch(() => {})
}
const router = useRouter()
const rappelSoutien = ref(false)
function fermerRappelSoutien(versCle) {
  rappelSoutien.value = false
  rappelSoutienVu().catch(() => {})
  if (versCle) router.push('/parametres#soutien')
}
async function deverrouiller() {
  deverrouillage.value = true
  erreurPhrase.value = ''
  try {
    await api.actionSecurite('deverrouiller', { phrase: phrase.value })
    phrase.value = ''
    verrouille.value = false
    await demarrer()
  } catch (e) {
    erreurPhrase.value = e.status === 403 ? 'Phrase de passe incorrecte.' : e.message
  } finally {
    deverrouillage.value = false
  }
}

// Sous-menus repliables (état mémorisé) ; ouverts d'office sur une de leurs pages
const route = useRoute()
// Sections repliables du menu : pages (chemin exact ou sous-chemin) qui les ouvrent d'office
const GROUPES_MENU = {
  projets: ['/projets', '/planning'],
  rh: ['/contrats', '/disponibilites', '/plannings-individuels', '/heures'],
  repertoire: ['/annuaire', '/compagnies', '/lieux', '/materiel', '/parc'],
  outils: ['/outils'],
}
const ouverts = reactive({ projets: true, rh: false, repertoire: false, outils: false, ...JSON.parse(localStorage.getItem('rg-menu-groupes') || '{}') })
const creationProjet = ref(false)
const basculerGroupe = (g) => {
  ouverts[g] = !ouverts[g]
  localStorage.setItem('rg-menu-groupes', JSON.stringify(ouverts))
}
const dansGroupe = (g) => GROUPES_MENU[g].some((x) => route.path === x || route.path.startsWith(x + '/'))
watch(
  () => route.path,
  () => {
    for (const g in GROUPES_MENU) if (dansGroupe(g)) ouverts[g] = true
  },
  { immediate: true },
)
const projetsActifs = computed(() => state.projets.filter((p) => p.statut !== 'Archivé'))
const nbArchives = computed(() => state.projets.length - projetsActifs.value.length)

// Nombre de tâches en retard ou pour aujourd'hui (projets actifs)
const urgentes = computed(() => {
  const auj = isoLocal()
  return toutes.value.filter((x) => x.s.statut !== 'Archivé' && x.t.statut !== 'fait' && x.t.echeance && x.t.echeance <= auj).length
})

// Bureau : relances et échéances arrivées à date
const bureauDu = computed(() => {
  const auj = isoLocal()
  return opportunites.etat.doc.items.filter((o) => estOuverte(o) && o.relance && o.relance <= auj).length + echeances.etat.doc.items.filter((e) => !e.faite && e.date && e.date <= auj).length
})

let timer
async function verifier() {
  try {
    await api.sante()
    state.horsLigne = false
  } catch {
    state.horsLigne = true
  }
}

onMounted(async () => {
  try {
    const sec = await api.securite()
    if (sec.chiffre && !sec.deverrouille) verrouille.value = true
    else await demarrer()
  } catch (e) {
    if (!verrouille.value) erreur.value = e.message
  }
  timer = setInterval(verifier, 15000)
})
onUnmounted(() => clearInterval(timer))

// Menu Sauvegardes (icône du bas) : sauvegarder, emplacement, télécharger, restaurer
const menuSauvegardes = ref(false)
const modaleSauvegardes = ref('') // '' | 'telecharger' | 'restaurer'
function fermerMenuSauvegardes(e) {
  if (!e.target.closest?.('.menu-sauvegardes-zone')) menuSauvegardes.value = false
}
watch(menuSauvegardes, (v) => (v ? document.addEventListener('mousedown', fermerMenuSauvegardes) : document.removeEventListener('mousedown', fermerMenuSauvegardes)))
function choixSauvegardes(action) {
  menuSauvegardes.value = false
  if (action === 'sauver') sauvegarder()
  else if (action === 'emplacement') ouvrirEmplacement()
  else modaleSauvegardes.value = action
}
async function ouvrirEmplacement() {
  try {
    const r = await api.ouvrirEmplacementSauvegardes()
    toast(`Sauvegardes : ${r.chemin}`)
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
// Après une restauration, la page est rechargée : on le signale
const restauree = sessionStorage.getItem('rg-restauration')
if (restauree) {
  sessionStorage.removeItem('rg-restauration')
  toast(`Sauvegarde restaurée. L'état d'avant est gardé dans la sauvegarde ${restauree}.`)
}

async function sauvegarder() {
  try {
    const r = await api.sauvegarder()
    toast(`Sauvegarde créée : ${r.nom}`)
  } catch (e) {
    toast(e.message, 'erreur')
  }
}

// Bouton en haut du menu : demande confirmation (facile à cliquer par mégarde)
function quitterConfirme() {
  if (confirm('Quitter RG ? Les données sont enregistrées.')) quitter()
}
async function quitter() {
  try {
    await api.quitter()
  } catch {}
  ferme.value = true
}

const heure = computed(() =>
  state.derniereEcriture ? state.derniereEcriture.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : null,
)
// Invité·e : nouvelle version publiée par la personne qui invite
const nouvelleVersion = computed(() => relais.paquet?.version && versionPlusRecente(relais.paquet.version, state.version))
// Mise à jour depuis RG : téléchargement, remplacement des programmes, redémarrage (données intactes)
const majEnCours = ref(false)
async function lancerMaj() {
  const v = relais.paquet.version
  if (!confirm(`Installer RG ${v} ?\n\nRG télécharge la nouvelle version, remplace ses programmes puis redémarre (une minute environ). Vos données ne sont pas touchées ; si la nouvelle version ne démarre pas, l'actuelle est remise en place.`)) return
  majEnCours.value = true
  try {
    await mettreAJour(v)
    for (let i = 0; i < 120; i++) {
      await new Promise((ok) => setTimeout(ok, 1000))
      try {
        const s = await api.sante()
        if (s.version === v) return window.location.reload()
        const e = await api.etatMiseAJour()
        if (!e.enCours && e.erreur) {
          toast(e.erreur, 'erreur')
          break
        }
      } catch {
        // RG redémarre : pas de réponse pendant quelques secondes
      }
    }
  } catch (e) {
    toast(e.message, 'erreur')
  }
  majEnCours.value = false
}
</script>

<template>
  <div v-if="ferme" class="ecran-ferme">
    <div>
      <h1>RG est fermé</h1>
      <p class="muted">Les données sont enregistrées. Vous pouvez fermer cet onglet et retirer la clé.</p>
    </div>
  </div>

  <div v-else-if="verrouille" class="ecran-ferme">
    <form class="panneau verrou" @submit.prevent="deverrouiller">
      <svg class="cadenas" viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>
      <h1>Données RH chiffrées</h1>
      <p class="muted">Saisissez la phrase de passe pour ouvrir le répertoire et le reste de l'application.</p>
      <input v-model="phrase" type="password" autofocus autocomplete="current-password" placeholder="Phrase de passe" aria-label="Phrase de passe" />
      <p v-if="erreurPhrase" class="erreur-phrase">{{ erreurPhrase }}</p>
      <button class="btn primaire" :disabled="!phrase || deverrouillage">{{ deverrouillage ? 'Vérification…' : 'Déverrouiller' }}</button>
    </form>
  </div>

  <div v-else class="app">
    <div v-if="majEnCours" class="voile-maj"><div><b>Mise à jour de RG…</b><br /><span class="small">Téléchargement, installation puis redémarrage : la page se recharge toute seule.</span></div></div>
    <aside class="side">
      <div class="marque">
        <img class="logo" src="/logo.svg" alt="" />
        <div class="marque-texte">
          <div class="nom"><b>RG</b>tool</div>
          <div class="sous">{{ state.config?.identite?.nom }}</div>
          <div v-if="state.version" class="version">version {{ state.version }}</div>
          <router-link v-if="soutien.charge" to="/parametres#soutien" class="coeur" :title="soutien.actif ? `Clé Soutien : merci ${soutien.nom} !` : 'Soutenir RGtool'"><span>♥&#xFE0E;</span> {{ soutien.actif ? 'merci pour votre soutien' : 'soutenir RGtool' }}</router-link>
          <button v-if="nouvelleVersion" class="maj" :disabled="majEnCours" title="Installer la nouvelle version" @click="lancerMaj">⬆ Mettre à jour (RG {{ relais.paquet.version }})</button>
        </div>
        <button class="eteindre" title="Quitter RG" aria-label="Quitter RG" @click="quitterConfirme">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3v8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M6.3 6.6a8 8 0 1 0 11.4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      </div>

      <nav>
        <router-link to="/" class="lien" exact-active-class="actif"><Icone nom="accueil" /><span class="texte">Tableau de bord</span></router-link>
        <router-link to="/bureau" class="lien" active-class="actif">
          <Icone nom="bureau" /><span class="texte">Bureau</span>
          <span v-if="bureauDu" class="urgent" title="Relances et échéances administratives à faire">{{ bureauDu }}</span>
        </router-link>
        <router-link to="/agenda" class="lien" active-class="actif"><Icone nom="agenda" /><span class="texte">Agenda</span></router-link>
        <router-link to="/jour-j" class="lien" active-class="actif"><Icone nom="jourj" /><span class="texte">Jour J</span></router-link>
        <router-link to="/taches" class="lien" active-class="actif">
          <Icone nom="todo" /><span class="texte">To-do</span>
          <span v-if="urgentes" class="urgent" title="En retard ou pour aujourd'hui">{{ urgentes }}</span>
        </router-link>
        <router-link to="/notes" class="lien" active-class="actif"><Icone nom="notes" /><span class="texte">Notes</span></router-link>

        <button class="lien groupe" :class="{ ouvert: ouverts.projets, dedans: dansGroupe('projets') }" :aria-expanded="ouverts.projets" @click="basculerGroupe('projets')">
          <Icone nom="projets" /><span class="texte">Projets</span>
          <span v-if="!ouverts.projets" class="compte">{{ projetsActifs.length }}</span>
          <Icone nom="chevron" :taille="14" class="chevron" />
        </button>
        <div v-if="ouverts.projets" class="sous-menu">
          <button class="lien nouveau" @click="creationProjet = true"><Icone nom="plus" :taille="16" /><span class="texte">Nouveau projet</span></button>
          <router-link to="/planning" class="lien" active-class="actif"><Icone nom="planning" :taille="16" /><span class="texte">Planning général</span></router-link>
          <div class="separateur"></div>
          <router-link v-for="p in projetsActifs" :key="p.id" :to="`/projets/${p.id}`" class="lien projet" active-class="actif" :title="`${p.nom} — ${p.statut}`">
            <span class="pastille" :style="{ background: p.couleur || '#888' }"></span>
            <span class="texte">{{ p.nom }}</span>
            <span class="statut mini" :class="STATUT_CLASSES[p.statut]">{{ p.statut }}</span>
          </router-link>
          <div v-if="!projetsActifs.length" class="aucun">Aucun projet actif</div>
          <router-link v-if="nbArchives" to="/?archives=1" class="lien discret"><Icone nom="archives" :taille="16" /><span class="texte">{{ nbArchives }} archivé(s)</span></router-link>
        </div>

        <button class="lien groupe" :class="{ ouvert: ouverts.rh, dedans: dansGroupe('rh') }" :aria-expanded="ouverts.rh" @click="basculerGroupe('rh')">
          <Icone nom="rh" /><span class="texte">RH</span>
          <span v-if="!ouverts.rh && nbReponsesNonVues()" class="urgent info-dispo" title="Nouvelles réponses aux demandes de disponibilité">{{ nbReponsesNonVues() }}</span>
          <Icone nom="chevron" :taille="14" class="chevron" />
        </button>
        <div v-if="ouverts.rh" class="sous-menu">
          <router-link to="/contrats" class="lien" active-class="actif"><Icone nom="contrat" :taille="16" /><span class="texte">Contrats &amp; DPAE</span></router-link>
          <router-link to="/disponibilites" class="lien" active-class="actif"><Icone nom="agenda" :taille="16" /><span class="texte">Disponibilités</span><span v-if="nbReponsesNonVues()" class="urgent info-dispo" title="Nouvelles réponses">{{ nbReponsesNonVues() }}</span></router-link>
          <router-link to="/plannings-individuels" class="lien" active-class="actif"><Icone nom="individuel" :taille="16" /><span class="texte">Plannings individuels</span></router-link>
          <router-link to="/heures" class="lien" active-class="actif"><Icone nom="heures" :taille="16" /><span class="texte">Heures</span></router-link>
        </div>

        <button class="lien groupe" :class="{ ouvert: ouverts.repertoire, dedans: dansGroupe('repertoire') }" :aria-expanded="ouverts.repertoire" @click="basculerGroupe('repertoire')">
          <Icone nom="annuaire" /><span class="texte">Répertoire</span>
          <span v-if="!ouverts.repertoire && alertesHabilitations.length" class="urgent attention" title="Habilitations expirées ou à renouveler">{{ alertesHabilitations.length }}</span>
          <Icone nom="chevron" :taille="14" class="chevron" />
        </button>
        <div v-if="ouverts.repertoire" class="sous-menu">
          <router-link to="/annuaire" class="lien" active-class="actif">
            <Icone nom="individuel" :taille="16" /><span class="texte">Personnes</span>
            <span v-if="alertesHabilitations.length" class="urgent attention" title="Habilitations expirées ou à renouveler">{{ alertesHabilitations.length }}</span>
          </router-link>
          <router-link to="/compagnies" class="lien" active-class="actif"><Icone nom="compagnies" :taille="16" /><span class="texte">Compagnies et groupes</span></router-link>
          <router-link to="/lieux" class="lien" active-class="actif"><Icone nom="lieux" :taille="16" /><span class="texte">Lieux</span></router-link>
          <router-link to="/materiel" class="lien" active-class="actif"><Icone nom="materiel" :taille="16" /><span class="texte">Matériel</span></router-link>
          <router-link to="/parc" class="lien" active-class="actif"><Icone nom="parc" :taille="16" /><span class="texte">Mon parc · prêts</span></router-link>
        </div>

        <button class="lien groupe" :class="{ ouvert: ouverts.outils, dedans: dansGroupe('outils') }" :aria-expanded="ouverts.outils" @click="basculerGroupe('outils')">
          <Icone nom="outils" /><span class="texte">Outils</span>
          <Icone nom="chevron" :taille="14" class="chevron" />
        </button>
        <div v-if="ouverts.outils" class="sous-menu">
          <router-link to="/outils/surete" class="lien" active-class="actif"><Icone nom="surete" :taille="16" /><span class="texte">Sûreté</span></router-link>
          <router-link to="/outils/ssiap" class="lien" active-class="actif"><Icone nom="ssiap" :taille="16" /><span class="texte">SSIAP</span></router-link>
          <router-link to="/outils/dps" class="lien" active-class="actif"><Icone nom="dps" :taille="16" /><span class="texte">DPS</span></router-link>
          <router-link to="/outils/degagements" class="lien" active-class="actif"><Icone nom="degagements" :taille="16" /><span class="texte">Dégagements</span></router-link>
          <router-link to="/outils/structures" class="lien" active-class="actif"><Icone nom="structures" :taille="16" /><span class="texte">Structures</span></router-link>
        </div>
      </nav>

      <div class="bas">
        <div class="etat">
          <span class="point" :class="state.horsLigne ? 'ko' : 'ok'"></span>
          <span v-if="state.horsLigne">Serveur injoignable</span>
          <span v-else-if="heure">Enregistré à {{ heure }}</span>
          <span v-else>Prêt</span>
        </div>
        <div class="icones-bas">
          <router-link to="/parametres" class="ico" active-class="actif" title="Paramètres" aria-label="Paramètres"><Icone nom="parametres" /></router-link>
          <router-link to="/aide" class="ico" active-class="actif" title="Aide" aria-label="Aide"><Icone nom="aide" /></router-link>
          <div class="menu-sauvegardes-zone">
            <button class="ico" :class="{ actif: menuSauvegardes }" title="Sauvegardes" aria-label="Sauvegardes" aria-haspopup="menu" :aria-expanded="menuSauvegardes" @click="menuSauvegardes = !menuSauvegardes"><Icone nom="sauver" /></button>
            <div v-if="menuSauvegardes" class="menu-sauvegardes" role="menu" @keydown.esc="menuSauvegardes = false">
              <button role="menuitem" @click="choixSauvegardes('sauver')">Sauvegarder maintenant</button>
              <button role="menuitem" @click="choixSauvegardes('emplacement')">Emplacement des sauvegardes</button>
              <button role="menuitem" @click="choixSauvegardes('telecharger')">Télécharger une sauvegarde…</button>
              <button role="menuitem" @click="choixSauvegardes('restaurer')">Restaurer une sauvegarde…</button>
            </div>
          </div>
        </div>
      </div>
    </aside>

    <main class="contenu">
      <div v-if="erreur" class="panneau erreur-chargement">
        <h2>Impossible de charger les données</h2>
        <p>{{ erreur }}</p>
      </div>
      <router-view v-else-if="state.pret" />
    </main>

    <NouveauProjet v-if="creationProjet" @fermer="creationProjet = false" />
    <SauvegardesModale v-if="modaleSauvegardes" :mode="modaleSauvegardes" @fermer="modaleSauvegardes = ''" />
    <SoutienRappel v-if="rappelSoutien" @fermer="fermerRappelSoutien(false)" @cle="fermerRappelSoutien(true)" />
    <div class="toasts">
      <div v-for="t in state.toasts" :key="t.id" class="toast" :class="t.type" role="status">
        <span>{{ t.message }}</span>
        <button v-if="t.action" class="toast-action" @click="fermerToast(t.id); t.action.fn()">{{ t.action.label }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.app { display: grid; grid-template-columns: 236px 1fr; height: 100vh; }
.side { background: var(--side); color: var(--side-ink); display: flex; flex-direction: column; padding: 18px 6px 14px 12px; overflow: hidden; }
/* Seule la liste défile : en-tête et icônes du bas (Paramètres, Aide, Sauvegarder) restent visibles.
   Ascenseur fin : il ne mange pas la largeur du menu (sous-menus dépliés). */
nav { overflow-y: auto; min-height: 0; margin-bottom: 10px; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.25) transparent; }
nav::-webkit-scrollbar { width: 6px; }
nav::-webkit-scrollbar-track { background: transparent; }
nav::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.25); border-radius: 3px; }
.marque { flex-shrink: 0; display: flex; gap: 10px; align-items: center; padding: 0 8px 18px; }
.marque-texte { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.eteindre { flex-shrink: 0; margin-left: auto; align-self: flex-start; width: 30px; height: 30px; border: 0; border-radius: 6px; background: transparent; color: var(--side-ink); opacity: 0.7; display: grid; place-items: center; cursor: pointer; padding: 0; }
.eteindre:hover { opacity: 1; background: var(--err); color: #fff; }
.logo { width: 38px; height: 38px; border-radius: 9px; flex-shrink: 0; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12); }
.nom { font-weight: 400; font-size: 16px; letter-spacing: -0.3px; }
.nom b { font-weight: 800; }
.sous { font-size: 12px; color: var(--side-muted); }
.maj { display: block; font-size: 11px; color: #fff; background: var(--accent); border: 0; border-radius: 6px; padding: 3px 7px; margin-top: 4px; cursor: pointer; text-align: left; }
.voile-maj { position: fixed; inset: 0; z-index: 9999; background: rgba(0, 0, 0, 0.45); display: grid; place-items: center; }
.voile-maj div { background: var(--bg, #fff); color: var(--text, #1b1d21); padding: 22px 28px; border-radius: 10px; font-size: 15px; max-width: 360px; text-align: center; }
.version { font-size: 10.5px; color: var(--side-muted); opacity: 0.7; margin-top: 1px; }
.coeur { display: block; font-size: 10.5px; color: var(--side-muted); opacity: 0.7; text-decoration: none; }
.coeur span { color: var(--accent); }
.coeur:hover { opacity: 1; }
nav { display: flex; flex-direction: column; gap: 2px; flex: 1; }
.lien { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 6px; text-decoration: none; color: var(--side-ink); }
.lien > .icone { opacity: 0.85; }
button.lien { background: none; border: 0; font: inherit; text-align: left; cursor: pointer; width: 100%; }
.groupe .chevron { opacity: 0.6; transition: transform 0.15s; }
.groupe.ouvert .chevron { transform: rotate(90deg); }
.groupe.dedans:not(.ouvert) { background: rgba(255, 255, 255, 0.12); }
.sous-menu { display: flex; flex-direction: column; gap: 1px; margin: 0 0 6px 18px; padding-left: 8px; border-left: 1px solid rgba(255, 255, 255, 0.12); }
.sous-menu .lien { padding: 5px 8px; font-size: 13.5px; gap: 8px; }
.separateur { height: 1px; background: rgba(255, 255, 255, 0.1); margin: 5px 4px; }
.compte { font-size: 11px; color: var(--side-muted); }
.icones-bas { display: flex; gap: 2px; }
.ico { flex: 1; display: grid; place-items: center; height: 34px; border-radius: 6px; border: 0; background: none; color: var(--side-ink); opacity: 0.8; cursor: pointer; text-decoration: none; }
.ico:hover { opacity: 1; background: rgba(255, 255, 255, 0.08); }
.ico.actif { opacity: 1; background: rgba(255, 255, 255, 0.12); }
.menu-sauvegardes-zone { flex: 1; display: flex; position: relative; }
.menu-sauvegardes { position: absolute; bottom: calc(100% + 6px); right: 0; z-index: 60; width: 214px; display: flex; flex-direction: column; padding: 4px; background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25); }
.menu-sauvegardes button { background: none; border: 0; font: inherit; font-size: 13.5px; color: inherit; text-align: left; padding: 7px 10px; border-radius: 5px; cursor: pointer; }
.menu-sauvegardes button:hover { background: var(--line); }
.lien:hover { background: rgba(255, 255, 255, 0.06); }
.lien.actif { background: rgba(255, 255, 255, 0.12); }
.lien.discret { color: var(--side-muted); font-size: 12.5px; }
.projet .texte { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lien .texte { flex: 1; }
.urgent { background: var(--accent); color: #fff; font-size: 11px; font-weight: 700; border-radius: 99px; padding: 0 7px; line-height: 18px; }
.urgent.attention { background: #b7791f; }
.urgent.info-dispo { background: var(--ok); }
.pastille { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.statut.mini { font-size: 10px; padding: 1px 6px; }
.aucun { color: var(--side-muted); font-size: 12.5px; padding: 4px 10px; }
.bas { flex-shrink: 0; border-top: 1px solid rgba(255, 255, 255, 0.1); padding-top: 12px; display: flex; flex-direction: column; gap: 8px; }
.etat { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--side-muted); padding: 0 10px; }
.point { width: 8px; height: 8px; border-radius: 50%; }
.point.ok { background: #4cc27a; }
.point.ko { background: #e05545; }
.contenu { overflow-y: auto; padding: 28px 32px 48px; }
.toasts { position: fixed; right: 20px; bottom: 20px; display: flex; flex-direction: column; gap: 8px; z-index: 100; }
.toast { background: var(--ink); color: var(--bg); padding: 10px 16px; border-radius: 8px; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2); max-width: 420px; }
.toast.erreur { background: var(--err); color: #fff; }
.toast { display: flex; align-items: center; gap: 14px; }
.toast-action { background: none; border: 1px solid currentColor; color: inherit; border-radius: 6px; padding: 3px 10px; font: inherit; font-weight: 700; cursor: pointer; white-space: nowrap; }
.toast-action:hover { background: rgba(255, 255, 255, 0.15); }
.verrou .btn { justify-content: center; }
.verrou { width: min(420px, 100%); text-align: center; display: flex; flex-direction: column; gap: 12px; padding: 28px; }
.verrou h1 { font-size: 20px; }
.verrou p { margin: 0; }
.cadenas { margin: 0 auto; color: var(--accent); }
.erreur-phrase { color: var(--err); font-weight: 600; }
.ecran-ferme { height: 100vh; display: grid; place-items: center; text-align: center; padding: 20px; }
.erreur-chargement { border-color: var(--err); }
@media (max-width: 800px) {
  .app { grid-template-columns: 1fr; grid-template-rows: auto 1fr; height: auto; min-height: 100vh; }
  .side { max-height: none; overflow: visible; }
  nav { overflow: visible; }
  .contenu { padding: 20px 16px; }
}
</style>
