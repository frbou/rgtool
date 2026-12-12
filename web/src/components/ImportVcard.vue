<script setup>
import { computed, ref } from 'vue'
import { state, toast } from '../state.js'
import { personnes, personneVide, nomComplet, CATEGORIES } from '../annuaire.js'
import { nouvelId } from '../collection.js'
import { lireFichierVcf, lireVcards, telephonePrincipal, trouverDoublon, notesContact, metierDe } from '../vcard.js'

// Import de contacts vCard (.vcf) dans l'annuaire : aperçu, doublons repérés
// (e-mail, téléphone ou nom), création ou complément des fiches, annulable.
const emit = defineEmits(['fermer'])
const lignes = ref([]) // { c, doublon, action: 'creer' | 'completer' | 'ignorer' }
const categorie = ref('Technique')
const survol = ref(false)
const occupe = ref(false)

async function lire(fichiers) {
  const l = []
  for (const f of fichiers) {
    try {
      l.push(...lireVcards(await lireFichierVcf(f)))
    } catch (e) {
      toast(`${f.name} : ${e.message}`, 'erreur')
    }
  }
  if (!l.length) {
    toast('Aucun contact trouvé : le fichier doit être une carte de visite .vcf', 'erreur')
    return
  }
  const existants = personnes.etat.doc.items
  lignes.value = l.map((c) => {
    const doublon = trouverDoublon(c, existants)
    return { c, doublon, action: doublon ? 'completer' : 'creer' }
  })
}
const choisis = (ev) => {
  lire([...ev.target.files])
  ev.target.value = ''
}
const depose = (ev) => {
  survol.value = false
  lire([...(ev.dataTransfer?.files || [])])
}

const nb = computed(() => ({
  creer: lignes.value.filter((x) => x.action === 'creer').length,
  completer: lignes.value.filter((x) => x.action === 'completer').length,
}))
const tous = (action) => lignes.value.forEach((x) => (x.action = x.doublon && action === 'creer' ? 'completer' : action))

const metiersConfig = computed(() => state.config?.listes?.metiers || [])
function ficheDe(c) {
  const metier = metierDe(c, metiersConfig.value)
  return {
    ...personneVide(),
    id: nouvelId('per'),
    prenom: c.prenom,
    nom: c.nom,
    categorie: categorie.value,
    statut: categorie.value === 'Accueil' ? 'Autre' : 'Intermittent·e',
    telephone: telephonePrincipal(c),
    email: c.emails[0] || '',
    ville: c.ville,
    metiers: metier ? [metier] : [],
    notes: notesContact(c, metier),
  }
}
// Complément : seuls les champs vides de la fiche existante sont remplis
function complement(p, c) {
  const f = ficheDe(c)
  const patch = {}
  for (const k of ['telephone', 'email', 'ville']) if (!p[k] && f[k]) patch[k] = f[k]
  if (f.metiers.length && !(p.metiers || []).includes(f.metiers[0])) patch.metiers = [...(p.metiers || []), f.metiers[0]]
  if (f.notes && !(p.notes || '').includes(f.notes)) patch.notes = [p.notes, f.notes].filter(Boolean).join('\n')
  return patch
}
const apercuComplement = (x) => Object.keys(complement(x.doublon, x.c))

async function importer() {
  occupe.value = true
  let crees = 0
  let completes = 0
  try {
    await personnes.annulable('Import des contacts', () => {
      for (const x of lignes.value) {
        if (x.action === 'creer') {
          personnes.etat.doc.items.push(ficheDe(x.c))
          crees++
        } else if (x.action === 'completer' && x.doublon) {
          const p = personnes.trouver(x.doublon.id)
          const patch = p && complement(p, x.c)
          if (patch && Object.keys(patch).length) {
            Object.assign(p, patch)
            completes++
          }
        }
      }
    })
    toast(`${crees} personne(s) ajoutée(s), ${completes} fiche(s) complétée(s)`)
    emit('fermer')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    occupe.value = false
  }
}
const nomContact = (c) => [c.prenom, c.nom].filter(Boolean).join(' ') || c.emails[0] || telephonePrincipal(c)
</script>

