<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { state, toast } from '../state.js'
import { personnes, nomComplet, etatHabilitation, CATEGORIES, structures, structuresDe, horsRepertoire } from '../annuaire.js'
import { api } from '../api.js'
import { vcf, telecharger, nomFichier } from '../exports.js'
import { avertissementContacts } from '../contactsmac.js'
import ImportVcard from '../components/ImportVcard.vue'

const router = useRouter()
const recherche = ref('')
const categorie = ref('')
const metier = ref('')

onMounted(() => Promise.all([personnes.charger(), structures.etat.charge ? null : structures.charger()]))

// Membres de compagnies « hors répertoire » : masqués, sauf à la demande
const avecHorsRepertoire = ref(false)
const nbHorsRepertoire = computed(() => personnes.etat.doc.items.filter(horsRepertoire).length)
const liste = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  return personnes.etat.doc.items
    .filter(
      (p) =>
        (avecHorsRepertoire.value || !horsRepertoire(p)) &&
        (!categorie.value || p.categorie === categorie.value) &&
        (!metier.value || (p.metiers || []).includes(metier.value)) &&
        (!q || [nomComplet(p), p.email, p.telephone, p.ville, ...(p.metiers || [])].join(' ').toLowerCase().includes(q)),
    )
    .sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr') || (a.prenom || '').localeCompare(b.prenom || '', 'fr'))
})

// --- Synchronisation avec l'app Contacts (Mac) : les personnes affichées (filtres appliqués) ---
const surMac = computed(() => state.os === 'darwin')
const syncOuverte = ref(false)
const nomListe = ref('RG – Annuaire')
const parCategorie = ref(true)
const avecSansCoordonnees = ref(false)
const progression = ref(null) // { fait, total }
const avertissement = ref('')
const aSynchroniser = computed(() =>
  liste.value
    .filter((p) => (p.prenom || p.nom) && (avecSansCoordonnees.value || p.telephone || p.email))
    .map((p) => ({
      uid: 'rg-' + p.id,
      prenom: p.prenom || '',
      nom: p.nom || '',
      org: structuresDe(p.id).map((s) => s.nom).join(', '),
      titre: (p.metiers || []).join(', '),
      tel: p.telephone || '',
      email: p.email || '',
      ville: p.ville || '',
      note: 'Annuaire RG',
      listes: parCategorie.value && p.categorie ? [`RG – ${p.categorie}`] : [],
    })),
)
async function synchroniser() {
  const nom = nomListe.value.trim() || 'RG – Annuaire'
  const tous = aSynchroniser.value
  if (!tous.length) return toast('Aucune personne à synchroniser (téléphone ou e-mail manquant ?).', 'erreur')
  progression.value = { fait: 0, total: tous.length }
  let crees = 0
  let existants = 0
  const res = { nonRanges: 0, noms: [], erreurContacts: '', doublons: 0 }
  avertissement.value = ''
  try {
    // Par paquets : Contacts traite chaque fiche une à une
    for (let i = 0; i < tous.length; i += 40) {
      const r = await api.contactsMac(nom, tous.slice(i, i + 40))
      crees += r.crees
      existants += r.existants
      res.nonRanges += r.nonRanges || 0
      res.doublons += r.doublonsSupprimes || 0
      if (r.nomsNonRanges) res.noms.push(r.nomsNonRanges)
      if (r.erreurContacts) res.erreurContacts = r.erreurContacts
      progression.value.fait = Math.min(tous.length, i + 40)
    }
    avertissement.value = avertissementContacts({ ...res, nomsNonRanges: res.noms.join(', ') }, nom)
    toast(`Contacts : liste « ${nom} » — ${crees} fiche(s) créée(s), ${existants} existante(s) complétée(s) si besoin` + (res.doublons ? ` ; ${res.doublons} numéro(s) en double supprimé(s)` : '') + (res.nonRanges ? ` ; ${res.nonRanges} non rangée(s), voir le message` : ''), res.nonRanges ? 'erreur' : undefined)
    if (!res.nonRanges) syncOuverte.value = false
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    progression.value = null
  }
}
function exporterVcf() {
  const nom = nomListe.value.trim() || 'RG – Annuaire'
  if (!aSynchroniser.value.length) return toast('Aucune personne à exporter.', 'erreur')
  telecharger(`${nomFichier(nom)}.vcf`, vcf(nom, aSynchroniser.value), 'text/vcard')
  toast(`${aSynchroniser.value.length} fiche(s) exportée(s) : ouvrez le fichier pour les ajouter à Contacts`)
}

function alertes(p) {
  const e = (p.habilitations || []).map(etatHabilitation)
  if (e.includes('expiree')) return { classe: 'expiree', texte: 'Habilitation expirée' }
  if (e.includes('bientot')) return { classe: 'bientot', texte: 'Habilitation à renouveler' }
  return null
}
const importOuvert = ref(false)
</script>

