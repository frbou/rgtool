<script setup>
// Une affiche de la page publique VHSS. Toutes les tailles en unités --u (1 mm en A4, 1,414 mm en A3, 0,5 mm en A6 ;
// plus petites pour l'aperçu) : la même mise en page sert à l'écran et à l'impression.
defineProps({ a: Object, qr: String, projet: String, refuge: String, petit: Boolean })
</script>

<template>
  <div class="affiche-vhss" :class="[a.modele, { petit }]" :style="{ '--c': a.couleur }">
    <div class="haut">
      <img v-if="a.logo" class="logo" :src="a.logo" alt="" />
      <p class="accroche">{{ a.accroche }}</p>
      <h1 class="titre">{{ a.titre }}</h1>
    </div>
    <div class="corps">
      <p v-if="a.texte" class="texte">{{ a.texte }}</p>
      <ol v-if="a.etapes && !petit" class="etapes">
        <li><b>1</b>Scanne le code</li>
        <li><b>2</b>Dis où tu es</li>
        <li><b>3</b>L'équipe arrive</li>
      </ol>
      <div class="cadre-qr">
        <div class="qr" v-html="qr"></div>
        <p class="scanne">Prévenir l'équipe ou signaler<br /><span>sans donner ton nom</span></p>
      </div>
      <p v-if="refuge && !petit" class="refuge"><b>Lieu sûr :</b> {{ refuge }}</p>
      <p v-if="a.angela && !petit" class="angela">{{ a.angelaTexte }}</p>
      <p v-if="a.anglais" class="anglais">Victim or witness? Scan to alert the team or report, anonymously.</p>
    </div>
    <div class="bas">
      <div><b>17 · 112</b><span>danger immédiat</span></div>
      <div><b>114</b><span>par SMS</span></div>
      <div><b>3919</b><span>écoute gratuite, anonyme</span></div>
    </div>
    <p class="pied">{{ projet }}</p>
  </div>
</template>

<style>
.affiche-vhss { --u: 1mm; width: calc(210 * var(--u)); height: calc(297 * var(--u)); box-sizing: border-box; display: flex; flex-direction: column; background: #fff; color: #1b1d21; font-family: -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; overflow: hidden; position: relative; -webkit-print-color-adjust: exact; print-color-adjust: exact; text-align: center; }
.affiche-vhss .haut { padding: calc(16 * var(--u)) calc(14 * var(--u)) calc(12 * var(--u)); position: relative; }
.affiche-vhss.festival .haut { background: var(--c); color: #fff; }
.affiche-vhss.sobre .haut { color: var(--c); border-bottom: calc(1.5 * var(--u)) solid var(--c); margin: 0 calc(14 * var(--u)); padding-left: 0; padding-right: 0; }
.affiche-vhss .logo { position: absolute; top: calc(6 * var(--u)); left: calc(8 * var(--u)); max-height: calc(16 * var(--u)); max-width: calc(45 * var(--u)); object-fit: contain; background: #fff; border-radius: calc(2 * var(--u)); padding: calc(1.5 * var(--u)); }
.affiche-vhss .accroche { margin: 0; font-size: calc(7 * var(--u)); font-weight: 700; text-transform: uppercase; letter-spacing: .06em; opacity: .92; }
.affiche-vhss .titre { margin: calc(3 * var(--u)) 0 0; font-size: calc(17 * var(--u)); line-height: 1.05; font-weight: 900; }
.affiche-vhss .corps { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(5 * var(--u)); padding: calc(6 * var(--u)) calc(14 * var(--u)); }
.affiche-vhss .texte { margin: 0; font-size: calc(7.5 * var(--u)); font-weight: 700; line-height: 1.25; }
.affiche-vhss .etapes { list-style: none; display: flex; gap: calc(6 * var(--u)); margin: 0; padding: 0; font-size: calc(5 * var(--u)); font-weight: 600; }
.affiche-vhss .etapes li { display: flex; align-items: center; gap: calc(2 * var(--u)); }
.affiche-vhss .etapes b { display: inline-flex; align-items: center; justify-content: center; width: calc(8 * var(--u)); height: calc(8 * var(--u)); border-radius: 50%; background: var(--c); color: #fff; font-size: calc(5 * var(--u)); }
.affiche-vhss .cadre-qr { border: calc(1.6 * var(--u)) solid var(--c); border-radius: calc(5 * var(--u)); padding: calc(4 * var(--u)) calc(4 * var(--u)) calc(3 * var(--u)); background: #fff; }
.affiche-vhss .qr { width: calc(78 * var(--u)); margin: 0 auto; }
.affiche-vhss .qr svg { width: 100%; height: auto; display: block; }
.affiche-vhss .scanne { margin: calc(2.5 * var(--u)) 0 0; font-size: calc(5.5 * var(--u)); font-weight: 800; color: var(--c); line-height: 1.2; }
.affiche-vhss .scanne span { font-weight: 600; color: #1b1d21; font-size: calc(4.5 * var(--u)); }
.affiche-vhss .refuge, .affiche-vhss .angela { margin: 0; font-size: calc(4.8 * var(--u)); line-height: 1.3; max-width: calc(170 * var(--u)); }
.affiche-vhss .refuge b { color: var(--c); }
.affiche-vhss .angela { background: #f4f1f7; border-radius: calc(3 * var(--u)); padding: calc(2 * var(--u)) calc(4 * var(--u)); font-weight: 600; }
.affiche-vhss .anglais { margin: 0; font-size: calc(4 * var(--u)); font-style: italic; color: #555; }
.affiche-vhss .bas { display: flex; justify-content: center; gap: calc(10 * var(--u)); padding: calc(5 * var(--u)) calc(10 * var(--u)); background: #1b1d21; color: #fff; }
.affiche-vhss .bas div { display: flex; flex-direction: column; align-items: center; }
.affiche-vhss .bas b { font-size: calc(10 * var(--u)); line-height: 1; }
.affiche-vhss .bas span { font-size: calc(3.6 * var(--u)); margin-top: calc(1 * var(--u)); opacity: .85; }
.affiche-vhss .pied { position: absolute; bottom: calc(1.2 * var(--u)); left: 0; right: 0; margin: 0; font-size: calc(2.6 * var(--u)); color: #9aa3ad; }
.affiche-vhss.petit .titre { font-size: calc(15 * var(--u)); }
.affiche-vhss.petit .qr { width: calc(95 * var(--u)); }
.affiche-vhss.petit .texte { font-size: calc(9 * var(--u)); }
.affiche-vhss.petit .scanne { font-size: calc(8 * var(--u)); }
.affiche-vhss.petit .scanne span { font-size: calc(6.5 * var(--u)); }
.affiche-vhss.petit .anglais { font-size: calc(6 * var(--u)); }
.affiche-vhss.petit .bas b { font-size: calc(13 * var(--u)); }
.affiche-vhss.petit .bas span { font-size: calc(5.5 * var(--u)); }
.affiche-vhss.petit .pied { display: none; }
</style>
