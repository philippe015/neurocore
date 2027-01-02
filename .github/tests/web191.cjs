'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const NC=require('../../docs/app/neurocore.js'),cam=require('../../docs/app/web-camera.js');
const app='docs/app/',html=fs.readFileSync(app+'index.html','utf8');
const sites=JSON.parse(html.match(/const sites=(\[\[.*?\]\]);/)[1]);
const names=html.match(/const regions=\[(.*?)\];/)[1].replaceAll("'","").split(',');
const e=new NC.NeuroCoreEngine({seed:191}),w=e.island;
w.turn=264;
for(let z=0;z<16;z++){
  w.nests[z]=[1,37,73,109,145,181].map((laid,k)=>{
    const row={parent:k%2,laid};row.mind=w.newGrimliMind(row,z,k);
    row.mind.history=[{id:k%3,turn:w.turn,reward:.3,expected:.4}];
    return row;
  });
  w.plots[z*6+2]={kind:'tower',level:1};
}
const original=JSON.stringify(w);
for(let z=0;z<16;z++){
  assert.equal(cam.visible(w,z).length,6);
  for(let k=0;k<6;k++){
    const a=cam.resident(w,z,k,1,sites),b=w.grimliPose(z,k,1);
    assert.equal(a.x,(b.x-300)/16);assert.equal(a.z,(246-b.y)/16);
    assert(Number.isFinite(a.heading));assert(a.y>0&&a.y<1);
    for(const angle of [0,1.9,-2.8])for(const zoom of [1,4]){
      const position=cam.tracking(w,z,a,angle,.1,zoom,sites);
      const dx=a.x-position.x,dz=a.z-position.z;
      assert(position.y>a.y);
      assert(Math.abs(Math.atan2(dx,dz)-position.heading)<1e-8);
      assert(Math.abs(Math.atan2(a.y-position.y,Math.hypot(dx,dz))-position.tilt)<1e-8);
    }
  }
}
assert.equal(JSON.stringify(w),original);
const position={x:0,y:1,z:0};
cam.travel(position,0,1,1,1,1);assert(Math.abs(Math.hypot(position.x,position.z)-7)<1e-8);
cam.travel(position,0,1,1,1,100);assert.deepEqual(position,{x:29,y:21,z:29});
cam.travel(position,0,-1,-1,-1,100);assert.deepEqual(position,{x:-29,y:.65,z:-29});
const staged=require('../../scripts/web191-profile.cjs');
assert.equal(staged('planet.js','same'),'same');
assert(fs.readFileSync(app+'sw.js','utf8').includes("'./web-camera.js'"));
console.log('96 points de vue, centrage et limites de vol, moteur inchangé OK');

// Exercer la scène et le repli logiciel complets, même sans carte graphique.
const elements=new Map(),events={},buttonIds=['map','g','n','cameraToggle'];
let draws=0,clock=0,selected=0;
const ctx=new Proxy({fill(){draws++;}},{get:(obj,key)=>obj[key]??(()=>{})});
function $(id){
  if(!elements.has(id))elements.set(id,{
    id,style:{},dataset:{},classList:{toggle(){}},firstElementChild:{style:{}},options:[],
    add(item){this.options.push(item);},replaceChildren(){this.options=[];},
    querySelectorAll(){return buttonIds.map($);},querySelector(s){return $(s.match(/"(.*?)"/)[1]);},
    getContext(type){return type==='2d'?ctx:null;},setAttribute(key,value){this[key]=value;},
    addEventListener(){},click(){this.onclick();},contains(){return false;},setPointerCapture(){},
    clientWidth:400,clientHeight:280,getBoundingClientRect:()=>({left:0,top:0,width:400,height:280})
  });
  return elements.get(id);
}
const scope={console,performance:{now:()=>clock},matchMedia:()=>({matches:true}),
  document:{getElementById:$,hidden:false,addEventListener(){}},
  Option:class{constructor(label,value){this.value=value;this.textContent=label;}},
  NeuroCoreWorldArt:require('../../docs/app/web-world-art.js'),
  addEventListener(name,fn){events[name]=fn;}};
scope.window=scope;
vm.createContext(scope);
for(const file of ['web-camera.js','immersion.js'])vm.runInContext(fs.readFileSync(app+file,'utf8'),scope,{filename:file});
const view=scope.createIslandView($('islandPanel'),sites,names,{world:()=>w,selected:()=>selected,go:i=>{selected=i;}});
const jobs=w.decisions(e.gremlin,e.companion);
function render(t=1){
  const before=draws;clock+=200;
  assert(view.needsFrame(w,t));
  view.render(w,e.gremlin,e.companion,jobs,t,0);
  assert(draws>before&&view.active,$('eyeError').textContent);
  assert.equal($('eyeWrap').dataset.renderer,'software');
}
$('cameraToggle').click();render();
assert.match($('eyeTitle').textContent,/Lumi/);assert(!view.needsFrame(w,1));
$('cameraRegion').value='15';$('cameraRegion').onchange();
$('cameraResident').value='5';$('cameraResident').onchange();render();
assert.match($('eyeTitle').textContent,/Orzo/);
$('follow').click();render();
const first=$('eyeWrap').dataset.camera;
render(2);
assert.notEqual($('eyeWrap').dataset.camera,first);
$('free').click();render();
const free=$('eyeWrap').dataset.camera;
events.keydown({target:$('free'),key:'z',preventDefault(){}});render();
events.keyup({key:'z'});assert.notEqual($('eyeWrap').dataset.camera,free);
$('cameraHome').click();render();assert.equal($('eyeWrap').dataset.camera,free);
const cv=$('eyeFallbackCanvas');
const ev=(pointerId,clientX,clientY)=>({pointerId,clientX,clientY,button:0});
cv.onpointerdown(ev(0,170,140));cv.onpointerdown(ev(1,230,140));cv.onpointermove(ev(1,350,140));
assert.equal($('eyeWrap').dataset.zoom,'3');cv.onpointerup(ev(1));
render();const pinched=$('eyeWrap').dataset.camera;
cv.onpointermove(ev(0,225,140));cv.onpointerup(ev(0));render();
assert.notEqual($('eyeWrap').dataset.camera,pinched);
$('map').click();assert(!view.active&&$('cameraDeck').hidden);
$('childName').value='3';$('childEyes').click();render();
assert.match($('eyeTitle').textContent,/Orna/);
$('g').click();render();assert($('cameraDeck').hidden);
assert.equal(JSON.stringify(w),original);
w.nests[15][5].laid=260;
$('cameraToggle').click();view.sync(e.gremlin,e.companion);
assert.equal($('cameraResident').options.length,5);
w.nests[15]=[];view.sync(e.gremlin,e.companion);render();
assert.equal($('eyeWrap').dataset.mode,'free');assert($('eyes').disabled&&$('follow').disabled);
console.log('Caméra libre, suivi, regard, navigation par fiche, zoom, pause, œufs et rendu logiciel OK');
