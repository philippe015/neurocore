'use strict';
const assert=require('node:assert/strict');
const Engine=require('../neurocore').NeuroCoreEngine;
const e=new Engine({seed:2026}),w=e.island,l=w.language,g=e.gremlin,c=e.companion;
c.enabled=true;
let changed=0,heard=0,saved=false;
for(let t=0;t<1000;t++){
  if(l.current!==null){
    const before=JSON.stringify(l);
    const a=w.decisions(g,c),key=l.current;
    assert.equal(JSON.stringify(l),before);
    l.current=null;
    const b=w.decisions(g,c);
    l.current=key;
    if(a.some(j=>j.phrase)){
      heard++;
      if(!saved){
        const copy=new Engine();
        copy.importBrain(e.exportBrain());
        assert.deepEqual(copy.island.language,l);
        saved=true;
      }
    }
    if(a.some((j,i)=>j.action!==b[i].action))changed++;
  }
  w.step(g,c);
}
assert(heard>0 && changed>0);
assert(l.phrases.length<=96);
assert.match(w.mailAnswer({text:'Explique ton langage neuronal'},0,g,c),/→/);
assert.equal(new Set(l.words.map((_,i)=>l.syllable(i))).size,l.words.length);
const data=JSON.parse(e.exportBrain());
delete data.island.language.phrases;
delete data.island.language.current;
const legacy=new Engine();
legacy.importBrain(JSON.stringify(data));
assert.deepEqual(legacy.island.language.words,l.words);
assert.equal(legacy.island.language.phrases.length,0);
const Language=l.constructor;
const sample=new Language();
const pair=['walk','study'];
for(let t=0;t<3;t++)sample.observe(pair,[0,0],null);
const sign={code:'D1',word:sample.words[0]},jobs=[{sign:'D1'},{sign:'D1'}];
for(let t=1;t<=5;t++)sample.observe(pair,[1,1],sign,jobs,t);
const phrase=sample.activePhrase(sign,5);
assert(sample.phraseDrive(phrase,0,'walk')>0);
assert.equal(sample.activePhrase(sign,6),null);
for(let t=6;t<=15;t++)sample.observe(pair,[-1,-1],sign,jobs,t);
assert(sample.phraseDrive(phrase,0,'walk')<0);
sample.observe(pair,[1,1],null,jobs,17);
assert.equal(sample.current,null);
sample.observe(pair,[1,1],sign,jobs,600);
assert.equal(sample.phraseDrive(phrase,0,'walk'),0);
assert.equal(new Language({words:sample.words,phrases:[{key:4096,n:1,turn:4}]}).phrases.length,0);
console.log('Langage évolutif · sur 1000 tours, modulation sur',heard,'tours et action différente sur',changed,'tours');
