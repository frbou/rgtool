<script setup>
// Onglet Bilan du projet (phase Bilan) : heures prévu / réel, incidents de la main courante,
// matériel manquant ou abîmé, tâches non faites ou en retard, note de bilan (retour d'expérience).
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { state, isoLocal, toast } from '../state.js'
import { personnes, equipeDe, nomComplet } from '../annuaire.js'
import { planningDe, fmtH } from '../planning.js'
import { pointageDe, prevuParJour, dureePlage } from '../pointage.js'
import { journalDe, severite } from '../journal.js'
import { materielDe, chargerCatalogue, reference, ETAPES } from '../materiel.js'
import { notesDe, noteVide } from '../notes.js'
import { phasesDe, phaseDe } from '../phases.js'
import { bilanHeures, bilanTaches, ecartsMateriel, incidents, trameBilan } from '../bilan.js'
import { imprimerPaysage } from '../impression.js'

const props = defineProps({ projet: Object, taches: Array })
const router = useRouter()
const pid = computed(() => props.projet.id)
const planning = computed(() => planningDe(pid.value))
const equipe = computed(() => equipeDe(pid.value))
const pointage = computed(() => pointageDe(pid.value))
const journal = computed(() => journalDe(pid.value))
const materiel = computed(() => materielDe(pid.value))
const pret = ref(false)
onMounted(async () => {
  const c = (x) => (x.etat.charge ? null : x.charger())
  try {
    await Promise.all([c(planning.value), c(equipe.value), c(pointage.value), c(journal.value), c(materiel.value), chargerCatalogue(), personnes.etat.charge ? null : personnes.charger()])
  } catch (e) {
    toast(e.message, 'erreur')
  }
  pret.value = true
})

