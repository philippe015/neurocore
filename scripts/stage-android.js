'use strict';
// Build profile: the shared 1.70.0 sources remain available to desktop/stage.cjs.
// Apply Android features only in the APK build checkout, before cap sync.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8'),write=(p,s)=>fs.writeFileSync(path.join(root,p),s,'utf8');
function patch(text,pairs){
  text=text.replace(/\r\n/g,'\n');
  for(const [from,to] of pairs){if(!text.includes(from))throw Error('Source incompatible : '+from.slice(0,90));text=text.replace(from,to);}
  return text;
}
const engine=read('www/neurocore.js'),htmlSource=read('www/index.html');
if((htmlSource.includes('SNN v1.71.0')||htmlSource.includes('SNN v1.72.0'))&&engine.includes('class ContextCognition')&&htmlSource.includes('world3dSwitch')){
  console.log('Profil Android 1.71.0 déjà préparé.');process.exit(0);
}
if(!htmlSource.includes('SNN v1.70.0')||engine.includes('class ContextCognition'))throw Error('Version de base inattendue');
const cognitionPatches=[
  ['  class IslandProfile {',read('desktop/context-cognition.js')+'\n  class IslandProfile {'],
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
const enhanced=patch(engine,cognitionPatches);
let panel=read('desktop/world3d-panel.html')
  .replace('id="world3dPanel"','id="world3dPanel" hidden')
  .replace('height:clamp(330px,48vw,640px)','height:clamp(260px,42vh,520px)')
  .replace('Glisser pour tourner · molette pour zoomer','Glisser pour tourner · pincer pour zoomer');
let cognitivePanel=read('desktop/cognition-panel.html').replace('minmax(230px,1fr)','minmax(min(230px,100%),1fr)');
const html=patch(htmlSource,[
  ['SNN v1.70.0 · Société des Grimlis','SNN v1.71.0 · Évolution cognitive et planète 3D'],
  ['</style>',`#islandPanel #world3dSwitch{padding:4px;color:#a5f3ec;border-color:#398f92;font-size:13px}
#islandPanel #world3dPanel[hidden]{display:none!important}
#islandPanel.onPlanet3D :is(#climatePanel,#islandMap,#zoneControls,#zoneInfo,#planetView,#eyeWrap){display:none!important}
#world3dPanel .row{display:flex;flex-wrap:wrap}
#world3dPanel select{max-width:100%}
#world3dPanel input[type=range]{width:110px;min-height:40px;accent-color:#8bf7d8}
#world3dPanel label{max-width:100%;font-size:12px}
#world3dPanel #world3dCanvas{max-width:100%}
#islandPanel.isleFull #world3dCanvas{height:clamp(280px,62vh,680px)!important}
@media(max-width:420px){#viewRow{flex-wrap:wrap}#viewRow #eyeButtons{min-width:100%;order:2}#world3dPanel{padding:8px!important}#world3dPanel #world3dHud{font-size:10px!important}}
</style>`],
  ['<button type="button" id="planetSwitch" aria-pressed="false" aria-controls="planetView">🌐 Planète</button>','<button type="button" id="planetSwitch" aria-pressed="false" aria-controls="planetView">🌐 Planète</button><button type="button" id="world3dSwitch" aria-pressed="false" aria-controls="world3dPanel">3D</button>'],
  ['              <section id="planetView" hidden',panel+'\n              <section id="planetView" hidden'],
  ['  <!-- Onglets fonctionnels -->',cognitivePanel+'\n  <!-- Onglets fonctionnels -->'],
  ['<script src="planet.js"></script>','<script src="planet.js"></script>\n<script src="cognition-ui.js"></script>\n<script src="world3d.js"></script>\n<script src="world3d-ui.js"></script>'],
  ['    if(eyes.active){\n      const jobs=w.decisions(g,c);','    if($(\'islandPanel\').classList.contains(\'onPlanet3D\')){$(\'islandBar\').value=islandProgress;return;}\n    if(eyes.active){\n      const jobs=w.decisions(g,c);'],
  ['  renderCompanionUI();\n\n})();',`  renderCompanionUI();
  window.NeuroCoreCognitionUI.mount(()=>engine,()=>scheduleAutoSave());
  const android3DPanel=$('world3dPanel');
  function closeAndroid3D(){
    android3DPanel.open=false;android3DPanel.hidden=true;
    $('islandPanel').classList.remove('onPlanet3D');
    $('world3dSwitch').setAttribute('aria-pressed','false');
  }
  function openAndroid3D(){
    $('eyeButtons').querySelector('button').click();
    android3DPanel.hidden=false;android3DPanel.open=true;
    $('islandPanel').classList.add('onPlanet3D');
    $('world3dSwitch').setAttribute('aria-pressed','true');
    $('world3dRegion').value=String(Math.floor(islandSelected/6));
    $('world3dRegion').dispatchEvent(new Event('change'));
  }
  $('world3dSwitch').onclick=()=>android3DPanel.open?closeAndroid3D():openAndroid3D();
  $('eyeButtons').addEventListener('click',closeAndroid3D);
  $('planetSwitch').addEventListener('click',closeAndroid3D);
  $('islandPanel').addEventListener('close',closeAndroid3D);
  android3DPanel.addEventListener('toggle',()=>{if(!android3DPanel.open)closeAndroid3D();});
  window.NeuroCoreWorld3DUI.mount({getEngine:()=>engine,names:regions,isHidden:()=>appHidden||document.hidden||!$('islandPanel').open,
    openMap:i=>{closeAndroid3D();pickSite(i);}});
  $('world3dFull').onclick=()=>setIslandFull(!$('islandPanel').classList.contains('isleFull'));

})();`]
]).replaceAll('v1.70.0','v1.71.0');
let ui=read('desktop/world3d-ui.js').replace('sur ce PC','sur ce téléphone')
  .replace('Math.min(1.6,window.devicePixelRatio||1)','Math.min(1.25,window.devicePixelRatio||1)')
  .replace('Math.min(2000,Math.round(rect.width*dpr))','Math.min(1280,Math.round(rect.width*dpr))')
  .replace('Math.min(1400,Math.round(rect.height*dpr))','Math.min(1000,Math.round(rect.height*dpr))')
  .replace('new ResizeObserver(()=>{dirty=true;request();}).observe(canvas);','if(typeof ResizeObserver===\'function\')new ResizeObserver(()=>{dirty=true;request();}).observe(canvas);else window.addEventListener(\'resize\',()=>{dirty=true;request();});');
const start=ui.indexOf("  canvas.addEventListener('pointerdown'"),end=ui.indexOf("  canvas.addEventListener('keydown'",start);
if(start<0||end<0)throw Error('Contrôles tactiles source inattendue');
ui=ui.slice(0,start)+`  const pointers=new Map();let pinch=null;
  const pair=()=>{const [a,b]=pointers.values();return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));};
  canvas.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return;
    try{canvas.setPointerCapture(e.pointerId);}catch{}
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===1)drag={id:e.pointerId,x:e.clientX,y:e.clientY,travel:0};
    else if(pointers.size===2){pinch={distance:pair(),level};drag=null;}
    canvas.style.cursor='grabbing';
  });
  canvas.addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinch&&pointers.size>=2){setZoom(pinch.level+.55*Math.log2(pair()/pinch.distance));return;}
    if(!drag||drag.id!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.travel+=Math.abs(dx)+Math.abs(dy);drag.x=e.clientX;drag.y=e.clientY;
    const speed=.010*(1-.65*level);lon-=dx*speed;lat=Math.max(-1.48,Math.min(1.48,lat+dy*speed));dirty=true;request();
  });
  function release(e,cancel=false){
    const click=!cancel&&!pinch&&drag&&drag.id===e.pointerId&&drag.travel<10;
    pointers.delete(e.pointerId);
    if(pinch&&pointers.size<2){pinch=null;drag=null;}
    if(!pointers.size){drag=null;canvas.style.cursor='grab';}
    if(!click||!renderer)return;
    const r=canvas.getBoundingClientRect(),c=lib.camera(lon,lat,level,canvas.width/canvas.height),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
    let best=null,dist=Infinity;
    for(const m of renderer.info.markers){
      if(m.kind!=='region'&&!(m.kind==='site'&&level>.62))continue;
      const p=lib.project(m.position,c);if(!p?.visible)continue;
      const d=Math.hypot((p.x-x)*r.width,(p.y-y)*r.height);if(d<25&&d<dist){best=m;dist=d;}
    }
    if(best){chooseSite(best.i??best.z*6);if(best.kind==='region')focusRegion(false);}
  }
  canvas.addEventListener('pointerup',e=>release(e));
  canvas.addEventListener('pointercancel',e=>release(e,true));
  canvas.addEventListener('lostpointercapture',e=>{if(pointers.has(e.pointerId))release(e,true);});
`+ui.slice(end);
for(const [name,content] of Object.entries({'world3d.js':read('desktop/world3d.js'),'world3d-ui.js':ui,'cognition-ui.js':read('desktop/cognition-ui.js')}))write('www/'+name,content);
write('www/neurocore.js',enhanced);write('www/index.html',html);
console.log('Android v1.71.0 : cognition contextuelle et globe WebGL tactile intégrés.');

