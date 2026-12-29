'use strict';
const assert=require('node:assert/strict');
const Engine=require('../neurocore').NeuroCoreEngine;
const e=new Engine({seed:2026}),w=e.island;
e.companion.enabled=true;
w.indexArchitecture({title:'Chalet en bois',url:'https://fr.wikipedia.org/wiki/Chalet'},1);
const home=w.creativeDesign('home',1,w.designFor('home',1));
assert.match(home.architecture,/Chalet/);
assert.equal(home.creation.frame,0);
for(let i=0;i<1000;i++)w.step(e.gremlin,e.companion);
const plans=[0,1].flatMap(i=>{
  assert(w.portfolio(i).length);
  return w.portfolio(i);
});
assert.deepEqual(new Set(plans.map(a=>w.plots[a.site].kind)),new Set(Object.keys(w.recipes)));
assert(plans.every(a=>a.level>=2));
for(const kind of Object.keys(w.recipes))
  assert(plans.some(a=>w.plots[a.site].kind===kind && w.designs[a.site].creation.output>0),kind);
const {site,name}=plans[0],who=w.designs[site].who;
assert(w.recycle(site));
assert(w.portfolio(who).some(a=>a.name===name && a.archived));
const copy=new Engine();
copy.importBrain(e.exportBrain());
for(const i of [0,1])assert.deepEqual(copy.island.portfolio(i),w.portfolio(i));
const bad=JSON.parse(JSON.stringify(w));
bad.designs[plans[1].site].creation.units=999;
assert(!new w.constructor(bad).designs[plans[1].site].creation);
console.log('Architecture créative · quatre familles, usages, dossiers personnels et sauvegarde validés');
