'use strict';
const assert=require('node:assert/strict');
const {selectVoice}=require('./windows-voice.cjs');
const v=[
  {voiceURI:'Hortense',lang:'fr-FR',gender:'female'},
  {voiceURI:'David',lang:'en-US',gender:'male'},
  {voiceURI:'Paul',lang:'fr-FR',gender:'male'},
  {voiceURI:'Julie',lang:'fr-CA',gender:'female'}
];
assert.equal(selectVoice(v,'gremlin','Hortense').voiceURI,'Paul');
assert.equal(selectVoice(v,'nova','Paul').voiceURI,'Hortense');
assert.equal(selectVoice(v,'nova','Julie').voiceURI,'Julie');
assert.equal(selectVoice(v.filter(x=>x.voiceURI!=='Paul'),'gremlin','').voiceURI,'David');
assert.equal(selectVoice(v.filter(x=>x.gender==='male'),'nova',''),null);
console.log('Voix Windows : choix homme/femme, priorité français, anciens réglages et voix manquante validés.');
