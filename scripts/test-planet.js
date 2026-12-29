'use strict';
const assert=require('node:assert/strict');
const Engine=require('../neurocore').NeuroCoreEngine;
const e=new Engine({seed:2026}),w=e.island;
e.companion.enabled=true;
const seen=new Set(),seasons=new Set();
for(let i=0;i<1152;i++){
  w.step(e.gremlin,e.companion);
  for(let z=0;z<8;z++){
    const c=w.climate(z);
    seen.add(c.weather);seasons.add(c.season);
    for(const n of [c.water,c.green,c.snow])assert(n>=0 && n<=100);
    if(w.turn%36>=24)assert.equal(c.pollinators,0);
  }
}
assert.equal(seen.size,5);
assert.equal(seasons.size,4);
assert(w.biomes.some(b=>b.fruit>0));
const copy=new Engine();
copy.importBrain(e.exportBrain());
assert.deepEqual(copy.island.biomes,w.biomes);
const before=JSON.stringify(w);
for(let z=0;z<8;z++)w.climate(z,w.turn+12);
assert.equal(JSON.stringify(w),before);
copy.island.leaveIslandRunning(1000);
const {turns}=copy.island.resumeIsland(copy.gremlin,copy.companion,1000+120*5000);
assert.equal(turns,120);
for(let i=0;i<120;i++){w.step(e.gremlin,e.companion);w.choose(e.gremlin,e.companion);}
assert.deepEqual(copy.island.biomes,w.biomes);
const legacy=JSON.parse(before);
delete legacy.biomes;
assert.equal(new w.constructor(legacy).biomes.length,8);
legacy.biomes=[{water:-5,snow:200,green:'bad'}];
assert.deepEqual(new w.constructor(legacy).biomes[0],{water:0,snow:100,green:62,fruit:0});
console.log('Planète vivante · saisons, météo, pollinisation, sauvegarde et veille validées');
