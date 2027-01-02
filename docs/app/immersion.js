// Vue locale, en lecture seule. Les coordonnées horizontales reprennent les
// terrains de la carte. Tous les solides sont envoyés en un seul dessin.
window.createIslandView=function(root,sites,regions,source){
  const $=id=>document.getElementById(id), canvas=$('eyeCanvas'), wrap=$('eyeWrap'), software=$('eyeFallbackCanvas');
  const buttons=Array.from($('eyeButtons').querySelectorAll('button'));
  let eyeZoom=1,eyePinch=null;const eyePointers=new Map();
  let who=-1,yaw=0,pitch=0,drag=null,last=-1,gl,program,buffer,view,shade,dirty=true;
  const sin=Math.sin,cos=Math.cos,tau=Math.PI*2;
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  let vertices=new Float32Array(6*80000);
  let used=0,backend='',ctx2d=null,renderedFrames=0;
  const status=$('eyeError');
  let uniforms={},lastTime=-1,lastWorld=null,lightweight=false,request=null;
  const local=window.NeuroCoreCamera.create({...source,sites,regions,
    resetLook(){follow=false;drag=eyePinch=null;eyePointers.clear();yaw=pitch=0;setEyeZoom(1);},
    redraw(){dirty=true;},
    open(options){request=options;buttons[3].click();request=null;}
  });
  function needsFrame(world,t){
    if(who<0||document.hidden)return false;
    if(lastWorld!==world||lastTime!==t||dirty||local.moving()){
      const elapsed=performance.now()-last;
      return lastWorld!==world||last<0||elapsed>=(backend==='software'?(dirty?78:140):(dirty?24:50));
    }
    return false;
  }
  window.addEventListener('resize',()=>{dirty=true;});
  function fitCanvas(){
    const mobile=window.matchMedia('(pointer:coarse), (max-width:640px)').matches;
    lightweight=backend==='software'||mobile;
    const target=backend==='software'?software:canvas;
    const width=backend==='software'?520:mobile&&window.innerWidth<700?640:800;
    if(target.width!==width){target.width=width;target.height=width*7/10;}
    if(backend==='webgl')gl.viewport(0,0,target.width,target.height);
  }
  function report(message){
    status.textContent=message;
    status.hidden=!message;
  }
  function displayBackend(){
    canvas.hidden=backend==='software';
    software.hidden=backend!=='software';
    wrap.dataset.renderer=backend;
  }
  function fallback(reason){
    program=null;
    try{ctx2d=software.getContext('2d',{alpha:true});}catch(_){}
    if(!ctx2d){backend='';report('Vue 3D indisponible : '+reason+'. La carte reste accessible.');return false;}
    backend='software';displayBackend();
    report('Vue 3D de secours · rendu logiciel (WebGL : '+reason+').');
    dirty=true;return true;
  }
  function ready(){
    if(backend==='software')return !!ctx2d;
    if(backend==='webgl'&&program&&gl&&!gl.isContextLost())return true;
    try{setup();backend='webgl';displayBackend();report('');return true;}
    catch(e){return fallback(e.message||'initialisation impossible');}
  }
  function setup(){
    const attrs={alpha:true,antialias:true,depth:true,preserveDrawingBuffer:true,failIfMajorPerformanceCaveat:false};
    gl=canvas.getContext('webgl',attrs)||canvas.getContext('experimental-webgl',attrs);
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
      uniform float magnification;
      uniform vec4 light;
      varying lowp vec3 tint; varying mediump vec3 world;
      void main(){
        world=pos;vec3 p=pos-eye;
        float forward=p.x*angle.x+p.z*angle.y;
        float z=forward*angle.w+p.y*angle.z;
        gl_Position=vec4(magnification*1.12*(p.x*angle.y-p.z*angle.x),
          magnification*1.6*(p.y*angle.w-forward*angle.z),1.0016*z-.16013,z);
        vec3 lit=col.r<0.0 ? -col : col*light.w;
        tint=mix(lit,light.rgb,smoothstep(13.,65.,z)*.87);
      }`);
    shader(gl.FRAGMENT_SHADER,`
      precision mediump float;
      varying lowp vec3 tint;
      varying mediump vec3 world;
      uniform vec3 atmosphere;
      void main(){
        vec2 p=world.xz;
        vec3 color=tint;
        float grain=sin(17.*p.x+sin(p.y*3.))*cos(14.*p.y+sin(p.x*7.));
        if(world.y<.045){
          float variation=sin(p.x*.7)*sin(p.y*.65);
          color*=1.+grain*.045+variation*.095;
          if(atmosphere.z>0.5){
            float glow=max(0.,1.-length(p-vec2(0.,1.))*.18);
            color+=vec3(.24,.13,.043)*glow*glow;
          }
        }else{
          color*=.94+.06*min(world.y,1.)+grain*.013;
        }
        if(atmosphere.y>0.5 && world.y<.05 && p.x < -11.5 && p.x > -16.5){
          color+=vec3(.08,.15,.16)*pow(max(0.,sin(p.y*9.+atmosphere.x*2.+sin(p.x*7.))),8.);
        }
        gl_FragColor=vec4(color,1.);
      }`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    ['pos','col'].forEach((key,j)=>{
      const a=gl.getAttribLocation(program,key);
      gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,3,gl.FLOAT,false,24,j*12);
    });
    view=gl.getUniformLocation(program,'eye');shade=gl.getUniformLocation(program,'light');
    for(const key of ['angle','magnification','atmosphere'])uniforms[key]=gl.getUniformLocation(program,key);
    gl.enable(gl.DEPTH_TEST);gl.viewport(0,0,canvas.width,canvas.height);
  }
  function vertex(a,c,k){
    if(used+6>vertices.length){const grown=new Float32Array(vertices.length*2);grown.set(vertices);vertices=grown;}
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
  // Ellipsoïdes triangulés, éclairés par facette.
  function oval(x,y,z,rx,ry,rz,color,k=1,n=12,rings=7){
    if(lightweight&&observer&&Math.hypot(x-observer.x,z-observer.z)>6){
      n=Math.min(n,7);rings=Math.min(rings,4);
    }
    let prev;
    for(let j=0;j<=rings;j++){
      const lat=Math.PI*(j/rings-.5),r=cos(lat),row=[];
      for(let l=0;l<n;l++){
        const a=tau*l/n;
        row.push([x+rx*r*sin(a),y+ry*sin(lat),z+rz*r*cos(a)]);
      }
      if(j)for(let l=0;l<n;l++){
        const b=(l+1)%n,light=.82+.18*sin(lat)+.12*r*cos(tau*l/n+.65);
        face(prev[l],prev[b],row[b],row[l],color,k<0?k:k*light);
      }
      prev=row;
    }
  }
  function shadow(x,z,r,y=.042){
    for(let j=0;j<12;j++){
      const pt=a=>[x+r*sin(a),y,z+.64*r*cos(a)];
      tri([x,y,z],pt(j*tau/12),pt((j+1)*tau/12),observer.inside?0x553733:0x346956,1);
    }
  }
  function pine(x,z,h,leaf=0x32a485){
    box(x,0,z,.23,h*.51,.23,wood);
    cone(x,h*.2,z,h*.28,h*.58,0x16685d);
    cone(x,h*.45,z,h*.22,h*.55,leaf);
  }
  function gem(x,y,z,h,col=0x73fff2){
    cone(x,y+.25*h,z,.21*h,.75*h,col,5,-1);
    cone(x,y+.25*h,z,.21*h,-.25*h,col,5,-.73);
  }
  function house(x,z,kind,level,architecture,plan){
    if(plan){
      const {frame,units:n}=plan;
      if(plan.protection){
        const y=kind==='garden'?.78:kind==='mill'?2.5:n*.75;
        const depth=kind==='garden'?1.3:2.6;
        if(plan.protection==='shade'){
          for(let j=0;j<6;j++)box(x-1.5+j*.6,y,z,.6,.1,depth+.6,j%2?0xff9553:0xffedbe);
        }else{
          box(x,y,z,3.4,.12,depth,0xdfffff);
          box(x,y-.08,z,3.42,.08,depth+.02,0x6be5ef);
        }
      }
      const shell=[0xd38451,0x42a5d4,0x7067bc][frame],trim=[0xffde9a,0xabffff,0xe8c8ff][frame];
      if(kind==='garden'){
        oval(x,.03,z,1.9,.05,1.35,0x289bc1);
        box(x,.66,z,3.8,.16,1.1,shell);
        for(let j=0;j<=n;j++)for(const d of [-.5,.5]){
          const u=x-1.7+3.4*j/n;
          box(u,0,z+d,.13,1.2,.13,trim);
          cone(u,1.2,z+d,.25,.5,0x57cc76);
        }
      }else if(kind==='mill'){
        box(x,0,z,3.2,.3,2.4,shell);
        for(let j=0;j<n;j++)for(const d of [-.85,.85])
          box(x-1.3+2.6*j/(n-1),.3,z+d,.25,2.2,.25,trim);
        box(x,2.5,z,3.2,.25,2.4,shell);
        cone(x,2.75,z,1.7,.9,trim,4);
      }else{
        for(let j=0;j<n;j++){
          box(x,j*.75,z,2.6,.75,2.2,shell);
          box(x,j*.75+.24,z,2.64,.32,2.24,trim);
          box(x,j*.75+.68,z,2.8,.08,2.4,wood);
        }
        if(kind==='tower'){
          oval(x,n*.75,z,1.1,.85,1.1,0x53e1e6);
          box(x,n*.75+.8,z,.12,.8,.12,trim);
        }
      }
      return;
    }
    if(kind==='garden'){
      if(architecture){
        for(const d of [-1,1])box(x+1.37*d,0,z,.14,2.05,.15,wood);
        box(x,1.65,z,3.1,.32,1.1,wood);
        for(let i=-2;i<=2;i++){
          cone(x+i*.59,1.94,z,.42,.75,0x68c667);
          cone(x+i*.59,1.65,z+.48,.18,-.65,0x2f9c65);
        }
      }
      box(x,0,z,3,.26,2.6,wood);
      for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
        cone(x+i,.25,z+j*.78,.44,.67,0x70bb56);
        if(w.ripe)cone(x+i,.76,z+j*.78,.17,.26,0xff694c,6,-1);
      }
      return;
    }
    shadow(x+.4,z,2.6);
    const tower=kind==='tower',h=tower?4.1:2.25+Math.min(level,6)*.1;
    const roof=tower?0x6d58ba:kind==='mill'?teal:0xdd5b40;
    box(x,0,z,3.28,.13,3.05,0x737d80);
    box(x,.13,z,3,h-.13,2.8,0xeeb577);
    if(architecture && tower){
      oval(x,h,z,2.1,2.12,2.1,0x4677be);
      box(x,h-.12,z,3.35,.22,3.35,amber);
      for(let i=0;i<12;i++)gem(x+1.96*cos(i*tau/12),h+.7,z+1.96*sin(i*tau/12),.28);
    }else cone(x,h,z,2.55,tower?2.4:1.55,roof,8);
    if(architecture && kind==='home'){
      for(const d of [-1,1]){
        box(x,1.94,z+d*1.95,3.9,.18,1.25,0xb14c32);
        box(x,0,z+d*1.95,3.9,.12,1.25,trim);
        for(const dx of [-1.7,-.85,.85,1.7])box(x+dx,0,z+d*2.42,.14,2,.14,wood);
      }
    }
    for(const dir of [-1,1]){
      box(x,0,z+dir*1.41,.8,1.6,.09,0x513646);
      for(const dx of [-1,1]){
        box(x+dx,.83,z+dir*1.42,.58,.68,.1,amber,-1);
        box(x+dx,.83,z+dir*1.48,.055,.68,.04,wood);
      }
      box(x+1.51*dir,1,z,.08,.7,.85,amber,-1);
    }
    for(const d of [-1,1]){
      box(x,.08,z+d*1.6,1.2,.16,.4,wood);
      for(const u of [-1,1]){
        box(x+1.44*d,0,z+1.38*u,.16,h,.16,wood);
        box(x+d,.74,z+1.49*u,.84,.13,.26,wood);
      }
      box(x,h-.22,z+d*1.42,3.2,.2,.15,wood);
      box(x,h-.08,z+d*1.50,3.50,.095,.15,trim);
      for(const q of [-1,1])box(x+q,.76,z+d*1.51,.71,.10,.20,trim);
    }
    if(tower)gem(x,h+1.8,z,1.3);
    else if(architecture && kind==='mill'){
      for(const d of [-1,1]){
        box(x+d*.85,h,z,.57,2.15,.57,steel);
        box(x+d*.85,h+2,z,.72,.24,.72,trim);
      }
    }else box(x+.9,h,z+.45,.4,1.6,.48,steel);
  }
  // Les yeux et les oreilles restent visibles de biais pendant les déplacements.
  function friend(x,z,i,t,dir,job){
    const a=sin(dir),b=cos(dir),body=i?0xb48bf7:0x337b89,glow=i?0xff9bfc:0x6affdf;
    const moving=!observer.inside&&job.site!==null&&job.site!==w.pos[i]&&fraction<.74;
    const stride=moving?sin(t*9):0,doze=w.beds[i]!==null;
    const y=.91+.038*sin(t*3)+.06*Math.abs(stride),blink=doze?.08:1-.94*Math.pow(Math.max(0,cos(1.7*t+i)),110);
    function point(dx,dz){return [x+b*dx+a*dz,z-a*dx+b*dz]}
    function part(dx,dy,dz,r,h,c,k=1){
      const [u,v]=point(dx,dz);
      oval(u,y+dy,v,r,h,r,c,k,10,6);
    }
    shadow(x,z,.78,.048);
    oval(x,y,z,.63,.68,.63,body,1,20,12);
    part(0,-.25,.24,.35,.32,i?0xd9acff:0x65c2bb);
    for(const d of [-1,1]){
      const [u,v]=point(.44*d,0);
      cone(u,y+.29,v,.24,(i?.53:.74)+.06*sin(t*3+d),body,8);
      part(.46*d,.54,.106,.093,.15,i?0xffbbef:0x66efd5,-.87);
      part(.225*d,.11,.533,.188,.225*blink,0xf3ffff,-1);
      part(.225*d,.11,.64,.13,.174*blink,0x101637,-1);
      if(blink>.5)part(.225*d+.036,.17,.761,.043,.05,0xfaffff,-1);
      part(.33*d,-.075,.535,.061,.034,i?0xff9fc0:0x87f4d9,-.83);
      part(.26*d,-.68+.1*Math.max(0,d*stride),.12+.18*stride*d,.2,.16,body);
      const work=['harvest','build','gather'].includes(job.action)?.15*sin(t*6):0;
      part(.59*d,-.16+.04*sin(t*3+d)+work,.12-.17*stride*d,.15,.18,glow,-.9);
    }
    part(0,-.095,.627,.064,.025,0x192343,-1);
    if(i){box(x,y+.6,z,.035,.46,.035,body);part(0,1.1,0,.09,.11,glow,-1)}
    if(job.action==='gather'||job.action==='build'){
      const [u,v]=point(.69,.3);box(u,y-.3+.24*sin(7*t),v,.08,.7,.08,wood);
      box(u,y+.34+.24*sin(7*t),v,.4,.18,.2,steel);
    }
  }
  function foliage(local){
    return local.snow>=15?0xe7f9ff:local.green<32?0xcf9d51:local.season==='Automne'?0xe47e35:0x32a485;
  }
  function terrain(zone,t,train){
    const local=w.climate(zone),snow=local.snow>=15,dry=local.green<32,art=window.NeuroCoreWorldArt,biome=art.biome(zone,local);
    const leaf=biome.leaf,earth=biome.base,nature=w.nature(zone);
    box(0,-.8,0,180,.12,180,0x337fa6);
    box(0,train?-.65:-.3,0,96,.29,96,earth);
    for(let j=0;j<24;j++){
      const a=tau*j/24,h=4+art.hash(zone,j)*7+(biome.rocky?9:0),x=(43+art.hash(zone,j+30)*5)*sin(a),z=(43+art.hash(zone,j+30)*5)*cos(a);
      const stone=art.mix(biome.shade,0x54718b,.32);
      cone(x,0,z,11,h,stone,7);
      if(snow||biome.kind==='alpine')cone(x,h*.66,z,3.8,h*.34,0xe8f5f6,7);
      else if(biome.kind==='volcanic')cone(x,h*.61,z,4.4,h*.39,0x9a5349,7);
      else if(biome.kind==='canyon')cone(x,h*.45,z,6,h*.55,biome.light,6);
      else cone(x,h*.45,z,5.5,h*.55,art.mix(biome.shade,biome.light,.25),7);
    }
    function tree(x,z,h){
      if(biome.kind==='desert'||biome.kind==='savanna'){
        box(x,0,z,.22,h*.76,.22,wood);oval(x,h*.82,z,h*.32,h*.15,h*.28,leaf,1,7,3);
      }else if(biome.sparse){cone(x,0,z,h*.4,h*.5,art.mix(biome.shade,biome.light,.3),6);}
      else if(['lagoon','river','marsh','islands','valley','meadow'].includes(biome.kind)){
        box(x,0,z,.22,h*.63,.22,wood);
        oval(x,h*.63,z,h*.27,h*.32,h*.28,leaf,1,7,3);
        cone(x-h*.12,h*.58,z,h*.20,h*.38,art.mix(leaf,biome.light,.23),6);
      }else pine(x,z,h,leaf);
    }
    for(let j=0;j<40;j++){
      const a=tau*j/40,r=22+j*11%13;
      const x=r*sin(a),z=r*cos(a),h=(2.7+art.hash(zone,j+60)*4.1)*(.48+.65*local.green/100);
      if(biome.kind==='desert'&&j%3!==0)cone(x,0,z,4,1+j%4,biome.light,7);
      else tree(x,z,h);
    }
    for(let k=0;k<9;k++){
      const x=((k*17+t*.36)%70)-35,z=k%2?27:-32;
      for(let l=-1;l<=1;l++)oval(x+3*l,9+k%4, z,4,1.6-.6*Math.abs(l),2.3,0xe3eefb,1,8,4);
    }
    if(train)return;
    w.nests[zone].forEach((_,k)=>{
      if(k===observer.hideSlot)return;
      const a=w.grimliPose(zone,k,t),x=(a.x-300)/16,z=(246-a.y)/16;
      if(k===observer.tracked){
        for(let l=0;l<12;l++){
          const a0=l*tau/12,a1=a0+tau/17;
          const ring=(angle,r)=>[x+sin(angle)*r,.081,z+cos(angle)*r];
          face(ring(a0,.57),ring(a0,.62),ring(a1,.62),ring(a1,.57),0x6fffe0,-1);
        }
      }
      const color=a.parent?0xd698ff:0x57eed4;
      shadow(x,z,.52);
      if(a.egg){
        oval(x,.14,z,.61,.16,.52,0xb97942,1,8,4);
        oval(x,.54,z,.34,.47,.34,0xfff2d2,1,9,5);
        oval(x,.53,z,.36,.13,.36,color,1,8,4);
        return;
      }
      if(a.educating||a.studying)box(x+.28,.5,z,.24,.14,.12,0xffd675);
      if(a.action==='Joue')oval(x+.56,.15+.5*Math.abs(sin(t*4+k)),z,.13,.13,.13,0xffba55,1,6,4);
      const r=a.small ? .32:.45,y=r+.12+(a.moving ? .11*Math.abs(sin(t*5+k)):0);
      if(a.helping){
        oval(x,y+r*.85,z,r*1.05,r*.4,r*1.05,0xffbc42,1,8,4);
        box(x+.45,y,z,.09,.57,.09,wood);
        box(x+.45,y+.48,z,.33,.17,.17,steel);
      }
      const dir=k===observer.tracked?window.NeuroCoreCamera.resident(w,zone,k,t,sites).heading:
        Math.atan2(observer.x-x,observer.z-z);
      oval(x,y,z,r,r,r,color,1,9,6);
      for(const d of [-1,1]){
        const u=d*cos(dir),v=-d*sin(dir);
        cone(x+r*.7*u,y+r*.5,z+r*.7*v,r*.4,r*.85,color,6);
        oval(x+r*(.42*u+.83*sin(dir)),y+.07,z+r*(.42*v+.83*cos(dir)),r*.21,r*(a.sleeping ? .06:.28),r*.21,0x172340,1,6,4);
        oval(x+r*.48*u,.15,z+r*.48*v,.15,.11,.14,0x293456,1,6,4);
      }
    });
    const angel=w.guardianPose(zone,t);
    if(angel){
      const x=(angel.x-300)/16,z=(246-angel.y)/16,y=1.5+.13*sin(t*2);
      for(const d of [-1,1]){
        oval(x+d*.48,y+.11,z,.55,.18,.28,0xfff7df,1,8,4);
        oval(x+d*.75,y+.22,z,.42,.13,.22,0xfff7df,1,8,4);
      }
      cone(x,y-.65,z,.40,.65,0xffefd0,10);
      oval(x,y,z,.22,.24,.22,0xffdba0,1,9,5);
      for(let j=0;j<12;j++){const a=j*tau/12;oval(x+.27*sin(a),y+.38,z+.27*cos(a),.075,.045,.075,0xffdc75,-1,6,4);}
    }
    if(!train && (local.weather==='Pluie'||local.weather==='Neige')){
      const rain=local.weather==='Pluie';
      for(let j=0;j<125;j++){
        const x=observer.x+((j*7.33+t*.8)%26)-13,z=observer.z+(j*13.39%26)-13;
        const y=12-((j*3.59+t*(rain?10:2))%12);
        box(x,y,z,rain?.018:.065,rain?.36:.065,.04,rain?0x96d8ff:0xffffff);
      }
    }
    if(local.flowers)for(let j=0;j<local.green/2;j++){
      const x=12*sin(j*13),z=10*cos(j*37);
      cone(x,.02,z,.14,.27,j%2?0xffcc88:0xff9aba,4);
    }
    if(nature.kind!=='Côte'){
      const width=.6+1.6*nature.level/100,water=art.waterColor(nature);
      // A low, curved stream with coloured banks and shallow water; outside the walkable plot pads.
      for(let j=0;j<20;j++){
        const z=-17+j*1.7,next=z+1.7,x=-14+.42*sin(z*.23),u=-14+.42*sin(next*.23);
        const strip=(r,y,col)=>face([x-r,y,z],[x+r,y,z],[u+r,y,next],[u-r,y,next],col,1);
        strip(width+.45,.010,biome.shore);strip(width+.2,.016,0x57b8b2);strip(width,.022,water);
        if(!nature.frozen&&j%2===0)box(x+.5*sin(t+j),.027,z,.64,.009,.08,0xa2e3e5,.9);
      }
      if(zone!==4){oval(-15,.035,0,width*1.65,.018,5.6,water,1,16,2);}
      // Waterfall outside the construction pads, fed by the regional stream.
      if(zone===4&&!nature.frozen){box(-14,0,-18,3.4,2.4,.65,biome.shade);box(-14,.03,-17.57,width*1.5,2.3,.19,water);for(let j=0;j<5;j++)box(-14-width*.6+j*width*.3,(t*2+j*.51)%2.2,-17.42,.09,.38,.07,0xd1ffff);}
    }
    for(const a of art.wildlife(zone,nature,t)){
      const {x,y,z}=a;
      if(a.kind==='bird'){
        const h=a.wing*.17;
        face([x,y,z],[x-.55,y+h,z-.08],[x-.18,y,z+.23],[x,y,z+.14],0xffe6b9,1);
        face([x,y,z],[x+.55,y+h,z-.08],[x+.18,y,z+.23],[x,y,z+.14],0xffe6b9,1);
      }else if(a.kind==='grazer'){
        oval(x,.35,z,.4,.23,.23,0xba8d59,1,7,3);oval(x+.36,.56,z,.17,.19,.16,0xe2ba84,1,6,3);
        for(const dx of [-.22,.22])for(const dz of [-.12,.12])box(x+dx,0,z+dz,.07,.29,.07,wood);
      }else if(!nature.frozen){oval(x,.06,z,.24,.055,.10,0xc0e4b7,1,6,3);}
    }
    if(w.civicRegion(zone).links.length){
      box(0,.034,-20,1.8,.025,19,0xc3a475);
      if(nature.kind!=='Côte'){
        box(-14,.12,0,6,.16,1.7,wood);
        for(let j=0;j<12;j++)box(-16.75+j*.5,.28,0,.46,.04,1.72,0xd6aa72);
        for(const side of [-.88,.88]){box(-14,.58,side,6,.09,.08,wood);for(let j=0;j<5;j++)box(-17+j*1.5,.28,side,.12,.42,.12,wood);}
      }
    }
    for(let j=0;j<65;j++){
      const x=(j*37%43)-21,z=(j*j*13%37)-18;
      if(biome.sparse)cone(x,0,z,.15,.08+j%3*.04,art.mix(biome.shade,biome.light,.45),5);
      else cone(x,0,z,.12,.12+j%3*.055,j%3?leaf:biome.light,4);
    }
    box(0,0,0,31,.025,1.74,biome.shade);
    box(0,.026,0,31,.012,1.46,biome.shore);
    box(0,.008,0,1.74,.025,25,biome.shade);
    box(0,.033,0,1.46,.012,25,biome.shore);
    for(let j=-10;j<=10;j++){const pos=j*1.36;box(pos,.041,0,.66,.012,.90,art.mix(biome.shore,biome.light,.28));if(Math.abs(j)<9)box(0,.046,pos,.90,.012,.66,art.mix(biome.shore,biome.light,.28));}
    for(let j=0;j<6;j++){
      const [x,z]=place(j),p=w.plots[zone*6+j];
      if(!observer.air && Math.hypot(observer.x-x,observer.z-z)<2.25)continue;
      if(p)house(x,z,p.kind,p.level,w.designs[zone*6+j]?.architecture,w.designs[zone*6+j]?.creation);
      else if(w.project?.site===zone*6+j){
        box(x,0,z,3,.18,3,wood);
        for(const a of [-1,1])for(const b of [-1,1])box(x+a,.18,z+b,.16,1.8,.16,trim);
      }else if(zone===1||zone===7)tree(x,z,3.5);
      else if(zone===3||zone===6)cone(x,0,z,1.6,2.1,0x66798e);
      else box(x,0,z,2.6,.11,2.6,0x89c992);
    }
    for(let j=-1;j<=1;j++){pine(-15+j,1+j*.95,5-j,leaf);gem(15+j*.8,j===0?0:.05,1+j,3.1-Math.abs(j),j?0xb59dff:0x5bfaff)}
    for(let j=0;j<18;j++){const a=j*tau/18,x=18*sin(a),z=18*cos(a);if(!biome.sparse&&j%3===0)tree(x,z,2.1);else cone(x,0,z,.24,.14+j%3*.09,art.mix(biome.shade,biome.light,.5),5);}
    for(let k=0;k<6;k++){
      const x=(k%3-1)*9,z=k<3?-2:2;
      if(Math.hypot(x-observer.x,z-observer.z)<1.2)continue;
      box(x,0,z,.11,2.1,.11,steel);
      box(x,1.88,z,.31,.43,.31,amber,-1);
      cone(x,2.31,z,.31,.28,steel);
      box(x,0,z,.36,.26,.36,wood);
    }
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
      const x=36*w.trainOffset(zone,fraction);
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
    const leaf=train?foliage(w.climate(w.rail.station)):null;
    if(train)for(let i=0;i<18;i++)pine(((i*4+fraction*36*w.trainDirection()+72)%36)-18,i%2?10:-10,3+i%5,leaf);
    else if(mine)for(let j=-2;j<=2;j++)box(j*1.5,0,4,.35,3.5,.3,wood);
    else{box(0,0,3,2,.94,.95,wood);box(0,.94,3,2.2,.1,1.07,trim);gem(0,1.04,3,.7)}
    if(!mine){
      for(let j=-4;j<=4;j++)box(0,3.26,j,6.8,.19,.11,0x653430);
      if(!train)for(const d of [-1,1]){
        box(d*2.6,0,4.15,.15,3.4,.22,0x582e27);
        box(d*1.65,1.25,4.22,1.25,1.3,.1,0x492c24);
        box(d*1.65,1.34,4.12,1.1,1.12,.08,0x386c8d);
        box(d*1.65,1.34,4.05,.065,1.12,.1,trim);
        box(d*1.65,1.9,4.05,1.15,.06,.1,trim);
      }
      if(kind==='home'){
        box(0,.006,0,2.2,.018,3.45,0xb34750);
        for(const d of [-1,1])box(d*.92,.024,0,.08,.008,3.36,trim);
      }
    }
    cone(0,2.97,1,.48,.4,wood,8);
    oval(0,2.96,1,.27,.24,.27,amber,-1);
  }
  let w,fraction,follow=false,observer;
  const place=id=>{const size=w?.mapSize||regions.length*6, key=Number.isInteger(id)&&id>=0?(id>=size?id-size+6:id%6):8;const [x,y]=sites[key]||sites[8];return [(x-300)/16,(246-y)/16]};
  function pose(i,job){
    const ticket=w.rail.tickets[i], here=w.zones[i],dest=job.site??w.pos[i];
    const next=w.zoneFor(i,dest),moving=w.boarding(i),r=clamp(fraction*1.35,0,1);
    const zone=ticket?(ticket.from??here):(r<.5?here:next);
    const mine=job.trip&&dest<w.mapSize&&w.rail.mines[next]&&next>0;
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
    const building=dest<w.mapSize?w.plots[dest]?.kind:null;
    const inside=moving?'train':ticket?null:w.beds[i]!==null?'home':r<.95?null:
      mine?'mine':building&&['home','tower','mill'].includes(building)&&job.action!=='build'?building:null;
    if(inside){x=i?1:-1;z=-1.75;aim=[0,2.6]}
    const angle=Math.atan2(aim[0]-x,aim[1]-z);
    return {x,z,angle,zone,inside,dest,ticket,moving};
  }
  // CPU fallback uses the actual scene geometry and perspective camera.
  // Clip against the near plane and paint back-to-front; no simulation state changes.
  function softwareDraw(camera,light,background){
    const {x,y,z,heading,tilt}=camera,W=software.width,H=software.height,sh=sin(heading),ch=cos(heading),st=sin(tilt),ct=cos(tilt),near=.08;
    ctx2d.clearRect(0,0,W,H);
    if(background){ctx2d.fillStyle=background;ctx2d.fillRect(0,0,W,H);}
    const triangles=[];
    function transform(k){
      const a=vertices[k]-x,b=vertices[k+1]-y,c=vertices[k+2]-z,forward=a*sh+c*ch;
      const d=forward*ct+b*st;
      return [a*ch-c*sh,b*ct-forward*st,d];
    }
    function clip(poly){
      const out=[];
      for(let j=0;j<poly.length;j++){
        const a=poly[j],b=poly[(j+1)%poly.length],ina=a[2]>=near,inb=b[2]>=near;
        if(ina)out.push(a);
        if(ina!==inb){const f=(near-a[2])/(b[2]-a[2]);out.push([a[0]+f*(b[0]-a[0]),a[1]+f*(b[1]-a[1]),near]);}
      }return out;
    }
    for(let k=0;k<used;k+=18){
      let poly=[transform(k),transform(k+6),transform(k+12)];
      if(poly.every(p=>p[2]<near)||poly.every(p=>p[2]>100))continue;
      // Rejeter les triangles hors champ avant la projection et le tri du rendu logiciel.
      const zoom=camera.zoom||1;
      if(poly.every(p=>p[0]*1.12*zoom>p[2])||poly.every(p=>-p[0]*1.12*zoom>p[2])||
         poly.every(p=>p[1]*1.6*zoom>p[2])||poly.every(p=>-p[1]*1.6*zoom>p[2]))continue;
      if(poly.some(p=>p[2]<near))poly=clip(poly);
      if(poly.length<3)continue;
      const depth=poly.reduce((n,p)=>n+p[2],0)/poly.length;
      const points=poly.map(p=>[W*(.5+.56*(camera.zoom||1)*p[0]/p[2]),H*(.5-.8*(camera.zoom||1)*p[1]/p[2])]);
      if(points.some(p=>p.some(v=>!Number.isFinite(v)))||points.every(p=>p[0]<0)||points.every(p=>p[0]>W)||points.every(p=>p[1]<0)||points.every(p=>p[1]>H))continue;
      const fog=clamp((depth-13)/52,0,1)*.87;
      const shade=vertices[k+3]<0?1:light[3];
      const color=[0,1,2].map(j=>Math.round(255*clamp(Math.abs(vertices[k+3+j])*shade*(1-fog)+light[j]*fog,0,1)));
      triangles.push({points,depth,color:'rgb('+color.join(',')+')'});
    }
    triangles.sort((a,b)=>b.depth-a.depth);
    for(const {points,color} of triangles){
      ctx2d.fillStyle=color;ctx2d.beginPath();ctx2d.moveTo(...points[0]);for(let k=1;k<points.length;k++)ctx2d.lineTo(...points[k]);
      ctx2d.closePath();ctx2d.fill();
    }
  }
  function drawScene(camera,light,atmosphere,background=null){
    if(backend==='webgl'){
      try{
        if(gl.isContextLost())throw Error('contexte graphique perdu');
        const rgb=background||[0,0,0,0];
        gl.clearColor(...rgb);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform3f(view,camera.x,camera.y,camera.z);
        gl.uniform4f(uniforms.angle,sin(camera.heading),cos(camera.heading),sin(camera.tilt),cos(camera.tilt));
        gl.uniform4f(shade,...light);
        gl.uniform1f(uniforms.magnification,camera.zoom||1);
        gl.uniform3f(uniforms.atmosphere,...atmosphere);
        gl.bufferData(gl.ARRAY_BUFFER,vertices.subarray(0,used),gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES,0,used/6);
        const err=gl.getError();if(err!==gl.NO_ERROR)throw Error('erreur WebGL '+err);
      }catch(e){if(!fallback(e.message||'rendu impossible'))return false;}
    }
    if(backend==='software')softwareDraw(camera,light,background?'rgb('+background.slice(0,3).map(v=>Math.round(v*255)).join(',')+')':null);
    wrap.dataset.frames=String(++renderedFrames);
    wrap.dataset.sceneryVertices=String(used/6);
    return true;
  }
  const verbs={walk:'Exploration',eat:'Repas',sleep:'Repos',harvest:'Récolte',study:'Étude',gather:'Collecte',build:'Construction',computer:'Ordinateur',off:'En attente'};
  function sky(a,t,night,train){
    const weather=w.climate(a.zone).weather,dusk=w.turn%36>=20&&w.turn%36<24;
    canvas.style.background=software.style.background=night?'linear-gradient(#06091f,#27365f 52%,#624d71 75%)':dusk?'linear-gradient(#263b72,#b77580 52%,#ffcc92 74%)':['Pluie','Neige'].includes(weather)?'linear-gradient(#647d9a,#bbcbd7 50%,#dde4e7 72%)':'linear-gradient(#2c72bb,#75c5e1 40%,#d1eff0 58%,#fff0c2 78%)';
    if(!a.inside||train){
      const u=w.turn%36/36*tau;
      oval(a.x+27*sin(u),13+3*cos(u),a.z+27*cos(u),2,2,2,night?0xebeaff:0xffecad,-1);
    }
    if(night)for(let k=0;k<72;k++){
      const u=k*2.4;cone(36*sin(u),10+k%27,36*cos(u),.135,.23,0xfaffff,4,-1);
    }
  }
  function render(world,g,c,jobs,t,f){
    if(who<0)return;
    if(who===1&&!c.enabled){select(-1);return}
    if(!ready()){select(-1);return;}
    last=performance.now();lastWorld=world;lastTime=t;dirty=false;w=world;fraction=f;used=0;
    fitCanvas();
    if(who===2){
      const camera=local.frame(w,t,last,yaw,pitch,eyeZoom);
      observer=camera;
      const {x,y,z,heading,tilt,zone}=camera,night=w.turn%36>=24;
      sky(camera,t,night,false);
      terrain(zone,t,false);
      for(let k=0;k<(c.enabled?2:1);k++){
        const peer=pose(k,jobs[k]);
        if(!peer.inside&&peer.zone===zone&&Math.hypot(peer.x-x,peer.z-z)>.78)
          friend(peer.x,peer.z,k,t,peer.angle,jobs[k]);
      }
      if(!drawScene(camera,[night?.23:.66,night?.24:.88,night?.43:.99,night?.46:1],
        [t%200,[2,4].includes(zone)?1:0,0])){select(-1);return;}
      wrap.dataset.camera=[x,y,z,heading,tilt].map(v=>v.toFixed(3)).join(',');
      return;
    }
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
    sky(a,t,night,train);
    if(!a.inside||train)terrain(a.zone,t,train);
    if(a.inside)room(a.inside,t);

    let focus='',nearest=Infinity;
    function notice(x,z,label,skip=-1){
      const dx=x-a.x,dz=z-a.z,dist=Math.hypot(dx,dz),cosine=(dx*sin(heading)+dz*cos(heading))/(dist||1);
      if(dist<22&&cosine>.88&&dist<nearest&&Math.abs(tilt-Math.atan2(-.36,dist))<.56&&
        (a.inside||!w.obstructed(a.zone,a.x,a.z,x,z,skip))){focus=label;nearest=dist}
    }
    if(together){
      friend(b.x,b.z,j,t,Math.atan2(a.x-b.x,a.z-b.z),jobs[j]);
      notice(b.x,b.z,peer.name+' · '+verbs[jobs[j].action]);
    }
    if(!a.inside){
      for(let k=0;k<6;k++){const p=w.plots[a.zone*6+k];if(p)notice(...place(k),w.buildingName(a.zone*6+k)+' niv. '+p.level,a.zone*6+k)}
      notice(-15,1,'Bois');notice(15,1,'Cristal');
      if(w.rail.mines[a.zone])notice(-14,-5,'Mine');
      if(w.rail.end&&w.rail.end>=a.zone)notice(0,-11,'Quai');
    }
    if(!drawScene({x:a.x,y,z:a.z,heading,tilt,zoom:eyeZoom},[night?.23:.66,night?.24:.88,night?.43:.99,a.inside?.94:night?.46:1],[t%200,!a.inside&&[2,4].includes(a.zone)?1:0,a.inside?1:0])){select(-1);return;}
    const roomName={train:'Train',mine:'Mine',tower:'Observatoire',mill:'Atelier',home:'Refuge'};
    const location=train?regions[w.rail.station]+' → '+regions[a.ticket.to]:regions[a.zone];
    const action=a.ticket?(train?'En train':a.ticket.from!==undefined?'Vers la gare':'Au quai'):verbs[job.action];
    const set=(id,v)=>{if($(id).textContent!==v)$(id).textContent=v};
    set('eyeTitle',me.name+' · '+location+(a.inside?' · '+roomName[a.inside]:'')+' · '+(night?'Nuit':'Jour')+' · '+w.climate(a.zone).weather+' '+w.climate(a.zone).temp+' °C');
    set('eyeAction',action+(focus?'  /  En face · '+focus:''));
    if($('eyeMind').checked){
      const mind=w.minds[i],last=mind.memory[mind.memory.length-1];
      const memory=mind.memory.slice().reverse().find(m=>m.action===job.action);
      const choice=job.routes?job.routes.map(steps=>verbs[steps[0]]).join(' ou '):'';
      const cue=job.cue;
      const attention=cue?'Repère au départ · '+cue.label+' · signal '+Math.round(cue.signal*100)+' %'+
        (cue.choice?' · modulation '+(cue.drive>=0?'+':'')+cue.drive.toFixed(3).replace('.',','):' · priorité fixe'):'Aucun repère local pour ce choix';
      set('eyeData',attention+'\nFaim '+Math.round(w.hunger(i,g)*100)+' % · Énergie '+Math.round(me.energy*100)+' %'+
        '\n'+(job.cause||action)+(choice?' · Options · '+choice:'')+
        (memory?'\nDernier bilan pour ce geste · '+memory.reward.toFixed(2).replace('.',','):'')+
        (last?'\nDernier geste · '+verbs[last.action]+' · '+mind.spikes+' impulsions':''));
    }
  }
  function select(i){
    if(i>=0&&!ready())return;
    follow=false;who=i;dirty=true;drag=null;yaw=pitch=0;eyePointers.clear();eyePinch=null;setEyeZoom(1);
    buttons.forEach((b,k)=>b.setAttribute('aria-pressed',String(k===i+1)));
    root.classList.toggle('throughEyes',i>=0);wrap.hidden=i<0;
    $('eyeOptions').hidden=i<0||i===2;
    root.classList.toggle('cameraOpen',i===2);
    lastWorld=null;delete wrap.dataset.camera;
    if(i===2){local.enter(request);root.scrollTop=0;}else local.exit();
    if(i>=0)displayBackend();
  }
  buttons.forEach((b,k)=>b.onclick=()=>select(k-1));
  $('eyePeer').onclick=()=>{follow=!follow;dirty=true};
  function setEyeZoom(n){eyeZoom=clamp(n,1,who===2?4:3);wrap.dataset.zoom=String(eyeZoom);$('eyeZoomReset').textContent=Math.round(eyeZoom*100)+' % ↺';dirty=true;}
  $('eyeZoomReset').onclick=()=>setEyeZoom(1);
  function anchoredZoom(target,x,y,next,base){
    const old=base?.zoom??eyeZoom;
    setEyeZoom(next);
    if(who!==2||local.mode==='follow')return;
    const box=target.getBoundingClientRect();
    const ray=(p,start,size,factor,zoom)=>Math.atan(((p-start)/Math.max(size,1)-.5)/(factor*zoom));
    yaw=(base?.yaw??yaw)+ray(base?.x??x,box.left,box.width,.56,old)-ray(x,box.left,box.width,.56,eyeZoom);
    pitch=clamp((base?.pitch??pitch)-ray(base?.y??y,box.top,box.height,.8,old)+ray(y,box.top,box.height,.8,eyeZoom),-1.25,1.38);
  }
  $('eyeReset').onclick=()=>{follow=false;yaw=pitch=0;setEyeZoom(1);dirty=true};
  $('eyeMind').onchange=()=>{$('eyeData').hidden=!$('eyeMind').checked;dirty=true};
  for(const target of [canvas,software]){
  const eyeDistance=()=>{const [a,b]=eyePointers.values();return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));};
  target.onpointerdown=e=>{
    if(eyePointers.size>=2||(e.pointerType==='mouse'&&e.button!==0))return;
    follow=false;try{target.setPointerCapture(e.pointerId)}catch(_){}
    eyePointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(eyePointers.size===2){
      const [a,b]=eyePointers.values();
      eyePinch={d:eyeDistance(),zoom:eyeZoom,yaw,pitch,x:(a.x+b.x)/2,y:(a.y+b.y)/2};drag=null;
    }
    else drag=[e.clientX,e.clientY,yaw,pitch,e.pointerId];
  };
  target.onpointermove=e=>{
    if(!eyePointers.has(e.pointerId))return;
    eyePointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(eyePinch){
      const [a,b]=eyePointers.values();
      anchoredZoom(target,(a.x+b.x)/2,(a.y+b.y)/2,eyePinch.zoom*eyeDistance()/eyePinch.d,eyePinch);
      return;
    }
    if(!drag||drag[4]!==e.pointerId)return;
    yaw=drag[2]-(e.clientX-drag[0])*3.2/Math.max(1,target.clientWidth)/eyeZoom;
    pitch=clamp(drag[3]+(e.clientY-drag[1])*2/Math.max(1,target.clientHeight)/eyeZoom,who===2?-1.25:-.78,who===2?1.38:.84);dirty=true;
  };
  function eyeFinish(e){if(!eyePointers.delete(e.pointerId))return;eyePinch=null;const p=eyePointers.entries().next().value;drag=p?[p[1].x,p[1].y,yaw,pitch,p[0]]:null;}
  target.onpointerup=target.onpointercancel=target.onlostpointercapture=eyeFinish;
  target.addEventListener('wheel',e=>{e.preventDefault();anchoredZoom(target,e.clientX,e.clientY,eyeZoom*Math.exp(-e.deltaY*.002));},{passive:false});
  target.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','+','=','-','0'].includes(e.key))return;
    e.preventDefault();follow=false;yaw+=e.key==='ArrowLeft'?-.2:e.key==='ArrowRight'?.2:0;
    if(who===2&&e.key==='Home'){local.clear();return;}
    pitch=clamp(pitch+(e.key==='ArrowUp'?.12:e.key==='ArrowDown'?-.12:0),who===2?-1.25:-.78,who===2?1.38:.84);
    if(e.key==='Home'){yaw=pitch=0;setEyeZoom(1);}else if(e.key==='0')setEyeZoom(1);else if(['+','=','-'].includes(e.key))setEyeZoom(eyeZoom*(e.key==='-'?1/1.3:1.3));dirty=true;
  };
  }
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();if(backend==='webgl')fallback('contexte graphique perdu');});
  canvas.addEventListener('webglcontextrestored',()=>{if(backend==='software'){backend='';ready();dirty=true;}});

  root.addEventListener('close',()=>select(-1));
  // The planet and first-person views share one WebGL context and terrain mesh.
  function prepareFlight(){
    return ready();
  }
  function aerial(world,c,jobs,t,f,site,progress,orbit,pitchOffset){
    if(!ready())return null;
    w=world;fraction=f;used=0;fitCanvas();
    const zone=Math.floor(site/6),night=w.turn%36>=24;
    const [tx,tz]=place(site),p=w.plots[site];
    const target=p?.kind==='tower'?3:p?.kind==='garden'?.85:p?1.8:.7;
    const dist=30*Math.pow((p?.kind==='tower'?8.8:6.8)/30,progress);
    const heading=orbit+.43*progress;
    const angle=clamp(1.54-progress*1.14+pitchOffset,.16,1.56);
    const radius=dist*cos(angle),y=target*progress+dist*sin(angle);
    const x=tx*progress-radius*sin(heading),z=tz*progress-radius*cos(heading);
    observer={x,z,zone,air:true};
    terrain(zone,t,false);
    for(let i=0;i<(c.enabled?2:1);i++){
      const actor=pose(i,jobs[i]);
      if(!actor.inside && actor.zone===zone)friend(actor.x,actor.z,i,t,actor.angle,jobs[i]);
    }
    if(!drawScene({x,y,z,heading,tilt:-angle},[night?.12:.66,night?.16:.88,night?.35:.99,night?.56:1],[t%200,[2,4].includes(zone)?1:0,0],[night?.05:.49,night?.08:.76,night?.23:.97,1]))return null;
    dirty=true;
    return backend==='software'?software:canvas;
  }
  function guardedRender(...args){
    try{render(...args);}
    catch(e){console.warn('NeuroCore vue subjective :',e);select(-1);report('Vue subjective interrompue : '+(e.message||'erreur de rendu')+'. La carte reste accessible.');}
  }
  function guardedAerial(...args){
    try{return aerial(...args);}
    catch(e){console.warn('NeuroCore survol :',e);report('Survol interrompu : '+(e.message||'erreur de rendu'));return null;}
  }
  return {needsFrame,prepareFlight,aerial:guardedAerial,render:guardedRender,get active(){return who>=0},sync(g,c){
    local.sync();
    buttons[1].textContent=g.name;buttons[2].textContent=c.name;buttons[2].disabled=!c.enabled;
  }};
};
