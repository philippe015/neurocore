'use strict';
const { app, BrowserWindow, protocol, session, shell, ipcMain, powerMonitor, dialog } = require('electron');
const fs = require('node:fs');
const {WindowsVoice} = require('./windows-voice.cjs');
const {DesktopBackups,bounded,checked}=require('./backups.cjs');
const path = require('node:path');
const {LocalAI}=require('./local-ai.cjs');
const localAI=new LocalAI();

const origin = 'neurocore://app';
const indexURL = origin + '/index.html';
const smoke = process.argv.includes('--smoke-test');
if(smoke){app.commandLine.appendSwitch('use-angle','swiftshader');app.commandLine.appendSwitch('enable-unsafe-swiftshader');}
const report = process.argv.find(a => a.startsWith('--smoke-report='))?.slice('--smoke-report='.length);
const types = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/neurocore.js', 'text/javascript; charset=utf-8'],
  ['/immersion.js', 'text/javascript; charset=utf-8'],
  ['/planet.js', 'text/javascript; charset=utf-8'],
  ['/desktop-clock.js', 'text/javascript; charset=utf-8'],
  ['/local-ai-ui.js', 'text/javascript; charset=utf-8'],
  ['/cognition-ui.js', 'text/javascript; charset=utf-8'],
  ['/world3d.js', 'text/javascript; charset=utf-8'],
  ['/world3d-ui.js', 'text/javascript; charset=utf-8']
]);
protocol.registerSchemesAsPrivileged([{ scheme: 'neurocore', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true
} }]);

// Un emplacement stable, même si l'EXE portable est déplacé ou remplacé.
const profile = smoke ? fs.mkdtempSync(path.join(app.getPath('temp'), 'neurocore-smoke-'))
  : path.join(app.getPath('appData'), 'NeuroCore');
fs.mkdirSync(profile, {recursive: true});
app.setPath('userData', profile);
app.setPath('sessionData', profile);

function isAppURL(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'neurocore:' && u.hostname === 'app' && !u.port &&
      !u.username && !u.password;
  } catch { return false; }
}
function openExternal(value) {
  try {
    const u = new URL(value);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      void shell.openExternal(u.href).catch(console.error);
    }
  } catch { /* unsupported URL */ }
}
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http:",
  "connect-src 'self' https: http:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-src 'none'"
].join('; ');

let win;
let suspended=false,closing=false;
const backups=new DesktopBackups(path.join(profile,'Backups'));
const state=()=>({hidden:!win||win.isMinimized()||!win.isVisible(),suspended});
function emitState(){if(win&&!win.isDestroyed())win.webContents.send('nc-window-state',state());}
const voices = new WindowsVoice(state => { if(win && !win.isDestroyed()) win.webContents.send('nc-tts-state',state); });
function assertVoiceSender(event){ if(!win || event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame || !isAppURL(event.senderFrame.url)) throw Error('TTS sender not authorized'); }
ipcMain.handle('nc-tts-available',async event=>{assertVoiceSender(event);return {available:(await voices.list()).length>0};});
ipcMain.handle('nc-tts-voices',async event=>{assertVoiceSender(event);return {voices:await voices.list()};});
ipcMain.handle('nc-tts-speak',(event,input)=>{assertVoiceSender(event);return voices.speak(input);});
ipcMain.handle('nc-tts-stop',event=>{assertVoiceSender(event);return voices.stop();});

function desktopIPC(name,handler){ipcMain.handle(name,(event,arg)=>{assertVoiceSender(event);return handler(arg);});}
desktopIPC('nc-window-state',state);
desktopIPC('nc-ai-models',input=>localAI.models(input));
desktopIPC('nc-ai-chat',input=>localAI.chat(input));
desktopIPC('nc-ai-cancel',()=>localAI.cancel());
desktopIPC('nc-save',a=>backups.save(a?.key,a?.content));
desktopIPC('nc-load',key=>backups.load(key));
desktopIPC('nc-delete',key=>backups.remove(key));
desktopIPC('nc-mirror',text=>backups.mirror(text));
desktopIPC('nc-backup-status',()=>backups.status());
desktopIPC('nc-history-list',()=>backups.list());
desktopIPC('nc-history-archive',a=>{if(!['manual','pre'].includes(a?.kind))throw Error('Type invalide');return backups.archive(a.content,a.kind);});
desktopIPC('nc-history-read',id=>backups.read(id));
desktopIPC('nc-open-backups',async()=>{await backups.init();const error=await shell.openPath(backups.root);return {ok:!error,error};});
desktopIPC('nc-pick-restore',async()=>{
  const result=await dialog.showOpenDialog(win,{title:'Restaurer un cerveau NeuroCore',defaultPath:backups.root,properties:['openFile'],filters:[{name:'NeuroCore JSON',extensions:['json']}]});
  if(result.canceled||!result.filePaths[0])return {ok:false,cancelled:true};
  const content=await bounded(result.filePaths[0]);
  const data=JSON.parse(content);
  if(data?.format==='neurocore-snapshot')checked(content,'snapshot');else checked(content,'brain');
  return {ok:true,name:path.basename(result.filePaths[0]),content};
});

