<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { lieux } from '../annuaire.js'
import {
  TEMPS_SURETE, TYPES_SURETE, SCENARIOS_SURETE, debitParHeure, calculSurete, arrondiSurete,
  categorieTypeL, LIBELLE_CATEGORIE, CONFIGS_SSIAP, serviceSSIAP,
  P2_DPS, E1_DPS, E2_DPS, SEUILS_DPS, effectifPondere, calculDPS,
} from '../outils.js'

// Outils de calcul : sûreté (contrôle d'accès), SSIAP (ERP type L), DPS (RNMSC).
const props = defineProps({ outil: String })
const OUTILS = [
  { id: 'surete', nom: 'Sûreté', sous: "Files et durée d'entrée" },
  { id: 'ssiap', nom: 'SSIAP', sous: 'Sécurité incendie · ERP type L' },
  { id: 'dps', nom: 'DPS', sous: 'Secours · grille RNMSC' },
]
const actif = computed(() => (OUTILS.some((o) => o.id === props.outil) ? props.outil : 'surete'))

// Jauge reprise d'un lieu du répertoire (effectif ERP)
onMounted(() => (lieux.etat.charge ? null : lieux.charger()))
const lieuxJauge = computed(() => lieux.etat.doc.items.filter((l) => l.erp?.effectif > 0).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')))
const lieuChoisi = ref('')
watch(lieuChoisi, (id) => {
  const l = lieux.trouver(id)
  if (!l) return
  s.E = l.erp.effectif
  if (s.cible === 'E') s.cible = 'D'
  jauge.value = l.erp.effectif
  config.value = ''
  d.p1 = l.erp.effectif
})
const fr = (n, dec = 0) => (n === null || n === undefined || !isFinite(n) ? '—' : n.toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec }))

// ---------- Sûreté ----------
const CLE_TEMPS = 'rg-outils-surete-temps'
const temps = reactive(JSON.parse(JSON.stringify(TEMPS_SURETE)))
try {
  Object.assign(temps, JSON.parse(localStorage.getItem(CLE_TEMPS) || '{}'))
} catch {
  // réglage illisible : valeurs par défaut
}
watch(temps, () => localStorage.setItem(CLE_TEMPS, JSON.stringify(temps)), { deep: true })
const remettreTemps = () => Object.assign(temps, JSON.parse(JSON.stringify(TEMPS_SURETE)))
const s = reactive({ type: 'both', cible: 'D', E: 5000, F: 8, D: null })
const reglages = ref(false)
const CHAMPS = [
  { id: 'E', label: 'Effectif', unite: 'personnes' },
  { id: 'F', label: 'Nombre de files', unite: 'files' },
  { id: 'D', label: "Durée d'entrée", unite: 'minutes' },
]
const resultat = (tps) => arrondiSurete(s.cible, calculSurete(s.cible, s, tps))
const res = computed(() => resultat(temps[s.type].avg))
const fmtRes = (v) => (v === null ? '—' : s.cible === 'D' ? `${fr(v, 1)} min` : s.cible === 'F' ? `${v} file${v > 1 ? 's' : ''}` : `${fr(v)} pers.`)
const formule = computed(() => {
  const t = temps[s.type].avg
  if (res.value === null) return ''
  if (s.cible === 'D') return `durée = ${fr(s.E)} × ${t} ÷ (${s.F} × 60) = ${fr(res.value, 1)} min`
  if (s.cible === 'F') return `files = ${fr(s.E)} × ${t} ÷ (60 × ${s.D}) = ${res.value} files`
  return `effectif = ${s.F} × 60 × ${s.D} ÷ ${t} = ${fr(res.value)} pers.`
})
function choisirCible(id) {
  if (s.cible === id) return
  s.cible = id
}

// ---------- SSIAP ----------
const jauge = ref(null)
const config = ref('')
const categorie = computed(() => (jauge.value > 0 ? categorieTypeL(jauge.value) : 0))
watch(categorie, () => (config.value = ''))
const ssiap = computed(() => serviceSSIAP(jauge.value, config.value))

// ---------- DPS ----------
const d = reactive({ p1: 1000, p2: 0.35, e1: 0.3, e2: 0.3 })
const dps = ref(null)
watch(d, () => (dps.value = null))
const calculerDPS = () => (dps.value = d.p1 > 0 ? calculDPS(d) : null)
const virgule = (v) => v.toFixed(2).replace('.', ',')
</script>

