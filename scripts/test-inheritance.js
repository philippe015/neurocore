'use strict';
const assert=require('node:assert/strict');
const Engine=require('../neurocore').NeuroCoreEngine;
const e=new Engine({seed:2026}),w=e.island;
e.companion.enabled=true;
const run=(engine,n)=>{for(let i=0;i<n;i++)engine.island.step(engine.gremlin,engine.companion);};
run(e,1000);
const residents=w.nests.flat().filter(r=>w.turn-r.laid>=36);
assert(residents.length>20);
for(const r of w.nests.flat()){
  const m=r.mind;
  assert(m.history.length<=12);
  assert(m.weights.flat().every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
  assert.equal(m.weights.flat().length,20);
  if(w.turn-r.laid<36)assert.equal(m.decisions,0);
}
const [a,b]=residents.map(r=>r.mind);
assert.notDeepEqual(a.weights,b.weights);
assert.notDeepEqual(a.traits,b.traits);
const saved=e.exportBrain(),restored=new Engine();
restored.importBrain(saved);
assert.deepEqual(restored.island.nests,w.nests);
restored.island.leaveIslandRunning(1000);
assert.equal(restored.island.resumeIsland(restored.gremlin,restored.companion,1000+36*5000).turns,36);
for(let i=0;i<36;i++){run(e,1);w.choose(e.gremlin,e.companion);}
assert.deepEqual(restored.island.nests,w.nests);
const old=JSON.parse(saved);
old.island.nests.flat().forEach(r=>delete r.mind);
restored.importBrain(old);
assert.deepEqual(restored.island.nests.map(rows=>rows.map(({laid,parent})=>({laid,parent}))),old.island.nests);
assert(restored.island.nests.flat().every(r=>r.mind.decisions===0));
const parent=w.minds[0],Mind=a.constructor;
const weather={temp:18,weather:'Éclaircies',green:75};
parent.taste.fill(-1);parent.taste[0]=1;
const first=new Mind(parent,18),origin=first.origin.slice();
parent.taste.fill(-1);parent.taste[4]=1;
const second=new Mind(parent,18);
assert.deepEqual(first.origin,origin);
assert.notDeepEqual(first.origin,second.origin);
first.decide(1,100,weather,true);
second.decide(1,100,weather,true);
assert.notEqual(first.history[0].id,second.history[0].id);
const frozen=JSON.stringify(second);
let changed=0;
for(let t=2;t<200;t++){
  const baseline=new Mind(parent,18,first);
  baseline.weights.forEach(row=>row.fill(0));
  first.decide(t,100+t,weather,true);
  baseline.decide(t,100+t,weather,true);
  if(first.history.at(-1).id!==baseline.history.at(-1).id)changed++;
}
assert(changed>0);
assert.equal(JSON.stringify(second),frozen);
assert.equal(first.history.length,12);
const bad=new Mind(parent,18,{weights:[[NaN,4]],history:[{turn:-1,id:8}],energy:Infinity});
assert.deepEqual(bad.history,[]);
assert.equal(bad.weights[0][1],1);
assert.equal(bad.energy,1);
console.log('Héritage neuronal · apprentissage individuel, influence des poids, mémoire, migration et veille validés');
