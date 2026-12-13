<script setup>
import { computed } from 'vue'
import { nouvelId } from '../collection.js'
import { structures } from '../annuaire.js'
import { reference, nomRef, MODES, modeDe, chargesVehicules, trierParFamille } from '../materiel.js'

// Transport du matériel qui bouge (locations, production, compagnies) : mode, véhicule, colis ;
// véhicules avec charge, listes de chargement imprimables.
const props = defineProps({ d: Object, mouv: Array, projet: Object })
const emit = defineEmits(['sauver'])
const sauver = () => emit('sauver')

const vehicules = computed(() => props.d.vehicules || [])
function ajouterVehicule() {
  props.d.vehicules = [...vehicules.value, { id: nouvelId('veh'), nom: vehicules.value.length ? `Véhicule ${vehicules.value.length + 1}` : 'Camion', charge: null }]
  sauver()
}
function retirerVehicule(v) {
  props.d.vehicules = vehicules.value.filter((x) => x !== v)
  for (const t of Object.values(props.d.transport || {})) if (t.vehiculeId === v.id) t.vehiculeId = ''
  sauver()
}
// Réglage de transport d'une ligne (créé au premier changement)
const t = (m) => (props.d.transport ||= {})[m.cle] || { mode: modeDe(m, {}), vehiculeId: '', colis: '' }
function regler(m, champ, valeur) {
  const tr = (props.d.transport ||= {})
  tr[m.cle] = { ...t(m), [champ]: valeur }
  sauver()
}
const lignes = computed(() => trierParFamille(props.mouv, reference))
const ORIGINES = { loc: 'Location', prod: 'Production', cie: 'Compagnie' }
const origine = (m) => (m.origine === 'loc' ? `Location${m.loueurId ? ' · ' + (structures.trouver(m.loueurId)?.nom || '') : ''}` : ORIGINES[m.origine])
const charges = computed(() => chargesVehicules(props.mouv, props.d.transport || {}, reference))
const colisConnus = computed(() => [...new Set(Object.values(props.d.transport || {}).map((x) => x.colis).filter(Boolean))].sort())

// Liste de chargement : par véhicule puis par colis
const chargement = computed(() =>
  vehicules.value.map((v) => {
    const ls = lignes.value.filter((m) => modeDe(m, props.d.transport) === 'camion' && t(m).vehiculeId === v.id)
    const parColis = new Map()
    for (const m of ls) {
      const c = t(m).colis || 'Vrac'
      if (!parColis.has(c)) parColis.set(c, [])
      parColis.get(c).push(m)
    }
    return { v, colis: [...parColis].sort((a, b) => (a[0] === 'Vrac') - (b[0] === 'Vrac') || a[0].localeCompare(b[0], 'fr')) }
  }),
)
const sansVehicule = computed(() => lignes.value.filter((m) => modeDe(m, props.d.transport) === 'camion' && !t(m).vehiculeId))
const kg = (n) => `${Math.round(n).toLocaleString('fr-FR')} kg`
const imprimer = () => window.print()
</script>

