/* Une seule civilisation, une seconde implantation cartographique locale.
 * La carte OSM est un territoire virtuel : aucune écriture sur les données publiques. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.NeuroCoreEarthColony=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const kinds={home:'Refuge',garden:'Jardin',mill:'Atelier',tower:'Observatoire'};
const colors={home:'#48c2a0',garden:'#69c36b',mill:'#edb565',tower:'#a99bef'};
const valid=p=>p&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=85&&Math.abs(p.lon)<=180;
function layout(graph,origin,count=96){
 if(!valid(origin)||!graph.nodes.size||count!==96)throw Error('Territoire invalide');
 const cos=Math.cos(origin.lat*Math.PI/180),met=p=>[(((p.lon-origin.lon+540)%360)-180)*111195*cos,(p.lat-origin.lat)*111195],geo=(x,z)=>({lat:origin.lat+z/111195,lon:((origin.lon+x/(111195*cos)+540)%360)-180});
 // Échantillonnage spatial déterministe : le secteur Village est proche du point de départ.
 const nodes=[...graph.nodes].filter(([id])=>graph.edges.get(id)?.size).map(([id,p])=>{const [x,z]=met(p);return {id,x,z};});
 nodes.sort((a,b)=>a.x*a.x+a.z*a.z-(b.x*b.x+b.z*b.z)||a.id-b.id);
 if(!nodes.length)throw Error('Aucun chemin pour implanter la civilisation');
 const anchors=[nodes[0]],distance=nodes.map(n=>(n.x-nodes[0].x)**2+(n.z-nodes[0].z)**2);
 for(let i=1;i<16;i++){
  let best=0;for(let j=1;j<nodes.length;j++)if(distance[j]>distance[best])best=j;
  const n=nodes[best];anchors.push(n);for(let j=0;j<nodes.length;j++)distance[j]=Math.min(distance[j],(nodes[j].x-n.x)**2+(nodes[j].z-n.z)**2);
 }
 const placed=[];
 for(let z=0;z<16;z++)for(let k=0;k<6;k++){
  const a=anchors[z],angle=k*Math.PI/3+z*.13;let r=12,x=a.x+Math.cos(angle)*r,y=a.z+Math.sin(angle)*r;
  while(placed.some(p=>(p.x-x)**2+(p.z-y)**2<81)){r+=9;x=a.x+Math.cos(angle)*r;y=a.z+Math.sin(angle)*r;}
  const p=geo(x,y);placed.push({...p,x,z:y,id:'colony:'+placed.length,anchor:a.id});
 }
 return {origin,plots:placed};
}
function snapshot(w,land){
 const plots=land.plots.map((p,i)=>{const a=w.plots[i];return {...p,i,kind:a?.kind||null,level:a?.level||0,project:w.project?.site===i,projectKind:w.project?.site===i?w.project.kind:null};});
 const residents=[],guardians=[];
 for(let z=0;z<Math.min(16,w.nests.length);z++){
  for(let k=0;k<w.nests[z].length;k++){
   const r=w.grimli(z,k),p=plots[z*6+k%6];residents.push({...r,site:p.i,lat:p.lat,lon:p.lon,x:p.x+2.7,z:p.z+2.7});
  }
  const g=w.guardian(z);if(g.active){const p=plots[z*6+(g.target??0)%6];guardians.push({...g,x:p.x-2.7,z:p.z-2.7,lat:p.lat,lon:p.lon});}
 }
 const actors=[0,1].map(i=>{const n=w.pos[i],site=Number.isInteger(n)&&n>=0&&n<plots.length?n:Math.min(15,Math.max(0,w.zones[i]||0))*6;return {site,node:plots[site].id};});
 const rails=[];for(let z=0;z<Math.min(15,w.rail?.end||0);z++)rails.push([plots[z*6],plots[(z+1)*6]]);if(w.rail?.loop&&w.rail.end>0)rails.push([plots[w.rail.end*6],plots[0]]);
 return {plots,residents,guardians,actors,rails,turn:w.turn,wood:w.wood,gems:w.gems,food:w.food,eggs:w.population().eggs,people:w.population().residents,buildings:plots.filter(p=>p.kind).length};
}
function db(){
 return new Promise((ok,no)=>{const r=indexedDB.open('ncEarthColony184',1);r.onupgradeneeded=()=>r.result.createObjectStore('territory');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error||Error('Stockage indisponible'));r.onblocked=()=>no(Error('Stockage occupé'));});
}
async function store(record){
 const d=await db();try{await new Promise((ok,no)=>{const t=d.transaction('territory','readwrite');t.objectStore('territory').put(record,'active');t.oncomplete=ok;t.onerror=()=>no(t.error||Error('Sauvegarde impossible'));t.onabort=()=>no(t.error||Error('Sauvegarde annulée'));});}finally{d.close();}
}
async function restore(){
 const d=await db();try{return await new Promise((ok,no)=>{const r=d.transaction('territory','readonly').objectStore('territory').get('active');r.onsuccess=()=>ok(r.result||null);r.onerror=()=>no(r.error||Error('Lecture impossible'));});}finally{d.close();}
}
return {layout,snapshot,store,restore,kinds,colors};
});
