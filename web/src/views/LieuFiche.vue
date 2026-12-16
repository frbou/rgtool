<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { state, toast, formatPeriode } from '../state.js'
import { lieux, lieuVide, personnes, personneVide, nomComplet, TYPES_ERP, CATEGORIES_ERP, categorieSelonEffectif, libelleTypeErp, NON_ERP } from '../annuaire.js'
import ChoixPersonne from '../components/ChoixPersonne.vue'
import Documents from '../components/Documents.vue'
import InventaireMateriel from '../components/InventaireMateriel.vue'
import { nouvelId } from '../collection.js'
import { garderModifications } from '../garde.js'
import BarreEnregistrer from '../components/BarreEnregistrer.vue'
import { listeConventions } from '../conventions.js'

const props = defineProps({ id: String })
const router = useRouter()
// Fiche créée depuis l'onglet Infos d'un projet (?projet=ID) : retour au projet après l'enregistrement, la fiche y est ajoutée
const route = useRoute()
const projetRetour = computed(() => (typeof route.query.projet === 'string' && /^[a-z0-9-]+$/.test(route.query.projet) ? route.query.projet : ''))
const nomProjetRetour = computed(() => state.projets.find((p) => p.id === projetRetour.value)?.nom || 'le projet')
const estNouveau = computed(() => props.id === 'nouveau')
const original = ref(null)
const f = ref(null)
const introuvable = ref(false)

async function charger() {
  introuvable.value = false
  if (!lieux.etat.charge) await lieux.charger()
  let l = lieuVide()
  if (!estNouveau.value) {
    const x = lieux.trouver(props.id)
    if (!x) {
      introuvable.value = true
      return
    }
    l = { ...l, ...JSON.parse(JSON.stringify(x)) }
    l.erp = { ...lieuVide().erp, ...(l.erp || {}) }
  }
  original.value = JSON.parse(JSON.stringify(l))
  f.value = l
}
watch(() => props.id, charger, { immediate: true })

const modifie = computed(() => f.value && JSON.stringify(f.value) !== JSON.stringify(original.value))

async function enregistrer() {
  if (!f.value.nom.trim()) {
    toast('Le nom du lieu est obligatoire.', 'erreur')
    return
  }
  const l = JSON.parse(JSON.stringify(f.value))
  if (estNouveau.value) l.id = nouvelId('lieu')
  await lieux.remplacer(l)
  original.value = JSON.parse(JSON.stringify(l))
  f.value = JSON.parse(JSON.stringify(l))
  toast('Lieu enregistré')
  if (estNouveau.value && projetRetour.value) router.push(`/projets/${projetRetour.value}?ajouterLieu=${l.id}`)
  else if (estNouveau.value) router.replace(`/lieux/${l.id}`)
}
garderModifications(modifie, enregistrer)

const projets = computed(() => state.projets.filter((p) => (p.lieux || []).includes(props.id)))

// --- ERP : catégorie indiquée par l'effectif ---
const categorieIndiquee = computed(() => categorieSelonEffectif(f.value?.erp?.effectif))
const incoherence = computed(() => {
  const c = categorieIndiquee.value
  const choisie = f.value?.erp?.categorie
  if (!c || !choisie) return false
  return c === '4-5' ? !['4', '5'].includes(choisie) : c !== choisie
})
function basculerAnnexe(code) {
  const l = f.value.erp.typesAnnexes
  const i = l.indexOf(code)
  if (i >= 0) l.splice(i, 1)
  else l.push(code)
}
const carte = computed(() => {
  const q = f.value?.gps || [f.value?.adresse, f.value?.codePostal, f.value?.ville].filter(Boolean).join(' ')
  return q ? 'https://maps.apple.com/?q=' + encodeURIComponent(q) : null
})