<template>
  <div class="entete">
    <div>
      <h1>Répertoire</h1>
      <p class="muted">
        {{ personnes.etat.doc.items.length - nbHorsRepertoire }} personne(s), partagées entre tous les projets.
        <label v-if="nbHorsRepertoire" class="hors-rep"><input v-model="avecHorsRepertoire" type="checkbox" /> afficher aussi les {{ nbHorsRepertoire }} membre(s) de compagnies hors répertoire</label>
      </p>
    </div>
    <div class="actions">
      <button class="btn" :class="{ actif: syncOuverte }" title="Copier le répertoire dans l'app Contacts (et sur l'iPhone avec iCloud)" @click="syncOuverte = !syncOuverte">👤 Synchroniser avec Contacts</button>
      <button class="btn" title="Ajouter des personnes depuis un fichier .vcf (Contacts, Google, Outlook, Android)" @click="importOuvert = true">⤓ Importer des contacts</button>
      <router-link to="/annuaire/nouveau" class="btn primaire">+ Nouvelle personne</router-link>
    </div>
  </div>
  <ImportVcard v-if="importOuvert" @fermer="importOuvert = false" />

  <div v-if="syncOuverte" class="panneau sync">
    <p class="small">
      Copie les <b>{{ aSynchroniser.length }}</b> personne(s) affichée(s) (filtres ci-dessous appliqués) dans l'app Contacts, rangées dans une liste.
      Une fiche qui existe déjà (même prénom et nom) est réutilisée et complétée : téléphone ou e-mail ajouté s'il manque, rien n'est effacé.
      Relancez après avoir modifié le répertoire : aucune fiche n'est créée en double. Avec Contacts iCloud, tout arrive sur l'iPhone.
    </p>
    <div class="ligne-sync">
      <label class="champ nom-liste"><span>Nom de la liste</span><input v-model="nomListe" /></label>
      <label class="case"><input v-model="parCategorie" type="checkbox" /> Une liste de plus par catégorie (RG – Technique…)</label>
      <label class="case"><input v-model="avecSansCoordonnees" type="checkbox" /> Inclure les personnes sans téléphone ni e-mail</label>
    </div>
    <div class="ligne-sync">
      <button v-if="surMac" class="btn primaire" :disabled="!!progression || !aSynchroniser.length" @click="synchroniser">
        {{ progression ? `Synchronisation… ${progression.fait} / ${progression.total}` : `Synchroniser ${aSynchroniser.length} fiche(s)` }}
      </button>
      <button class="btn" :class="{ primaire: !surMac }" :disabled="!aSynchroniser.length" @click="exporterVcf">Fichier .vcf</button>
      <span v-if="!surMac" class="small muted">Synchronisation directe disponible sur Mac uniquement.</span>
    </div>
    <p v-if="avertissement" class="avertissement small">⚠ {{ avertissement }}</p>
    <p v-if="surMac" class="small muted">La première fois, macOS demande d'autoriser « Terminal » à contrôler Contacts : cliquez sur OK (sinon : Réglages Système → Confidentialité et sécurité → Automatisation → Terminal → Contacts). Compter quelques secondes par dizaine de fiches.</p>
  </div>

  <div class="filtres">
    <select v-model="categorie" aria-label="Catégorie">
      <option value="">Toutes catégories</option>
      <option v-for="c in CATEGORIES" :key="c">{{ c }}</option>
    </select>
    <select v-model="metier" aria-label="Métier">
      <option value="">Tous métiers</option>
      <option v-for="m in state.config.listes.metiers" :key="m">{{ m }}</option>
    </select>
    <input v-model="recherche" type="search" placeholder="Nom, ville, e-mail…" aria-label="Rechercher" />
  </div>

  <div v-if="personnes.etat.charge && !liste.length" class="panneau vide">
    <p v-if="!personnes.etat.doc.items.length">Le répertoire est vide.</p>
    <p v-else>Aucun résultat.</p>
    <router-link to="/annuaire/nouveau" class="btn primaire">Ajouter une personne</router-link>
  </div>

  <div v-else class="panneau tableau">
    <table class="liste">
      <thead>
        <tr><th>Nom</th><th>Catégorie</th><th>Métiers</th><th>Téléphone</th><th>E-mail</th><th></th></tr>
      </thead>
      <tbody>
        <tr v-for="p in liste" :key="p.id" class="cliquable" @click="router.push(`/annuaire/${p.id}`)">
          <td><b>{{ nomComplet(p) }}</b><div class="small muted">{{ p.statut }}<template v-if="p.ville"> · {{ p.ville }}</template></div></td>
          <td>{{ p.categorie }}</td>
          <td class="small">{{ (p.metiers || []).join(', ') }}</td>
          <td class="nowrap">{{ p.telephone }}</td>
          <td class="small">{{ p.email }}</td>
          <td><span v-if="alertes(p)" class="alerte" :class="alertes(p).classe">{{ alertes(p).texte }}</span></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.hors-rep { display: inline-flex; align-items: center; gap: 5px; margin-left: 10px; font-size: 12.5px; cursor: pointer; }
.hors-rep input { width: auto; margin: 0; }
.actions { display: flex; gap: 8px; align-items: center; }
.btn.actif { background: var(--soft); }
.sync { padding: 12px 16px; margin-bottom: 14px; }
.sync p { margin: 0 0 10px; }
.avertissement { background: #fbf0dc; color: #7a4b00; border-radius: 8px; padding: 8px 12px; }
.ligne-sync { display: flex; gap: 14px; align-items: flex-end; flex-wrap: wrap; margin-bottom: 10px; }
.nom-liste { min-width: 240px; }
.case { display: inline-flex; gap: 6px; align-items: center; font-size: 13.5px; padding-bottom: 8px; }
.case input { width: auto; }
.entete { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px; }
.entete p { margin: 4px 0 0; }
.filtres { display: flex; gap: 8px; margin-bottom: 14px; flex-wrap: wrap; }
.filtres select { width: auto; min-width: 170px; }
.filtres input { width: 240px; margin-left: auto; }
.tableau { padding: 6px 12px; overflow-x: auto; }
.cliquable { cursor: pointer; }
.cliquable:hover td { background: var(--soft); }
.nowrap { white-space: nowrap; }
.alerte { font-size: 11.5px; font-weight: 600; padding: 2px 8px; border-radius: 99px; white-space: nowrap; }
.alerte.expiree { background: #fbe4e1; color: var(--err); }
.alerte.bientot { background: #fbf0dc; color: var(--warn); }
</style>
