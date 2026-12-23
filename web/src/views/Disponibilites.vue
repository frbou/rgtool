<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { state, toast } from '../state.js'
import { api } from '../api.js'
import { smtp, chargerSmtp } from '../emails.js'
import { personnes, lieux, nomComplet, equipeDe, horsRepertoire } from '../annuaire.js'
import { agregePlanning, chargerPlanningsAgreges, planningDe, synchroniserAgrege } from '../planning.js'
import { affecter } from '../postes.js'
import { nouvelId } from '../collection.js'
import { relais, relaisActif, chargerRelais, lister, lienDispo, nouveauLienDispo, lienFragile, publierDemandeDispo, supprimerDemandeDispo, VERSION_SERVEUR } from '../relais.js'
import {
  demandesDispo, besoinsPeriode, profilsCorrespondants, postesPour, datesDepuisPostes, horairesPoste, etatDispo, resumeReponse, messageParDefaut,
  texteMail, sujetMail, contenuPage, affectationsPersonne, affectationsDeLaDemande, empreinteAffectations, ciblesAffectation, texteConfirmation, sujetConfirmation, texteDeclin, sujetDeclin, prioritaires, periodeParDefaut, releverReponsesDispo, fmtPeriode,
} from '../disponibilites.js'

// RH → Disponibilités : demander leurs disponibilités aux intermittent·es dont le métier
// correspond aux postes à pourvoir d'une période, suivre les réponses, affecter.
const pret = ref(false)
onMounted(async () => {
  await Promise.all([
    personnes.etat.charge ? null : personnes.charger(), lieux.etat.charge ? null : lieux.charger(),
    chargerPlanningsAgreges(), demandesDispo.charger(), relais.charge ? null : chargerRelais(), chargerSmtp(),
  ])
  pret.value = true
  if (relaisActif()) await renouvelerLiensFragiles().catch((e) => toast(e.message, 'erreur'))
  if (relaisActif()) {
    lister().catch(() => {}) // version du serveur (index.php à redéposer ?)
    releverReponsesDispo({ forcer: true }).catch((e) => toast(e.message, 'erreur'))
  }
})
// Liens créés avant la 1.54.3 (identifiant ou clé avec - ou _) : coupés par certaines messageries.
// Ceux encore sans réponse sont remplacés par un lien neuf (l'ancien est effacé du serveur), à renvoyer.
async function renouvelerLiensFragiles() {
  let n = 0
  for (const d of demandesDispo.etat.doc.items) {
    if (d.close) continue
    for (const x of d.personnes || []) {
      if (x.reponse || !x.lien || !lienFragile(x.lien)) continue
      const ancien = x.lien
      x.lien = nouveauLienDispo()
      await publierDemandeDispo(x.lien, contenuPage({ demande: d, personne: x, identite: identite.value }), d.au)
      await supprimerDemandeDispo(ancien).catch(() => {}) // au mieux : l'ancien lien expirera de lui-même
      x.envoye = ''
      x.rev = ''
      n++
    }
  }
  if (n) {
    await demandesDispo.sauver()
    toast(`${n} lien(s) renouvelé(s) (l'ancien pouvait être coupé par la messagerie) : renvoyez-les avec ✉︎`, 'ok')
  }
}
// Réponses vues en ouvrant la page (pastille du menu)
watch(
  () => demandesDispo.etat.doc.items.flatMap((d) => (d.personnes || []).filter((x) => x.reponse && !x.vu)).length,
  (n) => {
    if (!n) return
    for (const d of demandesDispo.etat.doc.items) for (const x of d.personnes || []) if (x.reponse) x.vu = true
    demandesDispo.sauver()
  },
)

const smtpPret = computed(() => smtp.pret) // envoi réglé dans Paramètres → Envoi des e-mails
const serveurAncien = computed(() => relais.versionServeur && relais.versionServeur < VERSION_SERVEUR)
const identite = computed(() => state.config?.identite || {})
const nom = (pid) => nomComplet(personnes.trouver(pid)) || 'Fiche supprimée'
const prenom = (pid) => personnes.trouver(pid)?.prenom || ''
const fmtJour = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })

