<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { lieux, structures, tousSpectacles } from '../annuaire.js'
import { catalogue, chargerCatalogue, reference, FAMILLES, UNITES, nouvelleReference, trierParFamille, besoins, rapprocher, puissance } from '../materiel.js'
import RapprochementMateriel from '../components/RapprochementMateriel.vue'
import ImportCatalogue from '../components/ImportCatalogue.vue'

// Répertoire → Matériel : catalogue des références et rapprochement libre spectacle ↔ lieu.
const props = defineProps({ onglet: String })
const router = useRouter()
const actif = computed(() => (props.onglet === 'rapprochement' ? 'rapprochement' : 'catalogue'))
chargerCatalogue()
if (!lieux.etat.charge) lieux.charger()
if (!structures.etat.charge) structures.charger()

// ---------- Catalogue ----------
const famille = ref('')
const importer = ref(false)
const recherche = ref('')
const liste = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  const l = catalogue.etat.doc.items.filter(
    (x) => (!famille.value || x.famille === famille.value) && (!q || [x.nom, x.marque, x.modele, x.groupe].join(' ').toLowerCase().includes(q)),
  )
  return trierParFamille(l.map((x) => ({ refId: x.id })), reference).map((x) => reference(x.refId))
})
let minuterie = null
const sauver = () => {
  clearTimeout(minuterie)
  minuterie = setTimeout(() => catalogue.sauver(), 400)
}
async function ajouter() {
  const x = nouvelleReference({ famille: famille.value || FAMILLES[0], nom: recherche.value.trim() || 'Nouvelle référence' })
  catalogue.etat.doc.items.push(x)
  recherche.value = ''
  await catalogue.sauver()
}
// Où une référence est utilisée (lieux, spectacles)
const usages = (id) =>
  lieux.etat.doc.items.filter((l) => (l.materiel || []).some((m) => m.refId === id)).length +
  tousSpectacles.value.filter(({ sp }) => (sp.materiel || []).some((m) => m.refId === id)).length
async function supprimer(x) {
  const n = usages(x.id)
  if (!confirm(n ? `« ${x.nom} » est utilisé dans ${n} inventaire(s) ou fiche(s) technique(s). Le supprimer quand même ?` : `Supprimer « ${x.nom} » du catalogue ?`)) return
  catalogue.etat.doc.items.splice(catalogue.etat.doc.items.indexOf(x), 1)
  await catalogue.sauver()
}
const groupes = computed(() => [...new Set(catalogue.etat.doc.items.map((x) => x.groupe).filter(Boolean))].sort())

