'use strict';
const fs = require('node:fs');
const path = require('node:path');
const src = path.resolve(__dirname, '../www');
const dst = path.join(__dirname, 'www');
const files = ['index.html','neurocore.js','immersion.js','planet.js'];
// Copier les fichiers originaux de l'APK, sans réécrire le moteur ni le format de sauvegarde.
fs.rmSync(dst, {recursive:true,force:true});
fs.mkdirSync(dst, {recursive:true});
for (const file of files) fs.copyFileSync(path.join(src,file),path.join(dst,file));
fs.copyFileSync(path.join(__dirname,'desktop-clock.js'),path.join(dst,'desktop-clock.js'));
fs.copyFileSync(path.join(__dirname,'local-ai-ui.js'),path.join(dst,'local-ai-ui.js'));
fs.copyFileSync(path.join(__dirname,'cognition-ui.js'),path.join(dst,'cognition-ui.js'));
for(const file of ['world3d.js','world3d-ui.js'])fs.copyFileSync(path.join(__dirname,file),path.join(dst,file));
let html = fs.readFileSync(path.join(dst,'index.html'),'utf8');
if (!html.includes('v1.70.0') || !html.includes('villageTrades')) throw Error('Source NeuroCore inattendue');
// Git Windows peut extraire les fichiers en CRLF ; les motifs sont définis en LF.
function patch(text, pairs){text=text.replace(/\r\n/g,'\n');for(const [from,to] of pairs){if(!text.includes(from))throw Error('Source vocale inattendue : '+from.slice(0,80));text=text.replace(from,to);}return text;}
const htmlPatches=[
  [
    "const gremlinVoice = new window.NeuroCore.GremlinVoice({",
    "const gremlinVoice = new window.NeuroCore.GremlinVoice({\n    nativePlugin:window.neurocoreWindowsVoice,"
  ],
  [
    "defOpt.textContent = 'Automatique (français prioritaire)';",
    "defOpt.textContent = 'Automatique · voix masculine (français prioritaire)';"
  ],
  [
    "nova.replaceChildren(new Option('Automatique · autre voix française si disponible',''));",
    "nova.replaceChildren(new Option('Automatique · voix féminine (français prioritaire)',''));"
  ],
  [
    "      sel.appendChild(opt);\n      nova.add(new Option(opt.textContent + (v.local === false ? ' · réseau' : ''),v.voiceURI));",
    "      opt.textContent += v.voiceURI.startsWith('onecore:') ? ' · Windows OneCore' : v.voiceURI.startsWith('sapi:') ? ' · SAPI' : ''; \n      if(v.gender==='male') sel.appendChild(opt);\n      if(v.gender==='female') nova.add(new Option(opt.textContent + (v.local === false ? ' · réseau' : ''),v.voiceURI));"
  ],
  [
    "    const local = gremlinVoice.voices.filter(v=>/^fr/i.test(v.lang) && v.local !== false);\n    const mainId = vp.voiceURI || local[0]?.voiceURI || '';\n    const alt = local.find(v=>v.voiceURI !== mainId);\n    const novaId = comp.voiceURI || alt?.voiceURI || (local.length ? mainId : '');",
    "    const choose=(gender,saved)=>{const options=gremlinVoice.voices.filter(v=>v.gender===gender); return options.find(v=>v.voiceURI===saved)||options.find(v=>/^fr[-_]FR$/i.test(v.lang))||options.find(v=>/^fr/i.test(v.lang))||options[0];};\n    const male=choose('male',vp.voiceURI), female=choose('female',comp.voiceURI);\n    const mainId=male?.voiceURI||'', novaId=female?.voiceURI||'';"
  ],
  [
    "    status.textContent = failed ? 'Lecture incomplète. Vérifie le moteur vocal Android et les voix françaises installées.'\n      : !played ? 'Les deux voix sont coupées.'\n      : mainId === novaId ? 'Même voix de base, hauteur et débit personnalisables.' : 'Lecture terminée.';",
    "    status.textContent = failed ? 'Lecture incomplète. Vérifie la sortie audio Windows et les voix installées.'\n      : !played ? 'Les deux voix sont coupées.'\n      : 'Lecture terminée · Gizemo : '+(male?.name||'voix de secours grave')+' · Nova : '+(female?.name||'voix de secours aiguë')+((!male||!female)?' · Une voix homme/femme manque dans Windows.':(male&&!/^fr/i.test(male.lang)||female&&!/^fr/i.test(female.lang))?' · Voix française à installer.':'');"
  ],
  [
    "engine.gremlin.setVoicePrefs({rate:0.80, pitch:1.05});\n    engine.companion.setPrefs({rate:1.00, pitch:1.38});",
    "engine.gremlin.setVoicePrefs({rate:0.85, pitch:1.00});\n    engine.companion.setPrefs({rate:0.95, pitch:1.00});"
  ],
  [
    "  <!-- Onglets fonctionnels -->",
    "  <section class=\"card\" style=\"margin:12px 0;padding:12px\" aria-label=\"Centre Windows\">\n    <div class=\"row\" style=\"justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap\">\n      <strong style=\"color:#8bf7d8\">Centre Windows · Planète autonome</strong>\n      <span class=\"badge\" id=\"desktopWorldState\">Restauration…</span>\n    </div>\n    <label class=\"hint\" style=\"display:block;margin:8px 0\"><input type=\"checkbox\" id=\"desktopAutonomy\" checked> Continuer la simulation même carte fermée ou fenêtre réduite</label>\n    <div class=\"row\" style=\"gap:8px;flex-wrap:wrap;align-items:center\">\n      <span id=\"desktopWorldStats\" class=\"hint\">En attente du cerveau…</span>\n      <button class=\"btn btn-sm btn-primary\" id=\"desktopArchive\" type=\"button\">Sauvegarde manuelle</button>\n      <button class=\"btn btn-sm\" id=\"desktopFolder\" type=\"button\">Dossier des sauvegardes</button>\n    </div>\n    <details id=\"desktopHistoryPanel\" style=\"margin-top:8px\">\n      <summary>Historique des sauvegardes Windows</summary>\n      <div class=\"row\" style=\"gap:8px;flex-wrap:wrap;margin-top:8px\">\n        <select id=\"desktopHistory\" aria-label=\"Sauvegarde à restaurer\" style=\"flex:1;min-width:160px;max-width:100%\"></select>\n        <button class=\"btn btn-sm\" id=\"desktopRestore\" type=\"button\">Restaurer</button>\n        <button class=\"btn btn-sm\" id=\"desktopRefresh\" type=\"button\">Actualiser</button>\n      </div>\n      <p class=\"hint\" id=\"desktopBackupState\" aria-live=\"polite\">48 archives automatiques, manuelles conservées. Vérification SHA-256 avant restauration.</p>\n    </details>\n  </section>\n\n  <!-- Onglets fonctionnels -->"
  ],
  [
    "<script src=\"planet.js\"></script>",
    "<script src=\"planet.js\"></script>\n<script src=\"desktop-clock.js\"></script>"
  ],
  [
    "  let agentRngPhase = 0;",
    "  let agentRngPhase = 0;\n  let desktopAutonomy=true, desktopReady=false, desktopRestoring=false, desktopState={hidden:false,suspended:false};\n  try{desktopAutonomy=localStorage.getItem('ncDesktopAutonomy')!=='off';}catch{}\n  const desktopClock=new window.NeuroCoreDesktopClock(5000);\n  function desktopIsHidden(){return desktopState.hidden||desktopState.suspended||document.hidden;}"
  ],
  [
    "    debounceMs: 1200,\n    periodicMs: 30000,",
    "    nativePlugin:window.neurocoreDesktopSaves,\n    debounceMs: 1200,\n    periodicMs: 30000,"
  ],
  [
    "  saveManager.loadBest().then((res) => {",
    "  saveManager.loadBest().then((res) => {\n    desktopReady=true;window.__desktopReady=true;"
  ],
  [
    "    $('openIsland').disabled=false;\n    resumeVillage();\n    if ($('bootRestoreBanner'))",
    "    $('openIsland').disabled=false;\n    resumeVillage();\n    desktopClock.reset(performance.now()); renderDesktopHistory(); updateDesktopStatus();\n    if ($('bootRestoreBanner'))"
  ],
  [
    "    if(!$('islandPanel').open || islandPaused)return;\n    if(engine.island.leaveIslandRunning())",
    "    if(desktopAutonomy||!$('islandPanel').open || islandPaused)return;\n    if(engine.island.leaveIslandRunning())"
  ],
  [
    "  $('islandPause').onclick=()=>{islandPaused=!islandPaused;refreshIsland();};",
    "  $('islandPause').onclick=()=>{islandPaused=!islandPaused;desktopClock.reset(performance.now());refreshIsland();updateDesktopStatus();};"
  ],
  [
    "  function islandFrame(dt){\n    const w=engine.island,g=engine.gremlin,c=engine.companion;\n    if(islandOwner!==w){islandProgress=0;islandOwner=w;refreshIsland();}\n    if(w.awaySince && document.hasFocus() && !document.hidden)resumeVillage();\n    if(!islandPaused && !w.awaySince && !document.hidden) {\n      islandTime+=dt;\n      gremlinAnimTime+=dt;\n      islandProgress+=dt/5;\n      if(islandProgress>=1) {\n        islandProgress=0;\n        const who=w.terminalUser;\n        const use=who!==null && w.decisions(g,c)[who].action==='computer';\n        const riders=[0,1].filter(i=>w.boarding(i));\n        if(w.step(g,c)){\n          const leaving=w.rail.journeys.find(j=>j?.turn===w.turn);\n          if((riders.length||leaving)&&$('rideFollow').checked){\n            atlas=false;\n            islandSelected=(riders.length?w.rail.station:leaving.from)*6;\n          }\n          w.choose(g,c);scheduleAutoSave();\n        }\n        w.terminalUser=null;\n        if(use && $('pcAuto').checked){\n          terminalDue=Date.now()+60000;\n          nextReader=1-who;\n          pcRead(w.researchPlan(who).topic,who,true);\n        }\n        scheduleComputer();\n        refreshIsland();\n      }\n    }\n",
    "  function desktopWorldTurn(visual){\n    const w=engine.island,g=engine.gremlin,c=engine.companion;\n    const who=visual?w.terminalUser:null;\n    const use=visual&&who!==null&&w.decisions(g,c)[who].action==='computer';\n    const riders=visual?[0,1].filter(i=>w.boarding(i)):[];\n    if(!visual) w.terminalUser=null;\n    if(w.step(g,c)){\n      if(visual){\n        const leaving=w.rail.journeys.find(j=>j?.turn===w.turn);\n        if((riders.length||leaving)&&$('rideFollow').checked){atlas=false;islandSelected=(riders.length?w.rail.station:leaving.from)*6;}\n      }\n      w.choose(g,c);scheduleAutoSave();\n    }\n    w.terminalUser=null;\n    if(use && $('pcAuto').checked){terminalDue=Date.now()+60000;nextReader=1-who;pcRead(w.researchPlan(who).topic,who,true);}\n    if(visual){scheduleComputer();refreshIsland();}\n    if(!desktopIsHidden())updateDesktopStatus();\n  }\n  function islandFrame(dt){\n    const w=engine.island,g=engine.gremlin,c=engine.companion;\n    if(islandOwner!==w){islandProgress=0;islandOwner=w;refreshIsland();}\n    if(w.awaySince && document.hasFocus() && !document.hidden)resumeVillage();\n    if(!islandPaused && !w.awaySince && !desktopIsHidden()){\n      islandTime+=dt;gremlinAnimTime+=dt;\n      if(desktopAutonomy){islandProgress=desktopClock.fraction(performance.now());}\n      else{islandProgress+=dt/5;if(islandProgress>=1){islandProgress=0;desktopWorldTurn(true);}}\n    }\n"
  ],
  [
    "  startGremlinLoop();\n\n  let gremlinTickPhase = 0;",
    "  startGremlinLoop();\n  function updateDesktopStatus(){\n    const w=engine.island,p=w.population();\n    $('desktopAutonomy').checked=desktopAutonomy;\n    $('desktopWorldState').textContent=!desktopReady?'Restauration…':islandPaused?'En pause':!desktopAutonomy?'Mode classique':desktopState.suspended?'PC en veille':'Simulation autonome';\n    $('desktopWorldStats').textContent='Tour '+w.turn+' · '+p.residents+' Grimlis · '+p.eggs+' œufs · '+w.wood+' bois · '+w.gems+' cristaux';\n  }\n  async function renderDesktopHistory(){\n    const sel=$('desktopHistory');let prev=sel.value;\n    try{\n      const rows=await window.neurocoreDesktopSaves.list();sel.replaceChildren();\n      for(const r of rows){const kind=r.kind==='auto'?'Auto':r.kind==='pre'?'Avant restauration':'Manuelle';sel.add(new Option(kind+' · '+new Date(r.time).toLocaleString('fr-FR')+' · '+Math.round(r.bytes/1024)+' Ko',r.id));}\n      if(rows.some(r=>r.id===prev))sel.value=prev;\n      $('desktopRestore').disabled=!rows.length;\n      $('desktopBackupState').textContent=rows.length+' sauvegardes · 48 automatiques maximum · manuelles conservées.';\n    }catch(e){$('desktopBackupState').textContent='Historique indisponible : '+e.message;}\n  }\n  async function desktopArchive(kind='manual'){\n    if(!desktopReady)throw Error('Restauration initiale en cours');\n    return window.neurocoreDesktopSaves.archive(engine.exportBrain(),kind);\n  }\n  $('desktopAutonomy').onchange=e=>{\n    desktopAutonomy=e.target.checked;\n    try{localStorage.setItem('ncDesktopAutonomy',desktopAutonomy?'on':'off');}catch{}\n    desktopClock.reset(performance.now());islandProgress=0;\n    if(desktopAutonomy&&engine.island.awaySince)resumeVillage();\n    updateDesktopStatus();\n  };\n  $('desktopArchive').onclick=async()=>{\n    try{await desktopArchive();await renderDesktopHistory();toast('Sauvegarde Windows créée.');}catch(e){toast('Sauvegarde impossible : '+e.message);}\n  };\n  $('desktopFolder').onclick=async()=>{const r=await window.neurocoreDesktopSaves.openFolder();if(!r.ok)toast('Impossible d’ouvrir le dossier : '+r.error);};\n  $('desktopRefresh').onclick=renderDesktopHistory;\n  $('desktopHistoryPanel').addEventListener('toggle',()=>{if($('desktopHistoryPanel').open)renderDesktopHistory();});\n  $('desktopRestore').onclick=async()=>{\n    const id=$('desktopHistory').value;\n    if(!id||desktopRestoring||!confirm('Restaurer cette sauvegarde ? Votre cerveau actuel sera archivé avant la restauration.'))return;\n    desktopRestoring=true;\n    try{\n      const r=await window.neurocoreDesktopSaves.read(id);\n      const copy=new window.NeuroCore.NeuroCoreEngine({seed:2026});copy.importBrain(r.content);\n      await desktopArchive('pre');await saveManager.backupBeforeAction('restore_windows');\n      engine.importBrain(r.content);engine.island.awaySince=0;\n      saveManager.markDirty();\n      let result;\n      for(let i=0;i<10;i++){result=await saveManager.flushNow({reason:'import',force:true});if(result.ok||result.reason!=='busy')break;await new Promise(r=>setTimeout(r,300));}\n      if(!result?.ok)throw Error('Cerveau restauré en mémoire mais écriture non confirmée');\n      refreshAll();syncVoiceControlsFromPrefs();syncFreeSpeechUI();bindCuriosityCallbacks();syncCuriosityControlsFromEngine();syncFullscreenPrefUI();bindCameraCallbacks();syncCameraUI();bindPortalCallbacks();renderPortalUI();renderCompanionUI();\n      islandOwner=null;if($('islandPanel').open)refreshIsland();updateDesktopStatus();renderDesktopHistory();\n      toast('Sauvegarde Windows restaurée.');\n    }catch(e){toast('Restauration : '+e.message);}\n    finally{desktopRestoring=false;desktopClock.reset(performance.now());}\n  };\n  function handleDesktopState(state){\n    const wasSuspended=desktopState.suspended;desktopState=state;\n    if(wasSuspended!==state.suspended)desktopClock.reset(performance.now());\n    if(desktopIsHidden()){\n      appHidden=true;stopGremlinLoop();stopComputer();stopGremlinVoice();\n      if(typeof gremlinMic!=='undefined'&&gremlinMic&&gremlinMic.state!=='idle')try{gremlinMic.stop();}catch{}\n      engine.gremlin?.pauseFreeSpeechForBackground();engine.curiosity?.pauseForBackground();engine.portal?.pauseForBackground();engine.camera?.pauseForBackground();\n      if(saveManager.dirty){saveManager.flushSyncFallback();saveManager.flushNow({reason:'visibility_hidden'});}\n    }else{\n      appHidden=false;startGremlinLoop();resumeVillage();\n      engine.gremlin?.resumeFreeSpeechFromBackground();engine.curiosity?.resumeFromBackground();engine.portal?.resumeFromBackground();\n      updateDesktopStatus();\n    }\n  }\n  window.neurocoreDesktopRuntime.onState(handleDesktopState);\n  window.neurocoreDesktopRuntime.state().then(handleDesktopState).catch(()=>{});\n  setInterval(()=>{\n    const w=engine.island, enabled=desktopReady&&desktopAutonomy&&!islandPaused&&!desktopRestoring&&!saveManager.isRestoring&&!desktopState.suspended&&!replaying&&!w.awaySince;\n    desktopClock.tick(performance.now(),enabled,()=>desktopWorldTurn(!$('islandPanel').hidden&&$('islandPanel').open&&!desktopIsHidden()));\n  },250);\n  setInterval(()=>{if(!desktopIsHidden())updateDesktopStatus();},2000);\n  window.__desktopPrepareClose=async()=>{desktopRestoring=true;if(!desktopReady)return;saveManager.flushSyncFallback();if(saveManager.dirty)await saveManager.flushNow({reason:'manual',force:true});};\n\n  let gremlinTickPhase = 0;"
  ],
  [
    "    if (appHidden || document.hidden) return;\n    const dt",
    "    if (appHidden || desktopIsHidden()) return;\n    const dt"
  ],
  [
    "if (gremlinRafId !== null || appHidden || document.hidden) return;",
    "if (gremlinRafId !== null || appHidden || desktopIsHidden()) return;"
  ],
  [
    "    if (appHidden || document.hidden) return;\n    if (!engine.gremlin) return;\n    if (activeTab !== 'gremlin')",
    "    if (appHidden || desktopIsHidden()) return;\n    if (!engine.gremlin) return;\n    if (activeTab !== 'gremlin')"
  ],
  [
    "        await saveManager.backupBeforeAction('import');",
    "        await desktopArchive('pre');\n        await saveManager.backupBeforeAction('import');"
  ],
  [
    "    await saveManager.backupBeforeAction('reset');",
    "    try{await desktopArchive('pre');}catch(e){toast('Réinitialisation annulée : '+e.message);return;}\n    await saveManager.backupBeforeAction('reset');"
  ],
  [
    "            const res = await saveManager.restoreSnapshot(s.key);",
    "            try{await desktopArchive('pre');}catch(e){toast('Restauration annulée : '+e.message);return;}\n            const res = await saveManager.restoreSnapshot(s.key);"
  ],
  [
    "      if (st.mediastoreSupported) parts.push('Documents/NeuroCore/ actif');\n      else parts.push('API ' + (st.apiLevel || '?') + ' : utilise un dossier SAF');",
    "      parts.push('Windows / Backups');"
  ],
  [
    "📁 Choisir un dossier auto (SAF)",
    "📁 Ouvrir le dossier Windows"
  ],
  [
    "    const res = await saveManager.pickExternalBackupFolder();",
    "    const res = await window.neurocoreDesktopSaves.openFolder();"
  ],
  [
    "toast('📁 Dossier SAF configuré (' + (res.label || 'OK') + ').');",
    "toast('Dossier Windows ouvert.');"
  ],
  [
    "toast('Dossier SAF disponible sur l’application Android (utilise Exporter JSON ici).');",
    "toast('Impossible d’ouvrir le dossier Windows.');"
  ],
  [
    "      try {\n        const res = await saveManager.pickRestoreBackupFile();",
    "      try {\n        await desktopArchive('pre');\n        const res = await saveManager.pickRestoreBackupFile();"
  ]
];
const enginePatches=[
  [
    "  class GremlinVoice {",
    "  // Windows-only voice classification for browser fallback.\n  function windowsVoiceGender(v) {\n    const declared=String(v.gender||'').toLowerCase();\n    if(declared==='male'||declared==='female')return declared;\n    const name=String(v.name||v.voiceURI||'').toLowerCase();\n    if(/\\b(hortense|julie|zira|hazel|susan|catherine|caroline|marie|denise|sylvie|helene|hélène|audrey|amelie|amélie|virginie|coralie|sonia|aria|jenny|female)\\b/.test(name))return 'female';\n    if(/\\b(paul|david|mark|george|james|thomas|henri|fran[cç]ois|guillaume|remy|rémy|antoine|guy|male)\\b/.test(name))return 'male';\n    return '';\n  }\n  class GremlinVoice {"
  ],
  [
    "if (this.backend === 'android-native') return 'Voix Android native';",
    "if (this.backend === 'android-native') return 'Voix Windows native (SAPI)';"
  ],
  [
    "local: v.local !== false,\n            name: String(v.name || v.voiceURI || 'Voix Android'),",
    "local: v.local !== false,\n            gender: windowsVoiceGender(v),\n            name: String(v.name || v.voiceURI || 'Voix Windows'),"
  ],
  [
    "name: String(v.name || 'Voix'),\n            lang: String(v.lang || ''),",
    "name: String(v.name || 'Voix'),\n            local: v.localService !== false,\n            gender: windowsVoiceGender(v),\n            lang: String(v.lang || ''),"
  ],
  [
    "{ text: clean, lang, rate, pitch, voiceId: voiceURI, voice: voiceURI }",
    "{ text: clean, lang, rate, pitch, voiceId: voiceURI, voice: voiceURI, speaker:this.currentSpeaker }"
  ],
  [
    "          let chosen = null;\n          if (voiceURI) chosen = allVoices.find(v => v.voiceURI === voiceURI || v.name === voiceURI) || null;\n          if (!chosen) chosen = allVoices.find(v => /^fr[-_]?FR/i.test(v.lang || '')) || allVoices.find(v => /^fr/i.test(v.lang || '')) || null;\n          if (chosen) utt.voice = chosen;",
    "          const gender=this.currentSpeaker==='nova'?'female':'male';\n          const compatible=allVoices.filter(v=>windowsVoiceGender(v)===gender);\n          const french=allVoices.find(v=>/^fr/i.test(v.lang||''));\n          const chosen=compatible.find(v=>v.voiceURI===voiceURI||v.name===voiceURI)||compatible.find(v=>/^fr[-_]FR$/i.test(v.lang||''))||compatible.find(v=>/^fr/i.test(v.lang||''))||compatible[0]||french||allVoices[0];\n          if(chosen){utt.voice=chosen;utt.lang=chosen.lang||lang;}\n          if(!chosen||windowsVoiceGender(chosen)!==gender)utt.pitch=gender==='male'?Math.min(pitch,0.72):Math.max(pitch,1.35);"
  ],
  [
    "}, completion ? Math.max(15000, estMs*2) : estMs);",
    "}, Math.max(30000,estMs*4));"
  ],
  [
    "label: 'Android natif',",
    "label: 'Disque Windows',"
  ]
];
html=patch(html,htmlPatches).replaceAll('v1.70.0','v1.74.0');
html=patch(html,[
  ['  <!-- Onglets fonctionnels -->',fs.readFileSync(path.join(__dirname,'local-ai-panel.html'),'utf8')+'\n  <!-- Onglets fonctionnels -->'],
  ['<script src="desktop-clock.js"></script>','<script src="desktop-clock.js"></script>\n<script src="local-ai-ui.js"></script>'],
  ['  renderCompanionUI();\n\n})();',`  renderCompanionUI();
  window.NeuroCoreLocalAIUI.mount({
    context:()=>{const w=engine.island,p=w.population();return {turn:w.turn,residents:p.residents,eggs:p.eggs,wood:w.wood,gems:w.gems};},
    speak:async(who,text)=>{
      if(appHidden||desktopIsHidden())return;
      if(who==='gizmo'){speakGremlinText(text,false);return;}
      const c=engine.companion;
      if(!c?.voiceEnabled)return;
      await gremlinVoice.speak(text,{speaker:'nova',voiceURI:c.voiceURI||'',lang:'fr-FR',pitch:c.pitch,rate:c.rate,waitForEnd:true,beepFallback:false});
    }
  });

})();`]
]);
html=patch(html,[
  ['  <!-- Onglets fonctionnels -->',fs.readFileSync(path.join(__dirname,'cognition-panel.html'),'utf8')+'\n  <!-- Onglets fonctionnels -->'],
  ['<script src="local-ai-ui.js"></script>','<script src="local-ai-ui.js"></script>\n<script src="cognition-ui.js"></script>'],
  ['  window.NeuroCoreLocalAIUI.mount({','  window.NeuroCoreCognitionUI.mount(()=>engine,()=>scheduleAutoSave());\n  window.NeuroCoreLocalAIUI.mount({']
]);
html=patch(html,[
  ['  <!-- Onglets fonctionnels -->',fs.readFileSync(path.join(__dirname,'world3d-panel.html'),'utf8')+'\n  <!-- Onglets fonctionnels -->'],
  ['<script src="cognition-ui.js"></script>','<script src="cognition-ui.js"></script>\n<script src="world3d.js"></script>\n<script src="world3d-ui.js"></script>'],
  ['  window.NeuroCoreCognitionUI.mount(()=>engine,()=>scheduleAutoSave());',`  window.NeuroCoreCognitionUI.mount(()=>engine,()=>scheduleAutoSave());
  window.NeuroCoreWorld3DUI.mount({getEngine:()=>engine,names:regions,isHidden:desktopIsHidden,openMap:i=>{
    if(!desktopReady){toast('Restauration en cours');return;}
    if(!$('islandPanel').open)$('openIsland').click();
    if($('islandPanel').open)pickSite(i);
  }});`]
]);
fs.writeFileSync(path.join(dst,'index.html'),html);
const enginePath=path.join(dst,'neurocore.js');
const cognitionPatches=[
  ['  class IslandProfile {',fs.readFileSync(path.join(__dirname,'context-cognition.js'),'utf8')+'\n  class IslandProfile {'],
  ['      this.steps=count(o.steps);','      this.steps=count(o.steps);\n      this.cognition=new ContextCognition(o.cognition);'],
  ['      this.auto=o.auto!==false;\n      this.turn=int(o.turn);','      this.auto=o.auto!==false;\n      this.cognitionEnabled=o.cognitionEnabled!==false;\n      this.turn=int(o.turn);'],
  ['        jobs[i]=this.minds[i].predict(options,[1,hungry,tired,+night,this.ripe/6,+!!this.project],',`        const cognitiveX=[1,hungry,tired,+night,this.ripe/6,+!!this.project];
        if(this.cognitionEnabled && options.length>1 && hungry<.45 && actor.energy>.5){
          for(const task of options){
            if(task.action==='eat'||task.action==='sleep')continue;
            const k=islandActions.indexOf(task.action)+(night?8:0);
            const estimate=profile.cognition.estimate(this.minds[i].memory,task.action,cognitiveX);
            task.drive+=profile.cognition.bias(k,estimate,profile.outcomes[k].own);
          }
        }
        jobs[i]=this.minds[i].predict(options,cognitiveX,`],
  ['        job.expected=job.prediction.expected;',`        job.expected=job.prediction.expected;
        if(this.cognitionEnabled){
          const estimate=profile.cognition.estimate(this.minds[i].memory,job.action,cognitiveX);
          job.contextForecast=profile.cognition.forecast(job.prediction.k,job.expected,estimate);
          if(job.contextForecast)job.expected=job.contextForecast.used;
        }`],
  ['      if(job.prediction)this.checkResult(turn,job.prediction,reward);','      if(job.prediction)this.checkResult(turn,job.prediction,reward);\n      if(job.contextForecast)this.cognition.observe(turn,job.contextForecast,reward);']
];
fs.writeFileSync(enginePath,patch(patch(fs.readFileSync(enginePath,'utf8'),enginePatches),cognitionPatches));
console.log('NeuroCore Windows 1.74.0 : planète WebGL 3D, mémoire contextuelle, IA locale et autonomie.');

