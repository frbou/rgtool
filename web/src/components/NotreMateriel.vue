<script setup>
import { ref, computed, watch } from 'vue'
import { nouvelId } from '../collection.js'
import { toast } from '../state.js'
import { reference, chargesVehicules, trierParFamille, avancementEtape, pointer, toutConforme, ETAPES } from '../materiel.js'
import { ecartsVersMainCourante } from '../materielProjet.js'
import LignePointage from './LignePointage.vue'

// Notre matériel (fourni par la production) : véhicules ; un écran Chargement (liste de chargement par véhicule
// et colis) et un écran Retour au dépôt ; pour chaque ligne Bon / Manquant / Problème-abîmé. Listes imprimables.
const props = defineProps({ d: Object, mouv: Array, projet: Object })
const emit = defineEmits(['sauver'])
const sauver = () => emit('sauver')

const ECRANS = ETAPES.filter((e) => e.flux === 'prod')
const etape = ref(ECRANS.some((e) => e.v === localStorage.getItem('rg-materiel-prod')) ? localStorage.getItem('rg-materiel-prod') : 'depart')
watch(etape, (v) => localStorage.setItem('rg-materiel-prod', v))
const libelle = computed(() => ECRANS.find((e) => e.v === etape.value).label)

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
const t = (m) => props.d.transport?.[m.cle] || { vehiculeId: '', colis: '' }
function regler(m, champ, valeur) {
  ;(props.d.transport ||= {})[m.cle] = { ...t(m), [champ]: valeur }
  sauver()
}
const lignes = computed(() => trierParFamille(props.mouv.filter((m) => m.origine === 'prod'), reference))
const charges = computed(() => chargesVehicules(props.mouv, props.d.transport || {}, reference))
const colisConnus = computed(() => [...new Set(Object.values(props.d.transport || {}).map((x) => x.colis).filter(Boolean))].sort())
const parColis = (ls) => [...ls].sort((a, b) => !t(a).colis - !t(b).colis || (t(a).colis || '').localeCompare(t(b).colis || '', 'fr'))
// Une liste par véhicule, plus « sans véhicule »
const listes = computed(() => {
  const out = vehicules.value.map((v) => ({ id: v.id, v, lignes: parColis(lignes.value.filter((m) => t(m).vehiculeId === v.id)) }))
  const sans = lignes.value.filter((m) => !vehicules.value.some((v) => v.id === t(m).vehiculeId))
  if (sans.length) out.push({ id: '', v: null, lignes: parColis(sans) })
  return out.filter((x) => x.lignes.length || x.v)
})
const kg = (n) => `${Math.round(n).toLocaleString('fr-FR')} kg`
const pt = () => props.d.pointages || {}
const av = (ls, e = etape.value) => avancementEtape(ls, pt(), e)

function saisir(m, valeur) {
  pointer(props.d, m, etape.value, valeur)
  sauver()
}
function tout(l) {
  if (toutConforme(props.d, l.lignes, etape.value)) sauver()
}
async function versMainCourante(l) {
  const n = await ecartsVersMainCourante(props.projet, pt(), etape.value, l.lignes)
  if (n) toast(`${n} écart(s) noté(s) dans la main courante`)
}
const imprimer = () => window.print()
</script>

