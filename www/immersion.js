// Vue locale, en lecture seule. Les coordonnées horizontales reprennent les
// terrains de la carte. Tous les solides sont envoyés en un seul dessin.
window.createIslandView=function(root,sites,regions){
  const $=id=>document.getElementById(id), canvas=$('eyeCanvas'), wrap=$('eyeWrap');
  const buttons=Array.from($('eyeButtons').querySelectorAll('button'));
  let who=-1,yaw=0,pitch=0,drag=null,last=-1,gl,program,buffer,view,shade,dirty=true;
  const sin=Math.sin,cos=Math.cos,tau=Math.PI*2;
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const vertices=new Float32Array(6*60000);
  let used=0;
  function setup(){
    gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true,powerPreference:'low-power'});
    if(!gl)throw Error('WebGL indisponible');
    program=gl.createProgram();
    function shader(type,source){
      const s=gl.createShader(type);
      gl.shaderSource(s,source);gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(program,s);gl.deleteShader(s);
    }
    shader(gl.VERTEX_SHADER,`
      attribute vec3 pos,col;
      uniform vec3 eye;
      uniform vec4 angle;
      uniform vec4 light;
      varying lowp vec3 tint;
      void main(){
        vec3 p=pos-eye;
        float forward=p.x*angle.x+p.z*angle.y;
        float z=forward*angle.w+p.y*angle.z;
        gl_Position=vec4(1.12*(p.x*angle.y-p.z*angle.x),
          1.6*(p.y*angle.w-forward*angle.z),1.0016*z-.16013,z);
        vec3 lit=col.r<0.0 ? -col : col*light.w;
        tint=mix(lit,light.rgb,smoothstep(13.,65.,z)*.87);
      }`);
    shader(gl.FRAGMENT_SHADER,'precision mediump float;varying lowp vec3 tint;void main(){gl_FragColor=vec4(tint,1.);}');
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    ['pos','col'].forEach((key,j)=>{
      const a=gl.getAttribLocation(program,key);
      gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,3,gl.FLOAT,false,24,j*12);
    });
    view=gl.getUniformLocation(program,'eye');shade=gl.getUniformLocation(program,'light');
    gl.enable(gl.DEPTH_TEST);gl.viewport(0,0,canvas.width,canvas.height);
  }
  function vertex(a,c,k){
    vertices[used++]=a[0];vertices[used++]=a[1];vertices[used++]=a[2];
    vertices[used++]=(c>>16)*k/255;vertices[used++]=((c>>8)&255)*k/255;vertices[used++]=(c&255)*k/255;
  }
  function tri(a,b,d,c,k){vertex(a,c,k);vertex(b,c,k);vertex(d,c,k)}
  function face(a,b,d,e,c,k){tri(a,b,d,c,k);tri(a,d,e,c,k)}
  function box(x,y,z,w,h,l,c,k=1){
    const a=x-w/2,b=x+w/2,d=z-l/2,e=z+l/2,u=y+h;
    const A=[a,y,d],B=[b,y,d],C=[b,y,e],D=[a,y,e],E=[a,u,d],F=[b,u,d],G=[b,u,e],H=[a,u,e];
    face(A,B,F,E,c,k);face(B,C,G,F,c,k*.75);face(C,D,H,G,c,k*.87);
    face(D,A,E,H,c,k*.63);face(E,F,G,H,c,k*1.12);face(A,B,C,D,c,k*.56);
  }
  function cone(x,y,z,r,h,c,n=7,k=1){
    const apex=[x,y+h,z],base=[x,y,z];
    let a=[x+r,y,z];
    for(let j=1;j<=n;j++){
      const f=tau*j/n,b=[x+r*cos(f),y,z+r*sin(f)];
      tri(a,b,apex,c,k*(.84+.19*sin(f-2)));tri(a,b,base,c,k*.58);a=b;
    }
  }
  const wood=0x965139,trim=0xf3c586,steel=0x415370,teal=0x198b91,amber=0xffcb67;
  function pine(x,z,h){
    box(x,0,z,.23,h*.51,.23,wood);
    cone(x,h*.2,z,h*.28,h*.58,0x16685d);
    cone(x,h*.45,z,h*.22,h*.55,0x32a485);
  }
  function gem(x,y,z,h,col=0x73fff2){
    cone(x,y+.25*h,z,.21*h,.75*h,col,5,-1);
    cone(x,y+.25*h,z,.21*h,-.25*h,col,5,-.73);
  }
  function house(x,z,kind,level){
    if(kind==='garden'){
      box(x,0,z,3,.26,2.6,wood);
      for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
        cone(x+i,.25,z+j*.78,.44,.67,0x70bb56);
        if(w.ripe)cone(x+i,.76,z+j*.78,.17,.26,0xff694c,6,-1);
      }
      return;
    }
    const tower=kind==='tower',h=tower?4.1:2.25+Math.min(level,6)*.1;
    const roof=tower?0x6d58ba:kind==='mill'?teal:0xdd5b40;
    box(x,0,z,3,h,2.8,0xeeb577);
    cone(x,h,z,2.55,tower?2.4:1.55,roof,8);
    for(const dir of [-1,1]){
      box(x,0,z+dir*1.41,.8,1.6,.09,0x513646);
      for(const dx of [-1,1]){
        box(x+dx,.83,z+dir*1.42,.58,.68,.1,amber,-1);
        box(x+dx,.83,z+dir*1.48,.055,.68,.04,wood);
      }
      box(x+1.51*dir,1,z,.08,.7,.85,amber,-1);
    }
    if(tower)gem(x,h+1.8,z,1.3);
    else box(x+.9,h,z+.45,.4,1.6,.48,steel);
  }
  // Les yeux et les oreilles restent visibles de biais pendant les déplacements.
  function friend(x,z,i,t,dir,job){
    const a=sin(dir),b=cos(dir),body=i?0xb48bf7:0x337b89,glow=i?0xff9bfc:0x6affdf;
    const y=.88+.07*sin(t*4);
    function point(dx,dz){return [x+b*dx+a*dz,z-a*dx+b*dz]}
    function part(dx,dy,dz,r,h,c,k=1){
      const [u,v]=point(dx,dz);
      cone(u,y+dy,v,r,h,c,9,k);cone(u,y+dy,v,r,-h,c,9,k);
    }
    for(let l=-2;l<=2;l++){
      const r=.61*Math.sqrt(1-l*l/7);
      cone(x,y+l*.19,z,r,.46,body,12);cone(x,y+l*.19,z,r,-.43,body,12);
    }
    for(const d of [-1,1]){
      let [u,v]=point(.42*d,0);
      cone(u,y+.31,v,.25,i?.58:.76,body,5);
      part(.22*d,.09,.55,.164,.2,0xf3ffff,-1);
      part(.22*d,.08,.68,.104,.15,0x101637);
      part(.22*d+.03,.14,.75,.041,.05,glow,-1);
      part(.26*d,-.65,.13,.2,.17,body);
      part(.59*d,-.16+.12*sin(t*6+d),.14,.15,.18,glow,-1);
    }
    part(0,-.16,.56,.076,.044,glow,-1);
    if(i){box(x,y+.6,z,.035,.46,.035,body);part(0,1.1,0,.09,.11,glow,-1)}
    if(job.action==='gather'||job.action==='build'){
      const [u,v]=point(.69,.3);box(u,y-.3+.24*sin(7*t),v,.08,.7,.08,wood);
      box(u,y+.34+.24*sin(7*t),v,.4,.18,.2,steel);
    }
  }
  function terrain(zone,t,train){
    const earth=[0x54af85,0x268567,0x5abab3,0x768997,0x4a9f79,0xe7b976,0x86859f,0x438d93][zone];
    box(0,train?-.65:-.3,0,120,.29,120,earth);
    for(let j=0;j<26;j++){
      const a=tau*j/26,h=6+(j*17%13)+(zone===3?6:0),x=42*sin(a),z=42*cos(a);
      cone(x,0,z,12,h,j%2?0x465f88:0x6688a7,6);
      cone(x,h*.68,z,3.92,h*.33,0xdcefff,6);
    }
    for(let j=0;j<48;j++){
      const a=tau*j/48,r=22+j*11%13;
      const x=r*sin(a),z=r*cos(a);
      if(zone===5)cone(x,0,z,4,1+j%4,0xf1b969);
      else pine(x,z,3+j%6);
    }
    if(train)return;
    if(zone===2||zone===4)box(-14,.012,0,5,.019,33,0x379fce);
    for(let j=0;j<65;j++){
      const x=(j*37%43)-21,z=(j*j*13%37)-18;
      cone(x,0,z,.12,.12+j%3*.055,j%3?0x80cc70:0xffd177,4);
    }
    box(0,0,0,31,.025,1.65,0xd1ae79);
    box(0,.008,0,1.65,.025,25,0xd1ae79);
    for(let j=0;j<6;j++){
      const [x,z]=place(j),p=w.plots[zone*6+j];
      if(Math.hypot(observer.x-x,observer.z-z)<2.25)continue;
      if(p)house(x,z,p.kind,p.level);
      else if(w.project?.site===zone*6+j){
        box(x,0,z,3,.18,3,wood);
        for(const a of [-1,1])for(const b of [-1,1])box(x+a,.18,z+b,.16,1.8,.16,trim);
      }else if(zone===1||zone===7)pine(x,z,3.5);
      else if(zone===3||zone===6)cone(x,0,z,1.6,2.1,0x66798e);
      else box(x,0,z,2.6,.11,2.6,0x89c992);
    }
    for(let j=-1;j<=1;j++){pine(-15+j,1+j*.95,5-j);gem(15+j*.8,j===0?0:.05,1+j,3.1-Math.abs(j),j?0xb59dff:0x5bfaff)}
    if(!zone && Math.hypot(observer.x,observer.z)>1.7){box(0,0,0,1.9,1.1,1,steel);box(0,1,0,1.6,1,.22,0x133757);box(0,1.14,-.13,1.38,.72,.08,0x63efff,-1)}
    if(w.rail.mines[zone]){
      cone(-14,0,-7,4,5,steel,8);box(-14,0,-4.3,2.6,2.55,1.8,0x181d32);
      for(const d of [-1,1])box(-14+d*1.36,0,-3.3,.26,2.8,.37,wood);
      box(-14,2.7,-3.3,3.3,.28,.37,trim);gem(-14,2.94,-3.3,1);
    }
    if(w.rail.end&&zone<=w.rail.end){
      house(11,-11,'home',1);
      box(0,0,-10,15,.2,2,steel);
      for(const d of [-1,1])box(0,.07,-13+d*.62,60,.09,.14,0xb7ccd5);
      for(let j=-22;j<=22;j++)box(j,0,-13,.28,.07,2,wood);
      const x=36*(w.rail.station-zone+w.trainDirection()*fraction);
      if(Math.abs(x)<30){
        for(let j=-1;j<=1;j++){
          const u=x+4.3*j;
          box(u,.45,-13,4,2.35,2.2,j?teal:0xe28243);
          box(u,2.8,-13,4.12,.18,2.35,steel);
          for(let k=-1;k<=1;k++)box(u+k,1.54,-11.87,.78,.91,.1,amber,-1);
          for(const d of [-1,1])box(u+d,.16,-13,1,.5,2.3,0x1f263b);
        }
      }
    }
  }
  function room(kind,t){
    const mine=kind==='mine',train=kind==='train',wall=mine?steel:wood;
    box(0,-.25,0,7,.25,9,wall);box(0,3.45,0,7,.26,9,wall);
    for(const d of [-1,1]){
      for(const y of [0,2.68]){
        box(3.4*d,y,0,.2,.86,9,wall);
        if(!train)box(0,y,4.4*d,7,.86,.2,wall);
      }
      if(!train)box(0,.86,4.4*d,7,1.82,.22,wall);
      for(let j=-4;j<=4;j+=2){
        box(3.32*d,0,j,.22,3.5,.22,trim);
        if(mine)box(3.43*d,0,j,.14,3.45,2,steel);
      }
      if(train){
        box(0,0,d*4.3,7,.88,.24,teal);
        box(0,2.65,d*4.3,7,.85,.24,teal);
        for(let j=-1;j<=1;j++){
          box(j*2.2,0,d*4.25,.1,3.5,.15,trim);
          box(j*2.2,.25,d*3.4,1.7,.55,.75,0x95435f);
        }
      }else if(mine){
        for(let j=0;j<5;j++)gem(d*(1.7+.4*sin(j)),0,j-.6,1.1+.6*cos(j),j%2?0xa38afe:0x6cfaf3);
      }else{
        box(d*2.4,0,2,1.3,.7,3,kind==='home'?0xb34c65:teal);
        if(kind==='home')box(d*2.4,.7,3,1.22,.25,.8,0xffe7c0);
        if(kind==='tower')gem(d*2.4,.7,2,1.6);
      }
    }
    if(train)for(let j=-3;j<=3;j++)box(j,.003,0,.04,.008,9,0x5e302c);
    if(train)for(let i=0;i<18;i++)pine(((i*4+fraction*36*w.trainDirection()+72)%36)-18,i%2?10:-10,3+i%5);
    else if(mine)for(let j=-2;j<=2;j++)box(j*1.5,0,4,.35,3.5,.3,wood);
    else{box(0,0,3,2,.94,.95,wood);box(0,.94,3,2.2,.1,1.07,trim);gem(0,1.04,3,.7)}
    box(0,2.97,1,.65,.22,.65,amber,-1);
  }
  let w,fraction,follow=false,observer;
  const place=id=>{const [x,y]=sites[id>=48?id-42:id%6];return [(x-300)/16,(246-y)/16]};
  function pose(i,job){
    const ticket=w.rail.tickets[i], here=w.zones[i],dest=job.site??w.pos[i];
    const next=w.zoneFor(i,dest),moving=w.boarding(i),r=clamp(fraction*1.35,0,1);
    const zone=ticket?(ticket.from??here):(r<.5?here:next);
    const mine=job.trip&&dest<48&&w.rail.mines[next]&&next>0;
    const door=id=>{
      const [x,z]=place(id);
      return [x+(i?.84:-.84),z+(z>0?-3:3)];
    };
    const start=zone===here?door(w.pos[i]):[0,-8];
    const end=zone!==next?[0,-8]:mine?[-14,-.7]:door(dest);
    const f=r*r*(3-2*r);
    let x=start[0]+(end[0]-start[0])*f,z=start[1]+(end[1]-start[1])*f;
    let aim=mine?[-14,-5]:place(dest);
    if(ticket){
      x=i?1.35:-1.35;z=-8;aim=[0,-13];
    }
    const building=dest<48?w.plots[dest]?.kind:null;
    const inside=moving?'train':ticket?null:w.beds[i]!==null?'home':r<.95?null:
      mine?'mine':building&&['home','tower','mill'].includes(building)&&job.action!=='build'?building:null;
    if(inside){x=i?1:-1;z=-1.75;aim=[0,2.6]}
    const angle=Math.atan2(aim[0]-x,aim[1]-z);
    return {x,z,angle,zone,inside,dest,ticket,moving};
  }
  const verbs={walk:'Exploration',eat:'Repas',sleep:'Repos',harvest:'Récolte',study:'Étude',gather:'Collecte',build:'Construction',computer:'Ordinateur',off:'En attente'};
  function render(world,g,c,jobs,t,f){
    if(who<0)return;
    if(who===1&&!c.enabled){select(-1);return}
    if(!dirty && performance.now()-last<50)return;
    last=performance.now();dirty=false;w=world;fraction=f;used=0;
    const i=who,j=1-i,me=i?c:g,peer=i?g:c,job=jobs[i],a=pose(i,job),b=pose(j,jobs[j]);
    const night=w.turn%36>=24,train=a.inside==='train';
    observer=a;
    const together=(j===0||c.enabled)&&b.zone===a.zone&&a.inside===b.inside&&(!a.inside||train||a.dest===b.dest);
    const button=$('eyePeer');
    button.disabled=!together;
    if(!together)follow=false;
    const look='Regarder '+peer.name;
    if(button.textContent!==look)button.textContent=look;
    button.setAttribute('aria-pressed',String(follow));
    const heading=follow?Math.atan2(b.x-a.x,b.z-a.z):a.angle+yaw;
    const tilt=follow?Math.atan2(-.42,Math.max(1,Math.hypot(b.x-a.x,b.z-a.z))):pitch-.105;
    const bob=!a.inside&&job.site!==null&&job.site!==w.pos[i]&&f<.74?.045*sin(t*8):0;
    const y=1.42+bob;
    canvas.style.background=night?'linear-gradient(#080b29,#535388 55%,#253650)':'linear-gradient(#397ed6,#a8effb 46%,#ffefd1 66%)';
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform3f(view,a.x,y,a.z);gl.uniform4f(gl.getUniformLocation(program,'angle'),sin(heading),cos(heading),sin(tilt),cos(tilt));
    gl.uniform4f(shade,night?.23:.66,night?.24:.88,night?.43:.99,a.inside?.94:night?.46:1);
    if(night)for(let k=0;k<72;k++){
      const u=k*2.4;cone(36*sin(u),10+k%27,36*cos(u),.135,.23,0xfaffff,4,-1);
    }
    if(!a.inside||train)terrain(a.zone,t,train);
    if(a.inside)room(a.inside,t);

    let focus='',nearest=Infinity;
    function notice(x,z,label){
      const dx=x-a.x,dz=z-a.z,dist=Math.hypot(dx,dz),cosine=(dx*sin(heading)+dz*cos(heading))/(dist||1);
      if(dist<22&&cosine>.88&&dist<nearest){focus=label;nearest=dist}
    }
    if(together){
      friend(b.x,b.z,j,t,Math.atan2(a.x-b.x,a.z-b.z),jobs[j]);
      notice(b.x,b.z,peer.name+' · '+verbs[jobs[j].action]);
    }
    if(!a.inside){
      for(let k=0;k<6;k++){const p=w.plots[a.zone*6+k];if(p)notice(...place(k),w.recipes[p.kind][0]+' niv. '+p.level)}
      notice(-15,1,'Bois');notice(15,1,'Cristal');
      if(w.rail.mines[a.zone])notice(-14,-5,'Mine');
      if(w.rail.end&&w.rail.end>=a.zone)notice(0,-11,'Quai');
    }
    gl.bufferData(gl.ARRAY_BUFFER,vertices.subarray(0,used),gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES,0,used/6);
    const roomName={train:'Train',mine:'Mine',tower:'Observatoire',mill:'Atelier',home:'Refuge'};
    const location=train?regions[w.rail.station]+' → '+regions[a.ticket.to]:regions[a.zone];
    const action=a.ticket?(train?'En train':a.ticket.from!==undefined?'Vers la gare':'Au quai'):verbs[job.action];
    const set=(id,v)=>{if($(id).textContent!==v)$(id).textContent=v};
    set('eyeTitle',me.name+' · '+location+(a.inside?' · '+roomName[a.inside]:'')+' · '+(night?'Nuit':'Jour'));
    set('eyeAction',action+(focus?'  /  En face · '+focus:''));
    if($('eyeMind').checked){
      const mind=w.minds[i],last=mind.memory[mind.memory.length-1];
      const memory=mind.memory.slice().reverse().find(m=>m.action===job.action);
      const choice=job.routes?job.routes.map(steps=>verbs[steps[0]]).join(' ou '):'';
      set('eyeData','Faim '+Math.round(w.hunger(i,g)*100)+' % · Énergie '+Math.round(me.energy*100)+' %'+
        '\n'+(job.cause||action)+(choice?' · Options · '+choice:'')+
        (memory?'\nDernier bilan pour ce geste · '+memory.reward.toFixed(2).replace('.',','):'')+
        (last?'\nDernier geste · '+verbs[last.action]+' · '+mind.spikes+' impulsions':''));
    }
  }
  function select(i){
    if(i>=0&&!program){
      try{setup()}catch(e){program=null;$('eyeError').hidden=false;return}
    }
    follow=false;who=i;dirty=true;drag=null;yaw=pitch=0;
    buttons.forEach((b,k)=>b.setAttribute('aria-pressed',String(k===i+1)));
    root.classList.toggle('throughEyes',i>=0);wrap.hidden=i<0;
    $('eyeOptions').hidden=i<0;
  }
  buttons.forEach((b,k)=>b.onclick=()=>select(k-1));
  $('eyePeer').onclick=()=>{follow=!follow;dirty=true};
  $('eyeReset').onclick=()=>{follow=false;yaw=pitch=0;dirty=true};
  $('eyeMind').onchange=()=>{$('eyeData').hidden=!$('eyeMind').checked;dirty=true};
  canvas.onpointerdown=e=>{follow=false;canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,yaw,pitch,e.pointerId]};
  canvas.onpointermove=e=>{
    if(!drag||drag[4]!==e.pointerId)return;
    yaw=drag[2]-(e.clientX-drag[0])*3.2/canvas.clientWidth;
    pitch=clamp(drag[3]+(e.clientY-drag[1])*2/canvas.clientHeight,-.78,.84);dirty=true;
  };
  canvas.onlostpointercapture=()=>drag=null;
  canvas.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key))return;
    e.preventDefault();follow=false;yaw+=e.key==='ArrowLeft'?-.2:e.key==='ArrowRight'?.2:0;
    pitch=clamp(pitch+(e.key==='ArrowUp'?.12:e.key==='ArrowDown'?-.12:0),-.78,.84);
    if(e.key==='Home')yaw=pitch=0;dirty=true;
  };
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();program=null;select(-1);$('eyeError').hidden=false});
  canvas.addEventListener('webglcontextrestored',()=>{$('eyeError').hidden=true});
  root.addEventListener('close',()=>select(-1));
  return {render,get active(){return who>=0},sync(g,c){
    buttons[1].textContent=g.name;buttons[2].textContent=c.name;buttons[2].disabled=!c.enabled;
  }};
};
