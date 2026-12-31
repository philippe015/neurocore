'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const NC=require('../../docs/app/neurocore.js');
const e=new NC.NeuroCoreEngine({seed:2026});
for(let i=0;i<150;i++)assert(e.island.step(e.gremlin,e.companion));
const [g,n]=e.island.minds;
for(const m of [g,n]){
  assert(m.episodic.episodes.length>0);
  assert(m.episodic.sessions>0&&m.episodic.consolidated>0);
  assert(m.episodic.consolidated<=2*m.episodic.sessions);
  assert(m.episodic.last.every(r=>r.after<r.before));
}
assert.notDeepEqual(g.episodic.episodes,n.episodic.episodes);
// Independent corrective weight changes; negative outcome weakens, positive increases.
const Mind=g.constructor, m=new Mind();
const ev=(turn,action,reward)=>({turn,site:4,action,reward,trace:[[0,1]]});
for(const [i,a,r] of [[1,'walk',.9],[2,'eat',-.8],[3,'gather',.7]])m.episodic.record(ev(i,a,r),ev(i,a,r),m);
const before=m.contextWeights.map(a=>a.slice());
m.episodic.consolidate(m);
assert.equal(m.episodic.last.length,2);
assert(m.contextWeights[0][0]>before[0][0]&&m.contextWeights[1][0]<before[1][0]);
assert.equal(m.contextWeights[5][0],before[5][0]);
assert.equal(m.contextWeights[0][1],before[0][1]);
for(let i=10;i<3000;i+=9)m.episodic.record(ev(i,'walk',.3),ev(i,'walk',.3),m);
assert.equal(m.episodic.episodes.length,192);
assert(m.episodic.episodes.some(a=>a.turn===1));
assert(m.episodic.episodes.every(a=>a.trace.length&&a.reward>=-1&&a.reward<=1));
const saved=e.exportBrainObject();
const restored=new NC.NeuroCoreEngine();
restored.importBrain(JSON.parse(JSON.stringify(saved)));
assert.deepEqual(restored.exportBrainObject().island.minds.map(x=>x.episodic),saved.island.minds.map(x=>x.episodic));
const legacy=structuredClone(saved);
for(const mind of legacy.island.minds)delete mind.episodic;
restored.importBrain(legacy);
assert(restored.island.minds.every(x=>x.episodic.episodes.length===0));
assert.deepEqual(restored.exportBrainObject().island.minds.map(x=>x.contextWeights),legacy.island.minds.map(x=>x.contextWeights));
const corrupted=new Mind({episodic:{episodes:[{...ev(1,'walk',1),trace:[[0,99]]},{...ev(2,'sleep',1)},ev(3,'eat',.5),ev(3,'eat',.5)]}});
assert.equal(corrupted.episodic.episodes.length,1);
console.log('Épisodes réels et distincts, poids corrigés en sommeil, limite, import, migration et validation : OK');
// Test du script Worker et du pont réellement utilisés par le navigateur.
const app=path.resolve(__dirname,'../../docs/app');
class MockWorker{
  constructor(){
    const sandbox={performance,setTimeout,clearTimeout,console,postMessage:msg=>queueMicrotask(()=>this.onmessage?.({data:structuredClone(msg)}))};
    sandbox.self=sandbox;sandbox.globalThis=sandbox;
    const c=vm.createContext(sandbox);
    sandbox.importScripts=(...names)=>names.forEach(name=>vm.runInContext(fs.readFileSync(path.join(app,name),'utf8'),c,{filename:name}));
    vm.runInContext(fs.readFileSync(path.join(app,'snn-worker.js'),'utf8'),c);
    this.sandbox=sandbox;
  }
  postMessage(msg){queueMicrotask(()=>this.sandbox.onmessage({data:structuredClone(msg)}));}
  terminate(){}
}
(async()=>{
  globalThis.NeuroCore=NC;globalThis.Worker=MockWorker;
  require('../../docs/app/web-worker-bridge.js');
  const bridge=globalThis.NeuroCoreWorkerBridge;
  restored.importBrain(saved);
  assert((await bridge.init(restored,{forceEnable:true})).active);
  const turn=restored.island.turn;
  for(let i=0;i<24;i++)assert((await bridge.stepIsland(restored)).worker);
  assert(restored.island.turn>turn);
  for(let i=0;i<2;i++)assert(restored.island.minds[i].episodic.consolidated>=saved.island.minds[i].episodic.consolidated);
  const archived=restored.exportBrainObject().island.minds.map(x=>x.episodic);
  await bridge.setEnabled(false,restored);
  assert(!(await bridge.stepIsland(restored)).worker);
  assert(restored.island.minds.every((x,i)=>x.episodic.consolidated>=archived[i].consolidated));
  console.log('Worker : archive transmise au moteur principal, repli local sans perte : OK');
})().catch(e=>{console.error(e);process.exitCode=1});