// --- Nouvelle demande ---
// Période reçue d'un autre écran (Affectations → « Demander les disponibilités »)
const route = useRoute()
const dateOk = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
const periodeRecue = dateOk(route.query.du) && dateOk(route.query.au) && route.query.du <= route.query.au ? { du: route.query.du, au: route.query.au } : null
const f = reactive({ ...periodeParDefaut(), ...(periodeRecue || {}), message: '' })
const messageModifie = ref(false)
watch(() => [f.du, f.au], () => { if (!messageModifie.value) f.message = messageParDefaut(f.du, f.au) }, { immediate: true })
const besoins = computed(() => (pret.value && f.du && f.au && f.du <= f.au ? besoinsPeriode(agregePlanning.sources, f.du, f.au) : []))
const resumeBesoins = computed(() => {
  const m = new Map()
  for (const b of besoins.value) {
    const x = m.get(b.fonction) || { fonction: b.fonction, postes: 0, jours: new Set() }
    x.postes++
    x.jours.add(b.jour)
    m.set(b.fonction, x)
  }
  return [...m.values()].sort((a, b) => b.postes - a.postes)
})
const proposes = computed(() => (pret.value ? profilsCorrespondants(personnes.etat.doc.items, besoins.value, agregePlanning.sources) : []))
const ajoutes = ref([]) // pid ajoutés à la main
const coches = ref(new Map()) // choix manuels (pid → coché) ; par défaut : coché sauf si déjà sollicité·e
const retires = ref(new Set()) // postes non proposés : 'pid|jour|fonction|projet'
const fonctionsBesoin = computed(() => resumeBesoins.value.map((x) => x.fonction))
const selection = computed(() => {
  const l = proposes.value.map((x) => ({ ...x, auto: true }))
  for (const pid of ajoutes.value) {
    if (l.some((x) => x.p.id === pid)) continue
    const p = personnes.trouver(pid)
    if (!p) continue
    const siens = (p.metiers || []).filter((m) => fonctionsBesoin.value.includes(m))
    const fonctions = siens.length ? siens : fonctionsBesoin.value // pas de métier correspondant : toutes les dates
    l.push({ p, fonctions, postes: postesPour(pid, fonctions, besoins.value, agregePlanning.sources), auto: false })
  }
  // Postes cochés de chaque personne → dates de l'e-mail et de la page
  for (const x of l) {
    x.choisis = x.postes.filter((y) => !retires.value.has(x.p.id + '|' + y.cle))
    x.dates = datesDepuisPostes(x.choisis)
  }
  // Déjà sollicité·e pour toutes ces dates (demande ouverte ou réponse) : décoché par défaut
  for (const x of l) x.deja = x.postes.length > 0 && x.postes.every((y) => etatDispo(demandesDispo.etat.doc.items, x.p.id, y.jour) !== null)
  // Déclinée lors d'une demande précédente : en tête, cochée
  const prio = prioritaires(demandesDispo.etat.doc.items)
  for (const x of l) x.prioritaire = prio.get(x.p.id) || ''
  return l.sort((a, b) => !!b.prioritaire - !!a.prioritaire)
})
const estCoche = (x) => x.choisis.length > 0 && (coches.value.has(x.p.id) ? coches.value.get(x.p.id) : !x.deja || !!x.prioritaire)
const choisis = computed(() => selection.value.filter(estCoche))
function basculerPoste(x, y) {
  const k = x.p.id + '|' + y.cle
  const s = new Set(retires.value)
  s.has(k) ? s.delete(k) : s.add(k)
  retires.value = s
}
function basculer(x) {
  const m = new Map(coches.value)
  m.set(x.p.id, !estCoche(x))
  coches.value = m
}
const aAjouter = ref('')
const ajoutables = computed(() =>
  personnes.etat.doc.items.filter((p) => !horsRepertoire(p) && !selection.value.some((x) => x.p.id === p.id)).sort((a, b) => nomComplet(a).localeCompare(nomComplet(b), 'fr')),
)
function ajouter() {
  if (aAjouter.value) ajoutes.value = [...ajoutes.value, aAjouter.value]
  aAjouter.value = ''
}
const apercu = computed(() => {
  const x = choisis.value[0]
  if (!x) return ''
  return texteMail({ prenom: x.p.prenom, message: f.message, dates: x.dates, lien: '(lien personnel)', limite: f.limite, identite: identite.value })
})

