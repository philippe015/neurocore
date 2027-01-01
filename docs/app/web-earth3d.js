/* Perspective 3D locale des données OSM, sans tuiles ni WebGL. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.NeuroCoreEarth3D=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const rad=Math.PI/180,clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
function local(origin,p){let d=p.lon-origin.lon;d=((d+540)%360)-180;return [d*111195*Math.cos(origin.lat*rad),0,(p.lat-origin.lat)*111195];}
function height(f){if(Number.isFinite(f.height)&&f.height>0)return clamp(f.height,2,160);if(Number.isFinite(f.levels)&&f.levels>0)return clamp(f.levels*3,2,160);return f.kind==='garage'||f.kind==='shed'?3:7;}
function scene(graph,origin){
 const node=new Map([...graph.nodes].map(([id,p])=>[id,local(origin,p)])),objects=[],roads=[];
 for(const f of graph.features){
  if(f.pts.length<3||f.pts.length>800)continue;
  const stride=Math.max(1,Math.ceil(f.pts.length/96)),pts=f.pts.filter((_,i)=>i%stride===0).map(p=>local(origin,p)),center=local(origin,f.center);
  if(pts.length>3&&Math.hypot(pts[0][0]-pts.at(-1)[0],pts[0][2]-pts.at(-1)[2])<.001)pts.pop();
  if(pts.length<3)continue;
  objects.push({pts,center,height:f.type==='bâtiment'?height(f):0,estimated:f.type==='bâtiment'&&!Number.isFinite(f.height)&&!Number.isFinite(f.levels),name:f.name||f.kind});
 }
 for(const path of graph.roads)for(let i=1;i<path.length;i++){
  const a=local(origin,path[i-1]),b=local(origin,path[i]);const d=Math.hypot(b[0]-a[0],b[2]-a[2]);if(d<.1||d>1000)continue;
  const x=(b[2]-a[2])/d*1.35,z=-(b[0]-a[0])/d*1.35;
  roads.push({center:[(a[0]+b[0])/2,0,(a[2]+b[2])/2],radius:d/2,pts:[[a[0]+x,.03,a[2]+z],[b[0]+x,.03,b[2]+z],[b[0]-x,.03,b[2]-z],[a[0]-x,.03,a[2]-z]]});
 }
 return {node,objects,roads};
}
function camera(at,yaw,pitch,mode,zoom=1){
 const s=Math.sin(yaw),c=Math.cos(yaw),p=Math.sin(pitch),q=Math.cos(pitch);
 const forward=[s*q,p,c*q],right=[c,0,-s],up=[-s*p,q,-c*p];
 const eye=mode==='eyes'?[at[0],1.25,at[2]]:[at[0]-s*q*105,1.25-p*105,at[2]-c*q*105];
 return {eye,forward,right,up,fov:clamp(70/zoom,38,100)*rad};
}
function cameraPoint(v,c){const p=sub(v,c.eye);return [dot(p,c.right),dot(p,c.up),dot(p,c.forward)];}
function clipNear(poly,near=.35){
 const out=[];for(let i=0;i<poly.length;i++){
  const a=poly[i],b=poly[(i+1)%poly.length],ina=a[2]>=near,inb=b[2]>=near;
  if(ina)out.push(a);if(ina!==inb){const t=(near-a[2])/(b[2]-a[2]);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,near]);}
 }return out;
}
function project(v,c,w,h){const p=cameraPoint(v,c);if(p[2]<.35)return null;const f=h/(2*Math.tan(c.fov/2));return {x:w/2+p[0]*f/p[2],y:h/2-p[1]*f/p[2],z:p[2]};}
function screenPoly(pts,c,w,h){const clipped=clipNear(pts.map(p=>cameraPoint(p,c)));if(clipped.length<3)return null;const f=h/(2*Math.tan(c.fov/2));const xy=clipped.map(p=>[w/2+p[0]*f/p[2],h/2-p[1]*f/p[2]]);if(xy.every(p=>p[0]<0)||xy.every(p=>p[0]>w)||xy.every(p=>p[1]<0)||xy.every(p=>p[1]>h))return null;return {xy,depth:clipped.reduce((s,p)=>s+p[2],0)/clipped.length};}
function pose(mesh,a,now){const to=mesh.node.get(a.node),from=mesh.node.get(a.previous)||to;if(!to)return null;const t=a.movedAt==null?1:clamp((now-a.movedAt)/1350,0,1);const yaw=from===to?(a.heading??0):Math.atan2(to[0]-from[0],to[2]-from[2]);return {at:from.map((v,i)=>v+(to[i]-v)*t),yaw};}
function draw(ctx,mesh,agents,options){
 const {width:w,height:h,mode,selected,offset,pitch,zoom,now}=options;
 const poses=agents.map(a=>pose(mesh,a,now));const focus=poses[selected];if(!focus)return {faces:0,buildings:0};
 const c=camera(focus.at,focus.yaw+offset,pitch,mode,zoom);
 const horizon=h/2+Math.tan(pitch)*h/(2*Math.tan(c.fov/2));
 const sky=ctx.createLinearGradient(0,0,0,h);sky.addColorStop(0,'#5489a9');sky.addColorStop(1,'#d7e8eb');ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
 ctx.fillStyle='#748b71';ctx.fillRect(0,clamp(horizon,0,h),w,h-clamp(horizon,0,h));
 const range=mode==='eyes'?230:430,near=(obj)=>Math.hypot(obj.center[0]-focus.at[0],obj.center[2]-focus.at[2]);
 const faces=[],ground=[],objects=mesh.objects.filter(o=>near(o)<range).sort((a,b)=>near(a)-near(b)).slice(0,220);
 const colony=mesh.colony;
 let buildings=0;
 function add(target,pts,color,stroke){const p=screenPoly(pts,c,w,h);if(p)target.push({...p,color,stroke});}
 for(const o of objects){
  if(!o.height){add(ground,o.pts,'#426d52','#577b60');continue;}
  buildings++;
  const top=o.pts.map(v=>[v[0],o.height,v[2]]);
  add(faces,top,'#c5b7a4','#a3907b');
  for(let i=0;i<o.pts.length;i++){let j=(i+1)%o.pts.length;add(faces,[o.pts[i],o.pts[j],top[j],top[i]],['#b19b87','#9b8c81','#cfbdab','#817b75'][i%4],'#887c71');}
 }
 for(const r of mesh.roads.filter(r=>near(r)<range+r.radius).sort((a,b)=>near(a)-near(b)).slice(0,650))add(ground,r.pts,'#adb5b8','#d0d5d4');
 if(colony){
  const palette={home:'#48c2a0',garden:'#69c36b',mill:'#edb565',tower:'#a99bef'};
  for(const [a,b] of colony.rails){const dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz)||1,x=dz/d*.65,z=-dx/d*.65;
   add(ground,[[a.x+x,.06,a.z+z],[b.x+x,.06,b.z+z],[b.x-x,.06,b.z-z],[a.x-x,.06,a.z-z]],'#8859a8','#d3a6f2');}
  for(const p of colony.plots){
   if(Math.hypot(p.x-focus.at[0],p.z-focus.at[2])>range)continue;
   const square=(r,y)=>[[p.x-r,y,p.z-r],[p.x+r,y,p.z-r],[p.x+r,y,p.z+r],[p.x-r,y,p.z+r]];
   add(ground,square(4.5,.075),p.project?'#bb8a4c':'#304a54',p.project?'#facc70':'#6aabb0');
   if(!p.kind)continue;
   const color=palette[p.kind]||'#e4b575',h=p.kind==='garden'?.45:Math.min(16,3+Math.log2(1+p.level)*1.5+(p.kind==='tower'?4:0)),lo=square(3.2,.08),hi=square(3.2,h);
   add(faces,hi,color,'#233c42');
   for(let j=0;j<4;j++)add(faces,[lo[j],lo[(j+1)%4],hi[(j+1)%4],hi[j]],color,'#31454b');
   buildings++;
  }
 }
 function paint(list){list.sort((a,b)=>b.depth-a.depth);for(const face of list){ctx.beginPath();face.xy.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fillStyle=face.color;ctx.fill();if(face.stroke){ctx.strokeStyle=face.stroke;ctx.lineWidth=.65;ctx.stroke();}}}
 paint(ground);
 // Silhouettes des personnages intégrées au tri par profondeur : pas d'affichage à travers les murs.
 for(let i=0;i<poses.length;i++){const p=poses[i];if(!p||(mode==='eyes'&&i===selected))continue;const a=p.at,dx=c.right[0]*.45,dz=c.right[2]*.45;const [x,,z]=a;
  const color=i?'#f2a4d5':'#59d9a8';
  add(faces,[[x-dx,.15,z-dz],[x+dx,.15,z+dz],[x+dx,1.2,z+dz],[x-dx,1.2,z-dz]],color,'#234047');
  add(faces,[[x-dx*.75,1.17,z-dz*.75],[x+dx*.75,1.17,z+dz*.75],[x+dx*.75,1.78,z+dz*.75],[x-dx*.75,1.78,z-dz*.75]],color,'#234047');
 }
 if(colony){
  for(const r of [...colony.residents,...colony.guardians]){
   if(Math.hypot(r.x-focus.at[0],r.z-focus.at[2])>range)continue;
   const angel=r.active===true,egg=r.stage==='Œuf',h=angel?1.7:egg?.38:r.stage==='Petit'?.85:1.35;
   const dx=c.right[0]*(egg?.25:.38),dz=c.right[2]*(egg?.25:.38),y=angel?.7:.08,x=r.x,z=r.z;
   add(faces,[[x-dx,y,z-dz],[x+dx,y,z+dz],[x+dx,y+h,z+dz],[x-dx,y+h,z-dz]],angel?'#fff5b0':egg?'#f5e1a4':'#c6a9ec','#443d58');
  }
 }
 paint(faces);
 if(mode==='eyes'){ctx.strokeStyle='rgba(255,255,255,.7)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(w/2-5,h/2);ctx.lineTo(w/2+5,h/2);ctx.moveTo(w/2,h/2-5);ctx.lineTo(w/2,h/2+5);ctx.stroke();}
 return {faces:faces.length+ground.length,buildings};
}
return {local,height,scene,camera,cameraPoint,clipNear,project,screenPoly,pose,draw};
});