// --- Contacts : personnes de l'annuaire ---
if (!personnes.etat.charge) personnes.charger()
const idsContacts = computed(() => (f.value?.contacts || []).map((c) => c.personneId).filter(Boolean))
function ajouterContact(pid) {
  const p = personnes.trouver(pid)
  f.value.contacts.push({ personneId: pid, fonction: p?.metiers?.[0] || '' })
}
// Ancien contact saisi en texte → fiche de l'annuaire
async function versAnnuaire(i) {
  const c = f.value.contacts[i]
  const [prenom, ...reste] = (c.nom || '').trim().split(/\s+/)
  const p = { ...personneVide(), id: nouvelId('per'), prenom: reste.length ? prenom : '', nom: reste.length ? reste.join(' ') : prenom || '', telephone: c.telephone || '', email: c.email || '', categorie: 'Accueil', statut: 'Autre' }
  await personnes.ajouter(p)
  f.value.contacts.splice(i, 1, { personneId: p.id, fonction: c.fonction || '' })
  toast(`${nomComplet(p)} ajouté(e) au répertoire — pensez à enregistrer le lieu`)
}

async function supprimer() {
  if (projets.value.length) {
    toast('Ce lieu est utilisé par des projets : retirez-le d\'abord de leurs infos.', 'erreur')
    return
  }
  if (!confirm(`Supprimer le lieu « ${original.value.nom} » ?`)) return
  original.value = f.value
  await lieux.supprimer(props.id, 'Lieu supprimé')
  toast('Lieu supprimé')
  router.push('/lieux')
}
</script>

