'use strict';
const assert=require('node:assert/strict');
const NC=require('../../docs/app/neurocore.js'),world=require('../../docs/app/world3d.js');
require('../../docs/app/web-visit.js');
const e=new NC.NeuroCoreEngine({seed:88}),w=e.island;
w.turn=234;w.wood=55;w.gems=55;w.food=7;
w.plots[0]={kind:'mill',level:1};w.plots[1]={kind:'garden',level:1};
w.plots[6]={kind:'home',level:1};w.plots[7]={kind:'garden',level:1};
w.plan(3,'tower');w.reserve[2]={plot:{kind:'home',level:4},design:null}; // archived site 8, not available
function adult(z,k,trade){const r={parent:k%2,laid:1+k*36};r.mind=w.newGrimliMind(r,z,k);r.mind.social.trade=trade;return r;}
w.nests[0]=[adult(0,0,2),adult(0,1,0)];w.nests[1]=[adult(1,0,2),adult(1,1,1)];
function ready(){for(const nest of w.nests)for(const r of nest){r.mind.energy=.95;r.mind.history=[{turn:w.turn,id:0,reward:.5,expected:.2}];}}
function total(k){return w[k]+w.urban.regions.reduce((n,r)=>n+r[k],0);}
ready();
const notes=[],supply=w.advanceCivilization(notes),before=[total('wood'),total('gems')];
assert.equal(supply[0].wood,1);w.advanceUrban(notes,supply);
assert.equal(w.urban.regions.reduce((n,r)=>n+r.built,0),1);assert.equal(w.urban.roads.length,1);
assert.deepEqual(w.civicRoads(),[[0,1]]);assert(w.plots[2]?.kind==='home'||w.plots[9]?.kind==='mill');
assert.equal(w.plots[8],null);assert.deepEqual(w.project,{site:3,kind:'tower'});
const built=w.urban.regions.find(r=>r.built),site=Number(built.last.match(/terrain (\d+)/)[1])-1;
const [,wood,gems]=w.recipes[w.plots[site].kind];
assert.equal(total('wood'),before[0]-wood-4);assert.equal(total('gems'),before[1]-gems-2);
const once=JSON.stringify(w.toJSON());w.advanceUrban(notes,supply);assert.equal(JSON.stringify(w.toJSON()),once);
w.urban.regions[0].wood=4;w.urban.regions[1].wood=0;
w.turn+=36;ready();w.wood=0;w.gems=0;
const tradeBefore=total('wood');w.advanceUrban([]);
assert.equal(w.urban.regions[0].sent,1);assert.equal(w.urban.regions[1].received,1);assert.equal(w.urban.regions[0].wood,3);assert.equal(w.urban.regions[1].wood,1);assert.equal(total('wood'),tradeBefore);
assert.equal(w.urban.regions.reduce((n,r)=>n+r.built,0),1); // no unpaid build
const saved=JSON.parse(e.exportBrain()),back=new NC.NeuroCoreEngine();back.importBrain(saved);
assert.deepEqual(back.island.urban,w.urban);assert.deepEqual(back.island.plots[site],w.plots[site]);assert.deepEqual(back.island.civicRoads(),[[0,1]]);
const old=JSON.parse(JSON.stringify(saved));delete old.island.urban;back.importBrain(old);assert.equal(back.island.urban.roads.length,0);assert.deepEqual(back.island.plots[site],w.plots[site]);
const mesh=world.mesh(w);assert.equal(mesh.counts.roads,1);assert(mesh.vertices.every(Number.isFinite));
const snap=globalThis.NeuroCoreVisit.buildSnapshot(e,'Test');const visit=new w.constructor(globalThis.NeuroCoreVisit.snapshotToIslandData(snap));assert.deepEqual(visit.civicRoads(),[[0,1]]);assert(!visit.urban.enabled);
w.urban.enabled=false;w.turn+=36;ready();w.wood=100;w.gems=100;const disabled=JSON.stringify(w.urban);w.advanceUrban([]);assert.equal(JSON.stringify(w.urban),disabled);
const legacy=new w.constructor({mapSize:96,turn:234,urban:{roads:[1,1,999,-1,2],regions:[{wood:99,gems:-3}]}});
assert.deepEqual(legacy.urban.roads,[1]);assert.equal(legacy.urban.regions[0].wood,12);assert.equal(legacy.urban.regions[0].gems,0);
console.log('Urbanisme : construction payée, réserve du chantier, archive, routes, échange conservatif, sauvegarde, visite et pause OK');
