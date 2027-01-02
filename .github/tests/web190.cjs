'use strict';
const assert=require('node:assert/strict'),NC=require('../../docs/app/neurocore.js');
require('../../docs/app/web-visit.js');
const e=new NC.NeuroCoreEngine({seed:190}),I=e.island.constructor;
const w=new I({mapSize:96,turn:228,plots:[{kind:'home',level:2}],nests:[[
  {parent:0,laid:1},{parent:1,laid:120},{parent:0,laid:156},{parent:1,laid:200}
]],laying:false,guardiansEnabled:false});
const [teacher,adult,pupil,egg]=w.nests[0].map(r=>r.mind);
const warm={temp:18,weather:'Éclaircies',green:80};
for(let t=216;t<228;t++){teacher.energy=.9;teacher.decide(t,200,warm,true);}
teacher.energy=.9;adult.energy=.9;pupil.energy=.9;
const actual=teacher.learning.episodes.at(-1),weights=pupil.weights.map(r=>r.slice()),oldTeacher=teacher.energy;
assert.equal(w.schoolSite(0),0);
w.advanceEducation(0,[]);
const r=w.education.regions[0],session=r.archive[0];
assert.equal(r.sessions,1);assert.deepEqual(session.pupils,[2]);assert.equal(session.teacher,0);
assert.equal(session.sourceTurn,actual.turn);assert.equal(session.context,actual.context);assert.equal(session.reward,actual.reward);
assert.equal(pupil.learning.taught,1);assert.equal(pupil.learning.lived,0);assert.deepEqual(pupil.weights,weights);
assert.equal(egg.learning.taught,0);assert.equal(adult.learning.taught,0);
assert.equal(w.socialBond(0,0,2),1);assert.equal(w.socialBond(0,2,0),1);
assert(teacher.energy<oldTeacher);assert.equal(w.grimli(0,0).action,'Enseigne');assert.equal(w.grimli(0,2).action,'À l’école');
assert.equal(w.grimliPose(0,2,0).studying,true);assert.match(w.schoolReport(0).text,/1 cours/);
w.advanceEducation(0,[]);assert.equal(r.sessions,1);
w.advanceNests([{site:null},{site:null}],e.gremlin,e.companion,[]);
assert.equal(pupil.learning.taught,1);assert(r.bonds.flat().reduce((a,b)=>a+b,0)>1);
const copy=new I(JSON.parse(JSON.stringify(w)));assert.deepEqual(copy.education,w.education);
assert.deepEqual(copy.nests[0][2].mind.learning,pupil.learning);
const old=JSON.parse(JSON.stringify(w));delete old.education;
const migrated=new I(old);assert.equal(migrated.education.regions[0].sessions,0);
assert.deepEqual(migrated.nests[0][0].mind.weights,teacher.weights);
const visit=globalThis.NeuroCoreVisit.buildSnapshot({...e,island:w},'Test');
assert(!JSON.stringify(visit).includes('archive'));assert(!JSON.stringify(visit).includes('education'));
w.education.enabled=false;w.turn=264;const total=r.bonds.flat().reduce((a,b)=>a+b,0);
w.advanceEducation(0,[]);w.recordSocial(0,0,1);assert.equal(r.sessions,1);assert.equal(r.bonds.flat().reduce((a,b)=>a+b,0),total);
w.education.enabled=true;w.plots[0]=null;assert.equal(w.schoolSite(0),null);w.advanceEducation(0,[]);assert.equal(r.sessions,1);
const bad=JSON.parse(JSON.stringify(w));bad.education.regions[0].archive=[{turn:0,site:100,teacher:4,pupils:[0],reward:100}];bad.education.regions[0].bonds[1][0]=-3;
const clean=new I(bad);assert.equal(clean.education.regions[0].archive.length,0);assert.equal(clean.socialBond(0,0,1),0);
console.log('École : expériences authentiques, enfants seuls, coût énergétique, liens, représentation, sauvegarde, migration, pause et validation OK');
