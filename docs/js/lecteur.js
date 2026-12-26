'use strict';
function computeChecksum(str) {
    const s = String(str || '');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ('00000000' + (h >>> 0).toString(16)).slice(-8);
  }


const actions=['Exploration','Repas','Sommeil','Récolte','Étude','Collecte','Construction','Ordinateur'];
const networks={g:'GIZEMO · Île',n:'Nova · Île',sequence:'GIZEMO · Langage',nova:'Nova · Langage',pattern:'Motifs',agent:'Agent autonome',anomaly:'Anomalies'};
const measures={count:'Neurones',syn:'Synapses en vie',links:'Connexions de contexte apprises',rate:'Activité moyenne',spikes:'Impulsions',words:'Vocabulaire',memory:'Souvenirs de l’île',replays:'Consolidations',sprouted:'Synapses créées par croissance',pruned:'Synapses élaguées'};
const valid=Number.isFinite;
const short=s=>typeof s==='string'?s.slice(0,40):'';
function readBrain(data,name){
  if(data?.format==='neurocore-snapshot'){
    if(!data.payload||computeChecksum(JSON.stringify(data.payload))!==data.checksum)throw Error('Sauvegarde automatique incomplète ou altérée.');
    data=data.payload;
  }
  if(data?.format!=='neurocore-brain'||!Array.isArray(data.sequence?.net?.neurons))throw Error('Export NeuroCore non reconnu. Utilisez « Exporter JSON ».');
  const nets={};
  let total=0;
  for(const key of Object.keys(networks)){
    const island=key==='g'||key==='n';
    const part=island?data.island?.minds?.[key==='g'?0:1]:key==='nova'?data.companion?.sequence:data[key];
    const net=part?.net,raw=island?part?.state:net?.neurons;
    if(raw==null)continue;
    if(!Array.isArray(raw)||(total+=raw.length)>100000)throw Error('Réseau illisible ou trop volumineux.');
    const rows=raw.map((r,i)=>{
      if(!r||typeof r!=='object')throw Error('Neurone mal formé.');
      const tuple=Array.isArray(r);
      const id=island?i:tuple?r[0]:r.id??i;
      const group=island?(actions[i]||('Contexte '+(i<20?'jour':'nuit')+' '+(i-8))):short(tuple?r[2]:r.group);
      const [sfa,theta,rate]=island?[r[0],r[1],r[2]]:tuple?[r[7],r[6],r[12]]:[r.sfa,r.theta,r.avgRate];
      if(!Number.isSafeInteger(id)||id<0||![sfa,theta,rate].some(valid))throw Error('Format de neurone incompatible.');
      return {id,group,sfa:valid(sfa)?sfa:null,theta:valid(theta)?theta:null,rate:valid(rate)?rate:null};
    });
    const rates=rows.filter(r=>valid(r.rate));
    const m={count:rows.length,rate:rates.length?rates.reduce((s,r)=>s+r.rate,0)/rates.length:null};
    if(island){
      Object.assign(m,{spikes:part.spikes,memory:Array.isArray(part.memory)?part.memory.length:null,replays:part.replays});
      if(Array.isArray(part.contextWeights))m.links=part.contextWeights.reduce((s,row)=>s+(Array.isArray(row)?row.filter(w=>valid(w)&&Math.abs(w)>.001).length:0),0);
    }else{
      Object.assign(m,{syn:Array.isArray(net.synapses)?net.synapses.length:null,words:Array.isArray(part.idToToken)?part.idToToken.length:null,spikes:net.stats?.totalSpikes,pruned:net.stats?.pruned,sprouted:net.stats?.sprouted});
    }
    nets[key]={rows,m};
  }
  if(!Object.values(nets).some(net=>net.rows.length))throw Error('Aucun neurone dans cet export.');
  return {name,version:short(data.version),time:Date.parse(data.exportedAt),turn:data.island?.turn,seed:valid(data.seed)?data.seed:null,nets};
}
if(typeof document!=='undefined'){
  const $=id=>document.getElementById(id);
  const el=(tag,t)=>{const a=document.createElement(tag);if(t!=null)a.textContent=t;return a};
  const fmt=(v,sign=false)=>valid(v)?v.toLocaleString('fr-FR',{maximumFractionDigits:6,signDisplay:sign?'exceptZero':'auto'}):'—';
  const diff=(a,b)=>valid(a)&&valid(b)?b-a:null;
  const date=d=>valid(d.time)?new Date(d.time).toLocaleString('fr-FR'):'Date inconnue';
  const files=[];
  let page=0,reading=false;
  const choose=(id,entries,key)=>{const s=$(id);s.replaceChildren(...entries.map(([v,t])=>new Option(t,v)));if(entries.some(([v])=>v===key))s.value=key};
  function render(){
    $('panel').hidden=!files.length;
    $('list').replaceChildren();
    if(!files.length){for(const k of ['neurons','chart','metrics','start','end','net','metric'])$(k).replaceChildren();return;}
    files.sort((a,b)=>(valid(a.time)?a.time:Infinity)-(valid(b.time)?b.time:Infinity));
    const labels=files.map((d,i)=>{
      const row=el('div'),rm=el('button','Retirer'),label=(i+1)+' · '+date(d);
      row.className='line';
      rm.onclick=()=>{files.splice(files.indexOf(d),1);render()};
      row.append(el('span',label+' · v'+d.version+' · '+d.name+(valid(d.turn)?' · Tour '+d.turn:'')),rm);
      $('list').append(row);
      return [String(i),label];
    });
    $('warning').textContent=files.some(d=>!valid(d.time))?'Date inconnue en fin de liste. Vérifiez l’ordre des fichiers.':new Set(files.map(d=>d.seed)).size>1?'Les graines diffèrent. Ces fichiers peuvent provenir de cerveaux distincts.':'';
    choose('start',labels,'0');choose('end',labels,String(files.length-1));
    const groups=Object.entries(networks).filter(([k])=>files.some(d=>d.nets[k]?.rows.length));
    const common=groups.find(([k])=>files.every(d=>d.nets[k]));
    choose('net',groups,$('net').value||common?.[0]);
    changeNet();
  }
  function changeNet(){
    const key=$('net').value;
    $('filter').value='';
    const entries=Object.entries(measures).filter(([k])=>files.some(d=>valid(d.nets[key]?.m[k])));
    choose('metric',entries,['g','n'].includes(key)?'links':'syn');
    update();
  }
  function update(){
    if(!files.length)return;
    const key=$('net').value,field=$('metric').value;
    const values=files.map(d=>d.nets[key]?.m[field]);
    const max=Math.max(0,...values.filter(valid))||1;
    $('chart').replaceChildren();
    files.forEach((d,i)=>{
      const v=values[i],row=el('div'),line=el('div');
      line.className='line';line.append(el('span',(i+1)+' · '+date(d)),el('strong',fmt(v)));row.append(line);
      if(valid(v)){const bar=el('meter');bar.max=max;bar.value=v;bar.setAttribute('aria-label',measures[field]+' · '+date(d));row.append(bar)}
      $('chart').append(row);
    });
    const a=files[$('start').value].nets[key],b=files[$('end').value].nets[key];
    $('explain').textContent=(!a||!b?'Ce réseau manque dans au moins un des deux fichiers sélectionnés. ':files.length===1?'Ajoutez une autre sauvegarde pour mesurer un changement. ':'Les barres suivent l’ordre des exports. ')+(field==='links'?'Connexions dont le poids dépasse 0,001 en valeur absolue, sur 192 possibles.':'');
    $('metrics').replaceChildren();
    for(const [k,t] of Object.entries(measures)){
      const x=a?.m[k],y=b?.m[k];if(!valid(x)&&!valid(y))continue;
      const tr=el('tr');tr.append(...[t,fmt(x),fmt(y),a===b?'—':fmt(diff(x,y),true)].map(s=>el('td',s)));$('metrics').append(tr);
    }
    page=0;detail();
  }
  function detail(){
    if(!files.length)return;
    const key=$('net').value,a=files[$('start').value].nets[key],b=files[$('end').value].nets[key];
    const prev=new Map((a?.rows||[]).map(r=>[r.id,r]));
    const query=$('filter').value.trim().toLowerCase(),order=$('order').value;
    const rows=(b?.rows||[]).filter(r=>!query||String(r.id)===query||r.group.toLowerCase().includes(query)).map(r=>{
      const old=prev.get(r.id);
      return {...r,delta:a!==b&&old?.group===r.group?diff(old.rate,r.rate):null};
    });
    const score=r=>order==='id'?-r.id:valid(r[order])?Math.abs(r[order]):-1;
    rows.sort((a,b)=>score(b)-score(a));
    const start=page*12;
    $('neurons').replaceChildren();
    for(const r of rows.slice(start,start+12)){
      const tr=el('tr');tr.append(...[r.id+' · '+r.group,fmt(r.rate),fmt(r.delta,true),fmt(r.sfa),fmt(r.theta)].map(s=>el('td',s)));$('neurons').append(tr);
    }
    $('page').textContent=rows.length?(start+1)+'–'+Math.min(start+12,rows.length)+' / '+rows.length:'Aucun résultat';
    $('prev').disabled=!page;$('next').disabled=start+12>=rows.length;
  }
  async function add(input){
    if(reading)return;
    reading=true;$('paste').disabled=$('analyze').disabled=$('pick').disabled=$('clear').disabled=true;
    const errors=[];
    for(const f of input){
      if(files.length>=12){errors.push('Limite de 12 fichiers atteinte.');break;}
      $('status').textContent='Lecture de '+f.name;
      try{
        if(f.size>32000000)throw Error('Fichier supérieur à 32 Mo.');
        const d=readBrain(JSON.parse((await f.text()).replace(/^\uFEFF/,'')),f.name);
        if(files.some(x=>x.time===d.time&&x.name===d.name))throw Error('Export déjà chargé.');
        files.push(d);
      }catch(e){errors.push(f.name+' · '+(e instanceof SyntaxError?'JSON invalide.':e.message))}
    }
    reading=false;$('paste').disabled=$('analyze').disabled=$('pick').disabled=$('clear').disabled=false;
    $('status').textContent=errors.join('\n');render();
    return !errors.length;
  }
  let pending=0;
  function resetPaste(){
    pending++;
    $('jsonText').value='';
    $('manual').open=false;
    $('paste').disabled=reading;
  }
  function manual(message){
    $('manual').open=true;
    $('status').textContent=message;
    $('jsonText').focus();
  }
  async function analyze(text){
    if(reading)return;
    if(!text.trim()){manual('Le presse-papiers est vide. Copiez le JSON depuis NeuroCore.');return;}
    const size=text.length>32000000?text.length:new TextEncoder().encode(text).length;
    const ok=await add([{name:'JSON collé',size,text:async()=>text}]);
    resetPaste();
    if(ok){
      $('status').textContent='Sauvegarde analysée. Vous pouvez ajouter un autre export.';
      $('panel').scrollIntoView({block:'start'});
    }else if(files.length<12) $('manual').open=true;
  }
  $('paste').onclick=async()=>{
    const token=++pending;
    $('paste').disabled=true;
    let text;
    try{text=await navigator.clipboard.readText();}
    catch{
      if(token===pending){
        $('paste').disabled=reading;
        manual('Collage automatique indisponible. Collez le texte dans la zone puis touchez « Analyser le JSON ».');
      }
      return;
    }
    if(token===pending){$('paste').disabled=reading;await analyze(text);}
  };
  $('analyze').onclick=()=>{pending++;return analyze($('jsonText').value)};
  $('cancelPaste').onclick=()=>{resetPaste();$('status').textContent=''};
  window.addEventListener('pagehide',resetPaste);
  $('pick').onclick=()=>$('files').click();
  $('files').onchange=e=>{add([...e.target.files]);e.target.value=''};
  $('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')};
  $('drop').ondragleave=()=>$('drop').classList.remove('over');
  $('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('over');add([...e.dataTransfer.files])};
  $('clear').onclick=()=>{resetPaste();files.length=0;$('status').textContent='';$('filter').value='';render()};
  $('net').onchange=changeNet;
  for(const k of ['start','end','metric'])$(k).onchange=update;
  $('prev').onclick=()=>{page--;detail()};$('next').onclick=()=>{page++;detail()};
  $('filter').oninput=$('order').onchange=()=>{page=0;detail()};
}
