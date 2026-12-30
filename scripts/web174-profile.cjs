'use strict';
// Web 1.74 transformations applied after the shared Android 1.72 staging.
const pairs=[
  [
    "NeuroCore Web v1.72.0 — Planète Nova",
    "NeuroCore Web v1.74.0 — Planète Nova"
  ],
  [
    "SNN v1.72.0</span>",
    "SNN v1.74.0</span>"
  ],
  [
    "Web v1.72.0 · Planète 3D",
    "Web v1.74.0 · Planète autonome 3D"
  ],
  [
    "  <!-- Onglets fonctionnels -->",
    "  <section class=\"card\" id=\"webWorldCenter\" style=\"margin:12px 0;padding:12px\">\n    <strong style=\"color:#8bf7d8\">Planète autonome · Web 1.74.0</strong>\n    <p id=\"webWorldState\" class=\"hint\" role=\"status\">Restauration de la planète…</p>\n    <label><input type=\"checkbox\" id=\"webAutonomy\" disabled> Continuer la simulation même lorsque la carte est fermée</label>\n    <div class=\"row\" style=\"gap:8px;flex-wrap:wrap;margin-top:8px\">\n      <button type=\"button\" class=\"btn btn-sm\" id=\"webWorldPause\" disabled>Pause</button>\n      <button type=\"button\" class=\"btn btn-sm\" id=\"webOpen3D\" disabled>Explorer la planète 3D</button>\n      <button type=\"button\" class=\"btn btn-sm\" id=\"webBackup\" disabled>Sauvegarder</button>\n    </div>\n    <p class=\"hint\">Un tour toutes les 5 secondes, sans rendu 3D ni voix lorsque la carte est fermée. Si le navigateur suspend la page, le rattrapage est limité à 8 h (option Progression en veille). Utilisez une seule instance de NeuroCore.</p>\n  </section>\n  <details class=\"card\" id=\"localAIPanel\" style=\"margin:12px 0;padding:12px\">\n    <summary style=\"color:#8bf7d8;font-weight:700\">IA locale · Dialoguer avec Gizmo et Nova</summary>\n    <p class=\"hint\">Facultatif : modèle installé sur cet appareil (llama.cpp ou Ollama compatible OpenAI). Seul 127.0.0.1 est autorisé, sans compte ni serveur cloud. Le navigateur peut bloquer la connexion locale. Aucun appel automatique.</p>\n    <div class=\"row\" style=\"gap:8px;flex-wrap:wrap;align-items:center\">\n      <label>127.0.0.1 : <input id=\"localAIPort\" type=\"number\" min=\"1024\" max=\"65535\" value=\"8080\" style=\"width:90px\"></label>\n      <button type=\"button\" class=\"btn btn-sm btn-primary\" id=\"localAIConnect\">Tester / détecter les modèles</button>\n      <label>Modèle <select id=\"localAIModel\" style=\"max-width:240px\"><option value=\"\">Non connecté</option></select></label>\n    </div>\n    <div class=\"row\" style=\"gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px\">\n      <label>Compagnon <select id=\"localAISpeaker\"><option value=\"gizmo\">Gizmo</option><option value=\"nova\">Nova</option></select></label>\n      <label>Réponse <select id=\"localAITokens\"><option value=\"64\">Rapide · 64 jetons</option><option value=\"128\" selected>Normale · 128 jetons</option><option value=\"256\">Détaillée · 256 jetons</option></select></label>\n      <label><input type=\"checkbox\" id=\"localAIContext\"> État de la planète</label>\n      <label><input type=\"checkbox\" id=\"localAIVoice\" checked> Lecture vocale (si activée)</label>\n    </div>\n    <div id=\"localAILog\" role=\"log\" aria-live=\"polite\" style=\"max-height:280px;min-height:48px;overflow:auto;border:1px solid rgba(148,163,184,.25);border-radius:8px;margin:10px 0;padding:6px\"></div>\n    <textarea id=\"localAIPrompt\" rows=\"2\" maxlength=\"1200\" placeholder=\"Ex. Nova, comment se porte notre planète ?\" aria-label=\"Message au compagnon\" style=\"width:100%;box-sizing:border-box;resize:vertical\"></textarea>\n    <div class=\"row\" style=\"gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center\">\n      <button class=\"btn btn-primary\" type=\"button\" id=\"localAISend\" disabled>Envoyer</button>\n      <button class=\"btn btn-sm\" type=\"button\" id=\"localAICancel\" disabled>Annuler</button>\n      <button class=\"btn btn-sm\" type=\"button\" id=\"localAIClear\">Effacer ce dialogue</button>\n    </div>\n    <p id=\"localAIStatus\" class=\"hint\" role=\"status\">Démarrez un serveur local de confiance, puis testez la connexion. Ollama : port 11434. Le dialogue est indépendant du cerveau et reste dans cette session.</p>\n  </details>\n\n  <!-- Onglets fonctionnels -->"
  ],
  [
    "<script src=\"web-install.js\" defer></script>",
    "<script src=\"web-voice.js\"></script>\n<script src=\"web-local-ai.js\"></script>\n<script src=\"local-ai-ui.js\"></script>\n<script src=\"web-install.js\" defer></script>"
  ],
  [
    "  let replaying=null;\n  function markIslandAway(){\n    if(!$('islandPanel').open || islandPaused)return;",
    "  let replaying=null;\n  let webAutonomy=false,webReady=false,webNextTurn=0,webWorldOwner=null;\n  try{webAutonomy=localStorage.getItem('ncWebAutonomy174')==='1';}catch{}\n  function webWorldStatus(){\n    const w=engine.island,p=w.population();\n    $('webAutonomy').checked=webAutonomy;\n    $('webAutonomy').disabled=!webReady||!!replaying;\n    $('webWorldPause').disabled=!webReady||!!replaying;\n    $('webOpen3D').disabled=!webReady||!!replaying;\n    $('webBackup').disabled=!webReady||!!replaying;\n    $('webWorldPause').textContent=islandPaused?'Reprendre':'Pause';\n    const state=(!webReady?'Restauration…':replaying?'Rattrapage en cours':islandPaused?'En pause':$('islandPanel').open?'Carte active':webAutonomy?'Autonomie active':'Carte fermée · arrêt')+' · Tour '+w.turn+' · Grimlis '+p.residents+' · Œufs '+p.eggs+' · Bois '+w.wood+' · Cristaux '+w.gems;\n    if($('webWorldState').textContent!==state)$('webWorldState').textContent=state;\n  }\n  function setWebPause(value){\n    islandPaused=value;webNextTurn=0;\n    if(value&&!replaying)engine.island.awaySince=0;\n    scheduleAutoSave();\n    if($('islandPanel').open)refreshIsland();\n    webWorldStatus();\n  }\n  function webWorldTick(){\n    if(!webReady||saveManager.isRestoring||document.hidden||appHidden)return;\n    const w=engine.island;\n    if(webWorldOwner!==w){webWorldOwner=w;webNextTurn=0;}\n    if(w.awaySince&&!replaying){resumeVillage();return;}\n    if(replaying||!webAutonomy||islandPaused||$('islandPanel').open){webNextTurn=0;webWorldStatus();return;}\n    const now=Date.now();\n    if(!webNextTurn){webNextTurn=now+5000;webWorldStatus();return;}\n    if(now<webNextTurn)return;\n    webNextTurn=now+5000;\n    w.terminalUser=null;\n    if(w.step(engine.gremlin,engine.companion)){\n      w.choose(engine.gremlin,engine.companion);scheduleAutoSave();renderGremlinStats();\n    }\n    webWorldStatus();\n  }\n  function markIslandAway(){\n    webNextTurn=0;\n    if(!webReady||(!$('islandPanel').open&&!webAutonomy)||islandPaused)return;"
  ],
  [
    "if(document.hidden || !w.awaySince || replaying===w)return;",
    "if(!webReady || document.hidden || !w.awaySince || replaying===w)return;\n    webNextTurn=0;"
  ],
  [
    "      $('openIsland').disabled=false;\n    }\n    function run(){",
    "      $('openIsland').disabled=false;\n      webWorldStatus();\n    }\n    webWorldStatus();\n    function run(){"
  ],
  [
    "    $('openIsland').disabled=false;\n    resumeVillage();",
    "    $('openIsland').disabled=false;\n    webReady=true;\n    resumeVillage();\n    webWorldStatus();"
  ],
  [
    "$('islandPause').onclick=()=>{islandPaused=!islandPaused;refreshIsland();};",
    "$('islandPause').onclick=()=>setWebPause(!islandPaused);"
  ],
  [
    "    $('islandPanel').showModal();\n    showLibrary();",
    "    webNextTurn=0;\n    if(webAutonomy)islandProgress=0;\n    $('islandPanel').showModal();\n    showLibrary();"
  ],
  [
    "engine.island.awaySince=0;stopComputer();scheduleAutoSave();renderGremlinStats();",
    "if(!replaying)engine.island.awaySince=0;webNextTurn=0;stopComputer();scheduleAutoSave();renderGremlinStats();webWorldStatus();"
  ],
  [
    "Gardez l’île ouverte, sans pause. Au retour, les compagnons rattrapent jusqu’à 8 h d’absence, sans Internet ni voix. Fermer l’île arrête la progression.",
    "Gardez l’île ouverte ou activez la planète autonome. Au retour, les compagnons rattrapent jusqu’à 8 h d’absence sans Internet ni voix. La pause reste prioritaire."
  ],
  [
    "if ($('islandPanel').open && !engine.gremlin.sleeping) return;",
    "if (($('islandPanel').open || (webAutonomy&&!islandPaused)) && !engine.gremlin.sleeping) return;"
  ],
  [
    "defOpt.textContent = 'Automatique (français prioritaire)';",
    "defOpt.textContent = 'Automatique · voix masculine française si reconnue';"
  ],
  [
    "Automatique · autre voix française si disponible",
    "Automatique · voix féminine française si reconnue"
  ],
  [
    "    Promise.resolve(gremlinVoice.speak(clean, {\n      rate: vp.rate || 0.80,\n      pitch: vp.pitch || 1.05,\n      voiceURI: vp.voiceURI || '',",
    "    const selected=window.NeuroCoreWebVoice.pick(gremlinVoice.voices,vp.voiceURI,'male');\n    Promise.resolve(gremlinVoice.speak(clean, {\n      speaker:'gremlin',rate: vp.rate || 0.80,\n      pitch: vp.pitch || 1.05,\n      voiceURI: selected?.voiceURI || '',"
  ],
  [
    "    const local = gremlinVoice.voices.filter(v=>/^fr/i.test(v.lang) && v.local !== false);\n    const mainId = vp.voiceURI || local[0]?.voiceURI || '';\n    const alt = local.find(v=>v.voiceURI !== mainId);\n    const novaId = comp.voiceURI || alt?.voiceURI || (local.length ? mainId : '');",
    "    const mainId=window.NeuroCoreWebVoice.pick(gremlinVoice.voices,vp.voiceURI,'male')?.voiceURI||'';\n    const novaId=window.NeuroCoreWebVoice.pick(gremlinVoice.voices,comp.voiceURI,'female',mainId)?.voiceURI||'';"
  ],
  [
    "  $('world3dFull').onclick=()=>setIslandFull(!$('islandPanel').classList.contains('isleFull'));",
    "  $('world3dFull').onclick=()=>setIslandFull(!$('islandPanel').classList.contains('isleFull'));\n  $('webAutonomy').onchange=()=>{\n    webAutonomy=$('webAutonomy').checked;webNextTurn=0;\n    try{localStorage.setItem('ncWebAutonomy174',webAutonomy?'1':'0');}catch{}\n    webWorldStatus();\n  };\n  $('webWorldPause').onclick=()=>setWebPause(!islandPaused);\n  $('webBackup').onclick=triggerManualSave;\n  $('webOpen3D').onclick=()=>{if(!webReady||replaying)return;$('openIsland').click();if($('islandPanel').open)openAndroid3D();};\n  setInterval(webWorldTick,500);\n  window.NeuroCoreLocalAIUI.mount({\n    context:()=>{const w=engine.island,p=w.population();return {turn:w.turn,residents:p.residents,eggs:p.eggs,wood:w.wood,gems:w.gems};},\n    speak:async(who,text)=>{\n      if(appHidden||document.hidden)return;\n      if(who==='gizmo'){speakGremlinText(text,false);return;}\n      const c=engine.companion;\n      if(!c?.voiceEnabled)return;\n      const selected=window.NeuroCoreWebVoice.pick(gremlinVoice.voices,c.voiceURI,'female');\n      await gremlinVoice.speak(text,{speaker:'nova',voiceURI:selected?.voiceURI||'',lang:'fr-FR',pitch:c.pitch,rate:c.rate,waitForEnd:true,beepFallback:false});\n    }\n  });\n"
  ]
];
module.exports=function upgrade(html){for(const [a,b] of pairs){if(!html.includes(a))throw Error('Web 1.74 source incompatible : '+a.slice(0,100));html=html.replace(a,b);}return html;};
