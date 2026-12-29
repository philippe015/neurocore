'use strict';
const assert=require('node:assert/strict');
const {selectVoice,voiceCandidates,WindowsVoice}=require('./windows-voice.cjs');
const v=[
 {voiceURI:'sapi:Hortense',name:'Hortense',lang:'fr-FR',gender:'female',engine:'sapi'},
 {voiceURI:'sapi:David',name:'David',lang:'en-US',gender:'male',engine:'sapi'},
 {voiceURI:'onecore:Paul',name:'Paul',lang:'fr-FR',gender:'male',engine:'onecore'},
 {voiceURI:'onecore:Julie',name:'Julie',lang:'fr-CA',gender:'female',engine:'onecore'}
];
assert.equal(selectVoice(v,'gremlin','Hortense').name,'Paul');
assert.equal(selectVoice(v,'nova','Paul').name,'Hortense');
assert.equal(selectVoice(v,'nova','Julie').name,'Julie');
assert.equal(selectVoice(v.filter(x=>x.name!=='Paul'),'gremlin','').name,'David');
assert.equal(selectVoice(v.filter(x=>x.gender==='female'),'gremlin','').name,'Hortense');
assert.equal(selectVoice(v.filter(x=>x.gender==='male'),'nova','').name,'Paul');
assert.equal(selectVoice([],'gremlin',''),null);
assert.equal(voiceCandidates(v,'gremlin','').filter(x=>x.gender==='male').length,2);
const controller=new WindowsVoice(()=>{});
assert.equal(controller.payload({speaker:'gremlin',text:'bonjour'},v.filter(x=>x.gender==='female')).candidates[0].gender,'female');
console.log('Sélection SAPI/OneCore, anciennes préférences et secours sans silence validés.');