<template>
  <div class="notre">
    <div class="panneau no-print">
      <div class="tete"><h3>Véhicules</h3><span class="espace"></span><button class="btn" @click="ajouterVehicule">＋ Véhicule</button></div>
      <p v-if="!vehicules.length" class="small muted">Ajoutez le ou les véhicules qui transportent votre matériel (camion de la production, utilitaire de location…).</p>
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

    <p v-if="!lignes.length" class="panneau small muted">Rien à charger : dans l'onglet Besoins, choisissez « Notre matériel (production) » comme source d'un manque.</p>
    <template v-else>
      <div class="barre no-print">
        <div class="ecrans">
          <button v-for="x in ECRANS" :key="x.v" :class="{ actif: etape === x.v }" @click="etape = x.v">
            {{ x.label }}
            <span class="small" :class="av(lignes, x.v).ecarts ? 'rouge' : av(lignes, x.v).faites === av(lignes, x.v).total ? 'vert' : 'muted'">{{ av(lignes, x.v).faites }}/{{ av(lignes, x.v).total }}<template v-if="av(lignes, x.v).ecarts"> · {{ av(lignes, x.v).ecarts }} écart(s)</template></span>
          </button>
        </div>
        <span class="espace"></span>
        <button class="btn" @click="imprimer">Imprimer les listes ({{ libelle.toLowerCase() }})</button>
      </div>

      <section v-for="l in listes" :key="l.id" class="panneau liste-chargement">
        <div class="tete">
          <h3>{{ libelle }} — {{ l.v ? l.v.nom : 'Sans véhicule' }}</h3>
          <span v-if="l.v" class="small muted">{{ kg(charges[l.v.id]?.poids || 0) }}<template v-if="l.v.charge"> / {{ kg(l.v.charge) }}</template></span>
          <span class="espace"></span>
          <span class="small muted print-only">{{ projet.nom }}</span>
        </div>
        <p v-if="!l.v" class="alerte small no-print">Choisissez un véhicule pour ces lignes.</p>
        <p v-if="!l.lignes.length" class="small muted">Rien dans ce véhicule pour l'instant : choisissez-le sur les lignes « Sans véhicule ».</p>
        <table v-else class="liste">
          <thead><tr><th>Colis</th><th v-if="etape === 'depart'" class="no-print">Véhicule</th><th>Matériel</th><th class="n">{{ etape === 'retour' ? 'Parti' : 'À charger' }}</th><th>État</th><th>Détail</th><th class="no-print"></th></tr></thead>
          <tbody>
            <LignePointage v-for="m in l.lignes" :key="m.cle" :m="m" :pointages="pt()" :etape="etape" @pointer="saisir(m, $event)">
              <template #avant>
                <td>
                  <input v-if="etape === 'depart'" :value="t(m).colis" list="colis-materiel" placeholder="Flight 1…" class="colis no-print" @change="regler(m, 'colis', $event.target.value.trim())" />
                  <span :class="{ 'print-only': etape === 'depart' }">{{ t(m).colis || 'Vrac' }}</span>
                </td>
                <td v-if="etape === 'depart'" class="no-print">
                  <select :value="t(m).vehiculeId" @change="regler(m, 'vehiculeId', $event.target.value)">
                    <option value="">— à choisir</option>
                    <option v-for="v in vehicules" :key="v.id" :value="v.id">{{ v.nom }}</option>
                  </select>
                </td>
              </template>
            </LignePointage>
          </tbody>
        </table>
        <div v-if="l.lignes.length" class="pied no-print">
          <button v-if="av(l.lignes).faites < av(l.lignes).total" class="btn discret" @click="tout(l)">Tout le reste est bon ({{ av(l.lignes).total - av(l.lignes).faites }})</button>
          <span class="small muted">{{ av(l.lignes).faites }}/{{ av(l.lignes).total }} pointée(s)<template v-if="av(l.lignes).manquants"> · {{ av(l.lignes).manquants }} manquant(s)</template><template v-if="av(l.lignes).abimes"> · {{ av(l.lignes).abimes }} abîmé(s)</template></span>
          <span class="espace"></span>
          <button v-if="av(l.lignes).ecarts" class="btn discret" @click="versMainCourante(l)">Écarts → main courante</button>
        </div>
      </section>
    </template>
    <datalist id="colis-materiel"><option v-for="c in colisConnus" :key="c" :value="c" /></datalist>
  </div>
</template>

<style scoped>
.notre { display: flex; flex-direction: column; gap: 14px; }
.barre, .tete, .pied { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.tete { margin-bottom: 8px; }
.tete h3 { margin: 0; }
.espace { flex: 1; }
.ecrans { display: flex; gap: 6px; }
.ecrans button { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 8px 16px; border: 1px solid var(--line); border-radius: 8px; background: var(--card, none); cursor: pointer; font: inherit; color: inherit; font-weight: 600; }
.ecrans button.actif { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.n { text-align: right; width: 80px; white-space: nowrap; }
.num { width: 110px; }
.colis { width: 110px; padding: 4px 6px; font-size: 13px; }
td select { width: auto; max-width: 180px; padding: 4px 6px; font-size: 13px; }
td input { padding: 4px 8px; font-size: 13px; }
.act { width: 36px; text-align: right; }
.mini { font-size: 12px; padding: 3px 8px; }
.trop { color: var(--danger, #c0392b); font-weight: 700; }
.vert { color: #2e7d4f; font-weight: 600; }
.rouge { color: var(--danger, #c0392b); font-weight: 600; }
.pied { margin-top: 8px; }
.liste-chargement { break-inside: avoid; }
.print-only { display: none; }
@media print { .print-only { display: inline; } }
</style>
