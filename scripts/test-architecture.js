'use strict';
const assert=require('node:assert/strict');
const Engine=require('../neurocore.js').NeuroCoreEngine;
const e=new Engine({seed:2026}),w=e.island;
assert.equal(w.designFor('home',0).architecture,undefined);
w.library.unshift({title:'Isolation thermique',who:1});
assert.match(w.designFor('home',1).architecture,/Lecture/);
assert.equal(w.designFor('home',0).architecture,undefined);
w.library.shift();
w.auto=true;
e.companion.enabled=true;
for(let i=0;i<350;i++)w.step(e.gremlin,e.companion);
const copy=new Engine();
copy.importBrain(e.exportBrain());
assert.deepEqual(copy.island.designs,w.designs);
for(const kind of Object.keys(w.blueprints)){
  assert(w.built(kind),kind);
  const b=copy.island;
  const before=[b.mealBonus,b.restBonus,b.toolBonus];
  const sites=b.plots.slice(0,6).map((p,j)=>p?.kind===kind?j:-1).filter(j=>j>=0);
  for(const j of sites)delete b.designs[j].architecture;
  assert(!b.built(kind));
  const diff=before.map((n,i)=>n-[b.mealBonus,b.restBonus,b.toolBonus][i]);
  if(kind==='garden')assert(Math.abs(diff[0]-.04)<1e-8);
  if(kind==='home')assert(Math.abs(diff[1]-.03)<1e-8);
  if(kind==='mill')assert.equal(diff[2],1);
  for(const j of sites){b.designs[j]=w.designs[j];b.recycle(j);assert.equal(b.designs[j],null);}
  assert(!b.built(kind));
}
const site=w.plots.findIndex(p=>p?.kind==='tower');
w.tech.fill(100);w.research.fill(0);w.study(0,site);
assert.equal(Math.max(...w.research),2+w.plots[site].level);
console.log('Architecture · lecture personnelle, quatre plans autonomes, sauvegarde, effets et recyclage validés');
