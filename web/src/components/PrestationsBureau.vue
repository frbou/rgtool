<script setup>
import { computed, ref, onMounted } from 'vue'
import { state, isoLocal, chargerProjets } from '../state.js'
import { structures } from '../annuaire.js'
import { prestationsDe, aSuivre, budgetParPoste, euros, etapeInfo, etapePrestation } from '../prestations.js'

// Bureau → Prestations : tous les projets non archivés — devis à relancer, commandes à suivre,
// factures à valider, à payer, en retard, et budget de chaque projet.
const auj = isoLocal()
const charge = ref(false)
const projets = computed(() => state.projets.filter((p) => p.statut !== 'Archivé'))
onMounted(async () => {
  await Promise.all([state.projets.length ? null : chargerProjets(), structures.etat.charge ? null : structures.charger()])
  await Promise.all(projets.value.map((p) => prestationsDe(p.id).charger().catch(() => null)))
  charge.value = true
})
const nomPrestataire = (id) => structures.trouver(id)?.nom || 'Prestataire à choisir'
const lignesProjets = computed(() =>
  projets.value
    .map((p) => {
      const d = prestationsDe(p.id).etat.doc
      const cle = d.reglages?.budgetEn === 'ttc' ? 'ttc' : 'ht'
      return { projet: p, items: d.items || [], cle, budget: budgetParPoste(d.budget || [], d.items || [], cle).total, suivi: aSuivre(d.items || [], auj) }
    })
    .filter((x) => x.items.length || x.budget.prevu),
)
const GROUPES = [
  { id: 'enRetard', titre: '⚠ Factures en retard de paiement', classe: 'err' },
  { id: 'aPayer', titre: '💶 Factures validées à payer' },
  { id: 'aValider', titre: '🧾 Factures reçues à contrôler' },
  { id: 'relances', titre: '⏳ Devis à relancer (plus de 7 jours)' },
  { id: 'decisions', titre: '📩 Devis reçus à décider' },
  { id: 'executions', titre: '✓ Exécution à noter' },
]
const groupes = computed(() =>
  GROUPES.map((g) => ({ ...g, lignes: lignesProjets.value.flatMap((x) => x.suivi[g.id].map((p) => ({ p, projet: x.projet }))) })).filter((g) => g.lignes.length),
)
const fmt = (iso) => (iso ? iso.split('-').reverse().join('/') : '')
</script>

<template>
  <p v-if="!charge" class="muted">Chargement…</p>
  <template v-else>
    <p v-if="!lignesProjets.length" class="muted">Aucune prestation dans les projets en cours. Elles se saisissent dans l'onglet <b>Prestations</b> de chaque projet (phase Préparation).</p>
    <div v-else class="bureau-presta">
      <section v-for="g in groupes" :key="g.id">
        <h3 :class="g.classe">{{ g.titre }} <span class="muted small">{{ g.lignes.length }}</span></h3>
        <div class="panneau liste">
          <router-link v-for="x in g.lignes" :key="x.p.id" :to="`/projets/${x.projet.id}/prestations`" class="ligne">
            <span class="statut">{{ etapeInfo(etapePrestation(x.p)).label }}</span>
            <b>{{ nomPrestataire(x.p.prestataireId) }}</b>
            <span class="muted">{{ x.p.objet || x.p.poste }}</span>
            <span class="muted small">{{ x.projet.nom }}</span>
            <span class="droite small">
              <template v-if="x.p.facture?.echeance && ['enRetard', 'aPayer'].includes(g.id)">échéance {{ fmt(x.p.facture.echeance) }} · </template>
              <template v-if="g.id === 'relances'">demandé le {{ fmt(x.p.devis.demandeLe) }}</template>
              <template v-else-if="x.p.facture?.ht != null && ['enRetard', 'aPayer', 'aValider'].includes(g.id)">{{ euros((x.p.facture.ht || 0) + (x.p.facture.tva || 0)) }} TTC</template>
              <template v-else-if="g.id === 'decisions' && x.p.devis?.ht">{{ euros(x.p.devis.ht) }} HT</template>
            </span>
          </router-link>
        </div>
      </section>
      <p v-if="!groupes.length" class="muted">Rien à relancer, valider ou payer.</p>

      <section>
        <h3>Budgets des projets</h3>
        <table class="budgets">
          <thead><tr><th>Projet</th><th></th><th class="n">Prévu</th><th class="n">Devis en attente</th><th class="n">Engagé</th><th class="n">Facturé</th><th class="n">Payé</th><th class="n">Reste</th></tr></thead>
          <tbody>
            <tr v-for="x in lignesProjets" :key="x.projet.id">
              <td><router-link :to="`/projets/${x.projet.id}/prestations`">{{ x.projet.nom }}</router-link></td>
              <td class="small muted">{{ x.cle.toUpperCase() }}</td>
              <td class="n">{{ euros(x.budget.prevu) }}</td><td class="n muted">{{ euros(x.budget.estime) }}</td>
              <td class="n">{{ euros(x.budget.engage) }}</td><td class="n">{{ euros(x.budget.facture) }}</td><td class="n">{{ euros(x.budget.paye) }}</td>
              <td class="n" :class="{ err: x.budget.reste < 0 }">{{ euros(x.budget.reste) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  </template>
</template>

<style scoped>
.bureau-presta { display: flex; flex-direction: column; gap: 18px; }
h3 { font-size: 15px; margin: 0 0 6px; }
.err { color: var(--err); }
.liste { padding: 6px 12px; }
.ligne { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 6px 0; border-bottom: 1px solid var(--line); color: inherit; text-decoration: none; }
.ligne:last-child { border-bottom: 0; }
.ligne:hover b { color: var(--accent); }
.droite { margin-left: auto; white-space: nowrap; }
.budgets { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.budgets th { text-align: left; font-size: 12px; color: var(--muted); font-weight: 600; padding: 4px 6px; border-bottom: 1px solid var(--line); }
.budgets td { padding: 5px 6px; border-bottom: 1px solid var(--line); }
.budgets .n { text-align: right; white-space: nowrap; }
</style>