<template>
  <div class="voile" @mousedown.self="emit('fermer')">
    <div class="modale large">
      <h2>Importer des contacts (.vcf)</h2>
      <label class="depot" :class="{ survol }" @dragover.prevent="survol = true" @dragleave="survol = false" @drop.prevent="depose">
        <input type="file" accept=".vcf,text/vcard,text/x-vcard" multiple @change="choisis" />
        <span>Glissez ici un fichier .vcf (une ou plusieurs fiches), ou <u>choisissez-le</u></span>
      </label>
      <p class="small muted">Depuis Contacts sur Mac : sélectionnez les fiches (ou une liste) et glissez-les ici, ou Fichier → Exporter → vCard. Google Contacts, Outlook, Android : « Exporter » au format vCard.</p>

      <template v-if="lignes.length">
        <div class="reglages">
          <label class="champ"><span>Catégorie des nouvelles fiches</span>
            <select v-model="categorie"><option v-for="c in CATEGORIES" :key="c">{{ c }}</option></select>
          </label>
          <span class="small">Tout : <button class="btn discret mini" @click="tous('creer')">ajouter</button><button class="btn discret mini" @click="tous('ignorer')">ignorer</button></span>
        </div>
        <div class="table-defile">
          <table class="liste">
            <thead><tr><th>Contact</th><th>Téléphone</th><th>E-mail</th><th>Dans le répertoire</th><th>Action</th></tr></thead>
            <tbody>
              <tr v-for="(x, i) in lignes" :key="i" :class="{ ignore: x.action === 'ignorer' }">
                <td><b>{{ nomContact(x.c) }}</b><div v-if="x.c.organisation || x.c.fonction" class="small muted">{{ [x.c.fonction, x.c.organisation].filter(Boolean).join(' · ') }}</div></td>
                <td class="small nowrap">{{ telephonePrincipal(x.c) }}</td>
                <td class="small">{{ x.c.emails[0] }}</td>
                <td class="small">
                  <template v-if="x.doublon">⚠ {{ nomComplet(x.doublon) }}<div v-if="x.action === 'completer'" class="muted">{{ apercuComplement(x).length ? 'ajoute : ' + apercuComplement(x).join(', ') : 'rien de nouveau' }}</div></template>
                  <span v-else class="muted">nouveau</span>
                </td>
                <td>
                  <select v-model="x.action" aria-label="Action">
                    <option v-if="x.doublon" value="completer">Compléter la fiche</option>
                    <option value="creer">{{ x.doublon ? 'Ajouter quand même' : 'Ajouter' }}</option>
                    <option value="ignorer">Ignorer</option>
                  </select>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="small muted">Rien n'est effacé : une fiche complétée ne reçoit que ce qui lui manque (téléphone, e-mail, ville, métier, notes). Société, autres numéros et notes du contact vont dans les notes. Annulable quelques secondes après l'import.</p>
      </template>

      <div class="actions">
        <button class="btn" @click="emit('fermer')">Fermer</button>
        <button v-if="lignes.length" class="btn primaire" :disabled="occupe || !(nb.creer + nb.completer)" @click="importer">
          {{ occupe ? 'Import…' : `Importer (${nb.creer} nouvelle(s), ${nb.completer} à compléter)` }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modale.large { width: min(900px, 94vw); max-height: 90vh; display: flex; flex-direction: column; }
.depot { display: block; border: 2px dashed var(--line); border-radius: 8px; padding: 18px; text-align: center; color: var(--muted); cursor: pointer; position: relative; margin: 6px 0; }
.depot.survol { border-color: var(--accent); color: var(--accent); }
.depot input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.reglages { display: flex; gap: 16px; align-items: flex-end; justify-content: space-between; flex-wrap: wrap; margin: 8px 0; }
.reglages .champ { max-width: 240px; }
.table-defile { overflow: auto; flex: 1; min-height: 120px; }
.mini { padding: 2px 6px; font-size: 12px; }
.nowrap { white-space: nowrap; }
tr.ignore td:not(:last-child) { opacity: 0.45; }
td select { width: auto; }
.actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 10px; }
</style>
