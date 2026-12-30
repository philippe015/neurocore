'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {NeuroCoreEngine:Engine}=require('../www/neurocore.js');
const {NeuroCoreEngine:Old}=require('../neurocore.js');
const G=require('../www/world3d.js');
const html=fs.readFileSync('www/index.html','utf8');
assert(html.includes('v1.71.0')&&html.includes('world3dSwitch')&&html.includes('cognitionPanel'));
const old=new Old({seed:2026});old.companion.enabled=true;
for(let i=0;i<80;i++)old.island.step(old.gremlin,old.companion);
const e=new Engine();e.importBrain(old.exportBrain());
assert.equal(e.island.turn,old.island.turn);assert.deepEqual(e.island.population(),old.island.population());assert.deepEqual(e.island.plots,old.island.plots);
assert(e.island.profiles.every(p=>p.cognition.cells.every(c=>c.n===0)));
const w=e.island;
const c=w.profiles[0].cognition,x=[1,.2,.2,0,.4,1];
const memory=Array.from({length:16},()=>({action:'gather',x:x.slice(),reward:.8}));
assert.equal(c.estimate(memory.slice(0,3),'gather',x),null);assert.equal(c.estimate(memory,'gather',[1,.2,.2,1,.4,1]),null);
const sample=c.estimate(memory,'gather',x);assert(sample.samples===16);
for(let i=1;i<=8;i++)c.observe(i,c.forecast(5,-.5,sample),.8);
assert(c.weight(5)>0&&c.weight(5)<=.6);assert.equal(w.profiles[1].cognition.weight(5),0);
for(let n=0;n<350;n++){
  const before=JSON.stringify(w.profiles.map(p=>p.cognition));
  const a=w.decisions(e.gremlin,e.companion),b=w.decisions(e.gremlin,e.companion);
  assert.equal(JSON.stringify(a),JSON.stringify(b));assert.equal(JSON.stringify(w.profiles.map(p=>p.cognition)),before);
  w.step(e.gremlin,e.companion);
}
assert(w.profiles.every(p=>p.cognition.cells.some(v=>v.n>0)));
const saved=e.exportBrain(),copy=new Engine();copy.importBrain(saved);assert.deepEqual(JSON.parse(JSON.stringify(copy.island.profiles.map(p=>p.cognition))),JSON.parse(JSON.stringify(w.profiles.map(p=>p.cognition))));
assert.deepEqual(copy.island.population(),w.population());
copy.island.cognitionEnabled=false;const state=JSON.stringify(copy.island.profiles.map(p=>p.cognition));
for(let i=0;i<20;i++)copy.island.step(copy.gremlin,copy.companion);
assert.equal(JSON.stringify(copy.island.profiles.map(p=>p.cognition)),state);
const before=JSON.stringify(w),mesh=G.mesh(w,e.companion.enabled);
assert(mesh.vertices.every(Number.isFinite)&&mesh.vertices.length%18===0);
assert.equal(mesh.counts.sites,48);assert.equal(mesh.counts.buildings,w.plots.filter(Boolean).length);
assert.equal(mesh.counts.residents,w.population().residents);assert.equal(mesh.counts.tracks,w.rail.end+Number(w.rail.loop));assert.equal(JSON.stringify(w),before);
for(const region of G.centers){const p=G.project(G.point(...region,1.07),G.camera(...region,.94,1));assert(p.visible&&Math.abs(p.x-.5)<1e-6&&Math.abs(p.y-.5)<1e-6);}
console.log('Android 1.71.0 : migration 1.70, 350 tours, cognition individuelle, sauvegarde, désactivation et géométrie 3D en lecture seule validées');