const envoiEnCours = ref(false)
async function creerDemande(mode) {
  if (!choisis.value.length) return
  if (!relaisActif()) return toast("Activez d'abord la synchronisation en ligne (Paramètres)", 'erreur')
  envoiEnCours.value = true
  try {
    const d = {
      id: nouvelId('dsp'), cree: new Date().toISOString(), du: f.du, au: f.au, limite: f.limite, message: f.message.trim(), close: false,
      personnes: choisis.value.map((x) => ({
        pid: x.p.id, lien: nouveauLienDispo(), dates: x.dates, envoye: '', reponse: null, rev: '',
        postes: x.choisis.map(({ cle, jour, fonction, projet, debut, fin }) => ({ jour, fonction, projet, projetId: cle.split('|')[2], debut, fin })),
      })),
    }
    // Pages de réponse sur le serveur (chiffrées), ouvertes jusqu'à la fin de la période
    for (const x of d.personnes) await publierDemandeDispo(x.lien, contenuPage({ demande: d, personne: x, identite: identite.value }), d.au)
    demandesDispo.etat.doc.items.push(d)
    await demandesDispo.sauver()
    ajoutes.value = []
    coches.value = new Map()
    retires.value = new Set()
    const avecEmail = d.personnes.filter((x) => personnes.trouver(x.pid)?.email)
    if (mode === 'envoyer') await envoyerMails(d, avecEmail)
    else if (mode === 'ouvrir') await ouvrirTous(d, avecEmail)
    else toast('Demande créée : envoyez chaque lien ci-dessous (✉︎, SMS ou Lien à copier)', 'ok')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    envoiEnCours.value = false
  }
}
const message = (d, x) => ({
  a: personnes.trouver(x.pid)?.email || '',
  sujet: sujetMail(d.du, d.au, identite.value),
  corps: texteMail({ prenom: prenom(x.pid), message: d.message, dates: x.dates, lien: lienDispo(x.lien), limite: d.limite, identite: identite.value }),
})
// Par le serveur d'envoi réglé (SMTP), depuis l'adresse de la personne
async function envoyerMails(d, liste) {
  if (!liste.length) return toast("Personne n'a d'adresse e-mail : envoyez les liens par SMS ou copiez-les", 'erreur')
  let r
  try {
    r = await api.envoyerEmails(liste.map((x) => message(d, x)))
  } catch (e) {
    return toast(e.message + ' — la demande est créée : renvoyez avec ✉︎ ou réessayez', 'erreur')
  }
  let ok = 0
  const erreurs = []
  for (const res of r.resultats || []) {
    const x = liste.find((y) => message(d, y).a === res.a)
    if (res.ok && x) {
      x.envoye = new Date().toISOString()
      ok++
    } else if (!res.ok) erreurs.push(res.erreur)
  }
  await demandesDispo.sauver()
  if (ok) toast(`${ok} e-mail(s) envoyé(s)`, 'ok')
  const sans = d.personnes.filter((x) => !x.envoye && !personnes.trouver(x.pid)?.email).length
  if (sans) toast(`${sans} personne(s) sans e-mail : envoyez leur lien par SMS ou copiez-le`)
  if (erreurs.length) toast(erreurs[0], 'erreur')
}
// Sans SMTP : message ouvert dans la messagerie par défaut (Outlook, Mail…) par le système
async function mailto(d, x) {
  try {
    await api.ouvrirEmail(message(d, x))
    marquerEnvoye(x)
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function ouvrirTous(d, liste) {
  if (!liste.length) return toast("Personne n'a d'adresse e-mail : envoyez les liens par SMS ou copiez-les", 'erreur')
  for (const x of liste) {
    try {
      await api.ouvrirEmail(message(d, x))
      marquerEnvoye(x)
    } catch (e) {
      return toast(e.message, 'erreur')
    }
    await new Promise((r) => setTimeout(r, 600)) // laisser la messagerie ouvrir chaque fenêtre
  }
  toast(`${liste.length} message(s) ouverts dans votre messagerie : vérifiez-les et envoyez-les`, 'ok')
}
// Messagerie en ligne : destinataire, objet et texte à coller
async function copierMessage(d, x) {
  const m = message(d, x)
  await navigator.clipboard.writeText(`À : ${m.a}\nObjet : ${m.sujet}\n\n${m.corps}`)
  toast('Message copié (destinataire, objet, texte)', 'ok')
  marquerEnvoye(x)
}
function sms(d, x) {
  const tel = (personnes.trouver(x.pid)?.telephone || '').replace(/[^+\d]/g, '')
  const t = `Bonjour ${prenom(x.pid)}, peux-tu m'indiquer tes dispos ${fmtPeriode(d.du, d.au)} ? Réponse date par date ici : ${lienDispo(x.lien)}${identite.value.nom ? ' — ' + identite.value.nom : ''}`
  window.location.href = `sms:${tel}${/iPhone|Mac/.test(navigator.userAgent) ? '&' : '?'}body=${encodeURIComponent(t)}`
  marquerEnvoye(x)
}
async function copier(x) {
  await navigator.clipboard.writeText(lienDispo(x.lien))
  toast('Lien copié', 'ok')
  marquerEnvoye(x)
}
function marquerEnvoye(x) {
  if (x.envoye) return
  x.envoye = new Date().toISOString()
  demandesDispo.sauver()
}

// --- Confirmation aux personnes affectées (période de la demande) ---
const nomLieu = (id) => (id ? lieux.trouver(id)?.nom || '' : '')
const affectations = (d, x) => affectationsDeLaDemande(agregePlanning.sources, d, x)
// '' (rien d'affecté) | 'a-envoyer' | 'a-renvoyer' (affectations changées depuis) | 'envoyee'
function etatConfirmation(d, x) {
  const l = affectations(d, x)
  if (!l.length) return ''
  if (!x.confirme) return 'a-envoyer'
  return x.confirme.empreinte === empreinteAffectations(l) ? 'envoyee' : 'a-renvoyer'
}
const messageConfirmation = (d, x) => {
  const l = affectations(d, x)
  return { a: personnes.trouver(x.pid)?.email || '', sujet: sujetConfirmation(l, identite.value), corps: texteConfirmation({ prenom: prenom(x.pid), affectations: l, nomLieu, identite: identite.value }) }
}
// Envoi d'un message à une personne : SMTP, sinon messagerie par défaut, sans e-mail : texte copié
async function envoyerA(x, m, quoi) {
  if (!m.a) {
    await navigator.clipboard.writeText(m.corps)
    toast(`Pas d'e-mail sur sa fiche : texte ${quoi} copié (à envoyer par SMS…)`, 'ok')
  } else if (smtpPret.value) {
    const r = await api.envoyerEmails([m])
    const res = r.resultats?.[0]
    if (!res?.ok) {
      toast(res?.erreur || 'Envoi impossible', 'erreur')
      return false
    }
    toast(`Message ${quoi} envoyé à ${nom(x.pid)}`, 'ok')
  } else {
    await api.ouvrirEmail(m)
  }
  return true
}
const messageDeclin = (d, x) => ({ a: personnes.trouver(x.pid)?.email || '', sujet: sujetDeclin(d.du, d.au, identite.value), corps: texteDeclin({ prenom: prenom(x.pid), du: d.du, au: d.au, identite: identite.value }) })
// Décliner : seulement une personne qui a répondu « dispo » au moins une fois et n'est affectée à rien de la demande
const peutDecliner = (d, x) => !x.decline && !affectations(d, x).length && Object.values(x.reponse?.jours || {}).includes('oui')
async function decliner(d, x) {
  try {
    if (!(await envoyerA(x, messageDeclin(d, x), 'de déclin'))) return
    x.decline = { le: new Date().toISOString() }
    await demandesDispo.sauver()
  } catch (e) {
    toast(e.message, 'erreur')
  }
}
async function confirmer(d, x) {
  const m = messageConfirmation(d, x)
  try {
    if (!(await envoyerA(x, m, 'de confirmation'))) return
    x.confirme = { le: new Date().toISOString(), empreinte: empreinteAffectations(affectations(d, x)) }
    await demandesDispo.sauver()
  } catch (e) {
    toast(e.message, 'erreur')
  }
}

// --- Demandes en cours ---
const demandes = computed(() => [...demandesDispo.etat.doc.items].sort((a, b) => Number(!!a.close) - Number(!!b.close) || (b.cree || '').localeCompare(a.cree || '')))
const joursDe = (d) => [...new Set((d.personnes || []).flatMap((x) => x.dates.map((j) => j.jour)))].sort()
const cellule = (x, jour) => {
  if (!x.dates.some((j) => j.jour === jour)) return ''
  return x.reponse?.jours?.[jour] || (x.envoye ? 'attente' : 'nonenvoye')
}
const ouverte = ref('')
const releve = ref(false)
async function relever() {
  releve.value = true
  try {
    const n = await releverReponsesDispo({ forcer: true })
    if (!n) toast('Pas de nouvelle réponse')
  } catch (e) {
    toast(e.message, 'erreur')
  } finally {
    releve.value = false
  }
}
async function clore(d) {
  if (!confirm('Clore cette demande ? Les liens ne fonctionneront plus ; les réponses reçues restent dans RG.')) return
  for (const x of d.personnes || []) await supprimerDemandeDispo(x.lien).catch(() => {}) // au mieux : déjà effacée ou hors ligne
  d.close = true
  await demandesDispo.sauver()
}
async function supprimer(d) {
  if (!d.close) for (const x of d.personnes || []) await supprimerDemandeDispo(x.lien).catch(() => {}) // au mieux
  await demandesDispo.supprimer(d.id, 'Demande de disponibilités supprimée')
}

// --- Affectation : une personne sur toute la plage où elle est dispo ---
// Par demande ouverte, les personnes qui ont répondu « dispo » à au moins une date, avec les postes
// encore libres qu'on peut leur donner (ciblesAffectation) : un seul bouton pour tout affecter.
const aAffecter = computed(() => {
  if (!pret.value) return []
  const out = []
  for (const d of demandesDispo.etat.doc.items) {
    if (d.close) continue
    for (const x of d.personnes || []) {
      const oui = (x.postes || []).filter((p) => x.reponse?.jours?.[p.jour] === 'oui')
      if (!oui.length || x.decline) continue
      const cibles = ciblesAffectation(agregePlanning.sources, x)
      // Un bouton par jour : postes proposés ce jour-là et événements à affecter
      const jours = [...new Set(oui.map((p) => p.jour))].sort().map((jour) => ({
        jour, postes: oui.filter((p) => p.jour === jour), cibles: cibles.filter((c) => c.jour === jour),
        tenu: affectationsPersonne(agregePlanning.sources, x.pid, jour, jour).length > 0,
      }))
      out.push({ d, x, jours })
    }
  }
  return out
})
async function affecterJour(r, j) {
  const { d, x } = r
  const cibles = j.cibles
  if (!cibles.length) return
  let n = 0
  const ajoutes = []
  for (const sCle of [...new Set(cibles.map((c) => c.sCle))]) {
    const col = planningDe(sCle)
    if (!col.etat.charge) await col.charger()
    for (const c of cibles.filter((y) => y.sCle === sCle)) {
      const e = col.trouver(c.eId)
      const poste = e?.postes?.find((p) => p.id === c.posteId && !p.personneId) || e?.postes?.find((p) => !p.personneId && p.fonction === c.fonction)
      if (!poste || e.postes.some((p) => p.personneId === x.pid)) continue
      affecter(e, poste, x.pid)
      n++
    }
    await col.sauver()
    synchroniserAgrege(sCle, col.etat.doc.items)
    // Personnel embauché : ajouté à l'équipe du projet s'il n'y est pas
    const eq = equipeDe(sCle)
    if (!eq.etat.charge) await eq.charger()
    if (!eq.etat.doc.items.some((a) => a.personneId === x.pid)) {
      await eq.ajouter({ id: nouvelId('aff'), personneId: x.pid, fonction: cibles.find((c) => c.sCle === sCle).fonction, debut: '', fin: '', contrat: 'a_faire', dpae: false, dpaeDate: '', cachets: [], notes: '' })
      ajoutes.push(cibles.find((c) => c.sCle === sCle).sNom)
    }
  }
  if (!n) return toast('Ces postes ont changé entre-temps : rien à affecter', 'erreur')
  toast(`${nom(x.pid)} affecté·e le ${fmtJour(j.jour)} (${n} événement${n > 1 ? 's' : ''})${ajoutes.length ? ` ; ajouté·e à l'équipe de ${ajoutes.join(', ')} (contrat et DPAE à faire)` : ''}`, 'ok', { label: '✉︎ Confirmer', fn: () => confirmer(d, x) })
}
</script>

<template>
  <div class="disponibilites">
    <div class="entete">
      <div>
        <h1>Disponibilités</h1>
        <p class="muted small">Demandez leurs disponibilités aux intermittent·es dont le métier correspond aux postes à pourvoir, recevez leurs réponses date par date, puis affectez.</p>
      </div>
      <button v-if="relaisActif()" class="btn" :disabled="releve" @click="relever">⟳ Relever les réponses</button>
    </div>

    <div v-if="pret && !relaisActif()" class="panneau avert">
      Les personnes répondent sur une page de votre <b>synchronisation en ligne</b> (index.php sur votre hébergement) : activez-la d'abord dans
      <router-link to="/parametres#relais">Paramètres → Synchronisation en ligne</router-link>.
    </div>
    <div v-else-if="serveurAncien" class="panneau avert">
      Votre index.php est ancien (version {{ relais.versionServeur }}) : téléchargez le nouveau dans Paramètres → Synchronisation en ligne et redéposez-le sur l'hébergement pour activer les pages de réponse.
    </div>

    <section class="panneau">
      <h2>Nouvelle demande</h2>
      <div class="grille">
        <label class="champ"><span>Du</span><input v-model="f.du" type="date" /></label>
        <label class="champ"><span>Au</span><input v-model="f.au" type="date" :min="f.du" /></label>
        <label class="champ"><span>Réponse souhaitée avant le</span><input v-model="f.limite" type="date" /></label>
      </div>
      <p v-if="!besoins.length" class="muted">Aucun poste à pourvoir sur cette période (projets actifs). Les postes se créent dans le planning : événement → « Postes à pourvoir ».</p>
      <template v-else>
        <p class="besoins">
          <b>À pourvoir :</b>
          <span v-for="x in resumeBesoins" :key="x.fonction" class="puce-besoin">{{ x.fonction }} · {{ x.postes }} poste{{ x.postes > 1 ? 's' : '' }} sur {{ x.jours.size }} jour{{ x.jours.size > 1 ? 's' : '' }}</span>
        </p>
        <table class="liste personnes">
          <tbody>
            <tr v-for="x in selection" :key="x.p.id" :class="{ exclu: !estCoche(x) }">
              <td class="case"><input type="checkbox" :checked="estCoche(x)" :disabled="!x.choisis.length" @change="basculer(x)" /></td>
              <td>
                <b>{{ nomComplet(x.p) }}</b>
                <span v-if="!x.auto" class="small muted"> (ajouté·e)</span>
                <span v-if="x.prioritaire" class="small prio" :title="`Pas retenu·e le ${new Date(x.prioritaire).toLocaleDateString('fr-FR')} : priorité promise`"> ★ prioritaire</span>
                <span v-if="x.deja" class="small muted"> · déjà sollicité·e</span>
                <div class="small muted">{{ x.fonctions.join(', ') }}</div>
              </td>
              <td class="postes-proposes">
                <button v-for="y in x.postes" :key="y.cle" type="button" class="puce-poste" :class="{ choisi: !retires.has(x.p.id + '|' + y.cle) }" :title="`${y.projet} — cliquer pour ${retires.has(x.p.id + '|' + y.cle) ? 'proposer' : 'ne pas proposer'} ce poste`" @click="basculerPoste(x, y)">
                  {{ fmtJour(y.jour) }} · {{ y.nb > 1 ? y.nb + ' × ' : '' }}{{ y.fonction }} {{ horairesPoste(y) }}
                </button>
                <span v-if="!x.postes.length" class="small muted">déjà prise sur ces horaires</span>
              </td>
              <td class="small">
                <span v-if="x.p.email">{{ x.p.email }}</span>
                <span v-else class="alerte-txt">pas d'e-mail : lien par SMS ou à copier</span>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!selection.length" class="muted small">Aucun·e intermittent·e libre sur ces horaires n'a ces métiers (fiche personne : statut Intermittent·e et métiers). Ajoutez quelqu'un à la main ci-dessous.</p>
        <div class="ajout-personne">
          <select v-model="aAjouter" aria-label="Ajouter une personne" @change="ajouter">
            <option value="">+ Ajouter une personne du répertoire…</option>
            <option v-for="p in ajoutables" :key="p.id" :value="p.id">{{ nomComplet(p) }}{{ (p.metiers || []).length ? ' — ' + p.metiers.join(', ') : '' }}</option>
          </select>
        </div>
        <label class="champ large"><span>Message</span><textarea v-model="f.message" rows="3" @input="messageModifie = true"></textarea></label>
        <details v-if="apercu" class="apercu">
          <summary class="small">Aperçu de l'e-mail ({{ nomComplet(choisis[0].p) }})</summary>
          <pre>{{ apercu }}</pre>
        </details>
        <div class="actions-envoi">
          <button v-if="smtpPret" class="btn primaire" :disabled="!choisis.length || envoiEnCours || !relaisActif()" @click="creerDemande('envoyer')">✉︎ Envoyer les e-mails ({{ choisis.length }})</button>
          <button v-if="!smtpPret" class="btn primaire" :disabled="!choisis.length || envoiEnCours || !relaisActif()" @click="creerDemande('ouvrir')">✉︎ Ouvrir les e-mails dans ma messagerie ({{ choisis.length }})</button>
          <button class="btn" :disabled="!choisis.length || envoiEnCours || !relaisActif()" @click="creerDemande('liens')">Créer les liens sans envoyer</button>
          <span v-if="envoiEnCours" class="small muted">Envoi en cours…</span>
        </div>
        <p class="small muted">
          Chaque personne reçoit un lien personnel vers une page où elle répond « disponible / pas disponible » pour chaque date. Page et réponses sont chiffrées : votre hébergement ne voit ni les dates ni les noms.
          <template v-if="smtpPret"> Les e-mails partent de {{ smtp.reglages.expediteur }}.</template>
          <template v-else> Chaque message s'ouvre, déjà rempli, dans votre messagerie (Outlook, Mail…) : vérifiez-le et envoyez-le. Pour tout envoyer en un clic sans ouvrir les messages, réglez <router-link to="/parametres#emails">Paramètres → Envoi des e-mails</router-link>.</template>
        </p>
      </template>
    </section>

    <section v-if="aAffecter.length" class="panneau">
      <h2>Disponibles à affecter</h2>
      <p class="small muted">Personnes qui ont répondu « disponible » : un bouton <b>Affecter</b> par jour les place sur tous les événements du poste proposé ce jour-là (convocation + équipe du projet), puis ✉︎ Confirmer.</p>
      <table class="liste">
        <tbody>
          <tr v-for="r in aAffecter" :key="r.d.id + r.x.pid">
            <td class="nowrap"><b>{{ nom(r.x.pid) }}</b><div v-if="r.x.reponse?.commentaire" class="small muted commentaire-aff">💬 {{ r.x.reponse.commentaire }}</div></td>
            <td>
              <div v-for="j in r.jours" :key="j.jour" class="jour-aff">
                <span class="small"><b>{{ fmtJour(j.jour) }}</b> · {{ j.postes.map((p) => p.fonction + ' ' + horairesPoste(p)).join(' ; ') }}</span>
                <button v-if="j.cibles.length" class="btn primaire mini" :title="j.cibles.map((c) => c.fonction + ' (' + c.sNom + ')').join('\n')" @click="affecterJour(r, j)">Affecter</button>
                <span v-else class="small" :class="j.tenu ? 'ok-txt' : 'muted'">{{ j.tenu ? '✓ affecté·e' : 'plus de poste libre' }}</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <section v-for="d in demandes" :key="d.id" class="panneau demande" :class="{ close: d.close }">
      <div class="titre-bloc">
        <h2>
          {{ fmtPeriode(d.du, d.au) }}
          <span class="small muted">· demandé le {{ new Date(d.cree).toLocaleDateString('fr-FR') }}<template v-if="d.limite"> · réponse avant le {{ fmtJour(d.limite) }}</template><template v-if="d.close"> · close</template></span>
        </h2>
        <div class="actions">
          <span class="small">{{ d.personnes.filter((x) => x.reponse).length }}/{{ d.personnes.length }} réponse(s)</span>
          <button v-if="!d.close" class="btn discret" @click="clore(d)">Clore</button>
          <button class="btn discret" @click="supprimer(d)">Supprimer</button>
        </div>
      </div>
      <div class="tableau-large">
        <table class="grille-dispo">
          <thead>
            <tr>
              <th></th>
              <th v-for="j in joursDe(d)" :key="j" class="jour">{{ fmtJour(j) }}</th>
              <th class="conf">Confirmation</th>
              <th v-if="!d.close"></th>
            </tr>
          </thead>
          <tbody>
            <template v-for="x in d.personnes" :key="x.pid">
              <tr>
                <td class="qui">
                  <b>{{ nom(x.pid) }}</b>
                  <div class="small muted">
                    <template v-if="x.reponse">{{ resumeReponse(x).oui }} dispo · {{ resumeReponse(x).non }} non<template v-if="resumeReponse(x).sans"> · {{ resumeReponse(x).sans }} sans réponse</template></template>
                    <template v-else-if="x.envoye">envoyé le {{ new Date(x.envoye).toLocaleDateString('fr-FR') }}, en attente</template>
                    <span v-else class="alerte-txt">pas encore envoyé</span>
                  </div>
                </td>
                <td v-for="j in joursDe(d)" :key="j" class="c" :class="cellule(x, j)" :title="x.dates.find((y) => y.jour === j)?.lignes.join('\n')">
                  {{ { oui: '✓', non: '✕', attente: '…', nonenvoye: '·' }[cellule(x, j)] || '' }}
                </td>
                <td class="conf nowrap">
                  <template v-if="etatConfirmation(d, x)">
                    <span v-if="etatConfirmation(d, x) === 'envoyee'" class="small ok-txt" :title="affectations(d, x).map((y) => fmtJour(y.jour) + ' ' + y.fonction).join(', ')">✓ le {{ new Date(x.confirme.le).toLocaleDateString('fr-FR') }}</span>
                    <button v-else class="btn mini" :class="{ primaire: etatConfirmation(d, x) === 'a-envoyer' }" :title="messageConfirmation(d, x).corps" @click="confirmer(d, x)">
                      ✉︎ {{ etatConfirmation(d, x) === 'a-renvoyer' ? 'Reconfirmer (modifié)' : `Confirmer (${affectations(d, x).length})` }}
                    </button>
                  </template>
                  <span v-else-if="x.decline" class="small muted" title="Prioritaire sur vos prochaines demandes">non retenu·e le {{ new Date(x.decline.le).toLocaleDateString('fr-FR') }} · ★</span>
                  <button v-else-if="peutDecliner(d, x)" class="btn discret mini" :title="messageDeclin(d, x).corps" @click="decliner(d, x)">Décliner</button>
                </td>
                <td v-if="!d.close" class="actions nowrap">
                  <button v-if="personnes.trouver(x.pid)?.email" class="btn discret mini" title="Ouvrir dans ma messagerie" @click="mailto(d, x)">✉︎</button>
                  <button v-if="smtpPret && personnes.trouver(x.pid)?.email" class="btn discret mini" :title="x.envoye ? 'Renvoyer l\'e-mail' : 'Envoyer l\'e-mail'" @click="envoyerMails(d, [x])">{{ x.envoye ? 'Renvoyer' : 'Envoyer' }}</button>
                  <button v-if="personnes.trouver(x.pid)?.email" class="btn discret mini" title="Copier destinataire, objet et texte (messagerie en ligne)" @click="copierMessage(d, x)">Copier</button>
                  <button v-if="personnes.trouver(x.pid)?.telephone" class="btn discret mini" title="SMS" @click="sms(d, x)">SMS</button>
                  <button class="btn discret mini" title="Copier le lien" @click="copier(x)">Lien</button>
                </td>
              </tr>
              <tr v-if="x.reponse?.commentaire" class="commentaire">
                <td :colspan="joursDe(d).length + 3" class="small">💬 {{ x.reponse.commentaire }}</td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <button v-if="ouverte !== d.id" class="btn discret small" @click="ouverte = d.id">Voir le détail des dates</button>
      <ul v-else class="small detail">
        <li v-for="j in joursDe(d)" :key="j"><b>{{ fmtJour(j) }}</b> : {{ [...new Set(d.personnes.flatMap((x) => x.dates.filter((y) => y.jour === j).flatMap((y) => y.lignes)))].join(' ; ') }}</li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.entete { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
.entete h1 { margin-bottom: 4px; }
.avert { border-color: #e7c07a; }
.besoins { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.puce-besoin { border: 1px solid var(--line); border-radius: 99px; padding: 2px 10px; font-size: 12.5px; }
.personnes td { vertical-align: top; }
.personnes td.case { width: 28px; }
.personnes td.case input { width: auto; }
.postes-proposes { display: flex; flex-wrap: wrap; gap: 5px; }
.puce-poste { border: 1px dashed var(--line); background: transparent; color: var(--muted); border-radius: 99px; padding: 2px 9px; font: inherit; font-size: 12px; cursor: pointer; text-decoration: line-through; }
.puce-poste.choisi { border-style: solid; background: var(--soft); color: var(--ink); text-decoration: none; }
tr.exclu { opacity: 0.5; }
.alerte-txt { color: var(--warn); }
.ajout-personne { margin: 10px 0; max-width: 460px; }
.apercu pre { white-space: pre-wrap; font: inherit; font-size: 13px; background: var(--soft); padding: 10px; border-radius: 8px; }
.actions-envoi { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 12px 0 6px; }
.titre-bloc { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.titre-bloc .actions { display: flex; gap: 8px; align-items: center; }
.demande.close { opacity: 0.75; }
.tableau-large { overflow-x: auto; }
.grille-dispo { border-collapse: collapse; margin: 8px 0; }
.grille-dispo th, .grille-dispo td { border-bottom: 1px solid var(--line); padding: 5px 8px; }
.grille-dispo th.jour { font-size: 12px; font-weight: 600; white-space: nowrap; }
.grille-dispo td.qui { min-width: 190px; }
.grille-dispo td.c { text-align: center; font-weight: 700; min-width: 52px; }
.c.oui { background: #e2f4e8; color: #2e7d4f; }
.c.non { background: #fbe9e7; color: var(--err); }
.c.attente, .c.nonenvoye { color: var(--muted); }
tr.commentaire td { border-bottom: 1px solid var(--line); color: var(--ink); padding-top: 0; }
.mini { font-size: 12.5px; padding: 3px 8px; }
.ok-txt { color: var(--ok); }
.grille-dispo .conf { text-align: left; font-size: 12px; }
.prio { color: var(--accent); font-weight: 600; }
.jour-aff { display: flex; gap: 10px; align-items: center; padding: 3px 0; }
.commentaire-aff { white-space: normal; max-width: 260px; }
.dispo-ligne { display: flex; gap: 8px; align-items: center; padding: 2px 0; }
.detail li { margin: 3px 0; }
@media (prefers-color-scheme: dark) {
  .c.oui { background: #1d3527; color: #8fd4a8; }
  .c.non { background: #3a1f1c; color: #f08a7e; }
}
</style>