<template>
  <div class="transport">
    <div class="panneau no-print">
      <div class="tete"><h3>Véhicules</h3><span class="espace"></span><button class="btn" @click="ajouterVehicule">＋ Véhicule</button></div>
      <p v-if="!vehicules.length" class="small muted">Ajoutez le ou les véhicules qui transportent le matériel (camion de la production, utilitaire de location…).</p>
      <table v-else class="liste">
        <thead><tr><th>Véhicule</th><th>Charge utile (kg)</th><th>Chargé</th><th></th></tr></thead>
        <tbody>
          <tr v-for="v in vehicules" :key="v.id">
            <td><input v-model="v.nom" @input="sauver" /></td>
            <td><input v-model.number="v.charge" type="number" min="0" class="num" @input="sauver" /></td>
            <td :class="{ trop: v.charge && charges[v.id]?.poids > v.charge }">
              {{ kg(charges[v.id]?.poids || 0) }}<template v-if="v.charge"> / {{ kg(v.charge) }}</template>
              <span v-if="charges[v.id]?.sansPoids" class="small muted"> · {{ charges[v.id].sansPoids }} référence(s) sans poids</span>
            </td>
            <td class="act"><button class="btn discret mini" aria-label="Retirer" @click="retirerVehicule(v)">✕</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="panneau no-print">
      <h3>Matériel à transporter</h3>
      <p v-if="!lignes.length" class="small muted">Rien ne bouge : seul le matériel en location, fourni par la production ou amené par les compagnies apparaît ici (onglet Besoins : « Source du manque »).</p>
      <table v-else class="liste">
        <thead><tr><th>Matériel</th><th class="n">Qté</th><th>Origine</th><th>Transport</th><th>Véhicule</th><th>Colis</th></tr></thead>
        <tbody>
          <tr v-for="m in lignes" :key="m.cle">
            <td>{{ nomRef(m.refId) }}</td>
            <td class="n">{{ m.qte }}</td>
            <td class="small">{{ origine(m) }}</td>
            <td><select :value="t(m).mode" @change="regler(m, 'mode', $event.target.value)"><option v-for="x in MODES" :key="x.v" :value="x.v">{{ x.label }}</option></select></td>
            <td>
              <select v-if="t(m).mode === 'camion'" :value="t(m).vehiculeId" @change="regler(m, 'vehiculeId', $event.target.value)">
                <option value="">— à choisir</option>
                <option v-for="v in vehicules" :key="v.id" :value="v.id">{{ v.nom }}</option>
              </select>
            </td>
            <td><input :value="t(m).colis" list="colis-materiel" placeholder="Flight 1…" class="colis" @change="regler(m, 'colis', $event.target.value.trim())" /></td>
          </tr>
        </tbody>
      </table>
      <datalist id="colis-materiel"><option v-for="c in colisConnus" :key="c" :value="c" /></datalist>
      <p v-if="sansVehicule.length" class="alerte small">{{ sansVehicule.length }} ligne(s) « dans un de nos véhicules » sans véhicule choisi.</p>
    </div>

    <div v-if="chargement.some((x) => x.colis.length)" class="panneau">
      <div class="tete"><h3>Listes de chargement</h3><span class="espace"></span><button class="btn no-print" @click="imprimer">Imprimer</button></div>
      <div v-for="x in chargement.filter((y) => y.colis.length)" :key="x.v.id" class="vehicule">
        <h4>{{ x.v.nom }} <span class="small muted">— {{ projet.nom }} · {{ kg(charges[x.v.id]?.poids || 0) }}</span></h4>
        <div v-for="[c, ms] in x.colis" :key="c" class="colis-bloc">
          <b class="small">{{ c }}</b>
          <ul><li v-for="m in ms" :key="m.cle"><span class="case-a-cocher">☐</span> {{ m.qte }} × {{ nomRef(m.refId) }}</li></ul>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.transport { display: flex; flex-direction: column; gap: 14px; }
.tete { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
.tete h3 { margin: 0; }
.espace { flex: 1; }
h3 { margin: 0 0 8px; }
h4 { margin: 12px 0 6px; }
.n { text-align: right; width: 60px; }
.num { width: 110px; }
.colis { width: 120px; }
td select { width: auto; max-width: 230px; padding: 4px 6px; font-size: 13px; }
td input { padding: 4px 8px; font-size: 13px; }
.act { width: 36px; text-align: right; }
.mini { font-size: 12px; padding: 3px 8px; }
.trop { color: var(--danger, #c0392b); font-weight: 700; }
.colis-bloc ul { margin: 2px 0 8px; padding-left: 6px; list-style: none; }
.case-a-cocher { font-size: 15px; margin-right: 4px; }
.vehicule { break-inside: avoid; }
</style>
