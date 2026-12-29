'use strict';
const assert=require('node:assert/strict');
const {NeuroCoreEngine:Engine}=require('./www/neurocore.js');
const e=new Engine({seed:2026}),w=e.island,c=w.profiles[0].cognition;
const x=[1,.2,.2,0,.4,1],history=Array.from({length:16},()=>({action:'gather',x:x.slice(),reward:.8}));
assert.equal(c.estimate(history.slice(0,3),'gather',x),null);
assert.equal(c.estimate(history,'gather',[1,.2,.2,1,.4,1]),null);
assert.equal(c.estimate(history,'gather',[1,.2,.2,0,.4,0]),null);
const r=c.estimate(history,'gather',x);assert.equal(r.samples,16);assert(Math.abs(r.value-.8)<1e-9);
assert.equal(c.weight(5),0);
for(let i=1;i<=8;i++)c.observe(i,c.forecast(5,-.5,r),.8);
assert(c.weight(5)>0&&c.weight(5)<=.6);
assert(c.forecast(5,-.5,r).used>-.5);assert(Math.abs(c.bias(5,r,-.5))<=.045);
assert.equal(w.profiles[1].cognition.weight(5),0);
for(let i=9;i<=80;i++)c.observe(i,c.forecast(5,.8,r),-.6);
assert(c.weight(5)<.05);
const fresh=new Engine({seed:2026});fresh.companion.enabled=true;
const world=fresh.island;
for(let i=0;i<350;i++){
  const before=JSON.stringify(world.profiles.map(p=>p.cognition));
  const a=world.decisions(fresh.gremlin,fresh.companion),b=world.decisions(fresh.gremlin,fresh.companion);
  assert.equal(JSON.stringify(a),JSON.stringify(b));assert.equal(JSON.stringify(world.profiles.map(p=>p.cognition)),before);
  world.step(fresh.gremlin,fresh.companion);
  for(const p of world.profiles){
    assert(p.cognition.cells.every(v=>[v.base,v.recall,v.used].every(x=>Number.isFinite(x)&&x>=0&&x<=2)));
    if(p.cognition.last)assert(p.cognition.last.weight>=0&&p.cognition.last.weight<=.6);
  }
}
assert(world.profiles.every(p=>p.cognition.cells.some(v=>v.n>0)));
const copy=new Engine();copy.importBrain(fresh.exportBrain());
assert.deepEqual(JSON.parse(JSON.stringify(copy.island.profiles.map(p=>p.cognition))),JSON.parse(JSON.stringify(world.profiles.map(p=>p.cognition))));
const old=JSON.parse(fresh.exportBrain());old.island.profiles.forEach(p=>delete p.cognition);delete old.island.cognitionEnabled;
copy.importBrain(old);assert(copy.island.cognitionEnabled);assert(copy.island.profiles.every(p=>p.cognition.cells.every(v=>v.n===0)));
copy.island.cognitionEnabled=false;
for(let i=0;i<20;i++)copy.island.step(copy.gremlin,copy.companion);
assert(copy.island.profiles.every(p=>p.cognition.cells.every(v=>v.n===0)));
const old2=new Engine();old2.importBrain(copy.exportBrain());assert.equal(old2.island.cognitionEnabled,false);
console.log('Cognition : exemples similaires, apprentissage calibré, indépendance des profils, 350 tours, sauvegarde, migration ancienne et désactivation validés');
