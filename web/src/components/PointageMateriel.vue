<script setup>
import { ref, computed } from 'vue'
import { nouvelId } from '../collection.js'
import { toast } from '../state.js'
import { journalDe } from '../journal.js'
import { reference, nomRef, ETAPES, etapesDe, modeDe, etatPointage, avancementEtape, trierParFamille } from '../materiel.js'

// Pointage du matériel qui bouge, par étape (livraison, chargement, déchargement, rechargement, retour) :
// compté vs attendu, écarts notés, envoi des écarts dans la main courante.
const props = defineProps({ d: Object, mouv: Array, projet: Object })
const emit = defineEmits(['sauver'])

const etapesUtiles = computed(() => ETAPES.filter((e) => props.mouv.some((m) => etapesDe(modeDe(m, props.d.transport)).includes(e.v))))
const choix = ref('')
const etape = computed(() => (etapesUtiles.value.some((e) => e.v === choix.value) ? choix.value : etapesUtiles.value[0]?.v || ''))
const lignes = computed(() => trierParFamille(props.mouv.filter((m) => etapesDe(modeDe(m, props.d.transport)).includes(etape.value)), reference))
const av = (e) => avancementEtape(props.mouv, props.d.transport || {}, props.d.pointages || {}, e)
const et = (m) => etatPointage(m, props.d.pointages || {}, etape.value)
const maintenant = () => new Date().toISOString().slice(0, 16)

function pointer(m, qte, note) {
  const p = (props.d.pointages ||= {})
  const x = (p[m.cle] ||= {})
  if (qte === null || qte === '' || Number.isNaN(qte)) delete x[etape.value]
  else x[etape.value] = { qte: Math.max(0, Math.round(qte)), le: maintenant(), note: note ?? x[etape.value]?.note ?? '' }
  emit('sauver')
}
const tout = () => {
  for (const m of lignes.value) if (et(m).compte === null) pointer(m, m.qte)
}
function noter(m, note) {
  const x = props.d.pointages?.[m.cle]?.[etape.value]
  if (!x) return
  x.note = note
  emit('sauver')
}
const ecarts = computed(() => lignes.value.filter((m) => et(m).etat === 'ecart'))
const libelle = (v) => ETAPES.find((e) => e.v === v)?.label || v

async function versMainCourante() {
  const j = journalDe(props.projet.id)
  await j.charger()
  const texte = `Matériel — ${libelle(etape.value)} : ` + ecarts.value.map((m) => { const e = et(m); return `${nomRef(m.refId)} ${e.compte}/${e.attendu}${e.note ? ' (' + e.note + ')' : ''}` }).join(' ; ')
  const now = new Date()
  const p2 = (n) => String(n).padStart(2, '0')
  j.etat.doc.items.push({
    id: nouvelId('jrn'),
    quand: `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}T${p2(now.getHours())}:${p2(now.getMinutes())}`,
    service: 'Général',
    severite: 'incident',
    texte,
    cree: now.toISOString(),
  })
  await j.sauver()
  toast('Écarts ajoutés à la main courante')
}
const imprimer = () => window.print()
</script>

<template>
  <div class="panneau pointage-materiel">
    <p v-if="!etapesUtiles.length" class="small muted">Rien à pointer : seul le matériel en location, fourni par la production ou amené par les compagnies est pointé.</p>
    <template v-else>
      <div class="etapes no-print">
        <button v-for="e in etapesUtiles" :key="e.v" class="etape" :class="{ actif: e.v === etape }" :title="e.aide" @click="choix = e.v">
          {{ e.label }}
          <span class="small" :class="av(e.v).ecarts ? 'rouge' : av(e.v).faites === av(e.v).total ? 'vert' : 'muted'">{{ av(e.v).faites }}/{{ av(e.v).total }}<template v-if="av(e.v).ecarts"> · {{ av(e.v).ecarts }} écart(s)</template></span>
        </button>
      </div>
      <div class="tete">
        <h3>{{ libelle(etape) }} <span class="small muted">— {{ projet.nom }}</span></h3>
        <span class="espace"></span>
        <button class="btn discret no-print" @click="tout">Tout est conforme</button>
        <button class="btn no-print" @click="imprimer">Imprimer la feuille</button>
      </div>
      <table class="liste">
        <thead><tr><th>Matériel</th><th class="n">Attendu</th><th class="n">Compté</th><th>État</th><th>Remarque</th></tr></thead>
        <tbody>
          <tr v-for="m in lignes" :key="m.cle">
            <td>{{ nomRef(m.refId) }} <span class="small muted">· {{ m.origine === 'loc' ? 'location' : m.origine === 'cie' ? 'compagnie' : 'production' }}</span></td>
            <td class="n">{{ m.qte }}</td>
            <td class="n">
              <input type="number" min="0" class="compte no-print" :value="et(m).compte ?? ''" @change="pointer(m, $event.target.value === '' ? null : Number($event.target.value))" />
              <span class="print-only">{{ et(m).compte ?? '____' }}</span>
            </td>
            <td>
              <span v-if="et(m).etat === 'ok'" class="vert">✓</span>
              <span v-else-if="et(m).etat === 'ecart'" class="rouge">✕ manque {{ et(m).attendu - et(m).compte }}</span>
              <button v-else class="btn discret mini no-print" @click="pointer(m, m.qte)">✓ conforme</button>
            </td>
            <td><input v-if="et(m).compte !== null" :value="et(m).note" placeholder="abîmé, manquant…" class="no-print" @change="noter(m, $event.target.value)" /><span class="print-only small">{{ et(m).note }}</span></td>
          </tr>
        </tbody>
      </table>
      <div v-if="ecarts.length" class="ecarts no-print">
        <span class="rouge small">{{ ecarts.length }} écart(s) à cette étape.</span>
        <button class="btn discret" @click="versMainCourante">→ Noter dans la main courante</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.etapes { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
.etape { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 6px 12px; border: 1px solid var(--line); border-radius: 8px; background: none; cursor: pointer; font: inherit; color: inherit; }
.etape.actif { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); font-weight: 600; }
.tete { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; }
.tete h3 { margin: 0; }
.espace { flex: 1; }
.n { text-align: right; width: 80px; }
.compte { width: 70px; text-align: right; padding: 4px 6px; }
td input { padding: 4px 8px; font-size: 13px; }
.mini { font-size: 12px; padding: 3px 8px; }
.vert { color: #2e7d4f; font-weight: 600; }
.rouge { color: var(--danger, #c0392b); font-weight: 600; }
.ecarts { display: flex; gap: 12px; align-items: center; margin-top: 10px; }
.print-only { display: none; }
@media print { .print-only { display: inline; } }
</style>
