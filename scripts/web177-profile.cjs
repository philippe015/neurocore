'use strict';
module.exports=function(html){
  if(!html.includes('Web v1.76.0')||!html.includes('id="webPlasticityPanel"'))throw Error('Profil Web 1.76 requis');
  return html.replaceAll('1.76.0','1.77.0')
    .replace('<script src="web-plasticity-ui.js" defer></script>','<script src="web-plasticity-ui.js" defer></script>\n<script src="web-episodic-ui.js" defer></script>')
    .replace('  <details class="card" id="webPlasticityPanel"',`  <details class="card" id="webEpisodicPanel" style="margin:12px 0;padding:12px">
    <summary style="color:#8bf7d8;font-weight:700">Mémoire épisodique · Consolidation pendant le sommeil</summary>
    <p class="hint">Chaque compagnon conserve jusqu’à 192 expériences marquantes réellement vécues sur l’île. À son entrée au refuge, le rejeu corrige les connexions contextuelles actives à partir de deux souvenirs au maximum. La diminution d’erreur mesure le rejeu de ces souvenirs, pas une intelligence générale.</p>
    <div id="webEpisodicReports" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:8px"></div>
  </details>
  <details class="card" id="webPlasticityPanel"`);
};
