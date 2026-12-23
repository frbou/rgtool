<script setup>
import { soutien } from '../soutien.js'
import { computed, ref, onMounted, onUpdated } from 'vue'
import { state } from '../state.js'
import { nomComplet, personnes, fmtDuree, resumeErp, effectifScene } from '../annuaire.js'
import { fmtHeureCourt, fmtFinCourt, nomLieuEvenement } from '../planning.js'
import { estRegieGenerale } from '../feuilles.js'

// Rendu imprimable (A4) d'une feuille de route construite par construireFeuille().
const props = defineProps({ f: Object, projet: Object, du: String, au: String, version: Object })

const id = computed(() => state.config.identite || {})
const fmtJour = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
const fmtCourt = (iso) => new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
const periode = computed(() => {
  const o = { day: 'numeric', month: 'long', year: 'numeric' }
  const d = new Date(props.du + 'T12:00').toLocaleDateString('fr-FR', o)
  const a = new Date(props.au + 'T12:00').toLocaleDateString('fr-FR', o)
  return props.du === props.au ? d : `du ${d} au ${a}`
})
const hm = (h) => {
  if (!h) return ''
  const [H, M] = h.split(':')
  return M === '00' ? `${Number(H)} h` : `${Number(H)} h ${M}`
}
const nom = (pid) => nomComplet(personnes.trouver(pid))
const fin = (e) => fmtFinCourt(e.debut, e.fin)
const lieuNom = (lid) => props.f.lieux.find((l) => l.id === lid)?.nom || ''
const representation = (e) => e.type === 'Représentation'
// Durée, jauge, public d'un spectacle
const infosSpectacle = (sp) =>
  [
    sp.duree ? `Durée ${fmtDuree(sp.duree)}${sp.entracte ? ` + entracte ${sp.entracte} min` : ''}` : '',
    sp.jauge ? `jauge ${sp.jauge}` : '',
    [sp.publicCible, sp.ageMin ? `dès ${sp.ageMin} ans` : ''].filter(Boolean).join(' '),
  ].filter(Boolean)
// Une feuille = une page A4 : zone imprimable 190 × 277 mm (@page margin 10 mm, style.css).
// Si le contenu dépasse, il est réduit pour tenir sur la page, à l'écran comme à l'impression.
// Réduction par transform: scale (Safari ignore « zoom » à l'impression) : le contenu est mis
// en page sur une largeur 1/z (moins de retours à la ligne), réduit, et son cadre prend la
// hauteur réduite. S'il ne tient pas même à ZOOM_MIN, il reste à 100 % sur plusieurs pages
// (un contenu transformé ne se coupe pas entre deux pages).
// 277 mm moins une marge : Safari imprime ~5 % plus haut que ce qu'il affiche à l'écran
const HAUTEUR_PAGE_MM = 256
const ZOOM_MIN = 0.5
const PX_PAR_MM = 96 / 25.4
const cadre = ref(null)
const corps = ref(null)
const zoom = ref(1)
const tropLong = ref(false)
function appliquer(el, z) {
  el.style.width = z < 1 ? `${100 / z}%` : ''
  el.style.transform = z < 1 ? `scale(${z})` : ''
}
function ajuster() {
  const el = corps.value
  if (!el || !cadre.value) return
  // Hauteur réduite à l'échelle z (sans ce qui n'est pas imprimé : lignes « à renseigner »…)
  const hauteur = (z) => {
    appliquer(el, z)
    return (el.offsetHeight * z) / PX_PAR_MM
  }
  el.classList.add('mesure')
  let z = 1
  let trop = false
  if (hauteur(1) > HAUTEUR_PAGE_MM) {
    if (hauteur(ZOOM_MIN) > HAUTEUR_PAGE_MM) trop = true
    else {
      // Plus grand z qui tient (dichotomie)
      let bas = ZOOM_MIN
      let haut = 1
      for (let i = 0; i < 7; i++) {
        const m = (bas + haut) / 2
        if (hauteur(m) <= HAUTEUR_PAGE_MM) bas = m
        else haut = m
      }
      z = Math.floor(bas * 100) / 100
    }
  }
  // Hauteur du cadre = hauteur imprimée (sans les éléments non imprimés, qui débordent à l'écran)
  appliquer(el, z)
  cadre.value.style.height = z < 1 ? `${el.offsetHeight * z}px` : ''
  el.classList.remove('mesure')
  if (zoom.value !== z) zoom.value = z
  if (tropLong.value !== trop) tropLong.value = trop
}
onMounted(ajuster)
onUpdated(ajuster)
const dateEdition = computed(() => (props.version?.date ? new Date(props.version.date).toLocaleDateString('fr-FR') : new Date().toLocaleDateString('fr-FR')))
</script>

