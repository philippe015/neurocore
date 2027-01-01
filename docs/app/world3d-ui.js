'use strict';
window.NeuroCoreWorld3DUI={mount({getEngine,names,openMap,isHidden=()=>document.hidden}){
  const $=id=>document.getElementById(id),panel=$('world3dPanel'),canvas=$('world3dCanvas'),viewport=$('world3dViewport'),overlay=$('world3dOverlay'),region=$('world3dRegion'),site=$('world3dSite'),zoom=$('world3dZoom'),status=$('world3dStatus'),lib=window.NeuroCoreWorld3D;
  names.forEach((name,z)=>region.add(new Option(name,String(z))));
  let renderer=null,lon=.30,lat=.31,z=0,level=0,dirty=true,labels=true,lastTurn=null,lastWorld=null,lastSignature='',drag=null,attempted=false,frame=0;
  function chooseSite(i){region.value=String(Math.floor(i/6));populateSites(i);dirty=true;request();}
  function populateSites(selected){
    const w=getEngine().island,start=Number(region.value)*6;
    site.replaceChildren(...Array.from({length:6},(_,k)=>{
      const i=start+k,p=w.plots[i];return new Option((i+1)+' · '+(p?w.buildingName(i)+' · Niv. '+p.level:w.project?.site===i?'Chantier':'Terrain libre'),String(i));
    }));
    site.value=String(selected>=start&&selected<start+6?selected:start);
    updateSelection();
  }
  function updateSelection(){
    const w=getEngine().island,i=Number(site.value),p=w.plots[i],cl=w.climate(Math.floor(i/6));
    $('world3dSelection').textContent=(p?w.buildingName(i)+' · niveau '+p.level:w.project?.site===i?'Construction en cours':'Terrain libre')+' · '+cl.season+' · '+cl.temp+' °C';
  }
  function init(){
    if(renderer||attempted)return;
    attempted=true;
    try{renderer=lib.create(canvas);canvas.style.display='block';canvas.hidden=false;overlay.hidden=false;$('world3dHud').hidden=false;}
    catch(e){status.textContent='Rendu WebGL indisponible sur ce téléphone. La carte originale reste accessible.';canvas.style.display='none';canvas.hidden=true;overlay.hidden=true;$('world3dHud').hidden=true;}
  }
  function focusRegion(close){
    z=Number(region.value);[lon,lat]=lib.centers[z];level=close?.94:level;zoom.value=String(Math.round(level*100));canvas.dataset.zoom=String(level);dirty=true;request();
  }
  function setZoom(n){level=Math.max(0,Math.min(1,n));zoom.value=String(Math.round(level*100));canvas.dataset.zoom=String(level);dirty=true;request();}
  function request(){if(!frame&&panel.open&&!isHidden())frame=requestAnimationFrame(draw);}
  function draw(){
    frame=0;
    if(!panel.open||isHidden())return;
    init();if(!renderer)return;
    const e=getEngine(),w=e.island,rect=canvas.getBoundingClientRect(),dpr=Math.min(1.25,window.devicePixelRatio||1);
    const width=Math.max(1,Math.min(1280,Math.round(rect.width*dpr))),height=Math.max(1,Math.min(1000,Math.round(rect.height*dpr)));
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;dirty=true;}
    const signature=[w.turn,w.project?.site,w.project?.kind,w.rail.end,w.rail.loop,w.rail.build,w.rail.station,...w.urban.roads,e.companion.enabled,...w.pos,...w.zones,...w.plots.map(p=>p?p.kind+':'+p.level:'')].join('|');
    if(w!==lastWorld||signature!==lastSignature){
      renderer.setWorld(w,e.companion.enabled);lastWorld=w;lastTurn=w.turn;lastSignature=signature;populateSites(Number(site.value));dirty=true;
    }
    if(!dirty)return;
    dirty=false;const c=lib.camera(lon,lat,level,width/height);renderer.render(c);
    overlay.replaceChildren();
    if(labels)for(const m of renderer.info.markers){
      if(m.kind==='site'&&(level<.72||m.i!==Number(site.value)))continue;
      const p=lib.project(m.position,c);if(!p?.visible)continue;
      const label=document.createElement('span');
      label.textContent=m.kind==='region'?names[m.z]:m.kind==='site'?'Terrain '+(m.i+1):m.kind==='gizmo'?e.gremlin.name:m.kind==='nova'?e.companion.name:'Train';
      label.style.cssText='position:absolute;transform:translate(-50%,-115%);white-space:nowrap;font:600 11px system-ui;color:#dcf9ff;background:#081726d9;border:1px solid #54788a;border-radius:5px;padding:3px 5px;left:'+(p.x*100)+'%;top:'+(p.y*100)+'%;';
      if(m.kind==='gizmo')label.style.color='#62f6ce';if(m.kind==='nova')label.style.color='#eaa6ff';if(m.kind==='train')label.style.color='#ffd08b';overlay.append(label);
    }
    const pop=w.population(),selected=Number(region.value);
    $('world3dHud').textContent='Tour '+w.turn+' · '+renderer.info.counts.buildings+'/'+w.mapSize+' bâtiments · '+pop.residents+' Grimlis · '+pop.eggs+' œufs · '+renderer.info.counts.tracks+' liaisons ferroviaires · '+renderer.info.counts.roads+' routes | '+names[selected];
    status.textContent='WebGL · '+Math.round(level*100)+' % du zoom · '+(w.rail.loop?'Boucle ferroviaire complète':w.rail.end?'Rail jusqu’à '+names[w.rail.end]:'Pas encore de liaison ferroviaire')+' · repères des positions actuelles.';
  }
  panel.addEventListener('toggle',()=>{if(panel.open){populateSites(Number(region.value)*6);dirty=true;request();}else if(frame){cancelAnimationFrame(frame);frame=0;}});
  region.onchange=()=>{populateSites(Number(region.value)*6);focusRegion(false);};
  site.onchange=()=>{updateSelection();dirty=true;request();};
  zoom.oninput=()=>setZoom(Number(zoom.value)/100);
  $('world3dOrbit').onclick=()=>{level=0;focusRegion(false);};
  $('world3dFocus').onclick=()=>focusRegion(true);
  $('world3dLabels').onclick=()=>{labels=!labels;$('world3dLabels').textContent=labels?'Masquer les repères':'Afficher les repères';$('world3dLabels').setAttribute('aria-pressed',String(labels));dirty=true;request();};
  $('world3dMap').onclick=()=>openMap(Number(site.value));
  $('world3dFull').onclick=async()=>{try{if(document.fullscreenElement===panel)await document.exitFullscreen();else await panel.requestFullscreen();}catch{status.textContent='Plein écran non disponible.';}dirty=true;request();};
  document.addEventListener('fullscreenchange',()=>{$('world3dFull').textContent=document.fullscreenElement===panel?'Quitter le plein écran':'Plein écran';dirty=true;request();});
  canvas.addEventListener('wheel',e=>{e.preventDefault();setZoom(level-e.deltaY*.001);},{passive:false});
  const pointers=new Map();let pinch=null;
  const pair=()=>{const [a,b]=pointers.values();return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));};
  canvas.addEventListener('pointerdown',e=>{
    if(pointers.size>=2||(e.pointerType==='mouse'&&e.button!==0))return;
    try{canvas.setPointerCapture(e.pointerId);}catch{}
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===1)drag={id:e.pointerId,x:e.clientX,y:e.clientY,travel:0};
    else if(pointers.size===2){pinch={distance:pair(),level};drag=null;}
    canvas.style.cursor='grabbing';
  });
  canvas.addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinch&&pointers.size>=2){setZoom(pinch.level+.55*Math.log2(pair()/pinch.distance));return;}
    if(!drag||drag.id!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.travel+=Math.abs(dx)+Math.abs(dy);drag.x=e.clientX;drag.y=e.clientY;
    const speed=.010*(1-.65*level);lon-=dx*speed;lat=Math.max(-1.48,Math.min(1.48,lat+dy*speed));dirty=true;request();
  });
  function release(e,cancel=false){
    if(!pointers.has(e.pointerId))return;
    const click=!cancel&&!pinch&&drag&&drag.id===e.pointerId&&drag.travel<10;
    pointers.delete(e.pointerId);
    if(pinch&&pointers.size<2){pinch=null;const p=pointers.entries().next().value;drag=p?{id:p[0],x:p[1].x,y:p[1].y,travel:Infinity}:null;}
    if(!pointers.size){drag=null;canvas.style.cursor='grab';}
    if(!click||!renderer)return;
    const r=canvas.getBoundingClientRect(),c=lib.camera(lon,lat,level,canvas.width/canvas.height),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
    let best=null,dist=Infinity;
    for(const m of renderer.info.markers){
      if(m.kind!=='region'&&!(m.kind==='site'&&level>.62))continue;
      const p=lib.project(m.position,c);if(!p?.visible)continue;
      const d=Math.hypot((p.x-x)*r.width,(p.y-y)*r.height);if(d<25&&d<dist){best=m;dist=d;}
    }
    if(best){chooseSite(best.i??best.z*6);if(best.kind==='region')focusRegion(false);}
  }
  canvas.addEventListener('pointerup',e=>release(e));
  canvas.addEventListener('pointercancel',e=>release(e,true));
  canvas.addEventListener('lostpointercapture',e=>{if(pointers.has(e.pointerId))release(e,true);});
  canvas.addEventListener('keydown',e=>{
    const d=.13*(1-.6*level);
    if(e.key==='ArrowLeft')lon-=d;else if(e.key==='ArrowRight')lon+=d;else if(e.key==='ArrowUp')lat=Math.min(1.48,lat+d);else if(e.key==='ArrowDown')lat=Math.max(-1.48,lat-d);else if(e.key==='+'||e.key==='=')setZoom(level+.1);else if(e.key==='-')setZoom(level-.1);else if(e.key==='0'||e.key==='Home')setZoom(0);else return;
    e.preventDefault();dirty=true;request();
  });
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();renderer=null;attempted=false;status.textContent='Contexte graphique perdu. La carte classique reste accessible.';});
  canvas.addEventListener('webglcontextrestored',()=>{lastWorld=null;lastSignature='';dirty=true;request();});
  if(typeof ResizeObserver==='function')new ResizeObserver(()=>{dirty=true;request();}).observe(canvas);else window.addEventListener('resize',()=>{dirty=true;request();});
  document.addEventListener('visibilitychange',()=>{if(!isHidden()){dirty=true;request();}});
  setInterval(()=>{if(panel.open&&!isHidden())request();},1000);
  populateSites(0);
}};
