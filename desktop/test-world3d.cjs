'use strict';
const assert=require('node:assert/strict');
const {NeuroCoreEngine:Engine}=require('./www/neurocore.js');
const G=require('./world3d.js');
const e=new Engine({seed:2026}),w=e.island;e.companion.enabled=true;
for(let i=0;i<120;i++)w.step(e.gremlin,e.companion);
const before=JSON.stringify(w),a=G.mesh(w,true);
assert.equal(a.counts.sites,48);assert.equal(a.counts.buildings,w.plots.filter(Boolean).length);assert.equal(a.counts.residents,w.population().residents);
assert.equal(a.counts.tracks,w.rail.end+Number(w.rail.loop));
assert.equal(a.markers.filter(x=>x.kind==='site').length,48);assert.equal(a.markers.filter(x=>x.kind==='region').length,8);
assert(a.vertices.length>10000&&a.vertices.length%18===0&&a.vertices.every(Number.isFinite));
assert.equal(JSON.stringify(w),before);
assert(!G.mesh(w,false).markers.some(m=>m.kind==='nova'));
for(let z=0;z<8;z++){const c=G.camera(...G.centers[z],.9,1.5),p=G.project(G.point(...G.centers[z],1.07),c);assert(p.visible&&Math.abs(p.x-.5)<1e-7&&Math.abs(p.y-.5)<1e-7);}
const c=G.camera(0,0,0,1.5);assert(!G.project(G.point(Math.PI,0),c).visible);assert(G.project(G.point(0,0),c).visible);
console.log('Planète 3D : maillage fini, 8 régions, 48 terrains, bâtiments, rail, population, projection caméra et lecture seule vérifiés');
