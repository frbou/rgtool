import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import TableauDeBord from './views/TableauDeBord.vue'
import ProjetVue from './views/ProjetVue.vue'
import Parametres from './views/Parametres.vue'
import Taches from './views/Taches.vue'
import Annuaire from './views/Annuaire.vue'
import Contrats from './views/Contrats.vue'
import Disponibilites from './views/Disponibilites.vue'
import PersonneFiche from './views/PersonneFiche.vue'
import Lieux from './views/Lieux.vue'
import LieuFiche from './views/LieuFiche.vue'
import Planning from './views/Planning.vue'
import Aide from './views/Aide.vue'
import Outils from './views/Outils.vue'
import Materiel from './views/Materiel.vue'
import Parc from './views/Parc.vue'
import Heures from './views/Heures.vue'
import Notes from './views/Notes.vue'
import Bureau from './views/Bureau.vue'
import Agenda from './views/Agenda.vue'
import JourJ from './views/JourJ.vue'
import PlanningsSemaine from './views/PlanningsSemaine.vue'
import Structures from './views/Structures.vue'
import StructureFiche from './views/StructureFiche.vue'
import './style.css'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: TableauDeBord },
    { path: '/projets/:id/:onglet?', component: ProjetVue, props: true },
    { path: '/planning', component: Planning },
    { path: '/plannings-individuels', component: PlanningsSemaine },
    { path: '/heures', component: Heures },
    { path: '/contrats', component: Contrats },
    { path: '/disponibilites', component: Disponibilites },
    { path: '/notes', component: Notes },
    { path: '/agenda', component: Agenda },
    { path: '/bureau/:onglet?', component: Bureau, props: true },
    { path: '/jour-j', component: JourJ },
    { path: '/taches', component: Taches },
    { path: '/annuaire', component: Annuaire },
    { path: '/annuaire/:id', component: PersonneFiche, props: true },
    { path: '/compagnies', component: Structures },
    { path: '/compagnies/:id', component: StructureFiche, props: true },
    { path: '/lieux', component: Lieux },
    { path: '/lieux/:id', component: LieuFiche, props: true },
    { path: '/parametres', component: Parametres },
    { path: '/aide', component: Aide },
    { path: '/outils/:outil?', component: Outils, props: true },
    { path: '/materiel/:onglet?', component: Materiel, props: true },
    { path: '/parc/:onglet?', component: Parc, props: true },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

createApp(App).use(router).mount('#app')
