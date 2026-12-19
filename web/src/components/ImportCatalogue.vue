<script setup>
import { computed, ref, watch } from 'vue'
import { catalogue, FAMILLES, lireCSV, lignesCatalogue, nouvelleReference } from '../materiel.js'
import { toast } from '../state.js'

// Import de références dans le catalogue (CSV de fabricant, liste préparée) : une case par ligne,
// cochée par défaut sauf si la référence existe déjà.
const emit = defineEmits(['fermer'])

const texte = ref('')
const lignes = ref([])
watch(texte, (t) => {
  lignes.value = lignesCatalogue(lireCSV(t), catalogue.etat.doc.items).map((l) => ({ ...l, coche: !l.doublon }))
})
const marques = computed(() => [...new Set(lignes.value.map((l) => l.ref.marque).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')))
const marque = ref('')
const famille = ref('')
const recherche = ref('')
const visibles = computed(() => {
  const q = recherche.value.trim().toLowerCase()
  return lignes.value.filter(
    (l) =>
      (!marque.value || l.ref.marque === marque.value) &&
      (!famille.value || l.ref.famille === famille.value) &&
      (!q || [l.ref.nom, l.ref.modele, l.ref.groupe, l.ref.notes].join(' ').toLowerCase().includes(q)),
  )
})
const cochees = computed(() => lignes.value.filter((l) => l.coche))
const toutesVisiblesCochees = computed(() => visibles.value.length > 0 && visibles.value.every((l) => l.coche))
function cocherVisibles(v) {
  for (const l of visibles.value) l.coche = v
}

async function lireFichier(e) {
  const f = e.target.files?.[0]
  if (!f) return
  const buf = await f.arrayBuffer()
  let t = new TextDecoder('utf-8').decode(buf)
  if (t.includes('�')) t = new TextDecoder('windows-1252').decode(buf) // export Excel Windows
  texte.value = t
}

async function valider() {
  const n = cochees.value.length
  for (const l of cochees.value) catalogue.etat.doc.items.push(nouvelleReference({ ...l.ref }))
  await catalogue.sauver()
  toast(`${n} référence(s) ajoutée(s) au catalogue`)
  emit('fermer')
}
const fmt = (v, u) => (v === null || v === undefined || v === '' ? '' : `${v.toLocaleString('fr-FR')} ${u}`)
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')">
    <div class="modale large">
      <h2>Importer des références dans le catalogue</h2>
      <p class="small muted">Fichier CSV avec une ligne de titres : <b>Nom</b> (ou Désignation) obligatoire, puis au choix Famille, Marque, Modèle, Unité, Poids (kg), Puissance (W), CMU, Groupe, Notes. Cochez les références à ajouter.</p>
      <div class="sources">
        <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" @change="lireFichier" />
      </div>
      <textarea v-if="!lignes.length" v-model="texte" rows="4" placeholder="Nom;Famille;Marque;Modèle;Puissance (W)&#10;Découpe 614SX;Lumière;Robert Juliat;614SX;1000"></textarea>
      <p v-if="texte && !lignes.length" class="small erreur">Aucune ligne lue : la première ligne doit contenir une colonne « Nom » ou « Désignation ».</p>

      <template v-if="lignes.length">
        <div class="filtres">
          <select v-model="marque" aria-label="Marque"><option value="">Toutes les marques</option><option v-for="m in marques" :key="m">{{ m }}</option></select>
          <select v-model="famille" aria-label="Famille"><option value="">Toutes les familles</option><option v-for="f in FAMILLES" :key="f">{{ f }}</option></select>
          <input v-model="recherche" type="search" placeholder="Rechercher" aria-label="Rechercher" />
          <button type="button" class="btn discret" @click="cocherVisibles(!toutesVisiblesCochees)">{{ toutesVisiblesCochees ? 'Tout décocher' : 'Tout cocher' }}<template v-if="visibles.length < lignes.length"> ({{ visibles.length }} affichées)</template></button>
        </div>
        <div class="apercu">
          <table class="liste">
            <thead>
              <tr>
                <th><input type="checkbox" :checked="toutesVisiblesCochees" aria-label="Tout cocher" @change="cocherVisibles($event.target.checked)" /></th>
                <th>Nom</th><th>Famille</th><th>Marque</th><th>Modèle</th><th>W</th><th>Groupe</th><th>Notes</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(l, i) in visibles" :key="i" :class="{ ignore: !l.coche }" @click="l.coche = !l.coche">
                <td><input v-model="l.coche" type="checkbox" :aria-label="'Importer ' + l.ref.nom" @click.stop /></td>
                <td>{{ l.ref.nom }}<div v-if="l.doublon" class="small deja">déjà au catalogue : {{ l.doublon.nom }}</div></td>
                <td class="small">{{ l.ref.famille }}</td>
                <td class="small nowrap">{{ l.ref.marque }}</td>
                <td class="small">{{ l.ref.modele }}</td>
                <td class="small num">{{ fmt(l.ref.watts, 'W') }}</td>
                <td class="small">{{ l.ref.groupe }}</td>
                <td class="small muted">{{ l.ref.notes }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="small muted">{{ cochees.length }} sur {{ lignes.length }} référence(s) cochée(s)<template v-if="lignes.some((l) => l.doublon)"> · {{ lignes.filter((l) => l.doublon).length }} déjà au catalogue, décochée(s) d'office</template>.</p>
      </template>

      <div class="actions">
        <button v-if="lignes.length" type="button" class="btn discret" @click="texte = ''">Changer de fichier</button>
        <span class="espace"></span>
        <button type="button" class="btn" @click="emit('fermer')">Annuler</button>
        <button type="button" class="btn primaire" :disabled="!cochees.length" @click="valider">Ajouter {{ cochees.length || '' }} au catalogue</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modale.large { width: min(1100px, 100%); max-height: calc(100vh - 32px); overflow-y: auto; }
textarea { width: 100%; font-family: ui-monospace, Menlo, monospace; font-size: 12.5px; margin-top: 8px; }
.sources input { width: auto; }
.filtres { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 12px 0 8px; }
.filtres select, .filtres input { width: auto; }
.apercu { max-height: 52vh; overflow-y: auto; border: 1px solid var(--line); border-radius: 8px; }
.apercu input[type='checkbox'] { width: auto; }
.apercu tbody tr { cursor: pointer; }
tr.ignore td { color: var(--muted); }
.deja { color: var(--warn, #b7791f); }
.erreur { color: var(--danger, #b8452f); }
.num { text-align: right; white-space: nowrap; }
.nowrap { white-space: nowrap; }
.espace { flex: 1; }
.actions { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
</style>
