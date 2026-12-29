'use strict';
const assert=require('node:assert/strict');
const {WindowsVoice}=require('./windows-voice.cjs');
(async()=>{
 const voice=new WindowsVoice(()=>{});
 const rows=await voice.list();
 assert(rows.length>0,'Catalogue des voix Windows vide');
 const gizmo=await voice.probe('gremlin'),nova=await voice.probe('nova');
 assert(gizmo.bytes>44 && nova.bytes>44,'Synthèse WAV vide');
 const female=rows.find(v=>v.gender==='female');
 if(female){
   voice.voices=[female];
   const backup=await voice.probe('gremlin');
   assert(backup.bytes>44 && backup.fallback,'Voix de secours de Gizemo non générée');
   console.log('Secours Gizemo :',backup);
 }
 console.log('Synthèse WAV réelle de Gizemo et Nova :',gizmo,nova);
})().catch(error=>{console.error(error);process.exitCode=1;});
