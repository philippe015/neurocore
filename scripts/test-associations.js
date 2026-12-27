'use strict';
const assert=require('node:assert/strict');
const N=require('../neurocore.js');
const engine=new N.NeuroCoreEngine({seed:2026});
const {pattern:p,island:w,gremlin:g,companion:c}=engine;
const plus=N.generateShapeGrid('+',new N.SeededRNG(1),.05);
p.trainPattern(plus);
const result=p.classify(plus);
assert(result.totalSpikes>0 && result.confidence>.5);
const clone=new N.NeuroCoreEngine({seed:12});
clone.importBrain(engine.exportBrain());
assert.deepEqual(clone.pattern.templates,p.templates);
const rng=new N.SeededRNG(12), shapes=['+','O','/','T'], labels=new Map();
for(let t=0;t<12;t++)for(const shape of shapes){
  const id=p.trainPattern(N.generateShapeGrid(shape,rng,.08)).clusterId;
  labels.set(id,shape);
}
let hits=0;
for(const shape of shapes)for(let i=0;i<50;i++){
  const id=p.classify(N.generateShapeGrid(shape,rng,.1)).clusterId;
  hits+=labels.get(id)===shape;
}
assert(hits>=180);
const Language=w.language.constructor, l=new Language();
const pair=['walk','study'], minds=pair.map(action=>({packet:{action,turn:3}}));
for(let i=0;i<2;i++)l.observe(pair,[.1,.3],null);
assert.equal(l.lookup(minds,3),null);
l.observe(pair,[.2,.4],null);
const sign=l.lookup(minds,3);
assert.equal(sign.code,'D1');
assert.equal(l.lookup(minds,4),null);
l.observe(['gather','build'],[-.3,-.4],sign);
assert.equal(sign.word.errors,1);
assert(sign.word.scores[0][5]<0 && sign.word.scores[1][6]<0);
let changed=0;
for(let i=0;i<800;i++){
  const a=w.decisions(g,c), language=w.language;
  w.language=new Language();
  const b=w.decisions(g,c);
  w.language=language;
  if(a.some((j,k)=>j.action!==b[k].action))changed++;
  w.step(g,c);
}
assert(changed>0);
clone.importBrain(engine.exportBrain());
assert.deepEqual(clone.island.language,w.language);
assert.deepEqual(clone.pattern.templates,p.templates);
console.log(hits+'/200 motifs, '+changed+' tours avec choix différent en présence du lexique');
