// NeuroCore desktop: original procedural 3D atlas, read-only view of the existing world.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.NeuroCoreWorld3D=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const art=typeof module==='object'&&module.exports?require('./web-world-art.js'):globalThis.NeuroCoreWorldArt;
const PI=Math.PI,TAU=PI*2,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const add=(a,b)=>a.map((v,i)=>v+b[i]),mul=(a,k)=>a.map(v=>v*k),sub=(a,b)=>add(a,mul(b,-1));
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>mul(a,1/(Math.hypot(...a)||1));
const point=(u,v,r=1)=>[r*Math.cos(v)*Math.sin(u),r*Math.sin(v),r*Math.cos(v)*Math.cos(u)];
const centers=Array.from({length:16},(_,z)=>[(z%4)*Math.PI/2+(z>=8?Math.PI/4:0),z<4?.33:z<8?-.33:z<12?1.00:-1.00]);
const palette=[[.24,.52,.32],[.12,.39,.25],[.18,.58,.49],[.48,.50,.53],[.23,.45,.39],[.70,.49,.26],[.39,.35,.53],[.35,.52,.50],[.24,.42,.39],[.62,.35,.23],[.37,.53,.29],[.22,.49,.62],[.58,.66,.70],[.65,.57,.28],[.36,.64,.30],[.49,.25,.32]];
const terrain=(z,u,v)=>{
  const [a,b]=centers[z]; const q=Math.atan2(Math.sin(u-a),Math.cos(u-a));
  return Math.hypot(q/.51,(v-b)/.28);
};
const siteAngles=i=>{const [u,v]=centers[Math.floor(i/6)];return [u+(i%3-1)*.25,v+(i%6<3?.085:-.10)];};
function surface(u,v,x,y,r=1){
  const east=[Math.cos(u),0,-Math.sin(u)],north=[-Math.sin(v)*Math.sin(u),Math.cos(v),-Math.sin(v)*Math.cos(u)];
  return mul(norm(add(point(u,v),add(mul(east,x),mul(north,y)))),r);
}
function camera(lon,lat,zoom,aspect){
  const distance=3.55-2.17*clamp(zoom,0,1),eye=point(lon,lat,distance);
  return {eye,right:[Math.cos(lon),0,-Math.sin(lon)],up:[-Math.sin(lat)*Math.sin(lon),Math.cos(lat),-Math.sin(lat)*Math.cos(lon)],forward:mul(norm(eye),-1),scale:1/Math.tan(PI/8),aspect};
}
function project(p,c){
  const q=sub(p,c.eye),depth=dot(q,c.forward);
  if(depth<=.025)return null;
  const x=dot(q,c.right)*c.scale/(depth*c.aspect),y=dot(q,c.up)*c.scale/depth;
  return {x:(x+1)/2,y:(1-y)/2,visible:Math.abs(x)<1&&Math.abs(y)<1&&dot(norm(p),c.eye)>1.002};
}
function mesh(w,companionEnabled=true){
  const data=[],markers=[],counts={buildings:0,tracks:0,roads:0,sites:w.mapSize,residents:0,scenery:0};
  const tri=(a,b,c,color,light=1)=>{const r=clamp(color[0]*light,0,1),g=clamp(color[1]*light,0,1),bl=clamp(color[2]*light,0,1);for(const p of [a,b,c])data.push(p[0],p[1],p[2],r,g,bl);};
  const quad=(a,b,c,d,color,light=1)=>{tri(a,b,c,color,light);tri(a,c,d,color,light);};
  // Ocean: fully triangulated sphere with polar bands.
  for(let j=0;j<36;j++){
    const v=-PI/2+j*PI/36,v2=v+PI/36;
    for(let i=0;i<72;i++){
      const u=i*TAU/72,u2=u+TAU/72,ice=Math.abs((v+v2)/2)>1.35;
      const col=ice?[.69,.84,.89]:[.035,.24+.033*Math.sin(3*u)*Math.cos(v),.41+.035*Math.cos(5*u+v)];
      quad(point(u,v),point(u2,v),point(u2,v2),point(u,v2),col);
    }
  }
  const local=(u,v,x,y,h=0)=>surface(u,v,x,y,1.019+h);
  function block(u,v,x,y,width,length,height,col,base=0){
    const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[x+a*width/2,y+b*length/2]);
    const lo=corners.map(([a,b])=>local(u,v,a,b,base)),hi=corners.map(([a,b])=>local(u,v,a,b,base+height));
    quad(...hi,col,1.06);
    for(let i=0;i<4;i++)quad(lo[i],lo[(i+1)%4],hi[(i+1)%4],hi[i],col,[.76,.88,.96,.69][i]);
  }
  function roof(u,v,x,y,width,length,height,base,col){
    const a=local(u,v,x-width/2,y-length/2,base),b=local(u,v,x+width/2,y-length/2,base),
      c=local(u,v,x+width/2,y+length/2,base),d=local(u,v,x-width/2,y+length/2,base),
      e=local(u,v,x-width/2,y,base+height),f=local(u,v,x+width/2,y,base+height);
    quad(a,b,f,e,col,.84);quad(d,c,f,e,col,1);tri(a,d,e,col,.7);tri(b,c,f,col,.91);
  }
  function gem(u,v,x,y,r,col,base=.005){
    const top=local(u,v,x,y,base+r*1.5),low=local(u,v,x,y,base),ring=Array.from({length:6},(_,i)=>local(u,v,x+r*Math.cos(i*TAU/6),y+r*Math.sin(i*TAU/6),base+r*.5));
    ring.forEach((a,i)=>{tri(top,a,ring[(i+1)%6],col,.85+.15*Math.cos(i));tri(low,ring[(i+1)%6],a,col,.74);});
  }
  function peak(u,v,x,y,r,h,stone,cap){
    const lower=Array.from({length:7},(_,k)=>local(u,v,x+r*Math.cos(k*TAU/7),y+r*Math.sin(k*TAU/7),.005));
    const middle=Array.from({length:7},(_,k)=>local(u,v,x+r*.35*Math.cos(k*TAU/7),y+r*.35*Math.sin(k*TAU/7),h*.65));
    const tip=local(u,v,x+r*.12,y-r*.08,h);
    lower.forEach((a,k)=>{quad(a,lower[(k+1)%7],middle[(k+1)%7],middle[k],stone,.74+.25*Math.sin(k+.9)**2);tri(middle[k],middle[(k+1)%7],tip,cap,.85+.15*Math.cos(k));});
  }
  for(let z=0;z<centers.length;z++){
    const [u,v]=centers[z],cl=w.climate(z),biome=art.biome(z,cl),color=art.floats(biome.base);
    const land=(a,k)=>{
      const coast=1+.09*Math.sin(5*a+z)+.05*Math.cos(9*a-z),x=.51*k*coast*Math.cos(a),y=.28*k*coast*Math.sin(a);
      const h=k>1?.0015:.003+.009*(1-k)+.0035*Math.sin(5*a+z)**2*k*(1-k)+(biome.rocky?.004*Math.sin(3*a+z)**2*(1-k):0);
      return point(u+x,v+y,1+h);
    };
    for(let j=0;j<56;j++){
      const a=j*TAU/56,b=(j+1)*TAU/56;
      quad(land(a,1),land(b,1),land(b,1.08),land(a,1.08),art.floats(0x398d9b),.92+.08*Math.sin(j+z));
    }
    for(let ring=0;ring<7;ring++)for(let j=0;j<56;j++){
      const a=j*TAU/56,b=(j+1)*TAU/56,k=ring/7,l=(ring+1)/7;
      const noise=art.hash(z,ring*56+j);
      const c=ring===6?art.floats(biome.shore):art.floats(art.mix(biome.base,noise>.5?biome.light:biome.shade,Math.abs(noise-.5)*.42));
      quad(land(a,k),land(b,k),land(b,l),land(a,l),c,.92+.09*Math.sin(j*5.1+ring*3+z));
    }
    // Regional relief and trees, positioned away from the six construction pads.
    for(let j=0;j<20;j++){
      const a=j*2.399+z,x=(.37+.025*art.hash(z,j))*Math.cos(a),y=(.18+.018*art.hash(z,j+40))*Math.sin(a),s=(.8+.36*art.hash(z,j+80))*(biome.rocky?1:.48+.65*cl.green/100);
      if(biome.rocky){peak(u,v,x,y,.038*s,(biome.kind==='tundra'?.029:.061)*s,art.floats(biome.shade),art.floats(biome.kind==='volcanic'?0xcf7352:biome.kind==='canyon'?biome.light:0xe1e7e5));}
      else if(biome.kind==='desert'){peak(u,v,x,y,.051*s,.024*s,art.floats(biome.base),art.floats(biome.light));}
      else{
        block(u,v,x,y,.010,.010,.025*s,[.30,.20,.11]);
        gem(u,v,x,y,.021*s,art.floats(biome.leaf),.023*s);
        if(['forest','taiga','aurora'].includes(biome.kind))gem(u,v,x,y,.015*s,art.floats(art.mix(biome.leaf,biome.light,.25)),.044*s);
      }
      counts.scenery++;
    }
    const nature=w.nature(z);
    if(nature.kind!=='Côte')for(let k=0;k<12;k++){
      const xx=-.35+.025*Math.sin(k*.65),yy=-.13+k*.024;
      const width=(.018+.035*nature.level/100)*(z!==4&&k>=4&&k<=7?1.8:1);
      block(u,v,xx,yy,width,.028,.002,art.floats(art.waterColor(nature)),.004);
    }
    markers.push({kind:'region',z,position:point(u,v,1.07)});
    for(let j=0;j<6;j++){
      const i=z*6+j,[a,b]=siteAngles(i),plot=w.plots[i],project=w.project?.site===i;
      const pad=project?[.96,.57,.16]:[.38,.49,.42];
      block(a,b,0,0,.095,.080,.005,pad);
      markers.push({kind:'site',z,i,position:point(a,b,1.085)});
      if(!plot){if(project){for(const x of [-.036,.036])for(const y of [-.026,.026])block(a,b,x,y,.008,.008,.05,[.94,.65,.25]);}continue;}
      counts.buildings++;
      const h=.025+.018*Math.min(4,Math.log2(Math.max(1,plot.level)));
      if(plot.kind==='home'){block(a,b,0,0,.082,.073,.005,[.49,.47,.40]);block(a,b,0,0,.071,.062,h,[.79,.70,.53],.005);roof(a,b,0,0,.083,.073,.032,h+.005,[.72,.25,.20]);block(a,b,0,-.032,.016,.005,.019,[.19,.29,.31]);for(const x of [-.022,.022])block(a,b,x,-.033,.013,.005,.011,[1,.84,.42],.012);block(a,b,.026,.013,.012,.012,.023,[.42,.39,.39],h+.019);}
      else if(plot.kind==='garden'){for(let k=-1;k<=1;k++){block(a,b,.023*k,0,.016,.066,.008,[.40,.22,.13]);for(let n=-1;n<=1;n++)gem(a,b,.023*k,n*.021,.009,[.41,.80,.24],.009);}}
      else if(plot.kind==='tower'){block(a,b,0,0,.04,.04,h+.045,[.68,.71,.74]);block(a,b,0,0,.057,.057,.012,[.32,.45,.62],h+.043);gem(a,b,0,0,.026,[.45,.86,1],h+.055);}
      else {block(a,b,0,0,.062,.058,h,[.65,.51,.33]);roof(a,b,0,0,.07,.065,.024,h,[.34,.36,.42]);for(let k=0;k<4;k++){const angle=k*PI/2;block(a,b,.018*Math.cos(angle),-.033,.012,.009,.02,[.87,.81,.54],h+.015+.015*Math.sin(angle));}}
      if(project){for(const x of [-.04,.04])block(a,b,x,0,.006,.006,.085,[.99,.65,.16]);}
    }
    if(w.rail.mines[z]){roof(u,v,.21,-.26,.08,.06,.06,0,[.35,.30,.38]);block(u,v,.21,-.28,.025,.015,.023,[.12,.15,.19]);}
    const nests=w.nests[z]||[];
    for(let j=0;j<nests.length;j++){
      const resident=w.grimli(z,j),x=-.12+j*.048,y=-.015+(j%2)*.025;
      gem(u,v,x,y,resident.stage==='Œuf'?.009:.014,resident.stage==='Œuf'?[.99,.88,.63]:[.86,.68,.98]);
      if(resident.stage!=='Œuf')counts.residents++;
    }
    const guardian=w.guardian(z);
    if(guardian.active){const x=-.12+guardian.target*.048,y=-.06;
      gem(u,v,x,y,.016,[1,.87,.45],.04);
      for(const d of [-1,1])gem(u,v,x+d*.018,y,.012,[1,.98,.90],.035);
    }
    if(w.rail.end&&z<=w.rail.end)block(u,v,0,-.055,.10,.045,.025,[.52,.68,.80]);
  }
  const route=(a,b,works,road=false)=>{
    const A=point(...centers[a]),B=point(...centers[b]),axis=norm(cross(A,B)),angle=Math.acos(clamp(dot(A,B),-1,1));
    const at=(t,offset)=>mul(norm(add(add(mul(A,Math.sin((1-t)*angle)/Math.sin(angle)),mul(B,Math.sin(t*angle)/Math.sin(angle))),mul(axis,offset+(road?.034:0)))),road?1.029:1.027);
    const N=48;
    for(let j=0;j<N;j++){
      if(works&&j%4>=2)continue;
      const a=j/N,b=(j+1)/N;
      quad(at(a,-.016),at(b,-.016),at(b,.016),at(a,.016),road?[.72,.51,.28]:works?[.9,.48,.14]:[.16,.20,.24]);
      if(road){if(j%3===0)quad(at(a,-.002),at(b,-.002),at(b,.002),at(a,.002),[.98,.85,.58]);}
      else for(const k of [-.009,.009])quad(at(a,k-.002),at(b,k-.002),at(b,k+.002),at(a,k+.002),[.89,.79,.52]);
    }
    if(road)counts.roads++;else if(!works)counts.tracks++;
  };
  for(const [a,b] of w.civicRoads())route(a,b,false,true);
  const end=clamp(w.rail.end,0,7);
  for(let z=1;z<=end;z++)route(z-1,z,false);
  if(w.rail.loop&&end===7)route(7,0,false);
  else if(w.rail.build>0)route(end,(end+1)%8,true);
  if(end){const [a,b]=centers[w.rail.station];block(a,b,0,0,.064,.026,.029,[.98,.45,.16],.025);markers.push({kind:'train',z:w.rail.station,position:surface(a,b,0,0,1.09)});}
  for(let i=0;i<2;i++){
    if(i&&!companionEnabled)continue;
    const pos=w.pos[i],z=w.zones[i],[a,b]=pos>=0&&pos<w.mapSize?siteAngles(pos):centers[z];
    gem(a,b,.035*(i?1:-1),-.025,.023,i?[.89,.49,.98]:[.19,1,.80],.043);
    markers.push({kind:i?'nova':'gizmo',z,position:surface(a,b,.035*(i?1:-1),-.025,1.11)});
  }
  return {vertices:new Float32Array(data),markers,counts};
}
function create(canvas){
  const gl=canvas.getContext('webgl',{antialias:true,alpha:false,depth:true,preserveDrawingBuffer:true});
  if(!gl)throw Error('WebGL indisponible');
  const make=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
  const vert=make(gl.VERTEX_SHADER,'attribute vec3 pos;attribute vec3 color;uniform vec3 eye,right,up,forward;uniform float scale,aspect;varying vec3 vColor,vPos;varying float rim;void main(){vec3 q=pos-eye;float d=dot(q,forward);gl_Position=vec4(dot(q,right)*scale/aspect,dot(q,up)*scale,1.005*d-.0501,d);vec3 n=normalize(pos);float l=max(0.,dot(n,normalize(vec3(-.5,.8,1.))));vColor=color*(.50+.50*l);vPos=pos;rim=pow(1.-clamp(dot(n,normalize(eye-pos)),0.,1.),3.); }');
  const frag=make(gl.FRAGMENT_SHADER,'precision mediump float;varying vec3 vColor,vPos;varying float rim;void main(){vec3 col=vColor;float wave=sin(vPos.x*73.+vPos.z*41.)*sin(vPos.y*87.-vPos.x*33.);if(length(vPos)<1.0015){col+=vec3(.012,.036,.048)*wave;}col=mix(col,vec3(.31,.59,.78),rim*.20);gl_FragColor=vec4(clamp(col,0.,1.),1.);}');
  const program=gl.createProgram();gl.attachShader(program,vert);gl.attachShader(program,frag);gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  for(const [name,offset] of [['pos',0],['color',12]]){const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,3,gl.FLOAT,false,24,offset);}
  const uniforms=Object.fromEntries(['eye','right','up','forward','scale','aspect'].map(k=>[k,gl.getUniformLocation(program,k)]));
  gl.enable(gl.DEPTH_TEST);gl.clearColor(.024,.044,.084,1);
  let current=null;
  return {setWorld(w,enabled){current=mesh(w,enabled);gl.bufferData(gl.ARRAY_BUFFER,current.vertices,gl.STATIC_DRAW);return current;},render(c){if(!current)return;gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);for(const k of ['eye','right','up','forward'])gl.uniform3fv(uniforms[k],c[k]);for(const k of ['scale','aspect'])gl.uniform1f(uniforms[k],c[k]);gl.drawArrays(gl.TRIANGLES,0,current.vertices.length/6);},get info(){return current;}};
}
return {centers,siteAngles,point,camera,project,mesh,create};
});
