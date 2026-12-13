<script setup>
import { computed, ref } from 'vue'
import { catalogue, chargerCatalogue, reference, FAMILLES, nouvelleReference, trierParFamille, fusionnerInventaire } from '../materiel.js'
import ImportMateriel from './ImportMateriel.vue'

// Liste de matériel [{ refId, qte, note, fournit? }] : inventaire d'un lieu, fiche technique d'un spectacle,
// ajouts d'un projet. avecFournisseur : colonne « Fourni par » (compagnie / lieu ou organisateur).
const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  avecFournisseur: Boolean,
  vide: { type: String, default: 'Aucun matériel.' },
})
const emit = defineEmits(['update:modelValue'])
chargerCatalogue()

const refs = computed(() => trierParFamille(catalogue.etat.doc.items.map((x) => ({ refId: x.id })), reference).map((x) => reference(x.refId)))
const lignes = computed(() => props.modelValue || [])
// Affichage trié par famille (catalogue chargé), sans réordonner la liste enregistrée
const affichees = computed(() => (catalogue.etat.charge ? trierParFamille(lignes.value, reference) : lignes.value))
const changer = (liste) => emit('update:modelValue', trierParFamille(liste, reference))

// Ajout par nom (liste de suggestions du catalogue)
const saisie = ref('')
const qteAjout = ref(1)
const aCreer = ref(null) // { nom, famille }
const parNom = (n) => refs.value.find((x) => x.nom.toLowerCase() === n.trim().toLowerCase())
async function ajouter() {
  const n = saisie.value.trim()
  if (!n) return
  const x = parNom(n)
  if (!x) {
    aCreer.value = { nom: n, famille: FAMILLES[0] }
    return
  }
  changer(fusionnerInventaire(lignes.value, [{ refId: x.id, qte: qteAjout.value || 1 }], props.avecFournisseur ? { fournit: 'accueil' } : {}))
  saisie.value = ''
  qteAjout.value = 1
}
async function creerEtAjouter() {
  const x = nouvelleReference({ nom: aCreer.value.nom, famille: aCreer.value.famille })
  catalogue.etat.doc.items.push(x)
  await catalogue.sauver()
  aCreer.value = null
  await ajouter()
}
const retirer = (l) => changer(lignes.value.filter((x) => x !== l))

const importer = ref(false)
function importe(ajouts) {
  changer(fusionnerInventaire(lignes.value, ajouts, props.avecFournisseur ? { fournit: 'accueil' } : {}))
  importer.value = false
}
const nouvelleFamille = (i) => i === 0 || reference(affichees.value[i].refId)?.famille !== reference(affichees.value[i - 1].refId)?.famille
</script>

<template>
  <div class="inventaire">
    <table v-if="lignes.length" class="liste">
      <thead>
        <tr><th>Matériel</th><th class="q">Qté</th><th v-if="avecFournisseur">Fourni par</th><th>Remarque</th><th></th></tr>
      </thead>
      <tbody>
        <template v-for="(l, i) in affichees" :key="l.refId + (l.fournit || '') + i">
          <tr v-if="nouvelleFamille(i)" class="famille"><td :colspan="avecFournisseur ? 5 : 4">{{ reference(l.refId)?.famille || 'Autre' }}</td></tr>
          <tr>
            <td>{{ reference(l.refId)?.nom || 'Référence supprimée' }} <span v-if="reference(l.refId)?.unite && reference(l.refId).unite !== 'pièce'" class="small muted">({{ reference(l.refId).unite }})</span></td>
            <td class="q"><input v-model.number="l.qte" type="number" min="0" aria-label="Quantité" /></td>
            <td v-if="avecFournisseur">
              <select v-model="l.fournit" aria-label="Fourni par">
                <option value="accueil">Lieu / organisateur</option>
                <option value="cie">Compagnie (amené)</option>
              </select>
            </td>
            <td><input v-model="l.note" placeholder="État, précision…" aria-label="Remarque" /></td>
            <td class="act"><button type="button" class="btn discret mini" aria-label="Retirer" @click="retirer(l)">✕</button></td>
          </tr>
        </template>
      </tbody>
    </table>
    <p v-else class="small muted">{{ vide }}</p>

    <div class="ajout-ligne">
      <input v-model="saisie" list="refs-materiel" placeholder="Ajouter : PC 1 kW, micro HF, palan…" class="saisie" @keydown.enter.prevent="ajouter" />
      <datalist id="refs-materiel"><option v-for="x in refs" :key="x.id" :value="x.nom">{{ x.famille }}</option></datalist>
      <input v-model.number="qteAjout" type="number" min="1" class="q-ajout" aria-label="Quantité à ajouter" @keydown.enter.prevent="ajouter" />
      <button type="button" class="btn" @click="ajouter">Ajouter</button>
      <button type="button" class="btn discret" @click="importer = true">Importer une liste (CSV)…</button>
    </div>
    <div v-if="aCreer" class="creer">
      « {{ aCreer.nom }} » n'est pas dans le catalogue. Famille :
      <select v-model="aCreer.famille"><option v-for="fa in FAMILLES" :key="fa">{{ fa }}</option></select>
      <button type="button" class="btn primaire mini" @click="creerEtAjouter">Créer la référence et l'ajouter</button>
      <button type="button" class="btn discret mini" @click="aCreer = null">Annuler</button>
    </div>
    <ImportMateriel v-if="importer" @ajouter="importe" @fermer="importer = false" />
  </div>
</template>

<style scoped>
.inventaire table { margin-bottom: 8px; }
.inventaire td { padding-top: 3px; padding-bottom: 3px; }
.inventaire td input, .inventaire td select { padding: 4px 8px; font-size: 13px; }
.famille td { font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); padding-top: 10px; }
.q { width: 80px; }
.q input { width: 70px; }
td select { width: auto; }
.act { width: 36px; text-align: right; }
.ajout-ligne { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.saisie { flex: 1; min-width: 220px; }
.q-ajout { width: 70px; }
.creer { margin-top: 8px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font-size: 13px; }
.creer select { width: auto; }
.mini { font-size: 12px; padding: 3px 8px; }
</style>
