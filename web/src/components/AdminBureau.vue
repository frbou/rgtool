<script setup>
import { computed, ref } from 'vue'
import { isoLocal, ajouterJours, toast } from '../state.js'
import { echeances, echeanceVide, CATEGORIES_ECHEANCE, RECURRENCES, marquerFaite, prochaineDate } from '../bureau.js'
import Documents from './Documents.vue'

// Administratif : échéances (récurrentes ou non) et documents du bureau.
const auj = isoLocal()
const n = ref(echeanceVide())
const voirFaites = ref(false)
const edition = ref('')

const groupes = computed(() => {
  const l = [...echeances.etat.doc.items].sort((a, b) => a.date.localeCompare(b.date))
  const dans30 = ajouterJours(auj, 30)
  return [
    { cle: 'retard', titre: 'En retard', items: l.filter((e) => !e.faite && e.date < auj) },
    { cle: 'proche', titre: 'Dans les 30 jours', items: l.filter((e) => !e.faite && e.date >= auj && e.date <= dans30) },
    { cle: 'plus', titre: 'Plus tard', items: l.filter((e) => !e.faite && e.date > dans30) },
    ...(voirFaites.value ? [{ cle: 'faites', titre: 'Faites', items: l.filter((e) => e.faite).reverse() }] : []),
  ].filter((g) => g.items.length)
})
const nbFaites = computed(() => echeances.etat.doc.items.filter((e) => e.faite).length)

function ajouter() {
  if (!n.value.titre.trim() || !n.value.date) return
  echeances.ajouter({ ...n.value, titre: n.value.titre.trim() })
  n.value = echeanceVide({ categorie: n.value.categorie })
}
function faite(e) {
  const copie = JSON.parse(JSON.stringify(e))
  marquerFaite(copie)
  echeances.modifier(e.id, { date: copie.date, faite: copie.faite, historique: copie.historique })
  toast(e.recurrence ? `Fait. Prochaine échéance : ${fmt(copie.date)}` : 'Échéance faite')
}
function rouvrir(e) {
  echeances.modifier(e.id, { faite: false })
}
function supprimer(e) {
  echeances.supprimer(e.id, `Échéance « ${e.titre} » supprimée`)
}
const fmt = (d) => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const libRec = (v) => RECURRENCES.find((r) => r.v === v)?.label || ''
</script>