const nom = (id) => nomComplet(personnes.trouver(id)) || 'Personne supprimée'
const ids = computed(() => new Set(equipe.value.etat.doc.items.map((a) => a.personneId)))
const heures = computed(() => {
  const prevus = [...prevuParJour(planning.value.etat.doc.items, ids.value).values()]
  const reels = pointage.value.etat.doc.items.filter((x) => x.debut).map((x) => ({ pid: x.personneId, jour: x.debut.slice(0, 10), h: dureePlage(x) }))
  const b = bilanHeures(prevus, reels)
  b.lignes.sort((a, c) => nom(a.pid).localeCompare(nom(c.pid), 'fr'))
  return b
})
const tch = computed(() => bilanTaches(props.taches, (t) => phaseDe(t, state.config), isoLocal()))
const phases = computed(() => phasesDe(state.config).filter((p) => tch.value.parPhase[p.id]))
const inc = computed(() => incidents(journal.value.etat.doc.items))
const mat = computed(() => ecartsMateriel(materiel.value.etat.doc.pointages, (id) => reference(id)?.nom || id))
const etape = (v) => ETAPES.find((e) => e.v === v)?.label || v
const signe = (h) => (h > 0.01 ? '+' : h < -0.01 ? '−' : '') + fmtH(Math.abs(h))
const fmtJour = (d) => (d ? new Date(d.slice(0, 10) + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '')

// Note de bilan : créée une fois (titre « Bilan — projet »), puis ouverte dans l'onglet Notes
async function noteBilan() {
  const notes = notesDe(pid.value)
  if (!notes.etat.charge) await notes.charger()
  const titre = `Bilan — ${props.projet.nom}`
  let n = notes.etat.doc.items.find((x) => x.titre === titre)
  if (!n) {
    n = noteVide({ titre, contenu: trameBilan({ projet: props.projet, heures: heures.value, taches: tch.value, materiel: mat.value, incidents: inc.value }), epingle: true })
    await notes.ajouter(n)
    toast('Note de bilan créée, avec les chiffres du projet')
  }
  router.push({ path: `/projets/${pid.value}/notes`, query: { note: n.id } })
}
const zone = ref(null)
const imprimer = () => imprimerPaysage({ cible: zone.value })
</script>

<template>
  <div v-if="pret" ref="zone" class="bilan">
    <div class="barre-bilan no-print">
      <p class="muted small">Ce qu'il faut retenir du projet, d'après le pointage, la main courante, le matériel et la to-do.</p>
      <button class="btn" @click="imprimer">Imprimer / PDF</button>
      <button class="btn primaire" @click="noteBilan">📝 Note de bilan</button>
    </div>
    <h2 class="titre-impression">Bilan — {{ projet.nom }}</h2>

    <div class="chiffres">
      <div class="panneau chiffre"><span class="small muted">Heures pointées</span><b>{{ fmtH(heures.total.reel) }}</b><span class="small" :class="{ alerte: heures.total.ecart > 0.01 }">{{ fmtH(heures.total.prevu) }} prévues<template v-if="heures.total.reel"> · écart {{ signe(heures.total.ecart) }} sur les jours pointés</template></span></div>
      <div class="panneau chiffre"><span class="small muted">Incidents</span><b>{{ inc.length }}</b><span class="small muted">main courante (incident, urgent)</span></div>
      <div class="panneau chiffre"><span class="small muted">Matériel</span><b>{{ mat.length }}</b><span class="small muted">{{ mat.filter((x) => x.statut === 'manquant').length }} manquant(s), {{ mat.filter((x) => x.statut === 'abime').length }} abîmé(s)</span></div>
      <div class="panneau chiffre"><span class="small muted">Tâches</span><b>{{ tch.ouvertes.length }}</b><span class="small muted">non faite(s) · {{ tch.retards.length }} en retard</span></div>
    </div>

    <section class="panneau">
      <h3>Heures prévues et pointées</h3>
      <p v-if="!heures.lignes.length" class="small muted">Personne dans l'équipe, ni planning, ni pointage.</p>
      <table v-else class="liste">
        <thead><tr><th>Personne</th><th class="droite">Prévu</th><th class="droite">Pointé</th><th class="droite" title="Pointé moins prévu, sur les jours pointés seulement">Écart (jours pointés)</th><th class="droite">Jours pointés</th></tr></thead>
        <tbody>
          <tr v-for="l in heures.lignes" :key="l.pid">
            <td>{{ nom(l.pid) }}</td><td class="droite">{{ fmtH(l.prevu) }}</td><td class="droite">{{ l.reel ? fmtH(l.reel) : '—' }}</td>
            <td class="droite" :class="{ alerte: l.reel && l.ecart > 0.01, muted: !l.reel }">{{ l.reel ? signe(l.ecart) : 'non pointé' }}</td><td class="droite">{{ l.jours || '' }}</td>
          </tr>
        </tbody>
        <tfoot><tr><td>Total</td><td class="droite">{{ fmtH(heures.total.prevu) }}</td><td class="droite">{{ fmtH(heures.total.reel) }}</td><td class="droite">{{ signe(heures.total.ecart) }}</td><td></td></tr></tfoot>
      </table>
      <p class="small muted">Les contrôles de durée, d'amplitude et de repos sur les heures réelles sont dans l'onglet Pointage.</p>
    </section>

    <div class="deux">
      <section class="panneau">
        <h3>Incidents de la main courante</h3>
        <p v-if="!inc.length" class="small muted">Aucun incident ni urgence.</p>
        <ul v-else class="liste-simple">
          <li v-for="m in inc" :key="m.id"><span class="sev" :style="{ background: severite(m.severite).couleur }">{{ severite(m.severite).label }}</span> <span class="small muted">{{ fmtJour(m.quand) }} {{ (m.quand || '').slice(11, 16) }}<template v-if="m.service"> · {{ m.service }}</template></span><br />{{ m.texte }}</li>
        </ul>
      </section>
      <section class="panneau">
        <h3>Matériel manquant ou abîmé</h3>
        <p v-if="!mat.length" class="small muted">Rien de signalé au pointage du matériel.</p>
        <ul v-else class="liste-simple">
          <li v-for="x in mat" :key="x.cle + x.etape"><b>{{ x.nom }}</b> — {{ x.statut === 'manquant' ? `${x.nb} manquant(s)` : `${x.nb} abîmé(s)` }} <span class="small muted">· {{ etape(x.etape) }}<template v-if="x.note"> · {{ x.note }}</template></span></li>
        </ul>
      </section>
    </div>

    <section class="panneau">
      <h3>Tâches et démarches</h3>
      <div class="phases">
        <div v-for="p in phases" :key="p.id" class="phase">
          <b>{{ p.nom }}</b>
          <span class="small">{{ tch.parPhase[p.id].faites }} / {{ tch.parPhase[p.id].total }} faite(s)</span>
          <span v-if="tch.parPhase[p.id].retard" class="small alerte">{{ tch.parPhase[p.id].retard }} en retard</span>
        </div>
      </div>
      <template v-if="tch.retards.length">
        <h4>En retard</h4>
        <ul class="liste-simple">
          <li v-for="x in tch.retards" :key="x.t.id">{{ x.t.titre }} <span class="small muted">· échéance {{ fmtJour(x.t.echeance) }} · {{ x.t.statut === 'fait' ? `faite ${x.jours} j après` : `${x.jours} j de retard, pas faite` }}</span></li>
        </ul>
      </template>
      <template v-if="tch.ouvertes.length">
        <h4>Non faites</h4>
        <ul class="liste-simple">
          <li v-for="x in tch.ouvertes" :key="x.t.id">{{ x.t.titre }} <span class="small muted">· {{ phasesDe(state.config).find((p) => p.id === phaseDe(x.t, state.config))?.nom }}<template v-if="x.t.echeance"> · {{ fmtJour(x.t.echeance) }}</template></span></li>
        </ul>
      </template>
      <p v-if="!taches.length" class="small muted">Aucune tâche dans ce projet.</p>
    </section>
  </div>
  <p v-else class="muted">Chargement…</p>
</template>

<style scoped>
.barre-bilan { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.barre-bilan p { margin: 0; flex: 1; }
.titre-impression { display: none; }
.chiffres { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 14px; }
.chiffre { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; }
.chiffre b { font-size: 22px; }
.bilan section { margin-bottom: 14px; padding: 14px 16px; }
.bilan h3 { margin: 0 0 10px; font-size: 15px; }
.bilan h4 { margin: 12px 0 4px; font-size: 13px; }
.deux { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.droite { text-align: right; }
.alerte { color: var(--err); }
tfoot td { font-weight: 600; }
.liste-simple { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 6px; }
.sev { color: #fff; font-size: 11px; padding: 1px 6px; border-radius: 4px; }
.phases { display: flex; gap: 10px; flex-wrap: wrap; }
.phase { display: flex; flex-direction: column; gap: 2px; border: 1px solid var(--line); border-radius: 8px; padding: 8px 12px; min-width: 150px; }
@media (max-width: 900px) { .chiffres { grid-template-columns: 1fr 1fr; } .deux { grid-template-columns: 1fr; } }
@media print { .titre-impression { display: block; } }
</style>
