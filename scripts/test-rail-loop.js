'use strict';
const assert=require('node:assert/strict');
const Engine=require('../neurocore').NeuroCoreEngine;
const step=e=>e.island.step(e.gremlin,e.companion);
for(const duo of [false,true]){
  const e=new Engine({seed:2026}),w=e.island,r=w.rail;
  e.companion.enabled=duo;
  for(let n=0;n<300&&!r.loop;n++)step(e);
  assert(r.loop && r.end===7);
  assert.equal(r.mines.filter(Boolean).length,1);
  console.log('Boucle planétaire ·',duo?'duo':'solo','· tour',w.turn);
  const stops=new Set();
  for(let t=0;t<8;t++){
    stops.add(r.station);
    const prev=r.station;
    step(e);
    assert.equal(r.station,(prev+1)%8);
  }
  assert.equal(stops.size,8);
}
for(let a=0;a<8;a++)for(let b=0;b<8;b++){
  if(a===b)continue;
  const e=new Engine(),w=e.island,r=w.rail;
  w.auto=false;r.auto=false;r.end=7;r.loop=true;r.station=5;
  w.zones[0]=a;w.pos[0]=6*a;
  const eta=w.railTrip(a,b);
  assert(w.reserveTrain(0,b));
  assert(eta.duration<=14 && eta.duration>0);
  for(let t=0;t<eta.duration;t++){
    assert(r.tickets[0]);
    step(e);
  }
  assert(!r.tickets[0]&&w.zones[0]===b);
}
const e=new Engine(),w=e.island,r=w.rail;
w.auto=false;r.end=7;r.station=4;r.iron=4;r.dir=1;
step(e);
assert.equal(r.build,3);
assert.equal(r.iron,0);
const snapshot=e.exportBrain();
const copy=new Engine();copy.importBrain(snapshot);
for(const sim of [copy,e]){
  const a=sim.island,line=a.rail;
  step(sim);step(sim);
  assert(!line.loop&&line.station===7);
  line.cargo=9;
  a.zones[0]=7;a.pos[0]=42;
  assert(a.reserveTrain(0,0)&&a.boarding(0));
  assert.equal(a.trainOffset(0,.5),-.5);
  step(sim);
  assert(line.loop&&line.station===0&&line.iron===9&&line.cargo===0);
  assert(!line.tickets[0]&&a.zones[0]===0&&!a.layTrack());
}
assert.deepEqual(copy.island.rail,r);
const old=JSON.parse(snapshot);
delete old.island.rail.loop;
Object.assign(old.island.rail,{end:1,station:0,build:0,iron:0});
old.island.rail.mines[1]=1;
copy.importBrain(JSON.stringify(old));
copy.island.leaveIslandRunning(1000);
copy.island.resumeIsland(copy.gremlin,copy.companion,1000+200*5000);
assert(copy.island.rail.loop);
const manual=new Engine();
manual.island.rail.auto=false;
for(let t=0;t<300;t++)step(manual);
assert(!manual.island.rail.mines.some(Boolean)&&!manual.island.rail.end);
console.log('Train · 56 trajets, fret, fermeture, veille et mode manuel validés');
