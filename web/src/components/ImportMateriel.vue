<script setup>
import { computed, ref, watch } from 'vue'
import { catalogue, FAMILLES, lireCSV, devinerColonnes, lignesImport, nouvelleReference, trierParFamille, reference } from '../materiel.js'

// Import d'une liste de matériel (CSV ou texte collé depuis un tableur) :
// colonnes désignation / quantité, correspondance avec le catalogue, création des références manquantes.
const emit = defineEmits(['ajouter', 'fermer'])

const texte = ref('')
const lignes = computed(() => lireCSV(texte.value))
const col = ref({ qte: -1, des: -1, entete: false })
watch(lignes, (l) => (col.value = devinerColonnes(l)))
const nbCol = computed(() => Math.max(0, ...lignes.value.map((l) => l.length)))
const nomCol = (c) => (col.value.entete && lignes.value[0]?.[c]) || `Colonne ${c + 1}`

// Lignes reconnues, avec le choix de l'utilisateur : refId, '+' (créer) ou '' (ignorer)
const choix = ref([])
watch(
  [lignes, col],
  () => {
    if (col.value.des < 0) return (choix.value = [])
    choix.value = lignesImport(lignes.value, col.value, catalogue.etat.doc.items).map((l) => ({ ...l, choix: l.refId || '+', famille: FAMILLES[0] }))
  },
  { deep: true },
)
const refs = computed(() => trierParFamille(catalogue.etat.doc.items.map((x) => ({ refId: x.id })), reference).map((x) => reference(x.refId)))
const retenues = computed(() => choix.value.filter((l) => l.choix))
const nbCreees = computed(() => choix.value.filter((l) => l.choix === '+').length)

async function lireFichier(e) {
  const f = e.target.files?.[0]
  if (!f) return
  const buf = await f.arrayBuffer()
  let t = new TextDecoder('utf-8').decode(buf)
  if (t.includes('�')) t = new TextDecoder('windows-1252').decode(buf) // export Excel Windows
  texte.value = t
}

async function valider() {
  const ajouts = []
  let cree = false
  for (const l of retenues.value) {
    let id = l.choix
    if (id === '+') {
      const x = nouvelleReference({ nom: l.designation, famille: l.famille })
      catalogue.etat.doc.items.push(x)
      id = x.id
      cree = true
    }
    ajouts.push({ refId: id, qte: l.qte })
  }
  if (cree) await catalogue.sauver()
  emit('ajouter', ajouts)
}
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')">
    <div class="modale large">
      <h2>Importer une liste de matériel</h2>
      <p class="small muted">Fichier CSV (Excel, Numbers : « Exporter en CSV ») ou lignes copiées depuis un tableur et collées ci-dessous. Il faut une colonne de désignation et une colonne de quantité.</p>
      <div class="sources">
        <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" @change="lireFichier" />
      </div>
      <textarea v-model="texte" rows="5" placeholder="Désignation;Quantité&#10;PC 1 kW;12&#10;Découpe 614 SX;6"></textarea>

      <template v-if="lignes.length">
        <div class="colonnes">
          <label>Désignation <select v-model.number="col.des"><option v-for="c in nbCol" :key="c" :value="c - 1">{{ nomCol(c - 1) }}</option></select></label>
          <label>Quantité <select v-model.number="col.qte"><option :value="-1">— (1 par ligne)</option><option v-for="c in nbCol" :key="c" :value="c - 1">{{ nomCol(c - 1) }}</option></select></label>
          <label class="case"><input v-model="col.entete" type="checkbox" /> Première ligne = titres</label>
        </div>
        <div class="apercu">
          <table class="liste">
            <thead><tr><th>Désignation</th><th>Qté</th><th>Référence RGtool</th></tr></thead>
            <tbody>
              <tr v-for="(l, i) in choix" :key="i" :class="{ ignore: !l.choix }">
                <td>{{ l.designation }}</td>
                <td>{{ l.qte }}</td>
                <td>
                  <select v-model="l.choix">
                    <option value="+">＋ Créer « {{ l.designation }} »</option>
                    <option value="">Ignorer</option>
                    <optgroup v-for="fa in FAMILLES" :key="fa" :label="fa">
                      <option v-for="x in refs.filter((y) => y.famille === fa)" :key="x.id" :value="x.id">{{ x.nom }}</option>
                    </optgroup>
                  </select>
                  <select v-if="l.choix === '+'" v-model="l.famille" class="famille" aria-label="Famille"><option v-for="fa in FAMILLES" :key="fa">{{ fa }}</option></select>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="small muted">{{ retenues.length }} ligne(s) importée(s)<template v-if="nbCreees"> · {{ nbCreees }} nouvelle(s) référence(s) ajoutée(s) au catalogue</template>. Les quantités d'une même référence s'additionnent.</p>
      </template>

      <div class="actions">
        <span class="espace"></span>
        <button type="button" class="btn" @click="emit('fermer')">Annuler</button>
        <button type="button" class="btn primaire" :disabled="!retenues.length" @click="valider">Importer</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modale.large { width: min(820px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; }
textarea { width: 100%; font-family: ui-monospace, Menlo, monospace; font-size: 12.5px; margin-top: 8px; }
.sources input { width: auto; }
.colonnes { display: flex; gap: 16px; flex-wrap: wrap; align-items: center; margin: 12px 0 8px; font-size: 13px; }
.colonnes select { width: auto; margin-left: 4px; }
.case { display: flex; gap: 6px; align-items: center; }
.case input { width: auto; }
.apercu { max-height: 320px; overflow-y: auto; border: 1px solid var(--line); border-radius: 8px; }
.apercu select { width: auto; max-width: 300px; }
.apercu .famille { margin-left: 6px; }
tr.ignore td { color: var(--muted); text-decoration: line-through; }
.espace { flex: 1; }
.actions { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
</style>