<template>
  <div class="outils">
    <h1>Outils</h1>
    <p class="muted small">Calculs d'aide à la préparation. La composition définitive des dispositifs relève de la commission de sécurité ou de l'autorité de police.</p>

    <nav class="onglets">
      <router-link v-for="o in OUTILS" :key="o.id" :to="`/outils/${o.id}`" :class="{ actif: actif === o.id }">
        <b>{{ o.nom }}</b><span class="small muted">{{ o.sous }}</span>
      </router-link>
    </nav>

    <p v-if="lieuxJauge.length" class="small lieu">
      Reprendre la jauge d'un lieu :
      <select v-model="lieuChoisi">
        <option value="">—</option>
        <option v-for="l in lieuxJauge" :key="l.id" :value="l.id">{{ l.nom }} ({{ fr(l.erp.effectif) }} pers.)</option>
      </select>
    </p>

    <!-- ================= Sûreté ================= -->
    <section v-if="actif === 'surete'" class="panneau">
      <h2>Contrôle d'accès : files, effectif, durée d'entrée</h2>
      <div class="types">
        <button v-for="t in TYPES_SURETE" :key="t.id" type="button" class="type" :class="{ choisi: s.type === t.id }" @click="s.type = t.id">
          <span class="ico">{{ t.icone }}</span><b>{{ t.label }}</b><span class="small muted">{{ debitParHeure(temps[t.id].avg) }} p/h/file · {{ temps[t.id].avg }} s/pers.</span>
        </button>
      </div>
      <p class="small muted">Choisissez la valeur à calculer (cliquez sur son titre), renseignez les deux autres.</p>
      <div class="champs">
        <div v-for="c in CHAMPS" :key="c.id" class="champ-calc" :class="{ calcule: s.cible === c.id }" @click="choisirCible(c.id)">
          <span class="lib">{{ c.label }} <span v-if="s.cible === c.id" class="pastille">calculé</span></span>
          <input v-if="s.cible !== c.id" v-model.number="s[c.id]" type="number" min="1" @click.stop />
          <div v-else class="valeur">{{ fmtRes(res) }}</div>
          <span class="small muted">{{ c.unite }}</span>
        </div>
      </div>
      <p v-if="formule" class="formule small">{{ formule }}</p>
      <p v-else class="small alerte-txt">Renseignez les deux autres valeurs.</p>

      <h3>Scénarios</h3>
      <div class="scenarios">
        <div v-for="sc in SCENARIOS_SURETE" :key="sc.id" class="scenario" :class="{ moyen: sc.id === 'avg' }">
          <span class="small muted">{{ sc.icone }} {{ sc.label }}</span>
          <b>{{ fmtRes(resultat(temps[s.type][sc.id])) }}</b>
          <span class="small muted">{{ temps[s.type][sc.id] }} s/pers. · {{ debitParHeure(temps[s.type][sc.id]) }} p/h</span>
        </div>
      </div>

      <details class="reglages" :open="reglages" @toggle="reglages = $event.target.open">
        <summary>Temps de passage par personne (à adapter à vos conditions réelles)</summary>
        <table class="liste">
          <thead><tr><th>Contrôle</th><th v-for="sc in SCENARIOS_SURETE" :key="sc.id">{{ sc.label }}</th></tr></thead>
          <tbody>
            <tr v-for="t in TYPES_SURETE" :key="t.id">
              <td>{{ t.icone }} {{ t.long }}</td>
              <td v-for="sc in SCENARIOS_SURETE" :key="sc.id">
                <input v-model.number="temps[t.id][sc.id]" type="number" min="1" class="court" /> s
                <span class="small muted">· {{ debitParHeure(temps[t.id][sc.id]) }} p/h</span>
              </td>
            </tr>
          </tbody>
        </table>
        <button class="btn discret" @click="remettreTemps">↺ Remettre les valeurs par défaut</button>
      </details>
    </section>

    <!-- ================= SSIAP ================= -->
    <section v-if="actif === 'ssiap'" class="panneau">
      <h2>Service de sécurité incendie — ERP type L (salle de spectacle)</h2>
      <p class="small muted">Art. L14 §1 · arrêté du 5 février 2007 · MS 46 · MS 48</p>
      <label class="champ jauge">
        <span>Jauge (effectif maximal admissible)</span>
        <input v-model.number="jauge" type="number" min="1" placeholder="personnes" />
        <span v-if="categorie" class="cat" :class="'c' + categorie">{{ LIBELLE_CATEGORIE[categorie] }}</span>
      </label>
      <template v-if="categorie >= 2 && categorie <= 4">
        <h3>Configuration de la salle</h3>
        <div class="types">
          <button v-for="c in CONFIGS_SSIAP" :key="c.id" type="button" class="type" :class="{ choisi: config === c.id }" @click="config = c.id">
            <b>{{ c.titre }}</b><span class="small muted">{{ c.sous }}</span>
          </button>
        </div>
      </template>
      <p v-if="ssiap?.horsChamp" class="small">5e catégorie : pas de service de sécurité incendie imposé par l'article L14 §1.</p>
      <template v-if="ssiap?.libelle">
        <h3>Service de sécurité incendie <span class="pill">permanent · MS 46</span></h3>
        <p class="small muted">{{ ssiap.libelle }}</p>
        <table class="liste compo">
          <tbody><tr v-for="(l, i) in ssiap.ssi" :key="i"><td class="n">{{ l.n }}</td><td class="qui">{{ l.qui }}</td><td>{{ l.detail }}</td></tr></tbody>
        </table>
        <h3>Service de représentation <span class="pill rep">pendant les spectacles · MS 48</span></h3>
        <table v-if="ssiap.rep.length" class="liste compo">
          <tbody><tr v-for="(l, i) in ssiap.rep" :key="i"><td class="n">{{ l.n }}</td><td class="qui">{{ l.qui }}</td><td>{{ l.detail }}</td></tr></tbody>
        </table>
        <p v-else class="small muted">Aucun service de représentation requis pour cette configuration.</p>
        <p class="note small"><b>Toutes les personnes désignées</b> doivent avoir reçu une formation sécurité incendie (L14 §4). La composition peut être <b>modifiée</b> après avis de la sous-commission départementale.</p>
      </template>
    </section>

    <!-- ================= DPS ================= -->
    <section v-if="actif === 'dps'" class="panneau">
      <h2>Dispositif prévisionnel de secours — grille RNMSC</h2>
      <p class="small muted">Arrêté du 7 novembre 2006 · Référentiel national des missions de sécurité civile</p>
      <div class="dps-grille">
        <label class="champ"><span>1 · Effectif déclaré du public (P1)</span><input v-model.number="d.p1" type="number" min="0" /><span class="small muted">Effectif pondéré P = {{ fr(effectifPondere(d.p1 || 0)) }}<template v-if="d.p1 > 100000"> (au-delà de 100 000, moitié du surplus)</template></span></label>
        <label class="champ"><span>2 · Comportement du public (P2) — {{ virgule(d.p2) }}</span><select v-model.number="d.p2"><option v-for="o in P2_DPS" :key="o.v" :value="o.v">{{ o.label }}</option></select></label>
        <label class="champ"><span>3 · Environnement du site (E1) — {{ virgule(d.e1) }}</span><select v-model.number="d.e1"><option v-for="o in E1_DPS" :key="o.v" :value="o.v">{{ o.label }}</option></select></label>
        <label class="champ"><span>4 · Délai d'intervention des secours publics (E2) — {{ virgule(d.e2) }}</span><select v-model.number="d.e2"><option v-for="o in E2_DPS" :key="o.v" :value="o.v">{{ o.label }}</option></select></label>
      </div>
      <button class="btn primaire" :disabled="!(d.p1 > 0)" @click="calculerDPS">Calculer le DPS</button>

      <template v-if="dps">
        <div class="ris" :class="'l' + dps.niveau">
          <div><span class="small">Ratio d'intervenants secouristes</span><b>{{ fr(dps.ris, 2) }}</b></div>
          <span class="badge">{{ dps.libelle }}</span>
        </div>
        <div class="chiffres">
          <div><span class="small muted">Indice i = P2 + E1 + E2</span><b>{{ virgule(dps.i) }}</b></div>
          <div><span class="small muted">Effectif pondéré P</span><b>{{ fr(dps.P) }}</b></div>
          <div><span class="small muted">RIS = i × P ÷ 1 000</span><b>{{ fr(dps.ris, 3) }}</b></div>
          <div><span class="small muted">Intervenants (nombre pair)</span><b>{{ dps.intervenants || '—' }}</b></div>
        </div>
        <p v-for="a in dps.alertes" :key="a" class="alerte small">⚠ {{ a }}</p>
        <h3>Composition du dispositif</h3>
        <table class="liste compo"><tbody><tr v-for="[k, v] in dps.composition" :key="k"><td class="qui">{{ k }}</td><td>{{ v }}</td></tr></tbody></table>
      </template>
      <h3>Seuils</h3>
      <table class="liste seuils">
        <thead><tr><th>RIS</th><th>Type de DPS</th><th>Intervenants</th></tr></thead>
        <tbody><tr v-for="x in SEUILS_DPS" :key="x.ris"><td>{{ x.ris }}</td><td>{{ x.type }}</td><td>{{ x.nb }}</td></tr></tbody>
      </table>
    </section>
  </div>
