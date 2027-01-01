'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const e=require('../../docs/app/web-earth.js');
const p=(lat,lon)=>({lat,lon});
const raw={elements:[
 {type:'way',id:10,tags:{highway:'footway'},nodes:[1,2,3],geometry:[p(48.82,2.46),p(48.8201,2.46),p(48.8202,2.46)]},
 {type:'way',id:11,tags:{highway:'footway',access:'private'},nodes:[3,4],geometry:[p(48.8202,2.46),p(48.8203,2.46)]},
 {type:'way',id:12,tags:{building:'school','building:levels':'2',name:'École'},nodes:[5,6,7,5],geometry:[p(48.8201,2.46),p(48.8201,2.4601),p(48.8202,2.4601),p(48.8201,2.46)]},
 {type:'node',id:13,tags:{tourism:'museum',name:'Musée'},lat:48.8202,lon:2.46}
]};
const g=e.parse(raw);assert.equal(g.nodes.size,3);assert.equal(g.features.length,2);assert.equal(e.nearest(g,p(48.82,2.46)),1);assert(!g.nodes.has(4));
const a={node:1,previous:null,meters:0,visits:new Map([[1,1]]),seen:new Set()};
const f=e.step(g,a,()=>0);assert.equal(a.node,2);assert(a.meters>10);assert.equal(f.name,'École');assert(e.fact(f).includes('2 niveaux renseignés'));assert(e.fact(f).includes('openstreetmap.org/way/12'));
const second=e.step(g,a,()=>0);assert.equal(a.node,3);assert.equal(second.name,'Musée');
for(let i=0;i<20;i++)e.step(g,a,()=>0);
assert.equal(a.seen.size,2);
assert.throws(()=>e.parse({elements:[]}));assert.throws(()=>e.query(90,0));assert(e.query(48.82,2.46).includes('around:800'));
const html=fs.readFileSync('docs/app/index.html','utf8');const sw=fs.readFileSync('docs/app/sw.js','utf8');
assert(html.includes('NeuroCoreEarth.mount'));assert(html.includes('web-earth.js'));assert(sw.includes("'./web-earth.js'"));
console.log('Exploration terrestre : réseau, déplacement, filtrage, observations et intégration OK');
