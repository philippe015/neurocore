'use strict';
const patches=[
  [
    "      <p id=\"earthStatus\" role=\"status\" class=\"hint\">Aucune carte téléchargée.</p>",
    "      <p id=\"earthStatus\" role=\"status\" class=\"hint\">Aucune carte téléchargée.</p>\n      <div class=\"row\" style=\"gap:6px;flex-wrap:wrap;margin:8px 0\">\n        <button id=\"earthImportColony\" type=\"button\" class=\"btn btn-sm btn-primary\" disabled>Transférer leur civilisation ici</button>\n        <button id=\"earthResumeColony\" type=\"button\" class=\"btn btn-sm\">Reprendre leur territoire</button>\n      </div>\n      <p id=\"earthColonyMessage\" class=\"hint\" role=\"status\">Une seule civilisation : la nouvelle carte reste locale et le monde d’origine demeure accessible.</p>\n      <div id=\"earthColonyTools\" hidden style=\"padding:8px;border:1px solid var(--border);border-radius:8px\">\n        <strong style=\"color:#8bf7d8\">Civilisation terrestre · 16 secteurs, 96 terrains</strong>\n        <p id=\"earthColonyStats\" class=\"hint\" role=\"status\"></p>\n        <div class=\"row\" style=\"gap:6px;flex-wrap:wrap\">\n          <button id=\"earthColonyPause\" type=\"button\" class=\"btn btn-sm\">Suspendre la civilisation</button>\n          <button id=\"earthLeaveColony\" type=\"button\" class=\"btn btn-sm\">Exploration libre</button>\n        </div>\n        <p class=\"hint\">Terrains colorés = constructions virtuelles ; violet = Grimlis et voie ferrée virtuelle ; jaune = œufs et anges. Les bâtiments OSM restent en gris. Les positions des habitants sont schématiques.</p>\n        <div class=\"row\" style=\"gap:6px;flex-wrap:wrap;align-items:end\">\n          <label>Terrain <select id=\"earthColonySite\" style=\"max-width:100%\"></select></label>\n          <label>Bâtiment <select id=\"earthColonyKind\"><option value=\"home\">Refuge</option><option value=\"garden\">Jardin</option><option value=\"mill\">Atelier</option><option value=\"tower\">Observatoire</option></select></label>\n          <button id=\"earthColonyPlan\" type=\"button\" class=\"btn btn-sm\">Planifier la construction</button>\n        </div>\n        <p id=\"earthColonyProject\" class=\"hint\"></p>\n      </div>"
  ],
  [
    "<script src=\"web-earth3d.js\"></script>",
    "<script src=\"web-earth-colony.js\"></script>\n<script src=\"web-earth3d.js\"></script>"
  ],
  [
    "islandPaused?'En pause':$('islandPanel').open?'Carte active':webAutonomy?'Autonomie active':'Carte fermée · arrêt'",
    "islandPaused?'En pause':$('islandPanel').open?'Carte active':window.NeuroCoreEarth.isColonyActive()?'Civilisation terrestre active':webAutonomy?'Autonomie active':'Carte fermée · arrêt'"
  ],
  [
    "if(replaying||!webAutonomy||islandPaused||$('islandPanel').open)",
    "if(replaying||(!webAutonomy&&!window.NeuroCoreEarth.isColonyActive())||islandPaused||$('islandPanel').open)"
  ],
  [
    "if(!webReady||(!$('islandPanel').open&&!webAutonomy)||islandPaused)return;",
    "if(!webReady||(!$('islandPanel').open&&!webAutonomy&&!window.NeuroCoreEarth.isColonyActive())||islandPaused)return;"
  ],
  [
    "  window.NeuroCoreEarth.mount({\n",
    "  window.NeuroCoreEarth.mount({\n    getWorld:()=>engine.island,\n    plan:(site,kind)=>{if(!webReady||replaying||window.__neurocoreVisitMode||saveManager.isRestoring)return false;if(!engine.island.plan(site,kind))return false;worldChange();return true;},\n    togglePause:()=>setWebPause(!islandPaused),\n    isPaused:()=>islandPaused,\n"
  ]
];
module.exports=(file,s)=>{if(file!=='index.html')return s;s=s.replaceAll('1.83.0','1.84.0');for(const [a,b] of patches){if(s.split(a).length!==2)throw Error('Profil 1.84.0 incompatible : '+a.slice(0,80));s=s.replace(a,()=>b);}return s;};
