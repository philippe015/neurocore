'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {DesktopBackups}=require('./backups.cjs');
const Clock=require('./desktop-clock.js');
(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'nc-backup-test-'));
 try{
   let now=1790000000000;const s=new DesktopBackups(root,()=>now);
   const brain=JSON.stringify({format:'neurocore-brain',sequence:{},agent:{},island:{turn:5}});
   const snap=JSON.stringify({format:'neurocore-snapshot',payload:{sequence:{},agent:{}},checksum:'test'});
   await s.save('current',snap);assert.equal((await s.load('current')).content,snap);
   await assert.rejects(s.save('../other',snap));
   await s.mirror(brain);assert.equal((await s.list()).length,1);
   await s.mirror(brain);assert.equal((await s.list()).length,1);
   now+=300001;await s.mirror(brain);assert.equal((await s.list()).length,2);
   const manual=await s.archive(brain,'manual');assert.equal((await s.read(manual.id)).content,brain);
   for(let i=0;i<50;i++){now+=300001;await s.mirror(brain);}
   assert.equal((await s.list()).filter(x=>x.kind==='auto').length,48);
   assert((await s.list()).some(x=>x.id===manual.id));
   await fs.writeFile(path.join(s.history,manual.id),'tampered');
   await assert.rejects(s.read(manual.id),/SHA-256/);
   const clock=new Clock(5000);let turns=0;const step=()=>turns++;
   clock.tick(0,true,step);clock.tick(4999,true,step);clock.tick(5000,true,step);assert.equal(turns,1);
   clock.tick(10000,false,step);clock.tick(10001,true,step);assert.equal(turns,1);
   clock.tick(100000,true,step);assert.equal(turns,2); // pas de rafale de rattrapage
   console.log('Sauvegardes disque, archive, conservation manuelle, corruption et horloge autonome validées');
 }finally{await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