<template>
  <div class="admin">
    <section>
      <h2>Échéances</h2>
      <form class="panneau saisie" @submit.prevent="ajouter">
        <input v-model="n.titre" class="titre" placeholder="Ex. Déclaration URSSAF, renouvellement licence, assurance RC…" aria-label="Échéance" />
        <input v-model="n.date" type="date" aria-label="Date" required />
        <select v-model="n.recurrence" aria-label="Récurrence"><option v-for="r in RECURRENCES" :key="r.v" :value="r.v">{{ r.label }}</option></select>
        <select v-model="n.categorie" aria-label="Catégorie"><option v-for="c in CATEGORIES_ECHEANCE" :key="c">{{ c }}</option></select>
        <button class="btn primaire" :disabled="!n.titre.trim()">Ajouter</button>
      </form>

      <p v-if="echeances.etat.charge && !groupes.length" class="muted small">Aucune échéance à venir. Notez les déclarations, paiements et renouvellements : RG les rappelle sur le tableau de bord 14 jours avant.</p>
      <div v-for="g in groupes" :key="g.cle" class="groupe">
        <div class="titre-groupe" :class="g.cle">{{ g.titre }} <span class="muted">({{ g.items.length }})</span></div>
        <div class="panneau">
          <div v-for="e in g.items" :key="e.id" class="ligne" :class="{ faite: e.faite }">
            <template v-if="edition === e.id">
              <input :value="e.titre" class="titre" aria-label="Échéance" @change="echeances.modifier(e.id, { titre: $event.target.value })" />
              <input type="date" :value="e.date" aria-label="Date" @change="$event.target.value && echeances.modifier(e.id, { date: $event.target.value })" />
              <select :value="e.recurrence" aria-label="Récurrence" @change="echeances.modifier(e.id, { recurrence: $event.target.value })"><option v-for="r in RECURRENCES" :key="r.v" :value="r.v">{{ r.label }}</option></select>
              <select :value="e.categorie" aria-label="Catégorie" @change="echeances.modifier(e.id, { categorie: $event.target.value })"><option v-for="c in CATEGORIES_ECHEANCE" :key="c">{{ c }}</option></select>
              <input :value="e.notes" class="titre" placeholder="Notes (identifiant, montant habituel…)" aria-label="Notes" @change="echeances.modifier(e.id, { notes: $event.target.value })" />
              <button class="btn" @click="edition = ''">OK</button>
            </template>
            <template v-else>
              <button v-if="!e.faite" class="coche" :title="e.recurrence ? 'Fait : passer à la prochaine échéance' : 'Marquer comme fait'" @click="faite(e)">✓</button>
              <button v-else class="coche faite" title="Rouvrir" @click="rouvrir(e)">✓</button>
              <span class="date" :class="{ retard: !e.faite && e.date < auj }">{{ fmt(e.date) }}</span>
              <span class="corps">
                <b>{{ e.titre }}</b>
                <span class="small muted"> · {{ e.categorie }}<template v-if="e.recurrence"> · ↻ {{ libRec(e.recurrence).toLowerCase() }} (puis {{ fmt(prochaineDate(e.date, e.recurrence)) }})</template></span>
                <div v-if="e.notes" class="small muted">{{ e.notes }}</div>
                <div v-if="e.historique?.length" class="small muted">Dernière fois : {{ fmt(e.historique.at(-1)) }}</div>
              </span>
              <button class="btn discret mini" aria-label="Modifier" @click="edition = e.id">✎</button>
              <button class="btn discret mini danger" aria-label="Supprimer" @click="supprimer(e)">✕</button>
            </template>
          </div>
        </div>
      </div>
      <button v-if="nbFaites" class="btn discret small" @click="voirFaites = !voirFaites">{{ voirFaites ? 'Masquer' : 'Voir' }} les échéances faites ({{ nbFaites }})</button>
    </section>

    <section>
      <h2>Documents administratifs</h2>
      <p class="small muted">Statuts, Kbis, attestations, contrats d'assurance, licence d'entrepreneur de spectacles, RIB…</p>
      <Documents portee="bureau" id="admin" />
    </section>
  </div>
</template>

<style scoped>
.admin { display: grid; grid-template-columns: 1.4fr 1fr; gap: 20px; align-items: start; }
h2 { margin: 0 0 10px; }
.saisie { display: flex; gap: 8px; flex-wrap: wrap; padding: 10px 12px; margin-bottom: 12px; }
.saisie > * { width: auto; }
.titre { flex: 1; min-width: 200px; }
.groupe { margin-bottom: 12px; }
.titre-groupe { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); margin: 0 4px 4px; }
.titre-groupe.retard { color: var(--err); }
.groupe .panneau { padding: 2px 12px; }
.ligne { display: flex; gap: 10px; align-items: center; padding: 8px 0; border-top: 1px solid var(--line); flex-wrap: wrap; }
.ligne:first-child { border-top: 0; }
.ligne.faite { opacity: 0.55; }
.coche { width: 24px; height: 24px; border-radius: 50%; border: 2px solid var(--line); background: none; color: transparent; cursor: pointer; font-weight: 800; flex: none; }
.coche:hover { border-color: var(--ok); color: var(--ok); }
.coche.faite { background: var(--ok); border-color: var(--ok); color: #fff; }
.date { min-width: 120px; font-variant-numeric: tabular-nums; font-size: 13.5px; }
.date.retard { color: var(--err); font-weight: 700; }
.corps { flex: 1; min-width: 200px; }
.mini { padding: 2px 6px; font-size: 12px; }
@media (max-width: 1000px) { .admin { grid-template-columns: 1fr; } }
</style>
