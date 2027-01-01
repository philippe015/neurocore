'use strict';
const assert=require('node:assert/strict');
const NC=require('../../docs/app/neurocore.js');
const e=new NC.NeuroCoreEngine({seed:2026}),w=e.island;
w.turn=234;w.wood=44;w.gems=28;w.food=7;
w.plots[0]={kind:'mill',level:1};w.plots[1]={kind:'garden',level:1};w.ripe=2;
function resident(z,k,trade,laid=1+k*36,energy=.9,id=0){
 const r={parent:k%2,laid};r.mind=w.newGrimliMind(r,z,k);
 r.mind.social.trade=trade;r.mind.energy=energy;r.mind.history=[{turn:w.turn,id,reward:.5,expected:.2}];
 return r;
}
w.nests[0]=[resident(0,0,0),resident(0,1,1),resident(0,2,2),resident(0,3,0)];
w.nests[1]=[resident(1,0,0)]; // no workshop
const notes=[];w.advanceCivilization(notes);
assert.equal(w.wood,45);assert.equal(w.gems,29);assert.equal(w.food,8);assert.equal(w.ripe,1);
assert.deepEqual(w.civilizationRegion(0),{wood:1,gems:1,food:1,buildings:2,adult:4,young:0,eggs:0});
assert.equal(w.civilizationRegion(1).wood,0);assert.equal(notes.length,1);
assert(Math.abs(w.nests[0][0].mind.energy-.82)<1e-9);assert.equal(w.nests[0][3].mind.energy,.9);
w.advanceCivilization(notes);assert.equal(w.wood,45);
const saved=JSON.parse(e.exportBrain()); // legal dated nests for serialization
const old=JSON.parse(JSON.stringify(saved));delete old.island.civilization;
const migrate=new NC.NeuroCoreEngine();migrate.importBrain(old);assert.equal(migrate.island.civilizationRegion(0).wood,0);assert.equal(migrate.island.plots[0].kind,'mill');
const restored=new NC.NeuroCoreEngine();restored.importBrain(saved);assert.deepEqual(restored.island.civilization,w.civilization);
w.turn+=36;w.food=12;w.nests[0].forEach(r=>r.mind.history[0].turn=w.turn);w.advanceCivilization(notes);assert.equal(w.food,12);assert.equal(w.ripe,1);
w.turn+=36;w.civilization.enabled=false;w.nests[0].forEach(r=>r.mind.history[0].turn=w.turn);w.advanceCivilization(notes);assert.equal(w.wood,46);
w.civilization.enabled=true;w.turn+=36;w.nests[0].forEach(r=>{r.mind.history[0].turn=w.turn;r.mind.history[0].id=3;});w.advanceCivilization(notes);assert.equal(w.wood,46);
// Normal simulation triggers production at most once per day; no second game instance.
const active=new NC.NeuroCoreEngine({seed:2027});const a=active.island;a.turn=125;a.plots[0]={kind:'mill',level:1};a.auto=false;
a.nests[0]=[{parent:0,laid:1}];a.nests[0][0].mind=a.newGrimliMind(a.nests[0][0],0,0);a.nests[0][0].mind.social.trade=0;
assert(a.step(active.gremlin,active.companion));assert.equal(a.civilization.lastDay,3);
console.log('Civilisation : activités, ressources bornées, régions, migration, sauvegarde et tour moteur OK');
