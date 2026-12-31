'use strict';
// Web 1.76: adaptive gain on the existing biological STDP / R-STDP engine.
(function(root) {
  const NC = typeof module === 'object' && module.exports ? require('./neurocore.js') : root.NeuroCore;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const finite = (x, fallback) => Number.isFinite(x) ? x : fallback;
  const WINDOW = 128;
  const states = new WeakMap();
  function state(net) {
    if (!states.has(net)) states.set(net, {gain:1, learnedTicks:0, windows:0, rate:0, strengthened:0, weakened:0, meanDelta:0, sampleSize:0, baseline:null});
    return states.get(net);
  }
  function sample(net) {
    // Bounded sample of actual plastic weights. Endpoint/delay keys survive serialization; fixed budget.
    const list = net.synapses;
    const stride = Math.max(1, Math.ceil(list.length / 512));
    const map = new Map();
    for (let i=0;i<list.length;i+=stride) {
      const s=list[i];
      if (s.alive && s.plastic) map.set(s.pre+":"+s.post+":"+s.delay,s.w);
    }
    return map;
  }
  function observe(net, s) {
    const now = sample(net);
    let strengthened=0, weakened=0, sum=0, count=0;
    if (s.baseline) for (const [syn,w] of now) {
      if (!s.baseline.has(syn)) continue;
      const d=w-s.baseline.get(syn);
      if (d>1e-6) strengthened++;
      else if (d< -1e-6) weakened++;
      sum+=Math.abs(d); count++;
    }
    s.baseline=now;
    s.strengthened=strengthened; s.weakened=weakened;
    s.sampleSize=count; s.meanDelta=count?sum/count:0;
    // Use homeostatic cells, not externally driven sensory populations.
    let rate=0,n=0;
    for (const cell of net.neurons) if(cell.homeostatic) {rate+=finite(cell.avgRate,0); n++;}
    if (n) {
      s.rate=clamp(rate/n,0,1);
      const ratio=s.rate/Math.max(0.001,net.targetRate);
      const desired=clamp(1/Math.sqrt(Math.max(0.25,ratio)),0.65,1.35);
      s.gain=clamp(s.gain*0.8+desired*0.2,0.65,1.35);
    }
    s.windows++;
  }
  const proto=NC.SpikingNetwork.prototype;
  const oldStep=proto.step, oldJSON=proto.toJSON, oldRestore=NC.SpikingNetwork.fromJSON;
  proto.step=function(currents,opts) {
    if(opts && opts.learn===false) return oldStep.call(this,currents,opts);
    const s=state(this);
    if(!s.baseline) s.baseline=sample(this);
    const plus=this.aPlus, minus=this.aMinus, lr=this.lrMod;
    this.aPlus=plus*s.gain; this.aMinus=minus*s.gain; this.lrMod=lr*s.gain;
    let fired;
    try { fired=oldStep.call(this,currents,opts); }
    finally {this.aPlus=plus;this.aMinus=minus;this.lrMod=lr;}
    s.learnedTicks++;
    if(s.learnedTicks%WINDOW===0) observe(this,s);
    return fired;
  };
  function report(net) {
    const {baseline,...data}=state(net);
    return {...data};
  }
  proto.toJSON=function() {
    const data=oldJSON.call(this);
    if(states.has(this)) {
      const s=state(this);
      data.webPlasticity={...report(this), baseline:s.baseline?Array.from(s.baseline):null};
    }
    return data;
  };
  NC.SpikingNetwork.fromJSON=function(data) {
    const net=oldRestore.call(this,data);
    const saved=data.webPlasticity;
    if(saved && typeof saved==='object') {
      const s=state(net);
      s.gain=clamp(finite(saved.gain,1),0.65,1.35);
      for(const key of ['learnedTicks','windows','strengthened','weakened','sampleSize'])
        s[key]=Math.floor(clamp(finite(saved[key],0),0,key==='sampleSize'||key==='strengthened'||key==='weakened'?512:Number.MAX_SAFE_INTEGER));
      s.rate=clamp(finite(saved.rate,0),0,1);
      s.meanDelta=clamp(finite(saved.meanDelta,0),0,100);
      if(Array.isArray(saved.baseline)) s.baseline=new Map(saved.baseline.slice(0,512).filter(row=>Array.isArray(row)&&typeof row[0]==='string'&&row[0].length<80&&Number.isFinite(row[1])));
    }
    return net;
  };
  // Nova may learn before any dialogue/research flags are set; preserve that network too.
  const companionJSON=NC.CompanionGremlin.prototype.toJSON;
  NC.CompanionGremlin.prototype.toJSON=function() {
    const data=companionJSON.call(this);
    if(!data.sequence && state(this.sequence.net).learnedTicks>0) data.sequence=this.sequence.toJSON();
    return data;
  };
  const api={report};
  if(typeof module==='object' && module.exports) module.exports=api;
  else root.NeuroCorePlasticity=api;
})(typeof self==='object'?self:globalThis);
