<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { lieux } from '../annuaire.js'
import {
  TEMPS_SURETE, TYPES_SURETE, SCENARIOS_SURETE, debitParHeure, calculSurete, arrondiSurete,
  categorieTypeL, LIBELLE_CATEGORIE, SCENES_SSIAP, DECORS_SSIAP, configSSIAP, ACTIVITES_SSIAP, serviceSSIAP, conventionMS46Possible,
  P2_DPS, E1_DPS, E2_DPS, SEUILS_DPS, effectifPondere, calculDPS,
  largeurUP, degagementsEtablissement, nomNiveau,
} from '../outils.js'

// Outils de calcul : sûreté (contrôle d'accès), SSIAP (ERP type L), DPS (RNMSC).
const props = defineProps({ outil: String })
const OUTILS = [
  { id: 'surete', nom: 'Sûreté', sous: "Files et durée d'entrée" },
  { id: 'ssiap', nom: 'SSIAP', sous: 'Sécurité incendie · ERP type L' },
  { id: 'dps', nom: 'DPS', sous: 'Secours · grille RNMSC' },
  { id: 'degagements', nom: 'Dégagements', sous: 'Issues · unités de passage' },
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
  d.p1 = l.erp.effectif
  if (actif.value === 'degagements') ajouterSalle(l.nom, l.erp.effectif)
  lieuChoisi.value = ''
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
const scene = ref('')
const decors = ref('')
const config = computed(() => configSSIAP(scene.value, decors.value))
const categorie = computed(() => (jauge.value > 0 ? categorieTypeL(jauge.value) : 0))
const activite = ref('spectacle')
const ssiap = computed(() => serviceSSIAP(jauge.value, config.value, activite.value))

// ---------- DPS ----------
const d = reactive({ p1: 1000, p2: 0.35, e1: 0.3, e2: 0.3 })
const dps = ref(null)
watch(d, () => (dps.value = null))
const calculerDPS = () => (dps.value = d.p1 > 0 ? calculDPS(d) : null)
const virgule = (v) => v.toFixed(2).replace('.', ',')

// ---------- Dégagements ----------
const CLE_SALLES = 'rg-outils-degagements'
const salles = ref([])
try {
  salles.value = JSON.parse(localStorage.getItem(CLE_SALLES) || '[]')
} catch {
  // liste illisible : vide
}
if (!salles.value.length) salles.value = [{ nom: 'Salle', niveau: 0, effectif: null }]
watch(salles, () => localStorage.setItem(CLE_SALLES, JSON.stringify(salles.value)), { deep: true })
function ajouterSalle(nom = '', effectif = null) {
  const vide = salles.value.findIndex((x) => !x.effectif)
  const s = { nom: nom || `Salle ${salles.value.length + 1}`, niveau: 0, effectif }
  if (vide >= 0 && effectif) salles.value.splice(vide, 1, s)
  else salles.value.push(s)
}
const retirerSalle = (i) => salles.value.splice(i, 1)
const deg = computed(() => degagementsEtablissement(salles.value.map((x) => ({ ...x, effectif: Number(x.effectif) || 0, niveau: Number(x.niveau) || 0 }))))
const m = (v) => v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' m'
const fmtRep = (c) => (c ? c.repartition.map((n) => (n ? `${n} UP (${m(largeurUP(n))})` : 'accessoire (0,60 m min.)')).join(' + ') : '—')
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
      <h2>Service de sécurité incendie — ERP type L</h2>
      <p class="small muted">Art. L 14 · arrêté du 5 février 2007 · MS 46 · MS 48</p>
      <div class="types">
        <button v-for="a in ACTIVITES_SSIAP" :key="a.id" type="button" class="type" :class="{ choisi: activite === a.id }" @click="activite = a.id">
          <b>{{ a.titre }}</b><span class="small muted">{{ a.sous }}</span>
        </button>
      </div>
      <label class="champ jauge">
        <span>Jauge (effectif maximal admissible)</span>
        <input v-model.number="jauge" type="number" min="1" placeholder="personnes" />
        <span v-if="categorie" class="cat" :class="'c' + categorie">{{ LIBELLE_CATEGORIE[categorie] }}</span>
      </label>
      <template v-if="activite === 'spectacle' && categorie >= 2 && categorie <= 4">
        <h3>Espace scénique</h3>
        <div class="types">
          <button v-for="c in SCENES_SSIAP" :key="c.id" type="button" class="type" :class="{ choisi: scene === c.id }" @click="scene = c.id">
            <b>{{ c.titre }}</b><span class="small muted">{{ c.sous }}</span>
          </button>
        </div>
        <template v-if="scene === 'integre' || scene === 'adosse'">
          <h3>Décors</h3>
          <div class="types">
            <button v-for="c in DECORS_SSIAP" :key="c.id" type="button" class="type" :class="{ choisi: decors === c.id }" @click="decors = c.id">
              <b>{{ c.titre }}</b><span class="small muted">{{ c.sous }}</span>
            </button>
          </div>
        </template>
        <p v-if="config === 'autres'" class="small muted">→ « Autres établissements » de L 14 §1 : l'aggravation ne vise que l'espace scénique intégré ou adossé avec décors M2, C-s2,d0 ou bois M3.</p>
      </template>
      <p v-if="ssiap?.horsChamp" class="small">5e catégorie : l'article L 14 ne s'applique pas (établissements de 5e catégorie : dispositions PE du règlement).</p>
      <template v-if="ssiap?.libelle">
        <h3>Service de sécurité incendie <span class="pill">permanent · MS 46</span></h3>
        <p class="small muted">{{ ssiap.libelle }}</p>
        <table class="liste compo">
          <tbody><tr v-for="(l, i) in ssiap.ssi" :key="i"><td class="n">{{ l.n || '—' }}</td><td class="qui">{{ l.qui }}</td><td>{{ l.detail }}</td></tr></tbody>
        </table>
        <template v-if="activite === 'spectacle'">
        <h3>Service de représentation <span class="pill rep">pendant les spectacles · MS 48</span></h3>
        <table v-if="ssiap.rep.length" class="liste compo">
          <tbody><tr v-for="(l, i) in ssiap.rep" :key="i"><td class="n">{{ l.n }}</td><td class="qui">{{ l.qui }}</td><td>{{ l.detail }}</td></tr></tbody>
        </table>
        <p v-if="ssiap.rep.length" class="small muted">Le service de représentation complète le service de sécurité incendie pendant les représentations et <b>ne peut être distrait de ses missions</b> : il connaît l'établissement, dispose de moyens de communication, surveille la salle et la scène et garde les cheminements d'évacuation libres jusqu'à la voie publique (L 14).</p>
        <p v-else class="small muted">Aucun service de représentation requis pour cette configuration.</p>
        </template>
        <p v-if="conventionMS46Possible(jauge)" class="alerte small">ℹ Effectif total ≤ 300 : le service de sécurité peut être confié à l'organisateur par une <b>convention</b> avec l'exploitant (MS 46 §3), si l'établissement est sans hébergement et dispose d'une alarme générale ne nécessitant pas de surveillance humaine. L'organisateur doit connaître et faire appliquer les consignes, prendre les premières mesures et garder les cheminements d'évacuation libres ; convention annexée au registre de sécurité.</p>
        <p class="small muted">Qualifications : MS 48 renvoie à un arrêté ministériel (arrêté du 2 mai 2005 : SSIAP 1 agent, SSIAP 2 chef d'équipe, SSIAP 3 chef de service). Personnes désignées : choisies par l'exploitant, entraînées aux moyens de secours et à l'évacuation (MS 46 §1 a), formées à l'initiative et sous la responsabilité de l'exploitant (MS 48 §1). L'instruction du service est contrôlée par la commission de sécurité lors de ses visites (MS 48 §3).</p>
        <p class="note small"><b>Toutes les personnes désignées</b> doivent avoir reçu une formation sécurité incendie (L 14 §4). La composition peut être <b>modifiée</b> après avis de la sous-commission départementale.</p>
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

    <!-- ================= Dégagements ================= -->
    <section v-if="actif === 'degagements'" class="panneau">
      <h2>Nombre et largeur des dégagements — unités de passage</h2>
      <p class="small muted">Règlement de sécurité ERP, art. CO 38 (nombre et largeur selon l'effectif) et CO 36 (1 UP = 0,90 m, 2 UP = 1,40 m, au-delà n × 0,60 m). Chaque salle est calculée avec son effectif, chaque niveau avec le cumul de ses salles, les sorties de l'établissement avec l'effectif total.</p>
      <table class="liste salles">
        <thead><tr><th>Salle / local</th><th>Niveau</th><th>Effectif</th><th>Balcon</th><th></th></tr></thead>
        <tbody>
          <tr v-for="(x, i) in salles" :key="i">
            <td><input v-model="x.nom" /></td>
            <td><select v-model.number="x.niveau"><option v-for="n in [-2, -1, 0, 1, 2, 3, 4]" :key="n" :value="n">{{ nomNiveau(n) }}</option></select></td>
            <td><input v-model.number="x.effectif" type="number" min="0" class="moyen-champ" placeholder="personnes" /></td>
            <td class="case"><input v-model="x.balcon" type="checkbox" title="Balcon d'une salle (art. L 20 §4)" /></td>
            <td><button v-if="salles.length > 1" class="btn discret mini" aria-label="Retirer" @click="retirerSalle(i)">✕</button></td>
          </tr>
        </tbody>
      </table>
      <button class="btn discret" @click="ajouterSalle()">＋ Ajouter une salle</button>
      <span v-if="lieuxJauge.length" class="small muted"> · ou choisissez un lieu ci-dessus : il est ajouté avec son effectif ERP</span>

      <template v-if="deg.total">
        <div class="ris l0 total-deg">
          <div><span class="small">Effectif total de l'établissement</span><b>{{ fr(deg.total) }} pers.</b></div>
          <span class="badge">{{ LIBELLE_CATEGORIE[categorieTypeL(deg.total)] }} (type L)</span>
        </div>

        <h3>Sorties de l'établissement (effectif total)</h3>
        <table class="liste compo"><tbody>
          <tr><td class="qui">Dégagements</td><td>{{ deg.etablissement.texte }}</td></tr>
          <tr><td class="qui">Répartition proposée</td><td>{{ fmtRep(deg.etablissement) }}</td></tr>
          <tr v-for="v in deg.etablissement.variantes" :key="v"><td class="qui">Variante</td><td>{{ v }}</td></tr>
        </tbody></table>

        <template v-if="deg.niveaux.length">
          <h3>Par niveau (cumul des salles du niveau)</h3>
          <table class="liste">
            <thead><tr><th>Niveau</th><th>Effectif</th><th>Dégagements</th><th>UP</th><th>Répartition proposée</th></tr></thead>
            <tbody><tr v-for="n in deg.niveaux" :key="n.niveau"><td>{{ nomNiveau(n.niveau) }}</td><td>{{ fr(n.effectif) }}</td><td>{{ n.calc?.nb }}</td><td>{{ n.calc?.up }}</td><td class="small">{{ fmtRep(n.calc) }}</td></tr></tbody>
          </table>
        </template>

        <h3>Par salle</h3>
        <table class="liste">
          <thead><tr><th>Salle</th><th>Effectif</th><th>Dégagements</th><th>UP</th><th>Répartition proposée</th></tr></thead>
          <tbody>
            <tr v-for="(x, i) in deg.salles" :key="i">
              <td><b>{{ x.nom }}</b><div class="small muted">{{ nomNiveau(x.niveau) }}</div></td>
              <td>{{ fr(x.effectif) }}</td><td>{{ x.calc.nb }}</td><td>{{ x.calc.up }}</td>
              <td class="small">{{ fmtRep(x.calc) }}<div v-for="v in x.calc.variantes" :key="v" class="muted">{{ v }}</div></td>
            </tr>
          </tbody>
        </table>

        <p v-for="x in deg.salles.filter((y) => y.plus200)" :key="'p' + x.nom" class="alerte small">⚠ {{ x.nom }} : établissement de plusieurs salles et plus de 200 personnes dans cette salle — au moins un de ses dégagements doit faire 2 UP (1,40 m) et déboucher sur l'extérieur (art. L 23 §2).</p>
        <p v-for="x in deg.salles.filter((y) => y.balconPlus300)" :key="'b' + x.nom" class="alerte small">⚠ {{ x.nom }} : balcon de plus de 300 personnes — L 20 §4 ne s'applique pas ; calcul CO 38 affiché, voir les aggravations des articles L 28 (§ 1), L 75 (§ 3) et L 79 (§ 3).</p>
        <p v-if="deg.total <= 50" class="alerte small">ℹ Établissement de 5e catégorie (50 personnes ou moins) : règles allégées (PE) — de 20 à 50 personnes, un seul dégagement de 1,40 m débouchant directement sur l'extérieur suffit si le public n'a jamais plus de 25 m à parcourir.</p>
        <h3>Rappels type L</h3>
        <ul class="small rappels">
          <li>Sièges fixes : ensembles desservis par des dégagements d'au moins 0,60 m (L 20 §1) ; tables et sièges non fixés : circulations mesurées sièges occupés, dégagements secondaires d'au moins 0,60 m, et chaque sortie reliée aux autres par un dégagement au moins aussi large que la plus grande sortie (L 20 §2) ; rangées de sièges : circulations vers les sorties selon les effectifs (L 20 §3).</li>
          <li>Places pour personnes en fauteuil roulant repérées, au plus près de l'issue la plus favorable ; fauteuils en dépôt hors des dégagements (L 21).</li>
          <li>Pente des circulations jusqu'à 15 %, paliers au-delà (L 22).</li>
          <li>Dégagements normaux indépendants de ceux des locaux occupés par des tiers (L 23 §1) ; files d'attente sans réduire les dégagements (L 23 §3).</li>
          <li>Portes des loges en va-et-vient avec ferme-porte (L 24) ; vestiaires hors des circulations et des escaliers, circulation majorée de 0,60 m si des vêtements y sont suspendus (L 25).</li>
        </ul>
        <p class="note small">Règle (CO 38) : de 1 à 19 personnes, 1 dégagement de 1 UP ; de 20 à 50, 2 dégagements dont l'un d'au moins 1 UP ; de 51 à 100, 2 dégagements de 1 UP (ou 1 de 2 UP + 1 accessoire) ; au-delà, 2 dégagements jusqu'à 500 personnes + 1 par 500 ou fraction, 1 UP par 100 personnes ou fraction, majoré d'1 UP au-dessous de 501. La répartition des UP entre les dégagements est une proposition ; distances à parcourir, escaliers et cheminements dans la salle ne sont pas calculés.</p>
      </template>
    </section>
  </div>
</template>

<style scoped>
.outils { max-width: 980px; }
.salles input { width: 100%; } .salles select { width: auto; } input.moyen-champ { width: 120px; }
.total-deg b { font-size: 26px; }
.rappels { margin: 0; padding-left: 18px; } .rappels li { margin-bottom: 4px; } td.case { text-align: center; }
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
