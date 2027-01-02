'use strict';
const assert=require('node:assert/strict'),NC=require('../../docs/app/neurocore.js');
require('../../docs/app/web-visit.js');
const e=new NC.NeuroCoreEngine({seed:89}),I=e.island.constructor;
const w=new I({mapSize:96,turn:234,nests:[[{parent:0,laid:1},{parent:1,laid:160}]],laying:false,guardiansEnabled:false});
const teacher=w.nests[0][0].mind,child=w.nests[0][1].mind;
const warm={temp:18,weather:'Éclaircies',green:80},cold={temp:-2,weather:'Neige',green:20};
const initial=teacher.weights.map(r=>r.slice()),traits=teacher.traits.slice();
for(let t=180;t<192;t++){teacher.energy=.85;teacher.decide(t,200,warm,true);}
assert.equal(teacher.learning.lived,12);assert.equal(teacher.learning.episodes.length,12);
assert(teacher.learning.contexts[6].some(c=>c.n>0));assert.notDeepEqual(teacher.weights,initial);
assert.notDeepEqual(teacher.traits,traits);assert(teacher.learning.rate>=.1&&teacher.learning.rate<=.34);
teacher.energy=.2;teacher.decide(192,200,cold,false);assert.equal(teacher.learning.lastContext,1);
assert(teacher.learning.contexts[1].some(c=>c.n===1));
const histories=teacher.history.length,counts=teacher.decisions,episodes=teacher.learning.episodes.length;
const pre=teacher.learning.episodes.map(s=>Math.abs(s.reward-teacher.predictGrimli(s.id,s.x)));
teacher.decide(204,200,cold,false);
assert(teacher.learning.replayed>0&&teacher.learning.replayed<=2);
const replayed=teacher.learning.replayed;teacher.decide(205,200,cold,false);
assert.equal(teacher.learning.replayed,replayed);assert.equal(teacher.decisions,counts);assert.equal(teacher.history.length,histories);assert.equal(teacher.learning.episodes.length,episodes);
assert.equal(teacher.learning.lastReplayDay,5);
teacher.energy=.9;teacher.decide(233,200,warm,true);
w.advanceNests([{site:null},{site:null}],e.gremlin,e.companion,[]);
assert.equal(child.learning.taught,1);assert.equal(child.learning.lived,1);
assert.equal(child.learning.contexts.flat().reduce((n,c)=>n+c.seen,0),1);
assert.equal(child.learning.episodes.length,1);assert.notDeepEqual(child.weights,teacher.weights);
const saved=JSON.parse(JSON.stringify(w)),copy=new I(saved);
assert.deepEqual(copy.nests[0][0].mind.learning,teacher.learning);assert.deepEqual(copy.nests[0][1].mind.learning,child.learning);
assert.deepEqual(copy.nests[0][1].mind.social,child.social);
delete saved.nests[0][0].mind.learning;
const migrated=new I(saved).nests[0][0].mind;
assert.deepEqual(migrated.weights,teacher.weights);assert.deepEqual(migrated.traits,teacher.traits);assert.equal(migrated.learning.episodes.length,0);
for(let t=235;t<620;t++)teacher.decide(t,200,t%2?warm:cold,t%3===0);
assert.equal(teacher.learning.episodes.length,48);assert(teacher.weights.flat().every(n=>Number.isFinite(n)&&Math.abs(n)<=1));
assert(teacher.learning.contexts.flat().every(c=>Math.abs(c.value)<=1));assert(teacher.learning.replayed<=2*18);
const snap=globalThis.NeuroCoreVisit.buildSnapshot({...e,island:w},'Test');
assert(!JSON.stringify(snap).includes('learning'));assert(!JSON.stringify(snap).includes('weights'));
console.log('Grimlis : contextes, apprentissage réel et adaptatif, personnalité, transmission, consolidation nocturne, sauvegarde et migration OK');
// Exercise the actual browser Worker protocol with the same code in an isolated VM.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const app=path.resolve(__dirname,'../../docs/app');
class MockWorker{
  constructor(){
    const sandbox={performance,setTimeout,clearTimeout,console,postMessage:msg=>queueMicrotask(()=>this.onmessage?.({data:structuredClone(msg)}))};
    sandbox.self=sandbox;sandbox.globalThis=sandbox;const c=vm.createContext(sandbox);
    sandbox.importScripts=(...names)=>names.forEach(name=>vm.runInContext(fs.readFileSync(path.join(app,name),'utf8'),c,{filename:name}));
    vm.runInContext(fs.readFileSync(path.join(app,'snn-worker.js'),'utf8'),c);this.sandbox=sandbox;
  }
  postMessage(msg){queueMicrotask(()=>this.sandbox.onmessage({data:structuredClone(msg)}));}
  terminate(){}
}
(async()=>{
  globalThis.NeuroCore=NC;globalThis.Worker=MockWorker;
  require('../../docs/app/web-worker-bridge.js');
  const bridge=globalThis.NeuroCoreWorkerBridge,active=new NC.NeuroCoreEngine({seed:89});
  active.island=new I({mapSize:96,turn:216,nests:[[{parent:0,laid:1}]],laying:false});
  assert((await bridge.init(active,{forceEnable:true})).active);
  for(let i=0;i<6;i++)assert((await bridge.stepIsland(active)).worker);
  const m=active.island.nests[0][0].mind;
  assert.equal(m.learning.lived,6);assert.equal(m.learning.episodes.length,6);
  assert(m.weights.flat().some(n=>n!==0));
  await bridge.setEnabled(false,active);await bridge.stepIsland(active);
  assert.equal(active.island.nests[0][0].mind.learning.lived,7);
  console.log('Worker : apprentissage individuel conservé lors du transfert et du repli local OK');
})().catch(err=>{console.error(err);process.exitCode=1;});