app.on('before-quit',()=>{localAI.cancel();voices.stop();});
function finishSmoke(result) {
  if (report) fs.writeFileSync(report, JSON.stringify(result, null, 2), 'utf8');
  if (!result.ok) console.error(result.error);
  app.exit(result.ok ? 0 : 1);
}
async function createWindow() {
  protocol.handle('neurocore', async request => {
    const u = new URL(request.url);
    if (!isAppURL(request.url) || !types.has(u.pathname) || request.method !== 'GET') {
      return new Response('Not found', {status: 404});
    }
    const bytes = await fs.promises.readFile(path.join(__dirname, 'www', u.pathname.slice(1)));
    return new Response(bytes, {headers: {'Content-Type': types.get(u.pathname),
      'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff'}});
  });

  const ses = session.defaultSession;
  // Seule l'interface locale peut demander caméra ou microphone.
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(wc === win?.webContents && permission === 'media' &&
      isAppURL(details.requestingUrl || wc.getURL()) && isAppURL(wc.getURL()));
  });
  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) =>
    wc === win?.webContents && permission === 'media' &&
    isAppURL(requestingOrigin) && isAppURL(wc.getURL()));
  win = new BrowserWindow({
    title: 'NeuroCore v1.74.0 — Planète interactive 3D',
    width: 1280, height: 900, minWidth: 560, minHeight: 480,
    backgroundColor: '#080c14', show: false, autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true,
      webSecurity: true, backgroundThrottling: false,
      spellcheck: false, preload:path.join(__dirname,'preload.cjs')
    }
  });
  win.setMenu(null);
  for(const name of ['show','hide','minimize','restore'])win.on(name,emitState);
  powerMonitor.on('suspend',()=>{suspended=true;emitState();});
  powerMonitor.on('resume',()=>{suspended=false;emitState();});
  win.on('close',event=>{if(smoke||closing)return;event.preventDefault();closing=true;const target=win;const flush=target.webContents.executeJavaScript('window.__desktopPrepareClose?.()').catch(()=>{});Promise.race([flush,new Promise(resolve=>setTimeout(resolve,3500))]).finally(()=>{if(!target.isDestroyed())target.destroy();});});
  win.webContents.setWindowOpenHandler(({url}) => {
    openExternal(url);
    return {action: 'deny'};
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppURL(url)) { event.preventDefault(); openExternal(url); }
  });
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { event.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    if (input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r')) {
      // Ne pas recharger par erreur et interrompre une simulation.
      event.preventDefault();
    }
  });
  win.on('closed', () => { voices.stop(); win = undefined; });
  await win.loadURL(indexURL);
  if (smoke) {
    const mock=require('node:http').createServer(async(req,res)=>{
      res.setHeader('Content-Type','application/json');
      if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'neurocore-test'}]}));
      if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end();}
      let body='';for await(const chunk of req)body+=chunk;
      const data=JSON.parse(body);
      res.end(JSON.stringify({choices:[{message:{content:data.messages[0].content.includes('Nova')?'Bonjour de Nova':'Bonjour de Gizmo'},finish_reason:'stop'}]}));
    });
    await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve));
    let aiReport;
    try{
      const port=mock.address().port;
      aiReport=await win.webContents.executeJavaScript(`(async()=>{const a=window.neurocoreLocalAI;if(!a||!document.getElementById('localAIPanel'))throw Error('Interface IA absente');const models=await a.models({port:${port}});if(!models.models.includes('neurocore-test'))throw Error('Catalogue IA absent');const replies=[];for(const speaker of ['gizmo','nova']){const r=await a.chat({port:${port},model:'neurocore-test',speaker,prompt:'Bonjour',tokens:64,context:{turn:42}});replies.push(r.reply);}if(replies.join('|')!=='Bonjour de Gizmo|Bonjour de Nova')throw Error('Dialogue IA incorrect');return {models:models.models,replies};})()`);
    }finally{mock.closeAllConnections();await new Promise(resolve=>mock.close(resolve));}
    const globeReport=await win.webContents.executeJavaScript(`(()=>{const lib=window.NeuroCoreWorld3D,e=window.__neurocoreEngine,panel=document.getElementById('world3dPanel');if(!lib||!panel||!e)throw Error('Explorateur 3D absent');const m=lib.mesh(e.island,e.companion.enabled);if(m.counts.sites!==48||m.vertices.length<10000||!m.vertices.every(Number.isFinite))throw Error('Géométrie 3D incorrecte');const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;let rendered=false;try{const renderer=lib.create(canvas);renderer.setWorld(e.island,e.companion.enabled);renderer.render(lib.camera(0,0,0,4/3));const gl=canvas.getContext('webgl'),pixel=new Uint8Array(4);gl.readPixels(160,120,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);if(gl.getError()!==gl.NO_ERROR||pixel[2]<30||pixel[1]<20)throw Error('Rendu 3D vide ou invalide');rendered=true;}catch(error){if(!String(error.message).includes('WebGL indisponible'))throw error;}return {vertices:m.vertices.length/6,sites:m.counts.sites,rendered,fallback:!rendered};})()`);
    const voiceReport = await win.webContents.executeJavaScript("(async()=>{if(!window.neurocoreWindowsVoice)throw Error('Bridge vocal absent');const r=await window.neurocoreWindowsVoice.getVoices();if(!Array.isArray(r.voices))throw Error('Catalogue SAPI invalide');return r.voices.map(v=>({name:v.name,lang:v.lang,gender:v.gender}));})()");
    if (!voiceReport.length) throw Error('Aucune voix native Windows pour le test');
    const probes = [await voices.probe('gremlin'),await voices.probe('nova')];
    if(probes.some(v=>v.bytes<=44))throw Error('Synthèse vocale vide');
    const state = await win.webContents.executeJavaScript(
      "(function(){ const e=window.__neurocoreEngine;" +
      "if(!e||!window.NeuroCore||!e.island||typeof e.island.society!=='function')throw Error('Moteur non initialisé');" +
      "if(!document.getElementById('cognitionPanel')||!e.island.profiles.every(p=>p.cognition.cells.length===16))throw Error('Cognition contextuelle absente');" +
      "if(!document.title.includes('1.74.0')||!document.getElementById('villageTrades')||!document.getElementById('nursery'))throw Error('Interface Grimlis absente');" +
      "const saved=e.exportBrain(); const copy=new window.NeuroCore.NeuroCoreEngine({seed:2026}); copy.importBrain(saved);" +
      "if(JSON.stringify(copy.island.population())!==JSON.stringify(e.island.population()))throw Error('Restauration incohérente');" +
      "localStorage.setItem('desktop-smoke','ok'); return {title:document.title,origin:location.origin,population:e.island.population()};})()");
    await win.loadURL(indexURL);
    const autonomy = await win.webContents.executeJavaScript("(async()=>{const e=window.__neurocoreEngine;const wait=ms=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<30&&!window.__desktopReady;i++)await wait(200);if(!window.__desktopReady)throw Error('Restauration au démarrage inachevée');e.companion.enabled=true;const before=e.island.turn;await wait(6500);if(e.island.turn<=before)throw Error('Planète inactive en arrière-plan');const after=e.island.turn;const saved=await window.neurocoreDesktopSaves.archive(e.exportBrain(),'manual');const rows=await window.neurocoreDesktopSaves.list();if(!rows.some(v=>v.id===saved.id))throw Error('Historique absent');const copy=await window.neurocoreDesktopSaves.read(saved.id);if(JSON.parse(copy.content).island.turn!==after)throw Error('Archive incorrecte');return {before,after,archive:saved.id};})()");
    const restored = await win.webContents.executeJavaScript(
      "localStorage.getItem('desktop-smoke')==='ok' && !!window.__neurocoreEngine");
    if (!restored) throw Error('Le stockage local ne survit pas au rechargement');
    finishSmoke({ok:true, state, restored, voiceReport, probes, autonomy, aiReport, globeReport});
    return;
  }
  win.show();
}

if (!smoke && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(createWindow).catch(error => {
    if (smoke) finishSmoke({ok:false,error:String(error.stack || error)});
    else { console.error(error); app.exit(1); }
  });
  app.on('window-all-closed', () => app.quit());
}

