<script setup>
import { relais, relaisActif, associationIphone } from '../relais.js'
import { publierPourIphone } from '../synchro.js'
import { partagerFichier } from '../exports.js'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { state, isoLocal, ajouterJours, toast } from '../state.js'
import { personnes, nomComplet, lieux, structures, contactsLieu, agrege, chargerEquipesAgregees, trouverSpectacle } from '../annuaire.js'
import { agregePlanning, chargerPlanningsAgreges, couleurType, fmtHeureCourt, fmtFinCourt, nomLieuEvenement, horsTravail } from '../planning.js'
import { roleAccueilli } from '../programmation.js'
import { agenda } from '../agenda.js'
import { api } from '../api.js'
import { vcf, telecharger, nomFichier } from '../exports.js'
import { avertissementContacts } from '../contactsmac.js'
import JournalProjet from '../components/JournalProjet.vue'
import { journalDe, SEVERITES, servicesJournal, iconeService } from '../journal.js'
import { pointageDe, jourDe } from '../pointage.js'
import { materielPourTelephone } from '../materielProjet.js'

// Mode jour J : la journée en cours en grand (heure, en cours, prochain,
// déroulé), qui est convoqué, contacts utiles, et export des contacts du jour
// dans une liste Contacts au nom de l'événement.
const route = useRoute()
const router = useRouter()
const progAgregee = ref([])
const charge = ref(false)
onMounted(async () => {
  await Promise.all([
    chargerPlanningsAgreges(), chargerEquipesAgregees(), agenda.charger(),
    api.agrege('programmation').then((r) => (progAgregee.value = r)),
    personnes.etat.charge ? null : personnes.charger(), lieux.etat.charge ? null : lieux.charger(),
    structures.etat.charge ? null : structures.charger(),
  ])
  charge.value = true
})

// Horloge
const maintenant = ref(new Date())
const minuterie = setInterval(() => (maintenant.value = new Date()), 15000)
onUnmounted(() => clearInterval(minuterie))
const pad = (n) => String(n).padStart(2, '0')
const isoMaintenant = computed(() => `${isoLocal(maintenant.value)}T${pad(maintenant.value.getHours())}:${pad(maintenant.value.getMinutes())}`)

