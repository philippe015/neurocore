'use strict';
const assert=require('node:assert/strict');
const Engine=require('../neurocore.js').NeuroCoreEngine;
const e=new Engine({seed:2026}),w=e.island,g=e.gremlin,c=e.companion;
c.enabled=true;
// Conserver le scénario initial sans trajet en train pour isoler les votes de chantier.
w.rail.auto=false;
let divergence=0,peer=0,changed=0;
for(let n=0;n<1000;n++){
  if(!w.project){
    const baseline=new w.constructor(JSON.parse(JSON.stringify(w)));
    baseline.priorityVote=()=>0;
    baseline.choose(g,c);
    w.choose(g,c);
    if(w.project?.site!==baseline.project?.site||w.project?.kind!==baseline.project?.kind)changed++;
  }
  w.step(g,c);
  if(n%108===35){
    const [a,b]=w.strategies;
    assert.equal(new Set(a.goals).size,3);
    if(a.goals.join()!==b.goals.join())divergence++;
    if(a.shared||b.shared)peer++;
  }
}
assert(divergence>0&&peer>0&&changed>0);
console.log('Préférences distinctes',divergence,'bilans influencés par le partenaire',peer,'choix modifiés',changed);
const snapshot=e.exportBrain(),copy=new Engine();
copy.importBrain(snapshot);
assert.deepEqual(copy.island.strategies,w.strategies);
const question={text:'Tes priorités pour les trois prochains jours ?'};
assert.equal(w.mailAnswer(question,0,g,c),w.strategies[0].report(w));
const old=JSON.parse(snapshot);delete old.island.strategies;
copy.importBrain(JSON.stringify(old));
assert(copy.island.strategies.every(x=>!x.goals.length));
const single=new Engine(),a=single.island;
a.auto=false;single.companion.enabled=false;
a.plots[0]={kind:'home',level:2};
for(let i=0;i<80;i++)a.step(single.gremlin,single.companion);
assert.equal(a.strategies[1].days,0);
assert(!a.strategies[0].shared);
assert.equal(a.project,null);
a.plan(2,'tower');
a.auto=true;
a.choose(single.gremlin,single.companion);
assert.deepEqual(a.project,{site:2,kind:'tower'});
