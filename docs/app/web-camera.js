// Caméras locales de Planète Nova. Le contrôleur ne conserve aucune référence aux cerveaux.
(function(root){
  'use strict';
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const sin=Math.sin,cos=Math.cos;
  const facing=(from,to)=>Math.atan2(to.x-from.x,to.z-from.z);
  const point=pose=>({x:(pose.x-300)/16,z:(246-pose.y)/16});
  const height=(pose,t)=>(pose.small?.32:.45)+.19+(pose.moving?.11*Math.abs(sin(t*5+pose.slot)):0);
  const initial=()=>({x:4,y:6,z:-14});
  const actions={z:'forward',w:'forward',s:'back',a:'left',q:'left',d:'right',e:'rise',c:'down',pageup:'rise',pagedown:'down'};
  const visible=(world,zone)=>world.nests[zone].flatMap((r,k)=>world.turn-r.laid>=36?[k]:[]);

  // L'orientation est déduite des déplacements de la carte. À l'école, les élèves
  // regardent le professeur et le professeur regarde son premier élève.
  function resident(world,zone,slot,t,sites){
    const pose=world.grimliPose(zone,slot,t),p=point(pose);
    let goal={x:0,z:0};
    if(pose.educating||pose.studying){
      const lesson=world.schoolSession(zone);
      goal=point(world.grimliPose(zone,pose.educating?lesson.pupils[0]:lesson.teacher,t));
    }else if(pose.helping){
      const [x,y]=sites[world.nests[zone][slot].mind.social.work.site%6];
      goal=point({x,y});
    }else if(pose.moving){
      goal=point(world.grimliPose(zone,slot,t+.18));
    }
    return {...p,y:height({...pose,slot},t),heading:facing(p,goal),pose};
  }
  function travel(p,heading,side,forward,rise,dt){
    const step=7*dt/Math.max(1,Math.hypot(side,forward));
    p.x=clamp(p.x+step*(cos(heading)*side+sin(heading)*forward),-29,29);
    p.z=clamp(p.z+step*(cos(heading)*forward-sin(heading)*side),-29,29);
    p.y=clamp(p.y+5*dt*rise,.65,21);
  }
  // Orbite autour du Grimli. Raccourcir la perche devant les bâtiments pour
  // ne pas perdre l'habitant derrière un mur. Le pincement règle la distance.
  function tracking(world,zone,target,yaw,pitch,zoom,sites){
    const heading=yaw+.32,tilt=clamp(pitch-.39,-1.23,-.075);
    let length=5.8/zoom;
    const dx=-sin(heading)*cos(tilt),dz=-cos(heading)*cos(tilt);
    function shorten(x,z,r){
      const rx=x-target.x,rz=z-target.z,flat=cos(tilt);
      const along=(rx*dx+rz*dz)/flat;
      const side2=Math.max(0,rx*rx+rz*rz-along*along);
      if(along<=0||side2>=r*r)return;
      const edge=along-Math.sqrt(r*r-side2);
      length=Math.min(length,Math.max(1.35,edge/flat-.16));
    }
    for(let i=0;i<6;i++)if(world.plots[zone*6+i]){
      const [x,y]=sites[i];shorten((x-300)/16,(246-y)/16,2.24);
    }
    if(!zone)shorten(0,0,1.05);
    return {x:target.x+dx*length,y:target.y-sin(tilt)*length,z:target.z+dz*length,heading,tilt,zoom:1};
  }

  function create({world,selected,go,sites,regions,resetLook,redraw,open}){
    const $=id=>document.getElementById(id),deck=$('cameraDeck'),wrap=$('eyeWrap');
    const sector=$('cameraRegion'),person=$('cameraResident'),stick=$('cameraStick');
    const modes=['eyes','follow','free'],keys=new Set(),holds=new Map();
    const modeButtons=modes.map(mode=>deck.querySelector('[data-mode="'+mode+'"]'));
    let active=false,zone=0,slot=-1,mode='free',free=initial(),signature='',bearing=null;
    let stickId=null,side=0,forward=0,prevTime=null,lastPose=null;
    const set=(el,v)=>{if(el.textContent!==v)el.textContent=v;};
    regions.forEach((name,z)=>sector.add(new Option(name,String(z))));
    const keyOf=e=>actions[e.key.toLowerCase()];
    function release(){
      keys.clear();holds.clear();stickId=null;side=forward=0;
      stick.firstElementChild.style.transform='';
    }
    function clear(){
      release();bearing=null;lastPose=null;prevTime=null;free=initial();resetLook();
    }
    function update(){
      deck.hidden=!active;
      $('cameraControls').hidden=!active||mode!=='free';
      $('cameraAim').hidden=!active||mode!=='eyes';
      wrap.classList.toggle('localCamera',active);
      if(!active){delete wrap.dataset.mode;return;}
      wrap.dataset.mode=mode;
      sector.value=String(zone);
      person.disabled=slot<0;
      person.value=String(slot);
      modeButtons.forEach((button,i)=>{
        button.disabled=slot<0&&i!==2;
        button.setAttribute('aria-pressed',String(modes[i]===mode));
      });
      set($('cameraHint'),slot<0?'Aucun Grimli éclos ici. Déplacez le disque pour explorer la région et glissez pour regarder autour de vous.':
        mode==='free'?'Disque ou ZQSD pour avancer, ↑ et ↓ pour l’altitude. Glissez pour orienter la caméra.':
        mode==='follow'?'Glissez pour tourner autour du Grimli. Pincez pour régler la distance.':
        'Glissez pour regarder autour de vous. Pincez pour zoomer.');
      redraw();
    }
    function sync(){
      if(!active)return;
      const w=world(),people=visible(w,zone);
      regions.forEach((name,z)=>set(sector.options[z],name+' · '+visible(w,z).length));
      const rows=people.map(k=>{const a=w.grimli(zone,k);return [k,a.name+' · '+a.stage];});
      const next=zone+'|'+JSON.stringify(rows);
      if(signature!==next){
        signature=next;
        person.replaceChildren();
        if(!rows.length)person.add(new Option('Aucun Grimli','-1'));
        for(const [k,name] of rows)person.add(new Option(name,String(k)));
      }
      if(!people.includes(slot)){
        if(slot!==-1)clear();
        slot=people[0]??-1;
        if(slot<0)mode='free';
      }
      update();
    }
    function enter(request){
      active=true;
      zone=request?.zone??Math.floor(selected()/6);
      if(!request&&!visible(world(),zone).length){
        const first=regions.findIndex((_,z)=>visible(world(),z).length);
        if(first!==-1)zone=first;
      }
      slot=request?.slot??visible(world(),zone)[0]??-1;
      mode=request?.mode??(slot<0?'free':'eyes');
      clear();sync();
      if(zone!==Math.floor(selected()/6))go(zone*6);
    }
    function exit(){
      active=false;release();update();
    }
    function change(next){
      if(!active||(next!=='free'&&slot<0))return;
      mode=next;clear();update();
    }
    sector.onchange=()=>{
      const wasEmpty=slot<0;
      zone=Number(sector.value);slot=visible(world(),zone)[0]??-1;
      if(slot<0)mode='free';else if(wasEmpty)mode='eyes';
      clear();sync();go(zone*6);
    };
    person.onchange=()=>{
      slot=Number(person.value);
      change(mode==='free'?'eyes':mode);
    };
    modeButtons.forEach((button,i)=>button.onclick=()=>change(modes[i]));
    $('cameraHome').onclick=clear;
    for(const [id,kind] of [['childEyes','eyes'],['childFollow','follow']]){
      $(id).onclick=()=>{
        const z=Math.floor(selected()/6),k=Number($('childName').value);
        if(!visible(world(),z).includes(k))return;
        open({zone:z,slot:k,mode:kind});
        $('islandPanel').scrollTop=0;
      };
    }

    // Le joystick et les touches d'altitude ont leurs propres pointeurs. Une
    // main peut diriger le regard pendant que l'autre déplace la caméra.
    function moveStick(e){
      if(e.pointerId!==stickId)return;
      const r=stick.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;
      const radius=Math.max(1,r.width*.31),scale=Math.max(radius,Math.hypot(x,y));
      side=x/scale;forward=-y/scale;
      stick.firstElementChild.style.transform='translate('+side*radius+'px,'+(-forward)*radius+'px)';
      redraw();
    }
    stick.onpointerdown=e=>{
      if(stickId!==null||e.button!==0)return;
      stickId=e.pointerId;stick.setPointerCapture(stickId);moveStick(e);
    };
    stick.onpointermove=moveStick;
    stick.onpointerup=stick.onpointercancel=stick.onlostpointercapture=e=>{
      if(e.pointerId!==stickId)return;
      stickId=null;side=forward=0;stick.firstElementChild.style.transform='';
    };
    for(const [id,dir] of [['cameraUp',1],['cameraDown',-1]]){
      const btn=$(id);
      btn.onpointerdown=e=>{
        if(e.button!==0)return;
        btn.setPointerCapture(e.pointerId);holds.set(e.pointerId,dir);
        travel(free,0,0,0,dir,.07);redraw();
      };
      btn.onpointerup=btn.onpointercancel=btn.onlostpointercapture=e=>holds.delete(e.pointerId);
      btn.onclick=e=>{if(e.detail===0){travel(free,0,0,0,dir,.16);redraw();}};
    }
    window.addEventListener('keydown',e=>{
      if(!active||mode!=='free'||e.ctrlKey||e.altKey||e.metaKey||!keyOf(e))return;
      if(!wrap.contains(e.target)&&e.target!==$('islandPanel')&&e.target!==$('cameraToggle')&&
        e.target!==$('cameraHome')&&!modeButtons.includes(e.target))return;
      e.preventDefault();keys.add(keyOf(e));redraw();
    });
    window.addEventListener('keyup',e=>keys.delete(keyOf(e)));
    window.addEventListener('blur',release);
    $('islandPanel').addEventListener('focusin',e=>{
      if(!wrap.contains(e.target)&&!modeButtons.includes(e.target))keys.clear();
    });
    document.addEventListener('visibilitychange',release);
    const moving=()=>active&&mode==='free'&&!!(side||forward||keys.size||holds.size);
    function frame(w,t,now,yaw,pitch,zoom){
      const dt=prevTime===null?0:clamp((now-prevTime)/1000,0,.2);prevTime=now;
      if(slot>=0&&(!w.nests[zone]?.[slot]||w.turn-w.nests[zone][slot].laid<36))sync();
      const target=slot>=0&&mode!=='free'?resident(w,zone,slot,t,sites):null;
      let camera;
      if(!target){
        const heading=yaw-.28;
        const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b));
        const rise=axis('rise','down')+[...holds.values()].reduce((a,b)=>a+b,0);
        travel(free,heading,side+axis('right','left'),forward+axis('forward','back'),clamp(rise,-1,1),dt);
        camera={...free,heading,tilt:clamp(pitch-.32,-1.48,1.34),zoom};
      }else if(mode==='follow'){
        camera=tracking(w,zone,target,yaw,pitch,zoom,sites);
      }else{
        const {x,y,z,heading:h}=target;
        if(bearing===null||!lastPose||Math.hypot(x-lastPose.x,z-lastPose.z)>3)bearing=h;
        const delta=Math.atan2(sin(h-bearing),cos(h-bearing));
        bearing+=clamp(delta,-2.5*dt,2.5*dt);
        camera={x,y,z,heading:bearing+yaw,tilt:clamp(pitch-.04,-1.42,1.42),zoom};
      }
      lastPose=target;
      const pose=target?.pose;
      const title=pose?pose.name+' · '+regions[zone]:'Vol libre · '+regions[zone];
      const activity=pose?(mode==='follow'?'Suivi':'Ses yeux')+' · '+pose.action:
        'Altitude '+free.y.toFixed(1).replace('.',',')+' m · '+w.climate(zone).weather;
      set($('eyeTitle'),title);set($('eyeAction'),activity);
      return {...camera,zone,hideSlot:mode==='eyes'?slot:-1,tracked:mode==='follow'?slot:-1,air:camera.y>7};
    }
    return {enter,exit,sync,frame,moving,clear,get mode(){return mode;}};
  }
  const api={create,resident,travel,tracking,visible};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.NeuroCoreCamera=api;
})(globalThis);