<template>
  <article class="feuille">
    <div v-if="zoom < 1" class="reduite no-print">Réduite à {{ Math.round(zoom * 100) }} % pour tenir sur une page</div>
    <div v-else-if="tropLong" class="reduite no-print">Trop chargée pour une page, même réduite : imprimée sur plusieurs pages</div>
    <div ref="cadre" class="cadre-feuille">
    <div ref="corps" class="corps-feuille">
    <header class="top">
      <div class="logo">
        <img v-if="id.logo" :src="id.logo" alt="" @load="ajuster" />
        <div v-else class="mark">{{ id.initiales || 'RG' }}</div>
        <div class="who">
          <b>{{ id.nom }}</b><br />{{ id.fonction }}
          <template v-if="id.telephone || id.email"><br />{{ [id.telephone, id.email].filter(Boolean).join(' · ') }}</template>
        </div>
      </div>
      <div class="doc-title">
        <div class="kind">Feuille de route · {{ f.titre }}</div>
        <h1>{{ projet.nom }}</h1>
        <div v-if="f.entete.length" class="spectacle-entete">{{ f.entete.join(' · ') }}</div>
        <div class="dates">{{ periode }}</div>
      </div>
    </header>

    <div v-if="f.personne" class="pour">
      <div>Établie pour<br /><b>{{ nomComplet(f.personne) }}</b><template v-if="f.fonction"> — {{ f.fonction }}</template></div>
      <div v-if="f.premiere" class="droite">
        Première convocation<br /><b>{{ fmtCourt(f.premiere.debut.slice(0, 10)) }}, {{ fmtHeureCourt(f.premiere.debut) }}</b>
        <template v-if="f.premiere.lieuId"> — {{ lieuNom(f.premiere.lieuId) }}</template>
      </div>
    </div>

    <div v-if="f.structure" class="pour">
      <div>Établie pour<br /><b>{{ f.structure.nom }}</b> — {{ f.membres.length }} personne(s)<template v-if="effectifScene(null, f.structure)"> · {{ effectifScene(null, f.structure) }} sur scène</template></div>
      <div v-if="f.premiere" class="droite">
        Première convocation<br /><b>{{ fmtCourt(f.premiere.debut.slice(0, 10)) }}, {{ fmtHeureCourt(f.premiere.debut) }}</b>
        <template v-if="f.premiere.lieuId"> — {{ lieuNom(f.premiere.lieuId) }}</template>
      </div>
    </div>

    <template v-if="f.structure && f.membresDetail.length">
      <h2>{{ f.structure.nom }}</h2>
      <table>
        <thead><tr><th>Nom</th><th>Rôle</th><th>Téléphone</th></tr></thead>
        <tbody>
          <tr v-for="x in f.membresDetail" :key="x.p.id"><td>{{ nomComplet(x.p) }}</td><td>{{ x.role }}</td><td class="nowrap">{{ x.p.telephone }}</td></tr>
        </tbody>
      </table>
    </template>

    <p v-if="f.notes" class="note-gen">{{ f.notes }}</p>

    <!-- Lieu et spectacle : fiches compactes, côte à côte quand il y en a un de chaque -->
    <div v-if="f.lieux.length || f.spectacles.length" class="infos-haut" :class="{ cote: f.lieux.length === 1 && f.spectacles.length === 1 }">
      <section v-if="f.lieux.length">
        <h2>{{ f.lieux.length > 1 ? 'Lieux' : 'Lieu' }}</h2>
        <div class="liste" :class="{ plusieurs: f.lieux.length > 1 }">
          <div v-for="l in f.lieux" :key="l.id" class="fiche">
            <p><b>{{ l.nom }}</b><template v-if="l.adresse || l.codePostal || l.ville"> — {{ [l.adresse, [l.codePostal, l.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ') }}</template></p>
            <p v-if="resumeErp(l.erp)" class="muted">{{ resumeErp(l.erp) }}<template v-if="l.erp.effectif"> · effectif {{ l.erp.effectif }}</template></p>
            <p v-if="l.acces" class="muted pre"><b>Accès :</b> {{ l.acces }}</p>
            <p v-if="f.afficherQuai && l.quai" class="muted pre"><b>Quai / décor :</b> {{ l.quai }}</p>
            <p v-for="(c, i) in l.contacts" :key="i" class="contact">
              {{ c.nom }}<template v-if="c.fonction"> ({{ c.fonction }})</template><span v-if="c.telephone || c.email" class="muted"> · {{ [c.telephone, c.email].filter(Boolean).join(' · ') }}</span>
            </p>
          </div>
        </div>
      </section>
      <section v-if="f.spectacles.length">
        <h2>{{ f.spectacles.length > 1 ? 'Spectacles' : 'Spectacle' }}</h2>
        <div class="liste" :class="{ plusieurs: f.spectacles.length > 1 }">
          <div v-for="x in f.spectacles" :key="x.sp.id" class="fiche">
            <p><b>« {{ x.sp.titre }} »</b> — {{ x.st.nom }}<template v-if="x.sp.genre"> · {{ x.sp.genre }}</template></p>
            <p v-if="effectifScene(x.sp, x.st) || infosSpectacle(x.sp).length">
              <b v-if="effectifScene(x.sp, x.st)">{{ effectifScene(x.sp, x.st) }} personnes sur scène</b><template v-if="effectifScene(x.sp, x.st) && infosSpectacle(x.sp).length"> · </template>{{ infosSpectacle(x.sp).join(' · ') }}
            </p>
            <template v-if="f.afficherQuai">
              <p v-if="x.sp.plateau?.ouverture || x.sp.plateau?.profondeur || x.sp.montage?.heures || x.sp.montage?.demontage" class="muted">
                <template v-if="x.sp.plateau?.ouverture || x.sp.plateau?.profondeur">Plateau {{ [x.sp.plateau.ouverture, x.sp.plateau.profondeur].filter(Boolean).join(' × ') }} m<template v-if="x.sp.plateau.hauteur">, h. {{ x.sp.plateau.hauteur }} m</template></template>
                <template v-if="x.sp.montage?.heures"> · montage {{ x.sp.montage.heures }} h</template><template v-if="x.sp.montage?.demontage"> · démontage {{ x.sp.montage.demontage }} h</template><template v-if="x.sp.montage?.services"> · {{ x.sp.montage.services }}</template>
              </p>
              <p v-if="x.sp.besoinsTech" class="muted pre">{{ x.sp.besoinsTech }}</p>
            </template>
          </div>
        </div>
      </section>
    </div>

    <section class="deroule">
    <h2>Déroulé</h2>
    <p v-if="!f.jours.length" class="muted">Aucun événement sur cette période.</p>
    <div v-for="j in f.jours" :key="j.date" class="jour">
      <h3 class="cap">{{ fmtJour(j.date) }}</h3>
      <table>
        <thead><tr><th class="h">Horaire</th><th>Quoi</th><th>Où</th><th v-if="f.variante !== 'nominative'">Qui</th></tr></thead>
        <tbody>
          <tr v-for="e in j.evts" :key="e.id" :class="{ show: representation(e) }">
            <td class="h">{{ fmtHeureCourt(e.debut) }} – {{ fin(e) }}</td>
            <td><b v-if="representation(e)">{{ e.titre }}</b><template v-else>{{ e.titre }}</template><div v-if="e.notes" class="muted small pre">{{ e.notes }}</div></td>
            <td>{{ nomLieuEvenement(e) }}</td>
            <td v-if="f.variante !== 'nominative'">{{ f.qui(e) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    </section>

    <template v-if="f.priseEnCharge?.length">
      <h2>VHR — prise en charge</h2>
      <table>
        <tbody>
          <tr v-for="x in f.priseEnCharge" :key="x.titre">
            <td v-if="f.priseEnCharge.length > 1"><b>{{ x.titre }}</b></td>
            <td v-for="p in x.postes" :key="p.lib"><span class="muted">{{ p.lib }} :</span> {{ p.charge }}</td>
          </tr>
        </tbody>
      </table>
    </template>

    <template v-if="f.transports.length">
      <h2>Voyage</h2>
      <table>
        <thead><tr><th class="h">Départ</th><th>Trajet</th><th>Véhicule</th><th>Conducteur</th><th v-if="f.variante !== 'nominative'">Passagers</th></tr></thead>
        <tbody>
          <tr v-for="t in f.transports" :key="t.id">
            <td class="h">{{ t.date ? fmtCourt(t.date) : '' }} {{ hm(t.heureDepart) }}</td>
            <td>{{ t.depart }} → {{ t.arrivee }}<span v-if="t.heureArrivee" class="muted"> (arr. {{ hm(t.heureArrivee) }})</span><div v-if="t.notes" class="muted small">{{ t.notes }}</div></td>
            <td>{{ [t.mode, t.vehicule, t.reference].filter(Boolean).join(' · ') }}</td>
            <td>{{ t.conducteurId ? nom(t.conducteurId) : '' }}</td>
            <td v-if="f.variante !== 'nominative'" class="small">{{ (t.passagers || []).map(nom).join(', ') }}</td>
          </tr>
        </tbody>
      </table>
    </template>

    <template v-if="f.hebergements.length">
      <h2>Hébergement</h2>
      <div class="grid2">
        <div v-for="h in f.hebergements" :key="h.id" class="card">
          <h3>{{ h.nom }}</h3>
          <p>{{ h.adresse }}<template v-if="h.telephone"><br />{{ h.telephone }}</template></p>
          <p class="muted">
            {{ h.arrivee ? fmtCourt(h.arrivee) : '' }} → {{ h.depart ? fmtCourt(h.depart) : '' }} · {{ h.nuits }} nuit(s)<template v-if="h.reference"> · résa {{ h.reference }}</template>
          </p>
          <p v-if="h.petitDejeuner" class="muted">{{ h.petitDejeuner }}</p>
          <p v-for="c in h.chambres" :key="c.id" class="chambre">
            <template v-if="f.variante === 'nominative'">Votre chambre : {{ c.type }}<template v-if="c.occupants.length > 1">, avec {{ c.occupants.filter((x) => x !== f.personne.id).map(nom).join(', ') }}</template></template>
            <template v-else><span class="muted">{{ c.type }}</span> {{ c.occupants.map(nom).join(', ') }}</template>
          </p>
        </div>
      </div>
    </template>

    <template v-if="f.repas.length">
      <h2>Restauration</h2>
      <table>
        <thead><tr><th class="h">Quand</th><th>Repas</th><th>Où</th><th v-if="f.variante !== 'nominative'">Couverts</th></tr></thead>
        <tbody>
          <tr v-for="r in f.repas" :key="r.e.id">
            <td class="h">{{ fmtCourt(r.e.debut.slice(0, 10)) }} {{ fmtHeureCourt(r.e.debut) }}</td>
            <td>{{ r.e.titre }}<div v-if="r.e.notes" class="muted small">{{ r.e.notes }}</div></td>
            <td>{{ nomLieuEvenement(r.e) }}</td>
            <td v-if="f.variante !== 'nominative'">
              {{ r.couverts }}<span v-if="Object.keys(r.regimes).length" class="muted"> (dont {{ Object.entries(r.regimes).map(([k, n]) => n + ' ' + k).join(', ') }})</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="f.variante === 'nominative' && f.personne.regimeAlimentaire" class="muted small">Régime signalé : {{ f.personne.regimeAlimentaire }}</p>
    </template>

    <template v-if="f.structure && (f.structure.accueil?.loges || f.structure.accueil?.catering || f.structure.accueil?.besoins)">
      <h2>Besoins d'accueil</h2>
      <div class="grid2">
        <div v-if="f.structure.accueil.loges" class="card"><h3>Loges</h3><p class="pre">{{ f.structure.accueil.loges }}</p></div>
        <div v-if="f.structure.accueil.catering" class="card"><h3>Catering</h3><p class="pre">{{ f.structure.accueil.catering }}</p></div>
        <div v-if="f.structure.accueil.besoins" class="card"><h3>Autres besoins</h3><p class="pre">{{ f.structure.accueil.besoins }}</p></div>
      </div>
    </template>

    <template v-if="f.infosTechniques">
      <h2>Infos techniques</h2>
      <p class="pre">{{ f.infosTechniques }}</p>
    </template>
    <template v-if="f.infosArtistiques">
      <h2>Infos artistiques</h2>
      <p class="pre">{{ f.infosArtistiques }}</p>
    </template>

    <template v-if="f.accueillis.length">
      <h2>Compagnies accueillies</h2>
      <div :class="{ grid2: f.accueillis.length > 1 }">
      <table v-for="c in f.accueillis" :key="c.nom" class="equipe cie">
        <thead><tr><th>{{ c.nom }}</th><th>Rôle</th><th v-if="f.telEquipe">Téléphone</th></tr></thead>
        <tbody>
          <tr v-for="x in c.personnes" :key="x.p.id"><td>{{ nomComplet(x.p) }}</td><td>{{ x.a.fonction }}</td><td v-if="f.telEquipe" class="nowrap">{{ x.p.telephone }}</td></tr>
        </tbody>
      </table>
      </div>
    </template>

    <template v-if="f.equipe.length">
    <h2>Équipe</h2>
    <table class="equipe">
      <thead><tr><th>Nom</th><th>Fonction</th><th>Téléphone</th></tr></thead>
      <tbody>
        <tr v-for="x in f.equipe" :key="x.a.id" :class="{ moi: (f.personne && x.p.id === f.personne.id) || f.membres.includes(x.p.id) }">
          <td>{{ nomComplet(x.p) }}</td><td>{{ x.fonction }}</td><td v-if="f.telEquipe" class="nowrap">{{ x.p.telephone }}</td>
          <td v-else-if="estRegieGenerale(x.fonction)" class="nowrap">{{ x.p.telephone }}</td><td v-else></td>
        </tr>
      </tbody>
    </table>
    </template>

    <section v-if="f.compagnies.length" :class="{ 'no-print': f.compagnies.every((c) => c.lignes.every((l) => l.manque)) }">
      <h2>{{ f.compagnies.length > 1 ? 'Contacts des compagnies' : 'Contacts de la compagnie' }}</h2>
      <table class="contacts-cie">
        <thead><tr><th v-if="f.compagnies.length > 1">Compagnie</th><th>Fonction</th><th>Nom</th><th>Téléphone</th><th>E-mail</th></tr></thead>
        <tbody>
          <template v-for="c in f.compagnies" :key="c.id">
            <tr v-for="(l, i) in c.lignes" :key="c.id + i" :class="{ 'no-print': l.manque }">
              <td v-if="f.compagnies.length > 1"><b v-if="i === 0">{{ c.nom }}</b></td>
              <td>{{ l.libelle }}</td>
              <template v-if="l.manque"><td colspan="3" class="muted">à renseigner dans la fiche de la compagnie (fonctions de préparation d'un membre) — non imprimé</td></template>
              <template v-else><td>{{ l.nom }}</td><td class="nowrap">{{ l.telephone }}</td><td>{{ l.email }}</td></template>
            </tr>
          </template>
        </tbody>
      </table>
    </section>

    <footer class="pied">
      <span>{{ projet.nom }} · feuille de route {{ f.titre.toLowerCase() }}<template v-if="f.personne"> · {{ nomComplet(f.personne) }}</template><template v-if="f.structure"> · {{ f.structure.nom }}</template></span>
      <span>Version {{ version?.numero || 1 }} du {{ dateEdition }}<template v-if="!soutien.actif"> · Réalisé avec RGtool</template></span>
    </footer>
    </div>
    </div>
  </article>
</template>

<style scoped>
/* La feuille est toujours « papier » : couleurs fixes, indépendantes du thème. */
.feuille { --ink: #1b1d21; --muted: #5d6470; --line: #d9dde3; --soft: #f3f5f8; --accent: #b8452f; --accent-soft: #f8e9e5;
  color: var(--ink); background: #fff; width: 210mm; max-width: 100%; margin: 0 auto 24px; padding: 10mm; position: relative; min-height: 297mm; box-sizing: border-box; box-shadow: 0 2px 12px rgba(0, 0, 0, 0.15);
  font: 9.5pt/1.35 -apple-system, 'Helvetica Neue', Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8mm; border-bottom: 2px solid var(--ink); padding-bottom: 3.5mm; margin-bottom: 4mm; }
.logo { display: flex; gap: 3mm; align-items: center; }
.logo img { max-height: 16mm; max-width: 40mm; object-fit: contain; }
.mark { width: 13mm; height: 13mm; border-radius: 2mm; background: var(--ink); color: #fff; display: grid; place-items: center; font-weight: 700; font-size: 13pt; }
.who { font-size: 8.5pt; color: var(--muted); line-height: 1.3; }
.who b { color: var(--ink); font-size: 10pt; }
.doc-title { text-align: right; }
.kind { font-size: 8pt; text-transform: uppercase; letter-spacing: 1.2px; color: var(--accent); font-weight: 700; }
h1 { margin: 1mm 0 0; font-size: 15pt; line-height: 1.15; }
.spectacle-entete { font-size: 11pt; font-weight: 600; margin-top: 0.8mm; }
.dates { color: var(--muted); margin-top: 1mm; }
.pour { background: var(--accent-soft); border-left: 3px solid var(--accent); padding: 2mm 4mm; margin-bottom: 3.5mm; display: flex; justify-content: space-between; gap: 6mm; }
.pour b { font-size: 11.5pt; }
.droite { text-align: right; }
.note-gen { background: var(--soft); padding: 3mm 4mm; border-radius: 2mm; white-space: pre-line; }
h2 { font-size: 10pt; margin: 3.5mm 0 1.5mm; padding-bottom: 1mm; border-bottom: 1px solid var(--line); text-transform: uppercase; letter-spacing: 0.8px; break-after: avoid; }
h3 { margin: 0 0 1.5mm; font-size: 10pt; }
.cap::first-letter { text-transform: uppercase; }
.infos-haut.cote { display: grid; grid-template-columns: 1fr 1fr; gap: 0 6mm; }
.infos-haut:not(.cote) .liste.plusieurs { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm 6mm; }
.fiche { font-size: 8.8pt; line-height: 1.3; }
.fiche p { margin: 0 0 0.4mm; }
.fiche .contact { margin-top: 0.6mm; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; }
.bloc + .bloc { margin-top: 2.5mm; }
.card { border: 1px solid var(--line); border-radius: 2mm; padding: 2mm 3.5mm; break-inside: avoid; }
.card { font-size: 8.8pt; line-height: 1.3; }
.card p { margin: 0 0 0.6mm; }
.muted { color: var(--muted); }
.small { font-size: 8.5pt; }
.pre { white-space: pre-line; }
.nowrap { white-space: nowrap; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 0.9mm 2mm; border-bottom: 1px solid var(--line); vertical-align: top; }
th { font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.6px; color: var(--muted); font-weight: 600; }
tr { break-inside: avoid; }
td.h, th.h { white-space: nowrap; width: 36mm; padding-right: 4mm; font-variant-numeric: tabular-nums; }
td.h { font-weight: 600; }
/* Déroulé : lignes alternées blanc / gris léger, représentations en rouge */
.jour tbody tr:nth-child(even) td { background: #f2f3f5; }
tr.show td, .jour tbody tr.show td { background: var(--accent-soft); }
tr.moi td { background: var(--soft); font-weight: 600; }
.jour { margin-top: 2mm; break-inside: avoid-page; }
.jour table { table-layout: fixed; }
.jour th:nth-child(3), .jour td:nth-child(3) { width: 28%; }
.jour th:nth-child(4), .jour td:nth-child(4) { width: 34mm; }
.cie + .cie { margin-top: 3mm; }
.grid2 > .cie + .cie { margin-top: 0; }
.chambre { border-top: 1px solid var(--line); padding-top: 1mm; }
.pied { margin-top: 5mm; padding-top: 2mm; border-top: 1px solid var(--line); font-size: 7.5pt; color: var(--muted); display: flex; justify-content: space-between; }
.cadre-feuille { overflow: visible; }
@media print { .cadre-feuille { overflow: hidden; } }
.corps-feuille { width: 100%; transform-origin: 0 0; }
.mesure .no-print { display: none !important; }
.reduite { position: absolute; top: 2mm; right: 10mm; font-size: 7.5pt; color: var(--muted); }
</style>
