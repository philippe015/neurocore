'use strict';
// Stage the same cognitive/3D engine as Android, without native Android services.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),out=path.join(root,'docs/app');
fs.mkdirSync(out,{recursive:true});
const read=f=>fs.readFileSync(path.join(root,'www',f),'utf8');
const write=(f,s)=>fs.writeFileSync(path.join(out,f),s);
let html=read('index.html');
if(!html.includes('SNN v1.72.0')||!html.includes('world3dSwitch'))throw Error('Préparer les profils Android 1.71 puis 1.72 avant le profil Web.');
function replace(a,b){if(!html.includes(a))throw Error('Source incompatible : '+a.slice(0,80));html=html.replace(a,b);}
replace('<title>NeuroCore v1.72.0 — Banc d\'auto-apprentissage SNN</title>',`<title>NeuroCore Web v1.72.0 — Planète Nova</title>
<meta name="theme-color" content="#0b0f14">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-192.png">`);
replace('SNN v1.72.0 · Planète active écran éteint','Web v1.72.0 · Planète 3D');
replace('<div class="telemetry" aria-label="Télémétrie du cerveau">',`<details id="webInstallHelp" style="margin:8px 0;padding:8px;border:1px solid var(--border);border-radius:10px">
      <summary>Installer NeuroCore sur votre appareil</summary>
      <p>Sur iPhone ou iPad : Safari → Partager → Sur l’écran d’accueil. Sur Android ou ordinateur : utilisez le menu d’installation du navigateur.</p>
      <button class="btn btn-sm" id="webInstallButton" type="button" hidden>Installer l’application</button>
      <p id="webOfflineStatus" role="status">Préparation du mode hors connexion…</p>
      <p>La partie est stockée sur cet appareil. Exportez régulièrement le JSON pour conserver une copie ou transférer votre cerveau.</p>
      <a href="../">Retour au site NeuroCore</a>
    </details>
    <div class="telemetry" aria-label="Télémétrie du cerveau">`);
const first=html.indexOf('              <div id="planetBackgroundPanel"'),last=html.indexOf('              <div id="islandReport"',first);
if(first<0||last<0)throw Error('Panneau veille absent');
html=html.slice(0,first)+`              <p style="font-size:12px;color:#8b9bb0">Sur le Web, le navigateur peut suspendre la simulation écran éteint. Le temps écoulé est rattrapé au retour (jusqu’à 8 h).</p>
`+html.slice(last);
const start=html.indexOf('  let backgroundArmed='),end=html.indexOf('  function markIslandAway(){',start);
if(start<0||end<0)throw Error('Service Android absent');
html=html.slice(0,start)+html.slice(end);
replace('document.hidden || backgroundPaused || !w.awaySince','document.hidden || !w.awaySince');
replace('    if(!e.target.checked&&backgroundArmed)void stopBackground();\n','');
replace("islandPaused=!islandPaused;if(islandPaused&&backgroundArmed)void stopBackground('Île en pause · veille active arrêtée.');refreshIsland();","islandPaused=!islandPaused;refreshIsland();");
replace('!islandPaused && !backgroundPaused && !w.awaySince','!islandPaused && !w.awaySince');
replace('<script src="background-clock.js"></script>','<script src="web-install.js" defer></script>');
replace('Vérifie le moteur vocal Android et les voix françaises installées.','Vérifiez les voix françaises disponibles sur votre appareil.');
replace('⚠ Android bloque les URL','⚠ Le navigateur peut bloquer les URL');
write('index.html',require('./web191-profile.cjs')('index.html',require('./web190-profile.cjs')('index.html',require('./web189-profile.cjs')('index.html',require('./web188-profile.cjs')('index.html',require('./web187-profile.cjs')('index.html',require('./web186-profile.cjs')('index.html',require('./web185-profile.cjs')('index.html',require('./web184-profile.cjs')('index.html',require('./web183-profile.cjs')('index.html',require('./web182-profile.cjs')('index.html',require('./web1811-profile.cjs')('index.html',require('./web181-profile.cjs')('index.html',require('./web180-profile.cjs')('index.html',require('./web179-profile.cjs')('index.html',require('./web1781-profile.cjs')('index.html',require('./web178-profile.cjs')('index.html',require('./web177-profile.cjs')(require('./web176-profile.cjs')(require('./web175-profile.cjs')(require('./web174-profile.cjs')(html)))))))))))))))))))));
for(const file of ['neurocore.js','immersion.js','planet.js','cognition-ui.js','world3d.js','world3d-ui.js'])write(file,require('./web191-profile.cjs')(file,require('./web190-profile.cjs')(file,require('./web189-profile.cjs')(file,require('./web188-profile.cjs')(file,require('./web187-profile.cjs')(file,require('./web186-profile.cjs')(file,require('./web185-profile.cjs')(file,require('./web181-profile.cjs')(file,require('./web179-profile.cjs')(file,require('./web1781-profile.cjs')(file,require('./web178-profile.cjs')(file,file==='neurocore.js'?require('./web177-engine.cjs')(read(file)):read(file)))))))))))));
console.log('NeuroCore Web v1.91.0 préparé.');
