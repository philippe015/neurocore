'use strict';
const assert=require('node:assert/strict');
const NC=require('../../docs/app/neurocore.js');
const P=require('../../docs/app/web-plasticity.js');
function pair(reverse){
  const n=new NC.SpikingNetwork({useSTP:false,useSTC:false,useBCM:false,thetaPlus:0,refracAbs:0});
  n.addNeuron({homeostatic:false});n.addNeuron({homeostatic:false});
  n.addSynapse(0,1,{w:.5,plastic:true,delay:1});
  n.step(reverse?[0,3]:[3,0],{learn:true,structural:false});
  n.step(reverse?[3,0]:[0,3],{learn:true,structural:false});
  return n.synapses[0].w;
}
assert(pair(false)>.5,'pre before post must potentiate');
assert(pair(true)<.5,'post before pre must depress');
const e=new NC.NeuroCoreEngine({seed:2026});
const original=e.agent.net.synapses.map(s=>s.w);
for(let i=0;i<32;i++)e.agent.step({learn:true});
const net=e.agent.net, m=P.report(net);
assert(m.windows>=2 && m.sampleSize>0 && m.learnedTicks>=256);
assert(m.gain>=.65&&m.gain<=1.35);
assert(net.synapses.some((s,i)=>s.w!==original[i]));
assert(net.synapses.every(s=>Number.isFinite(s.w)&&s.w>=0&&s.w<=s.wMax+1e-9));
const neutral=new NC.SpikingNetwork({targetRate:.05});
neutral.addNeuron({homeostatic:true});
for(let i=0;i<128;i++)neutral.step([4],{learn:true,structural:false});
assert(P.report(neutral).gain<1);
const frozen=P.report(net);
net.step([], {learn:false,structural:false});
assert.deepEqual(P.report(net),frozen);
const nova=e.companion.sequence.net;
for(let i=0;i<128;i++)nova.step([],{learn:true,structural:false});
const save=e.exportBrainObject(), restored=new NC.NeuroCoreEngine();
restored.importBrain(save);
assert.deepEqual(restored.agent.net.toJSON().synapses.map(s=>s[2]),save.agent.net.synapses.map(s=>s[2]));
assert.deepEqual(P.report(restored.agent.net),P.report(net));
assert.deepEqual(P.report(restored.companion.sequence.net),P.report(nova));
const old=structuredClone(save);delete old.agent.net.webPlasticity;
restored.importBrain(old);
assert.equal(P.report(restored.agent.net).gain,1);
assert.deepEqual(restored.agent.net.toJSON().synapses.map(s=>s[2]),old.agent.net.synapses.map(s=>s[2]));
console.log('STDP LTP/LTD, gain borné, poids réels, gel des compteurs, migration et conservation Nova/Gizemo : OK');

// Exercise the actual worker script/bridge protocol in a Node VM (no browser dependency).
const vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const app=path.resolve(__dirname,'../../docs/app');
class MockWorker {
  constructor(){
    const sandbox={performance, setTimeout, clearTimeout, console, postMessage:msg=>queueMicrotask(()=>this.onmessage?.({data:structuredClone(msg)}))};
    sandbox.self=sandbox; sandbox.globalThis=sandbox;
    const context=vm.createContext(sandbox);
    sandbox.importScripts=(...names)=>names.forEach(name=>vm.runInContext(fs.readFileSync(path.join(app,name),'utf8'),context,{filename:name}));
    vm.runInContext(fs.readFileSync(path.join(app,'snn-worker.js'),'utf8'),context,{filename:'snn-worker.js'});
    this.sandbox=sandbox;
  }
  postMessage(msg){queueMicrotask(()=>this.sandbox.onmessage({data:structuredClone(msg)}));}
  terminate(){}
}
(async()=>{
  globalThis.NeuroCore=NC;globalThis.Worker=MockWorker;
  require('../../docs/app/web-worker-bridge.js');
  const engine=new NC.NeuroCoreEngine(), bridge=globalThis.NeuroCoreWorkerBridge;
  assert((await bridge.init(engine,{forceEnable:true})).active);
  const old=engine.agent.net.synapses.map(s=>s.w);
  for(let i=0;i<20;i++)assert((await bridge.stepGremlin(engine)).worker);
  assert(engine.agent.steps>=20);
  assert(engine.agent.net.synapses.some((s,i)=>s.w!==old[i]));
  assert(P.report(engine.agent.net).learnedTicks>=200);
  assert(P.report(engine.agent.net).sampleSize>0);
  assert(engine.agent.net.rasterHistory.length>0);
  const saved=engine.exportBrainObject(), restored=new NC.NeuroCoreEngine();
  restored.importBrain(saved);
  assert.deepEqual(P.report(restored.agent.net),P.report(engine.agent.net));
  await bridge.setEnabled(false,engine);
  const count=P.report(engine.agent.net).learnedTicks;
  assert(!(await bridge.stepGremlin(engine)).worker);
  assert(P.report(engine.agent.net).learnedTicks>count);
  const start=bridge.init(engine,{forceEnable:true});
  const stop=bridge.setEnabled(false,engine);
  const restart=bridge.setEnabled(true,engine);
  await Promise.all([start,stop,restart]);
  assert(bridge.isActive(),'an old initialization must not terminate the new worker');
  console.log('Protocole Worker réel : poids, compteurs, raster, export et repli local OK');
})().catch(err=>{console.error(err);process.exitCode=1;});