</template>

<style scoped>
.outils { max-width: 980px; }
.onglets { display: flex; gap: 4px; border-bottom: 1px solid var(--line); margin-bottom: 14px; flex-wrap: wrap; }
.onglets a { padding: 8px 14px; text-decoration: none; color: var(--muted); border-bottom: 2px solid transparent; margin-bottom: -1px; display: flex; flex-direction: column; line-height: 1.3; }
.onglets a b { color: var(--ink); }
.onglets a.actif { border-bottom-color: var(--accent); }
.lieu select { width: auto; min-width: 260px; }
h3 { font-size: 14px; margin: 18px 0 8px; display: flex; gap: 8px; align-items: center; }
.types { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; margin: 10px 0; }
.type { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 10px 12px; border: 1.5px solid var(--line); border-radius: 8px; background: var(--panel); cursor: pointer; text-align: left; color: var(--ink); font: inherit; }
.type.choisi { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent) inset; }
.type .ico { font-size: 20px; }
.champs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.champ-calc { border: 1.5px solid var(--line); border-radius: 8px; padding: 10px 12px; cursor: pointer; display: flex; flex-direction: column; gap: 4px; }
.champ-calc.calcule { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 7%, transparent); cursor: default; }
.champ-calc .lib { font-weight: 600; font-size: 13px; }
.champ-calc .valeur { font-size: 24px; font-weight: 700; color: var(--accent); padding: 2px 0; }
.pastille { font-size: 10px; text-transform: uppercase; letter-spacing: .5px; background: var(--accent); color: #fff; border-radius: 4px; padding: 1px 5px; margin-left: 4px; }
.formule { font-family: ui-monospace, Menlo, monospace; background: var(--bg); padding: 6px 10px; border-radius: 6px; }
.scenarios { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.scenario { border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; }
.scenario b { font-size: 20px; }
.scenario.moyen { border-color: var(--accent); }
.reglages { margin-top: 16px; }
.reglages summary { cursor: pointer; font-weight: 600; font-size: 13px; }
input.court { width: 64px; }
.jauge { max-width: 380px; }
.cat { font-weight: 700; font-size: 13px; padding: 2px 8px; border-radius: 4px; background: var(--bg); align-self: flex-start; margin-top: 4px; }
.cat.c1 { background: #fbe9e7; color: #b8452f; } .cat.c2 { background: #fff1de; color: #a5610b; }
.pill { font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 10px; background: var(--bg); color: var(--muted); }
.compo td.n { font-weight: 800; font-size: 16px; width: 48px; text-align: center; }
.compo td.qui { font-weight: 600; white-space: nowrap; width: 1%; }
.note { margin-top: 12px; border-left: 3px solid var(--accent); padding: 6px 10px; background: var(--bg); }
.dps-grille { display: grid; gap: 10px; margin-bottom: 12px; }
.ris { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 16px; border-radius: 10px; margin-top: 16px; background: var(--bg); flex-wrap: wrap; }
.ris b { display: block; font-size: 34px; line-height: 1.1; }
.ris .badge { font-weight: 700; padding: 4px 10px; border-radius: 6px; background: var(--panel); }
.ris.l1 b { color: #2e7d4f; } .ris.l2 b { color: #a5610b; } .ris.l3 b, .ris.l4 b { color: #b8452f; }
.chiffres { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 10px; }
.chiffres div { border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; }
.chiffres b { font-size: 18px; }
.alerte { background: #fff1de; color: #7a4708; padding: 6px 10px; border-radius: 6px; margin: 8px 0 0; }
@media (prefers-color-scheme: dark) { .alerte { background: #3a2c17; color: #f0c27e; } .cat.c1 { background: #3a1f1c; color: #f08a7e; } .cat.c2 { background: #3a2c17; color: #f0c27e; } }
@media (max-width: 700px) { .champs, .scenarios, .chiffres { grid-template-columns: 1fr; } }
</style>
