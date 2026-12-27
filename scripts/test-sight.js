'use strict';
const assert=require('node:assert/strict');
const {NeuroCoreEngine}=require('../neurocore.js');
const e=new NeuroCoreEngine({seed:2026}),w=e.island,g=e.gremlin,c=e.companion;
c.enabled=true;
w.pos[0]=0;
w.plots[2]={kind:'garden',level:1};
const task={site:2,action:'eat'};
assert(w.perceive(0,task,false,true).signal>0);
assert.equal(w.perceive(0,task,true,true),null);
w.plots[1]={kind:'tower',level:1};
w.pos[0]=48;
w.plots[0]={kind:'home',level:1};
assert.equal(w.perceive(0,task,false,true),null);
assert(w.obstructed(0,-11,3.625,1,3.625));
assert(!w.obstructed(0,-11,3.625,1,3.625,0));
w.pos[0]=2;g.hunger=.99;w.food=4;
const meal=w.decisions(g,c)[0];
assert.equal(meal.action,'eat');assert.equal(meal.cue.drive,0);
const baseline=JSON.stringify(w);
w.decisions(g,c);
assert.equal(JSON.stringify(w),baseline);
let changed=0;
const observer=w.perceive;
for(let k=0;k<1200;k++){
  const on=w.decisions(g,c);
  w.perceive=()=>null;
  const off=w.decisions(g,c);
  delete w.perceive;
  assert.equal(w.perceive,observer);
  if(on.some((j,i)=>j.action!==off[i].action))changed++;
  w.step(g,c);
}
assert(changed>0);
for(const m of w.minds){
  assert(m.sight.some(v=>v!==0));
  assert(m.sight.every(v=>Math.abs(v)<=.045));
}
const copy=new NeuroCoreEngine({seed:12});
copy.importBrain(e.exportBrain());
assert.deepEqual(copy.island.minds.map(m=>m.sight),w.minds.map(m=>m.sight));
console.log(changed+' tours avec choix différent sur 1200');
