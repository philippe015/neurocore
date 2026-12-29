'use strict';
const assert=require('node:assert/strict');
const Engine=require('../neurocore').NeuroCoreEngine;
const e=new Engine({seed:2026}),w=e.island;
e.companion.enabled=true;
const run=(sim,n)=>{for(let k=0;k<n;k++)sim.island.step(sim.gremlin,sim.companion);};
let assisted=0;
for(let t=0;t<1000;t++){
  run(e,1);
  const helpers=w.nests.flatMap((nest,z)=>nest.filter((r,k)=>{
    if(r.mind.social.work?.turn!==w.turn)return false;
    assert.equal(Math.floor(r.mind.social.work.site/6),z);
    assert.equal(w.grimli(z,k).stage,'Adulte');
    assert(w.grimliPose(z,k,0).helping);
    return true;
  }));
  assert(helpers.length<=1);
  assisted+=helpers.length;
}
const rows=w.nests.map((_,z)=>w.society(z));
assert(rows.every(r=>r.lessons>0 && r.signals>0));
assert([0,1,2].every(k=>rows.some(r=>r.trades[k]>0)));
assert(assisted>0);
assert.equal(rows.reduce((n,r)=>n+r.wood+r.gems,0),assisted);
assert.match(w.mailAnswer({text:'Quels métiers pour les Grimlis ?'},0,e.gremlin,e.companion),/Charpentier/);
const saved=e.exportBrain(),copy=new Engine();
copy.importBrain(saved);
assert.deepEqual(copy.island.nests,w.nests);
const old=JSON.parse(saved);
for(const r of old.island.nests.flat())delete r.mind.social;
copy.importBrain(old);
assert(copy.island.nests.flat().every(r=>!r.mind.social.signals));
run(copy,1);
assert(copy.island.nests.flat().some(r=>r.mind.social.trade!==null));
const b=new Engine().island;
b.turn=150;
b.laying=false;
b.nests[0]=[1,40,90].map((laid,k)=>{
  const r={parent:0,laid};
  r.mind=b.newGrimliMind(r,0,k);
  return r;
});
const jobs=[{site:2,action:'build'},{site:null}];
b.minds[0].memory.push({action:'build',reward:.8});
b.zones[0]=1;
b.advanceNests(jobs,null,null,[]);
assert(b.nests[0].every(r=>!r.mind.social.lessons&&!r.mind.social.signals));
b.zones[0]=0;b.turn++;
const prior=b.nests[0].map(r=>r.mind.history.at(-1));
b.advanceNests(jobs,null,null,[]);
b.nests[0].forEach(({mind},k)=>{
  const s=mind.social;
  assert.equal(s.lessons,1);
  assert(s.training[2]>0);
  assert.notEqual(s.message.from,k);
  assert.deepEqual(s.message.action,prior[s.message.from].id);
  assert.equal(s.message.reward,prior[s.message.from].reward);
});
assert.equal(b.nests[0][2].mind.social.trade,null);
b.turn++;
for(const r of b.nests[0]){r.mind.energy=.7;r.mind.history.at(-1).id=1;}
const stock=b.wood+b.gems;
b.helpBuild(2,4,2,[]);
assert.equal(b.wood+b.gems,stock+1);
b.turn=170;
b.helpBuild(2,4,2,[]);
assert.equal(b.wood+b.gems,stock+1);
console.log('Société · signaux locaux, apprentissage parental, trois métiers et',assisted,'aides validées');
