import { onMounted, onUnmounted } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

// Protège un formulaire : avertit avant de quitter la page avec des
// modifications non enregistrées, et enregistre avec Cmd+S / Ctrl+S.
export function garderModifications(modifie, enregistrer) {
  onBeforeRouteLeave(() => !modifie.value || confirm('Des modifications ne sont pas enregistrées. Quitter quand même ?'))
  const avantFermeture = (e) => {
    if (modifie.value) {
      e.preventDefault()
      e.returnValue = ''
    }
  }
  const raccourci = (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault()
      if (modifie.value) enregistrer()
    }
  }
  onMounted(() => {
    window.addEventListener('beforeunload', avantFermeture)
    window.addEventListener('keydown', raccourci)
  })
  onUnmounted(() => {
    window.removeEventListener('beforeunload', avantFermeture)
    window.removeEventListener('keydown', raccourci)
  })
}