<template>
  <div v-if="introuvable" class="panneau vide">
    <p>Ce lieu n'existe pas (ou plus).</p>
    <router-link to="/lieux" class="btn">Retour aux lieux</router-link>
  </div>

  <form v-else-if="f" @submit.prevent="enregistrer">
    <div class="entete">
      <div>
        <router-link v-if="projetRetour" :to="`/projets/${projetRetour}`" class="small muted retour">← Retour à {{ nomProjetRetour }}</router-link>
        <router-link v-else to="/lieux" class="small muted retour">← Lieux</router-link>
        <p v-if="projetRetour && estNouveau" class="small muted">À l'enregistrement, la fiche est ajoutée à « {{ nomProjetRetour }} » et vous revenez au projet.</p>
        <h1>{{ estNouveau ? 'Nouveau lieu' : original.nom }}</h1>
      </div>
      <div class="outils">
        <a v-if="carte" :href="carte" target="_blank" rel="noopener" class="btn">Ouvrir dans Plans</a>
        <button v-if="!estNouveau" type="button" class="btn danger" @click="supprimer">Supprimer</button>
      </div>
    </div>

    <section class="panneau">
      <h2>Adresse</h2>
      <div class="grille">
        <label class="champ large"><span>Nom</span><input v-model="f.nom" placeholder="Ex. Théâtre du Vellein" /></label>
        <label class="champ large"><span>Adresse</span><input v-model="f.adresse" /></label>
        <label class="champ"><span>Code postal</span><input v-model="f.codePostal" /></label>
        <label class="champ"><span>Ville</span><input v-model="f.ville" /></label>
        <label class="champ"><span>Coordonnées GPS</span><input v-model="f.gps" placeholder="45.60, 5.27" /></label>
        <label class="champ"><span>Jauge (places)</span><input v-model.number="f.jauge" type="number" min="0" /></label>
        <label class="champ large" title="Convention de l'employeur habituel dans ce lieu : reprise par les projets qui s'y déroulent (modifiable dans chaque projet)">
          <span>Convention collective (projets dans ce lieu)</span>
          <select :value="f.convention || ''" @change="f.convention = $event.target.value">
            <option value="">— Règles générales (Paramètres) —</option>
            <option v-for="c in listeConventions()" :key="c.id" :value="c.id">{{ c.nom }}</option>
          </select>
        </label>
      </div>
    </section>

    <section class="panneau">
      <h2>Classement ERP</h2>
      <div class="grille">
        <label class="champ large">
          <span>Type principal</span>
          <select v-model="f.erp.type">
            <option value="">— Non renseigné —</option>
            <option :value="NON_ERP">Pas un ERP (local, entrepôt, terrain privé…) → demande GN 6 pour accueillir du public</option>
            <option v-for="t in TYPES_ERP" :key="t.code" :value="t.code">{{ t.code }} — {{ t.libelle }}</option>
          </select>
        </label>
        <div class="champ large plein-air">
          <label class="case"><input type="checkbox" v-model="f.pleinAir" /> Lieu en plein air</label>
          <label v-if="f.pleinAir" class="case"><input type="checkbox" v-model="f.domainePublic" /> Sur le domaine public (rue, place, parc municipal…) → demande d'occupation de l'espace public pour chaque projet</label>
        </div>
        <label v-if="f.erp.type !== NON_ERP" class="champ">
          <span>Effectif admissible (public + personnel)</span>
          <input v-model.number="f.erp.effectif" type="number" min="0" placeholder="Ex. 450" />
        </label>
        <label v-if="f.erp.type !== NON_ERP" class="champ">
          <span>Catégorie</span>
          <select v-model="f.erp.categorie">
            <option value="">— Non renseignée —</option>
            <option v-for="c in CATEGORIES_ERP" :key="c.v" :value="c.v">{{ c.label }} ({{ c.detail }})</option>
          </select>
        </label>
      </div>
      <p v-if="categorieIndiquee" class="small indication" :class="{ attention: incoherence }">
        <template v-if="categorieIndiquee === '4-5'">D'après l'effectif : 4e ou 5e catégorie, selon le seuil du type (pour le type L, la 5e concerne en général moins de 200 personnes).</template>
        <template v-else>D'après l'effectif : {{ CATEGORIES_ERP.find((c) => c.v === categorieIndiquee).label }}.</template>
        <template v-if="incoherence"> La catégorie choisie ne correspond pas : vérifiez le procès-verbal de la commission de sécurité.</template>
      </p>
      <p v-if="f.erp.type === NON_ERP" class="small indication attention">Pour y accueillir du public, une demande d'utilisation exceptionnelle des locaux (GN 6) est à faire au maire au moins 2 mois avant : RG l'ajoute à la to-do des projets qui utilisent ce lieu.</p>
      <div v-if="f.erp.type !== NON_ERP" class="annexes">
        <span class="small muted">Activités annexes (types secondaires) :</span>
        <button v-for="t in TYPES_ERP.filter((t) => t.code !== f.erp.type)" :key="t.code" type="button" class="puce" :class="{ actif: f.erp.typesAnnexes.includes(t.code) }" :title="t.libelle" @click="basculerAnnexe(t.code)">{{ t.code }}</button>
      </div>
      <p v-if="f.erp.typesAnnexes.length" class="small muted">{{ f.erp.typesAnnexes.map((c) => c + ' : ' + libelleTypeErp(c)).join(' · ') }}</p>
    </section>

    <section class="panneau">
      <h2>Accès et logistique</h2>
      <div class="grille">
        <label class="champ"><span>Accès, stationnement</span><textarea v-model="f.acces" rows="4" placeholder="Entrée artistes, parking, badge…"></textarea></label>
        <label class="champ"><span>Quai et accès décor</span><textarea v-model="f.quai" rows="4" placeholder="Hauteur de quai, dimensions, monte-charge…"></textarea></label>
      </div>
    </section>

    <section class="panneau">
      <div class="titre-bloc">
        <h2>Contacts sur place</h2>
        <ChoixPersonne :exclure="idsContacts" categorie="Accueil" libelle="+ Ajouter un contact du répertoire…" @choisir="ajouterContact" />
      </div>
      <p v-if="!f.contacts.length" class="muted small">Direction technique, accueil, billetterie… Les contacts sont des fiches du répertoire : leurs coordonnées se mettent à jour partout.</p>
      <table v-else class="liste edit">
        <thead><tr><th>Nom</th><th>Fonction dans le lieu</th><th>Téléphone</th><th>E-mail</th><th></th></tr></thead>
        <tbody>
          <tr v-for="(c, i) in f.contacts" :key="c.personneId || 'a' + i">
            <template v-if="c.personneId">
              <td>
                <router-link v-if="personnes.trouver(c.personneId)" :to="`/annuaire/${c.personneId}`"><b>{{ nomComplet(personnes.trouver(c.personneId)) }}</b></router-link>
                <span v-else class="muted">Fiche supprimée</span>
              </td>
              <td><input v-model="c.fonction" aria-label="Fonction" placeholder="Ex. Direction technique" /></td>
              <td class="small">{{ personnes.trouver(c.personneId)?.telephone }}</td>
              <td class="small">{{ personnes.trouver(c.personneId)?.email }}</td>
            </template>
            <template v-else>
              <td>{{ c.nom }} <button type="button" class="btn discret mini" title="Créer une fiche dans le répertoire à partir de ce contact" @click="versAnnuaire(i)">→ Annuaire</button></td>
              <td><input v-model="c.fonction" aria-label="Fonction" /></td>
              <td class="small">{{ c.telephone }}</td>
              <td class="small">{{ c.email }}</td>
            </template>
            <td><button type="button" class="btn discret danger" aria-label="Retirer" @click="f.contacts.splice(i, 1)">✕</button></td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="panneau">
      <h2>Inventaire du matériel</h2>
      <p class="small muted">Matériel disponible sur place (scène, son, lumière, vidéo, accroche, énergie). Sert au rapprochement avec les fiches techniques des spectacles. Importez la liste envoyée par le lieu (CSV) ou ajoutez les références une à une.</p>
      <InventaireMateriel v-model="f.materiel" vide="Aucun inventaire." />
    </section>

    <section class="panneau">
      <h2>Notes</h2>
      <textarea v-model="f.notes" rows="4" placeholder="Équipement disponible, particularités, souvenirs de la dernière venue…"></textarea>
    </section>

    <section v-if="!estNouveau" class="panneau">
      <h2>Documents</h2>
      <Documents portee="lieux" :id="id" />
    </section>

    <section v-if="projets.length" class="panneau">
      <h2>Projets dans ce lieu</h2>
      <ul class="projets">
        <li v-for="p in projets" :key="p.id"><router-link :to="`/projets/${p.id}`">{{ p.nom }}</router-link> <span class="small muted">{{ formatPeriode(p.debut, p.fin) }}</span></li>
      </ul>
    </section>

    <BarreEnregistrer :visible="modifie || estNouveau" @annuler="estNouveau ? router.push('/lieux') : (f = JSON.parse(JSON.stringify(original)))" />
  </form>
</template>

<style scoped>
.plein-air { display: flex; flex-direction: column; gap: 4px; }
.case { display: flex; gap: 8px; align-items: center; font-weight: normal; }
.case input { width: auto; }
.indication { margin: 10px 0 0; color: var(--muted); }
.indication.attention { color: var(--warn); font-weight: 600; }
.annexes { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; margin-top: 12px; }
.annexes .small { margin-right: 4px; }
.puce { border: 1px solid var(--line); background: var(--panel); color: var(--muted); border-radius: 99px; padding: 2px 10px; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; }
.puce.actif { background: var(--ink); color: var(--bg); border-color: var(--ink); }
.entete { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 16px; }
.retour { text-decoration: none; display: inline-block; margin-bottom: 4px; }
.outils { display: flex; gap: 8px; }
.titre-bloc { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.titre-bloc h2 { margin: 0; }
table.edit td, table.edit th { border: 0; padding: 4px 6px 4px 0; }
.projets { margin: 0; padding-left: 18px; }
.mini { font-size: 11.5px; padding: 2px 6px; color: var(--accent); }
td a { text-decoration: none; }
</style>
