'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const MAX=128*1024*1024, AUTO_LIMIT=48, AUTO_INTERVAL=300000;
const keys=new Set(['current','backup_1','backup_2','backup_3']);
const historyRE=/^(auto|manual|pre)-(\d{13})-([a-f0-9]{8})-([a-f0-9]{64})\.json$/;
const hash=s=>crypto.createHash('sha256').update(s,'utf8').digest('hex');
function checked(text,kind){
  if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>MAX)throw Error('Sauvegarde trop grande ou invalide');
  const obj=JSON.parse(text);
  if(kind==='snapshot'){
    if(!((obj?.format==='neurocore-snapshot'&&obj.payload?.sequence&&obj.payload?.agent&&typeof obj.checksum==='string')||(obj?.sequence&&obj.pattern&&obj.anomaly&&obj.agent)))throw Error('Snapshot invalide');
  }else if(obj?.format!=='neurocore-brain'||!obj.sequence||!obj.agent)throw Error('Cerveau invalide');
  return text;
}
async function atomic(file,text){
  const tmp=file+'.'+crypto.randomBytes(6).toString('hex')+'.tmp';
  let handle;
  try{
    handle=await fs.open(tmp,'wx');
    await handle.writeFile(text,'utf8');await handle.sync();await handle.close();handle=null;
    await fs.rename(tmp,file);
  }finally{if(handle)await handle.close().catch(()=>{});await fs.rm(tmp,{force:true}).catch(()=>{});}
}
async function bounded(file){
  const st=await fs.stat(file);
  if(!st.isFile()||st.size>MAX)throw Error('Fichier invalide ou trop grand');
  return fs.readFile(file,'utf8');
}
class DesktopBackups{
  constructor(root,now=Date.now){this.root=root;this.state=path.join(root,'state');this.history=path.join(root,'history');this.latest=path.join(root,'neurocore-cerveau.json');this.now=now;this.queue=Promise.resolve();this.lastAuto=null;}
  async init(){await fs.mkdir(this.state,{recursive:true});await fs.mkdir(this.history,{recursive:true});}
  serialize(fn){const result=this.queue.then(fn);this.queue=result.catch(()=>{});return result;}
  key(k){if(!keys.has(k))throw Error('Clé de sauvegarde invalide');return path.join(this.state,k+'.json');}
  save(k,text){return this.serialize(async()=>{await this.init();checked(text,'snapshot');await atomic(this.key(k),text);return {ok:true};});}
  async load(k){try{return {found:true,content:await bounded(this.key(k))};}catch(e){if(e.code==='ENOENT')return {found:false};throw e;}}
  remove(k){return this.serialize(async()=>{await fs.rm(this.key(k),{force:true});return {ok:true};});}
  async list(){
    await this.init();
    const rows=[];
    for(const entry of await fs.readdir(this.history,{withFileTypes:true})){
      const m=historyRE.exec(entry.name);
      if(m&&entry.isFile()){const st=await fs.stat(path.join(this.history,entry.name));rows.push({id:entry.name,kind:m[1],time:Number(m[2]),bytes:st.size});}
    }
    return rows.sort((a,b)=>b.time-a.time||b.id.localeCompare(a.id));
  }
  async archiveInternal(text,kind){
    checked(text,'brain');if(!['auto','manual','pre'].includes(kind))throw Error('Type de sauvegarde invalide');
    const now=this.now(),id=kind+'-'+String(now).padStart(13,'0')+'-'+crypto.randomBytes(4).toString('hex')+'-'+hash(text)+'.json';
    await atomic(path.join(this.history,id),text);
    if(kind==='auto'){
      this.lastAuto=now;
      const autos=(await this.list()).filter(x=>x.kind==='auto');
      for(const item of autos.slice(AUTO_LIMIT))await fs.rm(path.join(this.history,item.id),{force:true});
    }
    return {ok:true,id,time:now};
  }
  archive(text,kind){return this.serialize(async()=>{await this.init();return this.archiveInternal(text,kind);});}
  mirror(text){return this.serialize(async()=>{
    await this.init();checked(text,'brain');await atomic(this.latest,text);
    if(this.lastAuto===null)this.lastAuto=(await this.list()).find(x=>x.kind==='auto')?.time??0;
    if(this.now()-this.lastAuto>=AUTO_INTERVAL||!this.lastAuto)await this.archiveInternal(text,'auto');
    return {ok:true,savedAt:this.now(),bytes:Buffer.byteLength(text),target:'Windows / Backups'};
  });}
  async read(id){
    const m=typeof id==='string'?historyRE.exec(id):null;if(!m)throw Error('Identifiant de sauvegarde invalide');
    const text=await bounded(path.join(this.history,id));if(hash(text)!==m[4])throw Error('Empreinte SHA-256 incorrecte');
    return {content:checked(text,'brain'),name:id};
  }
  async status(){await this.init();try{const st=await fs.stat(this.latest);return {lastExternalSaveAt:Math.round(st.mtimeMs),lastExternalBytes:st.size,lastExternalTarget:'Windows / Backups'};}catch{return {lastExternalSaveAt:0};}}
}
module.exports={DesktopBackups,checked,bounded};
