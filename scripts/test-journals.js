'use strict';
const assert=require('node:assert/strict');
const Engine=require('../neurocore.js').NeuroCoreEngine;
(async()=>{
 const e=new Engine(),w=e.island;
 for(const f of w.architectureFiles(0))for(const t of f.subjects)assert.equal(w.architectureSubject(t),t);
 assert.equal(w.architectureSubject('Comment fonctionne un planetarium ?'),'Planétarium');
 assert(!w.architectureSubject('forgeron'));
 const options={architecture:true,specialistsOnly:true};
 let calls=0;
 const row={link:'https://archicree.com/maison/',title:{rendered:'Une maison en montagne'},content:{rendered:'<p>Le chalet est construit en bois sur deux étages pour abriter les visiteurs.</p>'}};
 e.portal.nativePlugin={fetchPublicPage:async({url})=>{
   calls++;
   assert(url.endsWith('search=Chalet'));
   if(url.includes('chroniques-architecture.com'))return {ok:false};
   return {ok:true,body:JSON.stringify([{...row,link:'https://example.org/'},row])};
 }};
 const r=await w.consult(e,'Chalet',0,options);
 assert.equal(calls,2);assert.equal(r.url,row.link);
 assert.equal(w.archives[0][0].kind,'home');
 assert.equal(w.archives[1].length,0);
 await assert.rejects(w.consult(e,'Chalet',0,{...options,auto:true}),/Aucun extrait/);
 e.portal.nativePlugin={fetchPublicPage:async()=>({ok:true,body:'[]'})};
 e.web.searchWikipedia=async()=>{throw Error('repli testé')};
 await assert.rejects(w.consult(e,'Chalet',0,{architecture:true}),/repli testé/);
 await assert.rejects(w.consult(e,'Chalet',0,options),/Aucun extrait/);
 console.log('Revues · recherche, filtres, classement, dédoublonnage et repli validés');
 if(process.argv.includes('--live')){
   const real=new Engine();
   const get=real.portal._fetchJson.bind(real.portal);
   real.portal._fetchJson=async url=>{try{const data=await get(url);console.log('Revue API',new URL(url).hostname,data.length);return data}catch(e){console.log('Revue API',new URL(url).hostname,e.message.slice(0,80));throw e}};
   for(const [i,t] of ['Chalet','Maison en bois','Planétarium'].entries()){
     const page=await real.island.readArchitecture(real.portal,t,i%2,()=>{});
     console.log('Revue en ligne',t,page?.url||'aucun résultat');
   }
 }
})().catch(err=>{console.error(err);process.exitCode=1});
