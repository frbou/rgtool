// Impression des plannings en A4 paysage (calendriers FullCalendar, frises).
// Une classe `impression-paysage` est posée sur <html> le temps de l'impression
// (règles dans style.css) ; tout est remis en place à `afterprint`.

// Safari ignore « @page size » : sans choix de Paysage dans la fenêtre d'impression, la page
// est en portrait (≈ 700 px CSS utiles). Les calendriers suivent la largeur de la page (style.css) ;
// une frise, en pixels par jour, est réduite pour tenir en portrait.
const LARGEUR_PAGE = 700
const HAUTEUR_GRILLE = 580 // px pour la grille horaire, sous le titre et les en-têtes

let enCours = false

// cible : contenu plus large que la page (frise), réduit pour tenir en largeur.
export function imprimerPaysage({ cible = null, apres = null } = {}) {
  if (enCours) return
  enCours = true
  const page = document.createElement('style')
  page.textContent = '@page { size: A4 landscape; margin: 8mm; }'
  document.head.appendChild(page)
  const html = document.documentElement
  html.classList.add('impression-paysage')
  let zoomAvant = null
  if (cible) {
    zoomAvant = cible.style.zoom
    const l = cible.scrollWidth
    if (l > LARGEUR_PAGE) cible.style.zoom = String(LARGEUR_PAGE / l)
  }
  const fin = () => {
    page.remove()
    html.classList.remove('impression-paysage')
    if (cible) cible.style.zoom = zoomAvant || ''
    apres?.()
    enCours = false
  }
  window.addEventListener('afterprint', fin, { once: true })
  // Deux images pour laisser le calendrier se redessiner avant l'impression
  requestAnimationFrame(() => requestAnimationFrame(() => window.print()))
}

const heureDe = (t) => {
  const [h, m] = String(t).split(':').map(Number)
  return h + (m || 0) / 60
}
const hhmm = (h) => `${String(h).padStart(2, '0')}:00:00`

// Calendrier FullCalendar : en vue Semaine / Jour, la grille horaire est
// resserrée sur les heures des événements affichés et ses lignes réduites
// pour tenir sur une page.
export function imprimerCalendrier(api) {
  const vue = api.view
  const html = document.documentElement
  if (!vue.type.startsWith('timeGrid')) {
    // Vue Mois : tous les événements du jour, sans « +3 en plus »
    const max0 = api.getOption('dayMaxEvents')
    if (vue.type.startsWith('dayGrid') && max0) api.setOption('dayMaxEvents', false)
    return imprimerPaysage({ apres: () => max0 && api.setOption('dayMaxEvents', max0) })
  }
  const min0 = api.getOption('slotMinTime')
  const max0 = api.getOption('slotMaxTime')
  const etirer0 = api.getOption('expandRows')
  let lo = Infinity
  let hi = -Infinity
  for (const e of api.getEvents()) {
    if (e.allDay || !e.start || e.display === 'background') continue
    const fin = e.end || new Date(e.start.getTime() + 3600000)
    if (fin <= vue.activeStart || e.start >= vue.activeEnd) continue
    const jour = new Date(e.start)
    jour.setHours(0, 0, 0, 0)
    lo = Math.min(lo, (e.start - jour) / 3600000)
    hi = Math.max(hi, (fin - jour) / 3600000)
  }
  if (!(hi > lo)) {
    lo = 8
    hi = 20
  }
  lo = Math.max(heureDe(min0), Math.floor(lo))
  hi = Math.min(heureDe(max0), Math.max(Math.ceil(hi), lo + 2))
  const lignes = (hi - lo) * 2 // créneaux d'une demi-heure
  html.style.setProperty('--creneau-impression', Math.max(9, Math.min(22, Math.floor(HAUTEUR_GRILLE / lignes))) + 'px')
  html.classList.add('impression-grille')
  api.setOption('expandRows', false) // sinon la grille garde la hauteur de l'écran
  api.setOption('slotMinTime', hhmm(lo))
  api.setOption('slotMaxTime', hhmm(hi))
  api.updateSize()
  imprimerPaysage({
    apres: () => {
      html.classList.remove('impression-grille')
      html.style.removeProperty('--creneau-impression')
      api.setOption('expandRows', etirer0)
      api.setOption('slotMinTime', min0)
      api.setOption('slotMaxTime', max0)
      api.updateSize()
    },
  })
}
