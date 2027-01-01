/* NeuroCore Web – exploration d'un extrait OpenStreetMap (ODbL). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.NeuroCoreEarth=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=(x)=>typeof x==='number'&&Number.isFinite(x);
const coord=(lat,lon)=>finite(lat)&&finite(lon)&&Math.abs(lat)<=85&&Math.abs(lon)<=180;
const dist=(a,b)=>{const r=Math.PI/180,dy=(b.lat-a.lat)*r,dx=(b.lon-a.lon)*r;const h=Math.sin(dy/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dx/2)**2;return 12742000*Math.asin(Math.sqrt(clamp(h,0,1)));};
const roadTypes=new Set(['footway','pedestrian','path','steps','living_street','residential','service','unclassified','tertiary','secondary','primary','track','cycleway']);
const text=(x,n=100)=>typeof x==='string'?x.replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n):'';
const walkable=t=>roadTypes.has(t.highway)&&!['no','private','customers'].includes(t.foot)&&!(t.foot!=='yes'&&t.foot!=='designated'&&['no','private','customers'].includes(t.access))&&!(t.highway==='cycleway'&&!['yes','designated','permissive'].includes(t.foot))&&!['yes','designated'].includes(t.motorroad);
function query(lat,lon){if(!coord(lat,lon))throw Error('Coordonnées invalides');return '[out:json][timeout:25];(way(around:800,'+lat+','+lon+')["highway"];way(around:800,'+lat+','+lon+')["building"];way(around:800,'+lat+','+lon+')["leisure"];node(around:800,'+lat+','+lon+')["amenity"];node(around:800,'+lat+','+lon+')["tourism"];);out body geom;';}
function parse(raw){
 if(!raw||!Array.isArray(raw.elements)||raw.elements.length>18000)throw Error('Extrait cartographique invalide ou trop grand');
 const nodes=new Map(),edges=new Map(),features=[],roads=[];
 function add(id,p){if(!nodes.has(id)){if(nodes.size>=30000)throw Error('Réseau trop grand');nodes.set(id,p);edges.set(id,new Map());}}
 function join(a,b){if(a===b)return;const d=dist(nodes.get(a),nodes.get(b));if(d>0&&d<=1000){edges.get(a).set(b,d);edges.get(b).set(a,d);}}
 for(const e of raw.elements){
  if(!e||!Number.isSafeInteger(e.id)||!e.tags||typeof e.tags!=='object')continue;
  const t=e.tags;
  if(e.type==='way'&&Array.isArray(e.geometry)&&Array.isArray(e.nodes)&&e.nodes.length===e.geometry.length&&e.nodes.length>=2&&e.nodes.length<=4000&&e.geometry.every(p=>p&&coord(p.lat,p.lon))){
   const pts=e.geometry.map(p=>({lat:p.lat,lon:p.lon}));
   if(walkable(t)){
    for(let i=0;i<pts.length;i++)if(Number.isSafeInteger(e.nodes[i])){add(e.nodes[i],pts[i]);if(i&&nodes.has(e.nodes[i-1]))join(e.nodes[i-1],e.nodes[i]);}
    roads.push(pts);
   }
   if((t.building||t.leisure)&&features.length<10000){
    const type=t.building?'bâtiment':'loisir';const kind=text(t.building||t.leisure,40);
    const center={lat:pts.reduce((a,p)=>a+p.lat,0)/pts.length,lon:pts.reduce((a,p)=>a+p.lon,0)/pts.length};
    if(coord(center.lat,center.lon))features.push({id:'way/'+e.id,type,kind,name:text(t.name),center,pts,levels:/^\d{1,2}$/.test(t['building:levels']||'')?Number(t['building:levels']):null,height:/^\d{1,3}(?:\.\d+)?(?: ?m)?$/.test(t.height||'')?parseFloat(t.height):null});
   }
  }else if(e.type==='node'&&coord(e.lat,e.lon)&&(t.amenity||t.tourism)&&features.length<10000){
   features.push({id:'node/'+e.id,type:'lieu',kind:text(t.amenity||t.tourism,40),name:text(t.name),center:{lat:e.lat,lon:e.lon},pts:[],levels:null});
  }
 }
 if(!roads.length||![...edges.values()].some(e=>e.size))throw Error('Aucun réseau piéton exploitable dans cet extrait');
 return {nodes,edges,features,roads};
}
function nearest(graph,p){let best=null,d=Infinity;for(const [id,n] of graph.nodes){if(!graph.edges.get(id).size)continue;const v=dist(p,n);if(v<d){best=id;d=v;}}return best;}
function nextNode(graph,agent,random=Math.random){
 const options=[...graph.edges.get(agent.node).keys()];if(!options.length)return agent.node;
 const scores=options.map(id=>({id,score:(agent.visits.get(id)||0)*3+(id===agent.previous?2:0)+random()}));
 scores.sort((a,b)=>a.score-b.score);return scores[0].id;
}
function step(graph,agent,random=Math.random){
 const from=agent.node,to=nextNode(graph,agent,random);if(from===to)return null;
 agent.node=to;agent.previous=from;agent.visits.set(to,(agent.visits.get(to)||0)+1);agent.meters+=graph.edges.get(from).get(to);
 const p=graph.nodes.get(to);
 let feature=null,best=65;
 for(const f of graph.features){if(agent.seen.has(f.id))continue;const d=dist(p,f.center);if(d<best){best=d;feature=f;}}
 if(feature){agent.seen.add(feature.id);return feature;}return null;
}
function fact(f){return (f.name||f.type+' '+f.kind)+' : OpenStreetMap indique '+f.type+' ('+f.kind+')'+(f.levels!==null?', '+f.levels+' niveaux renseignés':'')+'. Source : openstreetmap.org/'+f.id+'.';}
async function fetchBounded(url,ms){const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),ms);try{const r=await fetch(url,{signal:ctl.signal,credentials:'omit'});if(!r.ok)throw Error('HTTP '+r.status);return await r.text();}finally{clearTimeout(timer);}}
let activeColony=()=>false;
function mount({learn,vision,blocked,getWorld,plan,togglePause,isPaused}){
 const $=id=>document.getElementById(id),panel=$('earthPanel');if(!panel)return;
 const key='ncEarthJournal182',status=$('earthStatus'),canvas=$('earthMap'),ctx=canvas.getContext('2d'),viewCanvas=$('earth3DCanvas'),viewCtx=viewCanvas.getContext('2d'),renderer=window.NeuroCoreEarth3D;
 let graph=null,agents=[],timer=null,loading=false,lastLoad=0,journal=[],photoBusy=false;
 let mesh=null,mode='map',selected=0,offset=0,pitch=-.68,zoom=1,raf=0,lastPaint=0;
 const colonyAPI=window.NeuroCoreEarthColony;
 let rawData=null,origin=null,land=null,colonyMode=false,colony=null,explorers=[],colonyBusy=false;
 activeColony=()=>colonyMode&&panel.open;
 const pointFor=a=>colonyMode?land.plots[Number(String(a.node).split(':')[1])]:graph.nodes.get(a.node);
 function colonyUI(){
  $('earthColonyTools').hidden=!colonyMode;
  $('earthStart').disabled=colonyMode||!graph;
  $('earthImportColony').disabled=!graph||loading||colonyBusy||colonyMode;
  $('earthResumeColony').disabled=loading||colonyBusy;
  if(!colonyMode)return;
  $('earthColonyPause').textContent=isPaused()?'Reprendre la civilisation':'Suspendre la civilisation';
 }
 function syncColony(){
  if(!colonyMode||!land||blocked())return;
  const w=getWorld();if(!w)return;
  colony=colonyAPI.snapshot(w,land);
  if(mesh)mesh.colony=colony;
  for(let i=0;i<2;i++){const a=agents[i],node=colony.actors[i].node;if(a.node!==node){a.previous=a.node;a.node=node;a.movedAt=performance.now();}}
  const stat='Tour '+colony.turn+' · '+colony.buildings+' bâtiments · '+colony.people+' Grimlis · '+colony.eggs+' œufs · Bois '+colony.wood+' · Cristaux '+colony.gems+' · Provisions '+colony.food;
  if($('earthColonyStats').textContent!==stat)$('earthColonyStats').textContent=stat;
  const site=Number($('earthColonySite').value),p=colony.plots[site],recipe=w.recipes;
  const current=p?.kind,project=w.project;
  for(const opt of $('earthColonyKind').options)opt.disabled=!!current&&opt.value!==current;
  if(current)$('earthColonyKind').value=current;
  $('earthColonyProject').textContent=project?'Chantier · Terrain '+(project.site+1)+' · '+recipe[project.kind][0]:'Aucun chantier en cours';
  $('earthColonyPlan').textContent=current?'Améliorer le terrain':'Planifier la construction';
  colonyUI();
 }
 function leaveColony(){
  if(!colonyMode)return;stop();colonyMode=false;colony=null;agents=explorers;if(mesh)mesh.colony=null;colonyUI();
 }
 function enterColony(){
  if(!graph||!colonyAPI||!getWorld()||blocked())throw Error('Civilisation indisponible');
  stop();land=colonyAPI.layout(graph,origin);colonyMode=true;
  const w=getWorld(),snap=colonyAPI.snapshot(w,land);
  if(mesh)for(const p of land.plots)mesh.node.set(p.id,renderer.local(origin,p));
  agents=['Gizmo','Nova'].map((name,i)=>({name,node:snap.actors[i].node,previous:null,heading:0,meters:0,seen:new Set()}));
  syncColony();$('earthColonyMessage').textContent='Civilisation installée sur cette carte locale. Le cerveau et le monde d’origine restent les mêmes.';
  render();startAnimation();
 }
 $('earthColonySite').replaceChildren(...Array.from({length:96},(_,i)=>new Option('Terrain '+(i+1)+' · Secteur '+(Math.floor(i/6)+1),String(i))));
 $('earthColonySite').onchange=syncColony;
 $('earthColonyPause').onclick=()=>{if(!colonyMode||blocked())return;togglePause();syncColony();};
 $('earthColonyPlan').onclick=()=>{if(!colonyMode||blocked())return;const ok=plan(Number($('earthColonySite').value),$('earthColonyKind').value);$('earthColonyMessage').textContent=ok?'Chantier planifié dans la civilisation.':'Construction incompatible.';syncColony();render();};
 $('earthLeaveColony').onclick=()=>{leaveColony();$('earthColonyMessage').textContent='Exploration libre. Territoire de civilisation conservé.';render();};
 $('earthImportColony').onclick=async()=>{
  if(!graph||!rawData||!colonyAPI||loading||colonyBusy||blocked())return;
  colonyBusy=true;colonyUI();try{
   const previous=await colonyAPI.restore();
   if(previous&&!window.confirm('Remplacer la carte de la civilisation ? Les bâtiments, habitants et ressources sont conservés.'))return;
   await colonyAPI.store({version:1,origin,raw:rawData});
   if(blocked())return;enterColony();
  }catch(e){$('earthColonyMessage').textContent='Transfert impossible : '+text(e.message,140);}finally{colonyBusy=false;colonyUI();}
 };
 $('earthResumeColony').onclick=async()=>{
  if(loading||colonyBusy||blocked())return;colonyBusy=true;colonyUI();
  try{const saved=await colonyAPI.restore();if(!saved||saved.version!==1||!coord(saved.origin?.lat,saved.origin?.lon))throw Error('Aucun territoire importé');
   const next=parse(saved.raw);if(blocked())return;setGraph(next,saved.origin,saved.raw);enterColony();
   status.textContent='Territoire local restauré sans téléchargement.';
  }catch(e){$('earthColonyMessage').textContent='Restauration : '+text(e.message,140);}finally{colonyBusy=false;colonyUI();}
 };
 setInterval(()=>{if(colonyMode&&panel.open&&!document.hidden&&!blocked()){syncColony();render();}},1000);
 const keys3D=['earthViewMap','earthView3D','earthViewGizmo','earthViewNova'];
 try{const j=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(j))journal=j.filter(x=>x&&typeof x.line==='string'&&typeof x.id==='string').slice(0,200);}catch{}
 const persist=()=>{try{localStorage.setItem(key,JSON.stringify(journal.slice(0,200)));}catch{status.textContent='Mémoire locale indisponible.';}};
 function paint3D(now=performance.now()){
  if(!mesh||!renderer||!viewCtx||mode==='map'||!panel.open||document.hidden)return;
  const w=Math.max(280,viewCanvas.clientWidth),h=Math.max(280,viewCanvas.clientHeight),dpr=Math.min(devicePixelRatio||1,1.5);
  if(viewCanvas.width!==Math.round(w*dpr)||viewCanvas.height!==Math.round(h*dpr)){viewCanvas.width=Math.round(w*dpr);viewCanvas.height=Math.round(h*dpr);}
  viewCtx.setTransform(dpr,0,0,dpr,0,0);
  const info=renderer.draw(viewCtx,mesh,agents,{width:w,height:h,mode,selected,offset,pitch,zoom,now});
  viewCanvas.dataset.faces=String(info.faces);viewCanvas.dataset.buildings=String(info.buildings);
  viewCanvas.dataset.mode=mode;viewCanvas.dataset.agent=agents[selected].name;viewCanvas.dataset.zoom=zoom.toFixed(2);
  viewCanvas.dataset.heading=offset.toFixed(3);
  viewCanvas.dataset.node=String(agents[selected].node);
  $('earthViewStatus').textContent=(mode==='eyes'?'Yeux de ':'Caméra 3D · ')+agents[selected].name+' · '+(colonyMode?'Civilisation · Tour '+colony.turn:Math.round(agents[selected].meters)+' m')+' · '+info.buildings+' bâtiments à proximité';
 }
 function endAnimation(){if(raf)cancelAnimationFrame(raf);raf=0;}
 function animate(now){
  raf=0;if(!panel.open||document.hidden||mode==='map'||!mesh)return;
  if(now-lastPaint>=70){lastPaint=now;paint3D(now);}
  if(timer||colonyMode)raf=requestAnimationFrame(animate);
 }
 function startAnimation(){if(!raf&&(timer||colonyMode)&&mode!=='map'&&panel.open&&!document.hidden)raf=requestAnimationFrame(animate);}
 function renderView(){
  canvas.style.display=mode==='map'?'block':'none';
  viewCanvas.style.display=mode==='map'?'none':'block';
  $('earthCameraTools').hidden=mode==='map';
  const active=mode==='map'?0:mode==='3d'?1:selected===0?2:3;
  keys3D.forEach((id,i)=>{$(id).setAttribute('aria-pressed',String(i===active));$(id).classList.toggle('btn-primary',i===active);});
  if(mode==='map'){endAnimation();return;}
  paint3D();startAnimation();
 }
 function chooseView(next,who=selected){if(!mesh||!renderer||!viewCtx||blocked())return;mode=next;selected=who;$('earthCameraTarget').value=String(who);offset=0;pitch=mode==='eyes'?0:-.68;zoom=1;renderView();render();}
 function adjustZoom(factor){zoom=clamp(zoom*factor,.7,1.8);paint3D();}
 keys3D.forEach((id,i)=>{$(id).onclick=()=>chooseView(i===0?'map':i===1?'3d':'eyes',i===3?1:i===2?0:selected);});
 $('earthCameraTarget').onchange=e=>{selected=Number(e.target.value)===1?1:0;chooseView(mode,selected);};
 $('earthZoomIn').onclick=()=>adjustZoom(1.2);$('earthZoomOut').onclick=()=>adjustZoom(1/1.2);
 $('earthCameraReset').onclick=()=>chooseView(mode,selected);
 const pointers=new Map();
 function distance(){const [a,b]=[...pointers.values()];return a&&b?Math.hypot(a.x-b.x,a.y-b.y):0;}
 viewCanvas.addEventListener('pointerdown',e=>{if(mode==='map')return;e.preventDefault();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});try{viewCanvas.setPointerCapture(e.pointerId);}catch{}});
 viewCanvas.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return;const old=pointers.get(e.pointerId),before=distance();
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pointers.size===2&&before>4){adjustZoom(distance()/before);return;}
  if(pointers.size===1){offset-= (e.clientX-old.x)*.008;pitch=clamp(pitch+(e.clientY-old.y)*.006,mode==='eyes'?-.65:-1.35,mode==='eyes'?.65:-.25);paint3D();}
 });
 for(const type of ['pointerup','pointercancel','lostpointercapture'])viewCanvas.addEventListener(type,e=>pointers.delete(e.pointerId));
 viewCanvas.addEventListener('wheel',e=>{if(mode==='map')return;e.preventDefault();adjustZoom(e.deltaY<0?1.12:1/1.12);},{passive:false});
 viewCanvas.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-'].includes(e.key))return;e.preventDefault();if(e.key==='+'||e.key==='-'){adjustZoom(e.key==='+'?1.2:1/1.2);return;}offset+=(e.key==='ArrowRight'?.1:e.key==='ArrowLeft'?-.1:0);pitch=clamp(pitch+(e.key==='ArrowUp'?.08:e.key==='ArrowDown'?-.08:0),mode==='eyes'?-.65:-1.35,mode==='eyes'?.65:-.25);paint3D();});
 function render(){
  $('earthLog').replaceChildren(...journal.slice(0,12).map(e=>{const li=document.createElement('li');li.textContent=e.line;return li;}));
  $('earthStats').textContent=colonyMode?'La position des compagnons suit la simulation de leur civilisation.':agents.map(a=>a.name+' : '+Math.round(a.meters)+' m simulés · '+a.seen.size+' observations').join(' | ');
  if(!graph||!panel.open)return;
  if(mode!=='map'){paint3D();startAnimation();return;}
  if(!ctx)return;
  const width=Math.max(280,canvas.clientWidth),height=320,dpr=Math.min(devicePixelRatio||1,2);canvas.width=width*dpr;canvas.height=height*dpr;ctx.scale(dpr,dpr);
  let minLat=Infinity,maxLat=-Infinity,minLon=Infinity,maxLon=-Infinity;for(const p of graph.nodes.values()){minLat=Math.min(minLat,p.lat);maxLat=Math.max(maxLat,p.lat);minLon=Math.min(minLon,p.lon);maxLon=Math.max(maxLon,p.lon);}
  if(colonyMode)for(const p of land.plots){minLat=Math.min(minLat,p.lat);maxLat=Math.max(maxLat,p.lat);minLon=Math.min(minLon,p.lon);maxLon=Math.max(maxLon,p.lon);}
  const xy=p=>[16+(p.lon-minLon)/Math.max(maxLon-minLon,.00001)*(width-32),16+(maxLat-p.lat)/Math.max(maxLat-minLat,.00001)*(height-32)];
  ctx.fillStyle='#0b1720';ctx.fillRect(0,0,width,height);
  function path(pts,fill,stroke){if(!pts.length)return;ctx.beginPath();pts.forEach((p,i)=>{const [x,y]=xy(p);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.stroke();}}
  graph.features.forEach(f=>{if(f.pts.length>2)path(f.pts,f.type==='bâtiment'?'#485a6a':'#234a3b','#526773');});
  ctx.lineWidth=1.5;graph.roads.forEach(p=>path(p,null,'#8ba3ad'));
  if(colonyMode&&colony){
   for(const [a,b] of colony.rails){path([a,b],null,'#d3a6f2');}
   for(const p of colony.plots){const [x,y]=xy(p);ctx.fillStyle=p.kind?colonyAPI.colors[p.kind]:'#2c4b58';ctx.fillRect(x-3,y-3,6,6);if(p.project){ctx.strokeStyle='#ffcb6b';ctx.strokeRect(x-5,y-5,10,10);}}
   for(const r of [...colony.residents,...colony.guardians]){const [x,y]=xy(r);ctx.fillStyle=r.active?'#fff5b0':r.stage==='Œuf'?'#f5e1a4':'#c6a9ec';ctx.beginPath();ctx.arc(x+3,y+3,r.stage==='Œuf'?2:3,0,Math.PI*2);ctx.fill();}
  }
  agents.forEach((a,i)=>{const [x,y]=xy(pointFor(a));ctx.fillStyle=['#7fffd4','#f9a8d4'][i];ctx.beginPath();ctx.arc(x,y,6,0,2*Math.PI);ctx.fill();ctx.font='bold 12px sans-serif';ctx.fillText(a.name,x+9,y-8);});
 }
 function stop(){clearInterval(timer);timer=null;endAnimation();$('earthStart').textContent='Démarrer les promenades';}
 function remember(a,f){
  const id=a.name+':'+f.id;if(journal.some(e=>e.id===id))return;
  const sentence=fact(f);journal.unshift({id,line:a.name+' · '+sentence});journal=journal.slice(0,200);persist();
  try{learn(a.name,sentence,f.name||f.type+' '+f.kind);}catch(e){status.textContent='Observation sauvegardée ; apprentissage SNN indisponible.';}
 }
 function tick(){if(blocked()||!panel.open||document.hidden){stop();return;}for(const a of agents){const old=a.node,f=step(graph,a);if(a.node!==old)a.movedAt=performance.now();if(f)remember(a,f);}render();}
 function setGraph(next,center,raw){
  leaveColony();stop();graph=next;origin=center;rawData=raw;land=null;
  const node=nearest(next,center);
  agents=['Gizmo','Nova'].map(name=>({name,node,previous:null,visits:new Map([[node,1]]),seen:new Set(journal.filter(e=>e.id.startsWith(name+':')).map(e=>e.id.slice(name.length+1))),meters:0}));
  explorers=agents;mesh=renderer&&viewCtx?renderer.scene(graph,center):null;
  if(mesh)for(const a of agents){const next=graph.edges.get(a.node).keys().next().value,at=mesh.node.get(a.node),to=mesh.node.get(next);if(to)a.heading=Math.atan2(to[0]-at[0],to[2]-at[2]);}
  keys3D.forEach((id,i)=>$(id).disabled=i>0&&!mesh);
  mode='map';selected=0;$('earthCameraTarget').value='0';renderView();
  $('earthStart').disabled=false;$('earthPhoto').disabled=false;colonyUI();
 }
 async function load(){
  if(loading||colonyBusy||blocked())return;
  if(Date.now()-lastLoad<30000){status.textContent='Patientez 30 secondes entre deux téléchargements.';return;}
  const lat=Number($('earthLat').value),lon=Number($('earthLon').value);if(!$('earthLat').value.trim()||!$('earthLon').value.trim()||!coord(lat,lon)){status.textContent='Coordonnées invalides.';return;}
  stop();loading=true;lastLoad=Date.now();$('earthLoad').disabled=true;colonyUI();status.textContent='Téléchargement de la zone OpenStreetMap (800 m)…';
  try{
   const url='https://overpass-api.de/api/interpreter?data='+encodeURIComponent(query(lat,lon));
   const payload=await fetchBounded(url,35000);if(payload.length>15000000)throw Error('Extrait trop volumineux');
   const raw=JSON.parse(payload),next=parse(raw);if(blocked())throw Error('Mode visite : exploration désactivée');
   setGraph(next,{lat,lon},raw);
   status.textContent=graph.nodes.size+' points de passage · '+graph.features.length+' éléments géographiques. Le réseau représente des chemins cartographiés, pas une garantie d’accès réel.';
   render();
  }catch(e){status.textContent='Carte indisponible : '+text(e.message,140)+'. Réessayez plus tard.';}finally{loading=false;$('earthLoad').disabled=false;colonyUI();}
 }
 $('earthLoad').onclick=load;
 $('earthStart').onclick=()=>{if(!graph||blocked()||colonyMode)return;if(timer){stop();return;}timer=setInterval(tick,1800);$('earthStart').textContent='Suspendre les promenades';tick();};
 panel.addEventListener('toggle',()=>{if(!panel.open)stop();else render();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
 window.addEventListener('resize',()=>{if(panel.open)render();});
 $('earthPhoto').onclick=async()=>{
  if(!graph||photoBusy||blocked())return;photoBusy=true;$('earthPhoto').disabled=true;
  const p=pointFor(agents[0]),out=$('earthPhotoInfo');out.textContent='Recherche de photographies libres à proximité…';
  try{
   const q=new URLSearchParams({action:'query',generator:'geosearch',ggsnamespace:'6',ggsradius:'500',ggscoord:p.lat+'|'+p.lon,ggslimit:'10',prop:'imageinfo',iiprop:'url|mime|extmetadata',iiurlwidth:'320',format:'json',origin:'*'});
   const body=await fetchBounded('https://commons.wikimedia.org/w/api.php?'+q,15000);
   const pages=Object.values(JSON.parse(body).query?.pages||{});
   const candidate=pages.map(x=>({title:x.title,info:x.imageinfo?.[0]})).find(x=>x.info&&/^image\/(jpeg|png|webp)$/.test(x.info.mime)&&/^https:\/\/upload\.wikimedia\.org\//.test(x.info.thumburl||'')&&/^(CC BY|CC0|Public domain)/i.test(x.info.extmetadata?.LicenseShortName?.value||'')&&!journal.some(e=>e.id==='photo:'+x.title));
   if(!candidate)throw Error('Aucune nouvelle photographie libre compatible');
   const i=candidate.info,plain=s=>{const d=new DOMParser().parseFromString(String(s||''),'text/html');return text(d.body.textContent,160);};
   const license=plain(i.extmetadata.LicenseShortName.value),author=plain(i.extmetadata.Artist?.value)||'Auteur indiqué sur Commons';
   if(blocked())throw Error('Mode visite');
   const ok=await vision(i.thumburl,text(candidate.title,100));if(!ok)throw Error('Image non décodable ou sans motif exploitable');
   if(blocked())return;
   journal.unshift({id:'photo:'+candidate.title,line:'Gizmo · Motif visuel 12×12 : '+text(candidate.title,100)+' · '+author+' · '+license+' · '+ 'https://commons.wikimedia.org/wiki/'+encodeURIComponent(candidate.title.replace(/ /g,'_'))});journal=journal.slice(0,200);persist();render();
   out.textContent='Motif visuel appris (pas de reconnaissance sémantique) : '+text(candidate.title,100)+' · '+author+' · '+license+'.';
   const a=document.createElement('a');a.textContent=' Voir la source';a.href='https://commons.wikimedia.org/wiki/'+encodeURIComponent(candidate.title.replace(/ /g,'_'));a.target='_blank';a.rel='noopener noreferrer';out.append(a);
  }catch(e){out.textContent='Photo non apprise : '+text(e.message,120);}finally{photoBusy=false;$('earthPhoto').disabled=false;}
 };
 colonyUI();render();
}
return {query,parse,nearest,nextNode,step,fact,mount,isColonyActive:()=>activeColony()};
});