// ---------- Rapprochement ----------
const spectacleId = ref('')
const lieuId = ref('')
const avecMateriel = computed(() => tousSpectacles.value.filter(({ sp }) => (sp.materiel || []).length).sort((a, b) => a.sp.titre.localeCompare(b.sp.titre, 'fr')))
const lieuxTries = computed(() => [...lieux.etat.doc.items].sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr')))
const sp = computed(() => tousSpectacles.value.find((x) => x.sp.id === spectacleId.value)?.sp)
const lieu = computed(() => lieux.trouver(lieuId.value))
const bes = computed(() => (sp.value ? besoins([sp.value]) : []))
const resultat = computed(() =>
  rapprocher(bes.value.map((b) => ({ refId: b.refId, qte: b.accueil })), lieu.value?.materiel || [], reference).map((l) => ({ ...l, origines: bes.value.find((b) => b.refId === l.refId)?.origines })),
)
const cie = computed(() => bes.value.filter((b) => b.cie).map((b) => ({ refId: b.refId, qte: b.cie })))
const compte = (e) => resultat.value.filter((l) => l.etat === e).length
const watts = computed(() => puissance(bes.value.map((b) => ({ refId: b.refId, qte: b.accueil + b.cie })), reference))
</script>

<template>
  <div class="entete">
    <div>
      <h1>Matériel</h1>
      <p class="muted">Catalogue commun aux inventaires des lieux, aux fiches techniques des spectacles et aux projets.</p>
    </div>
  </div>
  <nav class="onglets-outils">
    <button :class="{ actif: actif === 'catalogue' }" @click="router.push('/materiel')">Catalogue <span class="small muted">{{ catalogue.etat.doc.items.length }}</span></button>
    <button :class="{ actif: actif === 'rapprochement' }" @click="router.push('/materiel/rapprochement')">Rapprochement spectacle ↔ lieu</button>
  </nav>

  <section v-if="actif === 'catalogue'" class="panneau">
    <div class="filtres">
      <select v-model="famille" aria-label="Famille"><option value="">Toutes les familles</option><option v-for="f in FAMILLES" :key="f">{{ f }}</option></select>
      <input v-model="recherche" type="search" placeholder="Rechercher ou nommer une nouvelle référence" aria-label="Rechercher" @keydown.enter="ajouter" />
      <button class="btn primaire" @click="ajouter">＋ Référence</button>
      <button class="btn" @click="importer = true">Importer…</button>
    </div>
    <p class="small muted">Les références d'un même <b>groupe</b> sont des équivalents possibles : au rapprochement, RG propose une découpe 613 du lieu pour un besoin de découpe 614, sans la compter ; l'équivalence s'accepte dans l'onglet Matériel du projet, après accord entre régisseur·euses. Modifications enregistrées automatiquement.</p>
    <datalist id="groupes-materiel"><option v-for="g in groupes" :key="g" :value="g" /></datalist>
    <div class="defile">
      <table class="liste catalogue">
        <thead><tr><th>Famille</th><th>Nom</th><th>Marque</th><th>Modèle</th><th>Unité</th><th>Poids (kg)</th><th>W</th><th>CMU (kg)</th><th>Groupe</th><th></th></tr></thead>
        <tbody>
          <tr v-for="x in liste" :key="x.id">
            <td><select v-model="x.famille" @change="sauver"><option v-for="f in FAMILLES" :key="f">{{ f }}</option></select></td>
            <td><input v-model="x.nom" class="nom" @input="sauver" /></td>
            <td><input v-model="x.marque" @input="sauver" /></td>
            <td><input v-model="x.modele" @input="sauver" /></td>
            <td><select v-model="x.unite" @change="sauver"><option v-for="u in UNITES" :key="u">{{ u }}</option></select></td>
            <td><input v-model.number="x.poids" type="number" min="0" class="num" @input="sauver" /></td>
            <td><input v-model.number="x.watts" type="number" min="0" class="num" @input="sauver" /></td>
            <td><input v-model.number="x.cmu" type="number" min="0" class="num" @input="sauver" /></td>
            <td><input v-model="x.groupe" list="groupes-materiel" class="groupe" @input="sauver" /></td>
            <td><button class="btn discret mini" aria-label="Supprimer" @click="supprimer(x)">✕</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <ImportCatalogue v-if="importer" @fermer="importer = false" />
  </section>

  <section v-else class="panneau">
    <div class="filtres">
      <label>Spectacle
        <select v-model="spectacleId">
          <option value="">— choisir</option>
          <option v-for="x in avecMateriel" :key="x.sp.id" :value="x.sp.id">{{ x.sp.titre }} ({{ x.st.nom }})</option>
        </select>
      </label>
      <label>Lieu
        <select v-model="lieuId">
          <option value="">— choisir</option>
          <option v-for="l in lieuxTries" :key="l.id" :value="l.id">{{ l.nom }}{{ (l.materiel || []).length ? '' : ' (sans inventaire)' }}</option>
        </select>
      </label>
    </div>
    <p v-if="!avecMateriel.length" class="small muted">Aucun spectacle n'a encore de fiche technique matériel : ouvrez un spectacle (Répertoire → Compagnies et groupes) et remplissez « Fiche technique matériel ».</p>
    <template v-if="sp && lieu">
      <div class="resume">
        <span class="etat ok">✓ {{ compte('ok') }} sur place</span>
        <span v-if="resultat.some((l) => l.propositions.length)" class="etat propose">≈ {{ resultat.filter((l) => l.propositions.length).length }} équivalence(s) possible(s), à valider avec la compagnie</span>
        <span class="etat partiel">⚠ {{ compte('partiel') }} partiel(s)</span>
        <span class="etat manque">✕ {{ compte('manque') }} manquant(s)</span>
        <span v-if="watts" class="muted">· puissance des projecteurs et appareils : {{ (watts / 1000).toLocaleString('fr-FR') }} kW</span>
      </div>
      <RapprochementMateriel :lignes="resultat" :cie="cie" />
    </template>
  </section>
</template>

<style scoped>
.onglets-outils { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin-bottom: 14px; }
.onglets-outils button { background: none; border: 0; border-bottom: 2px solid transparent; padding: 8px 14px; cursor: pointer; color: var(--ink); font: inherit; font-weight: 600; }
.onglets-outils button.actif { border-bottom-color: var(--accent); }
.filtres { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 10px; }
.filtres select { width: auto; }
.filtres input[type='search'] { flex: 1; min-width: 240px; }
.filtres label { display: flex; gap: 6px; align-items: center; font-weight: 600; font-size: 13px; }
.defile { overflow-x: auto; }
.catalogue td { padding: 3px 4px; }
.catalogue input, .catalogue select { font-size: 13px; padding: 4px 6px; }
.catalogue select { width: auto; }
.catalogue .nom { min-width: 230px; }
.catalogue .num { width: 70px; }
.catalogue .groupe { width: 110px; }
.mini { font-size: 12px; padding: 3px 8px; }
.resume { display: flex; gap: 14px; flex-wrap: wrap; align-items: center; margin: 8px 0 12px; font-size: 13.5px; font-weight: 600; }
.etat.ok { color: #2e7d4f; }
.etat.propose { color: #2e6f9e; }
.etat.partiel { color: #b7791f; }
.etat.manque { color: var(--danger, #c0392b); }
</style>
