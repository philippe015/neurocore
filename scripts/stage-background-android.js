'use strict';
const fs=require('node:fs'),path=require('node:path'),root=path.resolve(__dirname,'..');
const p=path.join(root,'www/index.html');
let html=fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
if(html.includes('SNN v1.72.0')&&html.includes('__ncBackgroundTick')){console.log('Veille Android déjà préparée.');process.exit(0);}
if(!html.includes('SNN v1.71.0')||!html.includes('world3dSwitch'))throw Error('Préparer d’abord le profil Android 1.71.0.');
const pairs=[
 ['SNN v1.71.0 · Évolution cognitive et planète 3D','SNN v1.72.0 · Planète active écran éteint'],
 ['<script src="world3d-ui.js"></script>','<script src="world3d-ui.js"></script>\n<script src="background-clock.js"></script>'],
 ['              <div id="islandReport"',`              <div id="planetBackgroundPanel" style="border:1px solid #326478;border-radius:10px;padding:9px;margin:7px 0">
                <strong>Planète active · écran éteint</strong>
                <div style="margin:6px 0"><button type="button" id="planetBackgroundToggle">Activer la veille active</button></div>
                <small id="planetBackgroundStatus" role="status">Facultatif · jusqu’à 8 h par activation · consommation de batterie accrue. Gardez l’île ouverte. Notification avec arrêt.</small>
              </div>
              <div id="islandReport"`],
 ['  let replaying=null;',`  let replaying=null;
  let backgroundArmed=false,backgroundPaused=false,backgroundBusy=false,backgroundSavedAt=0;
  const bgPlugin=()=>window.Capacitor?.Plugins?.PlanetBackground;
  const bgButton=$('planetBackgroundToggle'),bgStatus=$('planetBackgroundStatus');
  function bgStatusUI(message){
    bgButton.disabled=backgroundBusy||!bgPlugin();
    bgButton.textContent=backgroundArmed?'Arrêter la veille active':'Activer la veille active';
    if(message)bgStatus.textContent=message;
  }
  async function stopBackground(message){
    backgroundArmed=false;backgroundPaused=false;
    bgStatusUI(message||'Veille active arrêtée. Le rattrapage habituel reste disponible.');
    try{await bgPlugin()?.stop();}catch{}
  }
  bgButton.onclick=async()=>{
    if(backgroundBusy)return;
    if(backgroundArmed){await stopBackground();return;}
    if(!$('islandPanel').open||islandPaused||!engine.island.awayEnabled){bgStatusUI('Ouvrez l’île sans pause et activez la progression en veille.');return;}
    if(!bgPlugin()){bgStatusUI('Disponible uniquement dans l’APK Android.');return;}
    backgroundBusy=true;bgStatusUI('Démarrage du service Android…');
    try{
      const r=await bgPlugin().start();
      if(!r?.ok)throw Error('Service non démarré');
      backgroundArmed=true;backgroundSavedAt=0;
      if(!$('islandPanel').open||islandPaused||!engine.island.awayEnabled){await stopBackground();return;}
      bgStatusUI('Veille active · verrouillez l’écran. Notification de contrôle · maximum 8 h.');
    }catch(error){bgStatusUI('Activation impossible : '+String(error.message||error));}
    finally{backgroundBusy=false;bgStatusUI();}
  };
  window.__ncBackgroundPause=()=>{if(backgroundArmed){backgroundPaused=true;markIslandAway();}};
  window.__ncBackgroundResume=()=>{
    backgroundPaused=false;
    resumeVillage();
    if(bgPlugin()&&backgroundArmed)bgPlugin().status().then(r=>{if(!r.running&&!r.requested)window.__ncBackgroundStopped();}).catch(()=>{});
  };
  window.__ncBackgroundStopped=()=>{
    backgroundArmed=false;backgroundPaused=false;
    bgStatusUI('Service arrêté. Le rattrapage habituel reste disponible.');
    if(!document.hidden&&!appHidden)resumeVillage();
  };
  window.__ncBackgroundTick=()=>{
    if(!backgroundArmed||!$('islandPanel').open||islandPaused||!engine.island.awayEnabled)return false;
    if(saveManager.isRestoring||replaying)return true;
    backgroundPaused=true;
    const w=engine.island,now=Date.now();
    if(!w.awaySince)w.leaveIslandRunning(now);
    const result=window.NeuroCoreBackgroundClock.advance(w,engine.gremlin,engine.companion,now,50);
    if(result.turns){
      scheduleAutoSave();
      if(now-backgroundSavedAt>=30000){backgroundSavedAt=now;saveManager.flushSyncFallback();saveManager.flushNow({reason:'android_background'});}
    }
    return true;
  };
  if(!bgPlugin())bgStatusUI('Disponible uniquement dans l’APK Android.');
  $('islandPanel').addEventListener('close',()=>{if(backgroundArmed)void stopBackground('Île fermée · veille active arrêtée.');});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)window.__ncBackgroundResume();});`],
 ['if(document.hidden || !w.awaySince || replaying===w)return;','if(document.hidden || backgroundPaused || !w.awaySince || replaying===w)return;'],
 ['    engine.island.awayEnabled=e.target.checked;','    engine.island.awayEnabled=e.target.checked;\n    if(!e.target.checked&&backgroundArmed)void stopBackground();'],
 ["  $('islandPause').onclick=()=>{islandPaused=!islandPaused;refreshIsland();};","  $('islandPause').onclick=()=>{islandPaused=!islandPaused;if(islandPaused&&backgroundArmed)void stopBackground('Île en pause · veille active arrêtée.');refreshIsland();};"],
 ['if(!islandPaused && !w.awaySince && !document.hidden) {','if(!islandPaused && !backgroundPaused && !w.awaySince && !document.hidden) {']
];
for(const [from,to] of pairs){if(!html.includes(from))throw Error('Source Android incompatible : '+from);html=html.replace(from,to);}
html=html.replaceAll('v1.71.0','v1.72.0');
fs.copyFileSync(path.join(__dirname,'background-clock.js'),path.join(root,'www/background-clock.js'));
fs.writeFileSync(p,html);
console.log('Android 1.72.0 : service de veille et horloge sans double progression.');