const jour = computed({
  get: () => route.query.jour || isoLocal(),
  set: (v) => router.replace({ query: { ...route.query, jour: v === isoLocal() ? undefined : v } }),
})
const estAujourdhui = computed(() => jour.value === isoLocal(maintenant.value))
const titreJour = computed(() => {
  const s = new Date(jour.value + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return s[0].toUpperCase() + s.slice(1)
})

// Événements du jour : ceux qui commencent ce jour-là, et ceux de la veille qui débordent après minuit
const touche = (debut, fin) => (debut.slice(0, 10) === jour.value) || (debut < jour.value + 'T00:00' && fin > jour.value + 'T00:00')
const projetsDuJour = computed(() =>
  agregePlanning.sources.filter((s) => s.statut !== 'Archivé' && (s.doc.items || []).some((e) => e.debut && e.fin && touche(e.debut, e.fin))),
)
const choix = computed({
  get: () => (route.query.projet && projetsDuJour.value.some((s) => s.cle === route.query.projet) ? route.query.projet : projetsDuJour.value.length === 1 ? projetsDuJour.value[0].cle : 'tous'),
  set: (v) => router.replace({ query: { ...route.query, projet: v === 'tous' ? undefined : v } }),
})
const sourcesChoisies = computed(() => projetsDuJour.value.filter((s) => choix.value === 'tous' || s.cle === choix.value))
const projetChoisi = computed(() => (choix.value === 'tous' ? null : state.projets.find((p) => p.id === choix.value)))

const nomLieu = (id) => (id ? lieux.trouver(id)?.nom || '' : '')
const deroule = computed(() => {
  const out = []
  for (const s of sourcesChoisies.value) {
    for (const e of s.doc.items || []) {
      if (e.debut && e.fin && touche(e.debut, e.fin)) out.push({ cle: s.cle + '/' + e.id, debut: e.debut, fin: e.fin, titre: e.titre || e.type, type: e.type, lieu: nomLieuEvenement(e), nb: (e.convoques || []).length, notes: e.notes, projet: s.nom, couleur: couleurType(e.type), repas: horsTravail(e) })
    }
  }
  if (choix.value === 'tous') {
    for (const r of agenda.etat.doc.items) {
      if (!r.journee && touche(r.debut, r.fin)) out.push({ cle: 'rdv/' + r.id, debut: r.debut, fin: r.fin, titre: r.titre || r.type, type: r.type, lieu: nomLieu(r.lieuId) || r.lieuLibre, nb: 0, notes: r.notes, projet: 'Mon agenda', couleur: '#7a8793', rdv: true })
    }
  }
  return out.sort((a, b) => a.debut.localeCompare(b.debut) || a.fin.localeCompare(b.fin))
})
const etatEvt = (x) => (!estAujourdhui.value ? '' : x.fin <= isoMaintenant.value ? 'passe' : x.debut <= isoMaintenant.value ? 'encours' : '')
const enCours = computed(() => (estAujourdhui.value ? deroule.value.filter((x) => etatEvt(x) === 'encours' && !x.repas) : []))
const prochain = computed(() => (estAujourdhui.value ? deroule.value.find((x) => x.debut > isoMaintenant.value) : null))
function dans(iso) {
  const min = Math.round((new Date(iso) - maintenant.value) / 60000)
  if (min < 60) return `dans ${min} min`
  const h = Math.floor(min / 60)
  return `dans ${h} h${min % 60 ? ' ' + pad(min % 60) : ''}`
}
const finTexte = (x) => fmtFinCourt(x.debut, x.fin)
const heure = computed(() => `${pad(maintenant.value.getHours())}:${pad(maintenant.value.getMinutes())}`)

// --- Qui est là : convoqués du jour, avec leur première convocation ---
const presents = computed(() => {
  const m = new Map()
  for (const s of sourcesChoisies.value) {
    const equipe = agrege.equipes.find((x) => x.cle === s.cle)?.doc.items || []
    const prog = progAgregee.value.find((x) => x.cle === s.cle)?.doc.items || []
    for (const e of s.doc.items || []) {
      if (!e.debut || !e.fin || !touche(e.debut, e.fin)) continue
      for (const pid of e.convoques || []) {
        const p = personnes.trouver(pid)
        if (!p) continue
        if (!m.has(pid)) {
          const a = equipe.find((x) => x.personneId === pid)
          let role = a?.fonction || ''
          let groupe = a ? 'Équipe' : ''
          if (!a) {
            const entree = prog.find((x) => (x.accueillis || []).includes(pid))
            const sp = entree ? trouverSpectacle(entree.spectacleId) : null
            const st = structures.trouver(entree?.structureId) || sp?.st
            role = roleAccueilli(pid, sp?.sp, st)
            groupe = st?.nom || 'Accueillis'
          }
          m.set(pid, { p, role: role || p.metiers?.[0] || '', groupe, debut: e.debut, fin: e.fin, projet: s.nom })
        }
        const x = m.get(pid)
        if (e.debut < x.debut) x.debut = e.debut
        if (e.fin > x.fin) x.fin = e.fin
      }
    }
  }
  return [...m.values()].sort((a, b) => (a.groupe === 'Équipe' ? 0 : 1) - (b.groupe === 'Équipe' ? 0 : 1) || a.groupe.localeCompare(b.groupe, 'fr') || a.debut.localeCompare(b.debut) || nomComplet(a.p).localeCompare(nomComplet(b.p), 'fr'))
})
const groupesPresents = computed(() => {
  const g = new Map()
  for (const x of presents.value) {
    if (!g.has(x.groupe)) g.set(x.groupe, [])
    g.get(x.groupe).push(x)
  }
  return [...g.entries()]
})
const arrive = (x) => (!estAujourdhui.value ? '' : x.fin <= isoMaintenant.value ? 'parti' : x.debut <= isoMaintenant.value ? 'la' : '')

// --- Contacts utiles ---
const lieuxDuJour = computed(() => {
  const ids = new Set()
  for (const s of sourcesChoisies.value) for (const e of s.doc.items || []) if (e.lieuId && e.debut && e.fin && touche(e.debut, e.fin)) ids.add(e.lieuId)
  return [...ids].map((id) => lieux.trouver(id)).filter(Boolean).map((l) => ({ ...l, contacts: contactsLieu(l) }))
})
const production = computed(() => {
  const out = []
  for (const s of sourcesChoisies.value) {
    const p = state.projets.find((x) => x.id === s.cle)
    for (const c of p?.contacts || []) if (c.nom) out.push({ ...c, projet: s.nom })
  }
  return out
})
const referentsCompagnies = computed(() => {
  const ids = new Set(presents.value.filter((x) => x.groupe !== 'Équipe').map((x) => x.p.id))
  const out = []
  for (const st of structures.etat.doc.items) {
    if (!(st.membres || []).some((m) => ids.has(m.personneId))) continue
    const ref = (st.membres || []).find((m) => m.contact) || null
    const p = ref ? personnes.trouver(ref.personneId) : null
    out.push({ st, p, role: ref?.role || '' })
  }
  return out
})
const identite = computed(() => state.config?.identite || {})
const telLien = (t) => 'tel:' + String(t || '').replace(/[^\d+]/g, '')

// --- Export des contacts (.vcf) : une liste au nom de l'événement ---
const nomListe = ref('')
watch([projetChoisi, jour], () => {
  nomListe.value = projetChoisi.value ? projetChoisi.value.nom : `Jour J ${new Date(jour.value + 'T12:00').toLocaleDateString('fr-FR')}`
}, { immediate: true })
const inclure = ref({ equipe: true, compagnies: true, lieu: true, production: true })
const aExporter = computed(() => {
  const vus = new Set()
  const out = []
  const note = `${nomListe.value} — ${titreJour.value}`
  const ajouter = (p, org, titre) => {
    if (!p || vus.has(p.id) || (!p.telephone && !p.email)) return
    vus.add(p.id)
    out.push({ uid: 'rg-' + p.id, prenom: p.prenom, nom: p.nom, org, titre, tel: p.telephone, email: p.email, note })
  }
  for (const x of presents.value) {
    if (x.groupe === 'Équipe' ? inclure.value.equipe : inclure.value.compagnies) ajouter(x.p, x.groupe === 'Équipe' ? '' : x.groupe, x.role)
  }
  if (inclure.value.compagnies) for (const r of referentsCompagnies.value) ajouter(r.p, r.st.nom, r.role)
  if (inclure.value.lieu) {
    for (const l of lieuxDuJour.value) for (const c of l.contacts) if (c.personneId) ajouter(personnes.trouver(c.personneId), l.nom, c.fonction)
  }
  if (inclure.value.production) {
    for (const c of production.value) {
      const cle = 'prod-' + nomFichier(c.nom + '-' + (c.telephone || c.email || '')).toLowerCase()
      if (vus.has(cle) || (!c.telephone && !c.email)) continue
      vus.add(cle)
      const [prenom, ...reste] = c.nom.trim().split(/\s+/)
      out.push({ uid: 'rg-' + cle, prenom: reste.length ? prenom : '', nom: reste.length ? reste.join(' ') : prenom, org: c.projet, titre: c.fonction, tel: c.telephone, email: c.email, note })
    }
  }
  return out
})
function exporter() {
  const nom = nomListe.value.trim() || 'Jour J'
  if (!aExporter.value.length) return toast('Aucun contact avec téléphone ou e-mail à exporter.', 'erreur')
  telecharger(`${nomFichier(nom)}.vcf`, vcf(nom, aExporter.value), 'text/vcard')
  toast(`${aExporter.value.length} contact(s) exporté(s) : ouvrez le fichier pour les ajouter à Contacts`)
}

// Sur Mac : RG ajoute directement les fiches dans l'app Contacts, dans une liste au nom de l'événement
const surMac = computed(() => state.os === 'darwin')
const ajoutEnCours = ref(false)
async function ajouterAContacts() {
  const nom = nomListe.value.trim() || 'Jour J'
  if (!aExporter.value.length) return toast('Aucun contact avec téléphone ou e-mail à ajouter.', 'erreur')
  ajoutEnCours.value = true
  try {
    const r = await api.contactsMac(nom, aExporter.value)
    const avert = avertissementContacts(r, r.liste)
    if (avert) toast(avert, 'erreur')
    else toast(`Liste « ${r.liste} » dans Contacts : ${r.crees} fiche(s) créée(s), ${r.existants} déjà présente(s)`)
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    ajoutEnCours.value = false
  }
}

// --- App iPhone « RGtool Jour J » : fichier de la journée, envoyé par AirDrop ---
async function construireJournee() {
  const pj = projetChoisi.value
  if (!pj) return null
  const journal = journalDe(pj.id)
  if (!journal.etat.charge) await journal.charger()
  const pointage = pointageDe(pj.id)
  if (!pointage.etat.charge) await pointage.charger()
  // Heures réelles : toute l'équipe embauchée du projet, avec ses convocations du jour (hors repas)
  const source = sourcesChoisies.value.find((x) => x.cle === pj.id)
  const equipePointage = (agrege.equipes.find((x) => x.cle === pj.id)?.doc.items || [])
    .map((a) => ({ a, p: personnes.trouver(a.personneId) }))
    .filter((x) => x.p)
    .map(({ a, p }) => ({
      id: p.id, nom: nomComplet(p), role: a.fonction || '', tel: p.telephone || '',
      prevu: (source?.doc.items || [])
        .filter((e) => e.debut?.slice(0, 10) === jour.value && e.fin > e.debut && !horsTravail(e) && (e.convoques || []).includes(p.id))
        .sort((x, y) => x.debut.localeCompare(y.debut))
        .map((e) => ({ id: e.id, debut: e.debut, fin: e.fin, titre: e.titre || e.type })),
    }))
    .sort((x, y) => (y.prevu.length ? 1 : 0) - (x.prevu.length ? 1 : 0) || (x.prevu[0]?.debut || '').localeCompare(y.prevu[0]?.debut || '') || x.nom.localeCompare(y.nom, 'fr'))
  const idsEquipe = new Set(equipePointage.map((x) => x.id))
  const adresse = (l) => [l.adresse, [l.codePostal, l.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const d = {
    format: 'rg-jourj',
    version: 1,
    genere: new Date().toISOString(),
    jour: jour.value,
    titreJour: titreJour.value,
    projet: { id: pj.id, nom: pj.nom },
    services: servicesJournal().map((nom) => ({ nom, icone: iconeService(nom) })),
    severites: SEVERITES,
    deroule: deroule.value.map((x) => ({ debut: x.debut, fin: x.fin, titre: x.titre, lieu: x.lieu || '', nb: x.nb, notes: x.notes || '', repas: !!x.repas })),
    presents: presents.value.map((x) => ({ nom: nomComplet(x.p), role: x.role, groupe: x.groupe, debut: x.debut, fin: x.fin, tel: x.p.telephone || '', regime: x.p.regimeAlimentaire || '' })),
    lieux: lieuxDuJour.value.map((l) => ({ nom: l.nom, adresse: adresse(l), contacts: l.contacts.map((c) => ({ nom: c.nom, fonction: c.fonction || '', tel: c.telephone || '' })) })),
    production: production.value.map((c) => ({ nom: c.nom, fonction: c.fonction || '', tel: c.telephone || '' })),
    compagnies: referentsCompagnies.value.map((r) => ({ nom: r.st.nom, referent: r.p ? nomComplet(r.p) : '', role: r.role, tel: r.p?.telephone || '' })),
    regie: { nom: identite.value.nom || '', tel: identite.value.telephone || '' },
    messages: journal.etat.doc.items.filter((m) => m.quand?.slice(0, 10) === jour.value),
    pointage: {
      dureeMaxJourHeures: state.config?.regles?.dureeMaxJourHeures || 10,
      equipe: equipePointage,
      plages: pointage.etat.doc.items.filter((x) => x.debut && jourDe(x) === jour.value && idsEquipe.has(x.personneId)),
    },
    // Matériel à pointer (livraison, chargement…) : seulement s'il y en a
    materiel: await materielPourTelephone(pj).catch(() => null),
  }
  d.relais = associationIphone()
  return d
}

// En ligne : la journée envoyée reste « suivie » et est republiée chaque minute tant que cette page est ouverte
const SUIVIE = 'rg-jourj-en-ligne'
let minuterieEnLigne = null
async function republier() {
  const s = JSON.parse(localStorage.getItem(SUIVIE) || 'null')
  if (!relaisActif() || !s || s.projetId !== projetChoisi.value?.id || s.jour !== jour.value) return
  try {
    const d = await construireJournee()
    if (d) await publierPourIphone('jourj', d)
  } catch (e) {
    relais.erreur = e.message
  }
}
onMounted(() => (minuterieEnLigne = setInterval(republier, 60000)))
onUnmounted(() => clearInterval(minuterieEnLigne))

// AirDrop d'abord (tant que l'iPhone n'est pas associé en ligne, ou à la demande), puis en ligne si activé
async function preparerIphone(airdrop = false) {
  const pj = projetChoisi.value
  const d = await construireJournee()
  if (!d) return
  const enLigne = relaisActif()
  if (!enLigne || !relais.iphoneVu || airdrop === true) {
    const ok = await partagerFichier(`RGtool Jour J - ${nomFichier(pj.nom)} - ${jour.value}.json`, JSON.stringify(d))
    if (!ok && !enLigne) return
  }
  if (!enLigne) return
  try {
    await publierPourIphone('jourj', d, { forcer: true })
    localStorage.setItem(SUIVIE, JSON.stringify({ projetId: pj.id, jour: jour.value }))
    toast("Journée envoyée en ligne aussi : mise à jour chaque minute tant que cette page reste ouverte.", 'ok')
  } catch (e) {
    toast('En ligne : ' + e.message, 'erreur')
  }
}

function pleinEcran() {
  if (document.fullscreenElement) document.exitFullscreen()
  else document.documentElement.requestFullscreen?.()
}
</script>

<template>
  <div class="jourj">
    <div class="entete no-print">
      <div class="nav-jour">
        <button class="btn" aria-label="Jour précédent" @click="jour = ajouterJours(jour, -1)">‹</button>
        <button class="btn" :class="{ primaire: estAujourdhui }" @click="jour = isoLocal()">Aujourd'hui</button>
        <button class="btn" aria-label="Jour suivant" @click="jour = ajouterJours(jour, 1)">›</button>
        <input v-model="jour" type="date" aria-label="Jour" class="date" />
      </div>
      <div v-if="projetsDuJour.length > 1" class="projets">
        <button :class="{ actif: choix === 'tous' }" @click="choix = 'tous'">Tout</button>
        <button v-for="s in projetsDuJour" :key="s.cle" :class="{ actif: choix === s.cle }" @click="choix = s.cle"><i :style="{ background: s.couleur }"></i>{{ s.nom }}</button>
      </div>
      <div class="actions-entete">
        <button class="btn" :disabled="!projetChoisi" :title="projetChoisi ? `Fichier de la journée pour l'app mobile RGtool Jour J (AirDrop)` : 'Choisissez un projet'" @click="preparerIphone">📱 Préparer le téléphone</button>
        <button v-if="relaisActif()" class="btn discret" :disabled="!projetChoisi" title="Envoyer aussi le fichier par AirDrop" @click="preparerIphone(true)">AirDrop</button>
        <button class="btn" title="Plein écran" @click="pleinEcran">⤢ Plein écran</button>
      </div>
    </div>

    <div class="bandeau">
      <div>
        <div class="date-jour">{{ titreJour }}</div>
        <h1>{{ projetChoisi ? projetChoisi.nom : projetsDuJour.length ? 'Tous les projets du jour' : 'Aucun projet ce jour-là' }}</h1>
      </div>
      <div v-if="estAujourdhui" class="horloge">{{ heure }}</div>
    </div>

    <div v-if="charge && !deroule.length" class="panneau vide">
      <p>Rien au planning ce jour-là.</p>
      <p class="small">Choisissez un autre jour avec les flèches ou le calendrier.</p>
    </div>

    <template v-else>
      <div v-if="estAujourdhui" class="maintenant">
        <div class="panneau carte-mnt">
          <div class="lbl">En ce moment</div>
          <template v-if="enCours.length">
            <div v-for="x in enCours" :key="x.cle" class="evt-mnt">
              <b>{{ x.titre }}</b>
              <span>jusqu'à {{ finTexte(x) }}<template v-if="x.lieu"> · {{ x.lieu }}</template></span>
            </div>
          </template>
          <div v-else class="muted">Pas d'événement en cours.</div>
        </div>
        <div class="panneau carte-mnt prochain">
          <div class="lbl">Prochain</div>
          <template v-if="prochain">
            <div class="compte">{{ dans(prochain.debut) }}</div>
            <b>{{ fmtHeureCourt(prochain.debut) }} — {{ prochain.titre }}</b>
            <span class="muted">{{ [prochain.lieu, prochain.nb ? prochain.nb + ' pers.' : ''].filter(Boolean).join(' · ') }}</span>
          </template>
          <div v-else class="muted">Plus rien de prévu aujourd'hui.</div>
        </div>
      </div>

      <div class="colonnes">
        <section class="panneau">
          <h2>Déroulé</h2>
          <div v-for="x in deroule" :key="x.cle" class="ligne" :class="[etatEvt(x), { repas: x.repas, rdv: x.rdv }]">
            <span class="h">{{ fmtHeureCourt(x.debut) }} – {{ finTexte(x) }}</span>
            <i :style="{ background: x.couleur }"></i>
            <div class="quoi">
              <b>{{ x.titre }}</b>
              <div class="small muted">{{ [x.lieu, x.nb ? x.nb + ' pers.' : '', choix === 'tous' ? x.projet : ''].filter(Boolean).join(' · ') }}</div>
              <div v-if="x.notes" class="small notes">{{ x.notes }}</div>
            </div>
          </div>
        </section>

        <section class="panneau">
          <h2>Qui est là <span class="muted small">({{ presents.length }})</span></h2>
          <div v-for="[g, liste] in groupesPresents" :key="g" class="groupe">
            <div class="lbl">{{ g }}</div>
            <div v-for="x in liste" :key="x.p.id" class="personne" :class="arrive(x)">
              <div>
                <b>{{ nomComplet(x.p) }}</b> <span class="small muted">{{ x.role }}</span>
                <div class="small muted">{{ fmtHeureCourt(x.debut) }} – {{ finTexte(x) }}<template v-if="x.p.regimeAlimentaire"> · {{ x.p.regimeAlimentaire }}</template></div>
              </div>
              <a v-if="x.p.telephone" :href="telLien(x.p.telephone)" class="tel">{{ x.p.telephone }}</a>
            </div>
          </div>
        </section>
      </div>

      <section v-if="projetChoisi" class="journal-jourj no-print">
        <div class="titre-journal">
          <h2>Main courante</h2>
          <router-link :to="`/projets/${projetChoisi.id}/journal`" class="small">Toute la main courante →</router-link>
        </div>
        <JournalProjet :key="projetChoisi.id + jour" :projet="projetChoisi" :jour="jour" compact />
      </section>

      <section class="panneau contacts">
        <div class="titre-contacts">
          <h2>Contacts utiles</h2>
        </div>
        <div class="grille-contacts">
          <div v-for="l in lieuxDuJour" :key="l.id" class="bloc">
            <h3>{{ l.nom }}</h3>
            <p class="small muted">{{ [l.adresse, [l.codePostal, l.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ') }}</p>
            <p v-for="c in l.contacts" :key="c.personneId || c.nom" class="small">{{ c.nom }} <span class="muted">{{ c.fonction }}</span><br /><a v-if="c.telephone" :href="telLien(c.telephone)">{{ c.telephone }}</a></p>
          </div>
          <div v-if="production.length" class="bloc">
            <h3>Production</h3>
            <p v-for="c in production" :key="c.nom + c.projet" class="small">{{ c.nom }} <span class="muted">{{ c.fonction }}</span><br /><a v-if="c.telephone" :href="telLien(c.telephone)">{{ c.telephone }}</a></p>
          </div>
          <div v-if="referentsCompagnies.length" class="bloc">
            <h3>Compagnies</h3>
            <p v-for="r in referentsCompagnies" :key="r.st.id" class="small">{{ r.st.nom }}<template v-if="r.p"> — {{ nomComplet(r.p) }} <span class="muted">{{ r.role }}</span><br /><a v-if="r.p.telephone" :href="telLien(r.p.telephone)">{{ r.p.telephone }}</a></template></p>
          </div>
          <div class="bloc urgences">
            <h3>Urgences</h3>
            <p class="small">SAMU <b>15</b> · Pompiers <b>18</b> · Police <b>17</b> · Urgences <b>112</b></p>
            <p class="small muted">Régie générale : {{ identite.nom }}<template v-if="identite.telephone"> · {{ identite.telephone }}</template></p>
          </div>
        </div>

        <div class="export no-print">
          <div class="export-titre">
            <b>Contacts du jour → app Contacts (Mac, iPhone)</b>
            <span v-if="surMac" class="small muted">« Ajouter à Contacts » crée la liste ci-dessous dans l'app Contacts et y range les fiches (celles qui existent déjà sont réutilisées et complétées). Avec Contacts iCloud, la liste arrive aussi sur l'iPhone.</span>
            <span v-else class="small muted">Un fichier .vcf à ouvrir dans votre logiciel de contacts.</span>
          </div>
          <div class="export-ligne">
            <label class="champ nom-liste"><span>Nom de la liste</span><input v-model="nomListe" /></label>
            <label class="case"><input v-model="inclure.equipe" type="checkbox" /> Équipe</label>
            <label class="case"><input v-model="inclure.compagnies" type="checkbox" /> Compagnies</label>
            <label class="case"><input v-model="inclure.lieu" type="checkbox" /> Lieu</label>
            <label class="case"><input v-model="inclure.production" type="checkbox" /> Production</label>
            <button v-if="surMac" class="btn primaire" :disabled="!aExporter.length || ajoutEnCours" @click="ajouterAContacts">{{ ajoutEnCours ? 'Ajout en cours…' : `Ajouter ${aExporter.length} contact(s) à Contacts` }}</button>
            <button class="btn" :class="{ primaire: !surMac }" :disabled="!aExporter.length" @click="exporter">Fichier .vcf ({{ aExporter.length }})</button>
          </div>
          <p v-if="surMac" class="small muted">La première fois, macOS demande d'autoriser « Terminal » à contrôler Contacts : cliquez sur OK. Si vous avez refusé : Réglages Système → Confidentialité et sécurité → Automatisation → Terminal → cochez Contacts.</p>
          <p class="small muted">Avec le fichier .vcf, Contacts importe les fiches mais pas la liste : dans « Dernière importation », tout sélectionner (⌘A) puis Fichier → Nouvelle liste à partir de la sélection.</p>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.entete { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }
.actions-entete { display: flex; gap: 6px; }
.nav-jour { display: flex; gap: 6px; align-items: center; }
.date { width: 150px; }
.projets { display: flex; gap: 6px; flex-wrap: wrap; }
.projets button { border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 99px; padding: 5px 12px; font: inherit; font-size: 13px; cursor: pointer; display: inline-flex; gap: 6px; align-items: center; }
.projets button.actif { background: var(--ink); color: var(--bg); border-color: var(--ink); }
.projets i { width: 9px; height: 9px; border-radius: 50%; }
.bandeau { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 16px; gap: 16px; }
.date-jour { color: var(--muted); font-size: 15px; }
.bandeau h1 { font-size: 28px; margin: 2px 0 0; }
.horloge { font-size: 64px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
.maintenant { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px; }
.carte-mnt { padding: 16px 20px; display: flex; flex-direction: column; gap: 4px; }
.carte-mnt b { font-size: 20px; }
.carte-mnt.prochain { border-color: var(--accent); }
.compte { color: var(--accent); font-weight: 700; font-size: 15px; }
.evt-mnt { display: flex; flex-direction: column; }
.lbl { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.colonnes { display: grid; grid-template-columns: 1.2fr 1fr; gap: 14px; margin-bottom: 14px; align-items: start; }
.colonnes .panneau, .contacts { padding: 16px 20px; }
h2 { margin: 0 0 10px; }
.ligne { display: grid; grid-template-columns: 150px 8px 1fr; gap: 10px; padding: 8px 0; border-top: 1px solid var(--line); align-items: start; }
.ligne .h { font-variant-numeric: tabular-nums; font-weight: 600; white-space: nowrap; }
.ligne i { width: 8px; height: 100%; min-height: 20px; border-radius: 3px; }
.ligne.passe { opacity: 0.45; }
.ligne.encours { background: var(--accent-soft); border-radius: 6px; padding-left: 6px; margin-left: -6px; }
.ligne.repas .quoi b, .ligne.rdv .quoi b { font-weight: 500; }
.notes { white-space: pre-wrap; margin-top: 2px; }
.groupe { margin-top: 8px; }
.personne { display: flex; justify-content: space-between; gap: 10px; padding: 6px 0; border-top: 1px solid var(--line); align-items: center; }
.personne.parti { opacity: 0.5; }
.personne.la b::before { content: '● '; color: var(--ok); }
.tel { white-space: nowrap; font-variant-numeric: tabular-nums; font-weight: 600; text-decoration: none; }
.grille-contacts { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
.bloc h3 { font-size: 14px; margin: 0 0 4px; }
.bloc p { margin: 4px 0; }
.bloc a { text-decoration: none; font-weight: 600; }
.urgences b { font-size: 15px; }
.journal-jourj { margin-bottom: 14px; }
.titre-journal { display: flex; justify-content: space-between; align-items: baseline; }
.export { margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--line); }
.export-titre { display: flex; flex-direction: column; gap: 2px; margin-bottom: 8px; }
.export-ligne { display: flex; gap: 14px; align-items: flex-end; flex-wrap: wrap; }
.nom-liste { min-width: 260px; flex: 1; }
.case { display: inline-flex; gap: 6px; align-items: center; font-size: 13.5px; padding-bottom: 8px; }
.case input { width: auto; }
@media (max-width: 900px) { .maintenant, .colonnes { grid-template-columns: 1fr; } .horloge { font-size: 44px; } }
</style>
