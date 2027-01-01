'use strict';
const assert=require('node:assert/strict');
const e=require('../../docs/app/web-earth.js'),r=require('../../docs/app/web-earth3d.js');
const p=(lat,lon)=>({lat,lon}),origin=p(48.82,2.46);
const g=e.parse({elements:[
{type:'way',id:10,tags:{highway:'footway'},nodes:[1,2],geometry:[origin,p(48.8202,2.46)]},
{type:'way',id:11,tags:{building:'house',height:'12.5 m'},nodes:[3,4,5,6,3],geometry:[p(48.8201,2.46005),p(48.8201,2.46015),p(48.8202,2.46015),p(48.8202,2.46005),p(48.8201,2.46005)]}
]});
const m=r.scene(g,origin);assert.equal(m.objects.length,1);assert.equal(m.objects[0].height,12.5);assert.equal(m.objects[0].pts.length,4);assert(!m.objects[0].estimated);
assert.equal(r.height({kind:'house',levels:3}),9);assert.equal(r.height({kind:'house'}),7);
const pos=r.pose(m,{node:2,previous:1,movedAt:0},675);assert(Math.abs(pos.at[2]-m.node.get(2)[2]/2)<.01);assert.equal(pos.yaw,0);
const eyes=r.camera([0,0,0],0,0,'eyes',1);assert.equal(eyes.eye[1],1.25);
const at=r.project([0,1.25,10],eyes,800,400);assert.equal(at.x,400);assert.equal(at.y,200);
assert(!r.project([0,1.25,-10],eyes,800,400));
assert(r.clipNear([[-1,-1,.1],[1,-1,2],[0,1,2]]).every(v=>v[2]>=.35));
let fills=0;
const ctx={createLinearGradient:()=>({addColorStop(){}}),fillRect(){},beginPath(){},lineTo(){},moveTo(){},closePath(){},fill(){fills++},stroke(){}};
for(const mode of ['eyes','3d']){
 const info=r.draw(ctx,m,[{node:1,heading:0},{node:2,heading:0}],{width:800,height:400,mode,selected:0,offset:0,pitch:mode==='eyes'?0:-.68,zoom:1,now:0});
 assert(info.faces>0);assert(info.buildings>0);
}
assert(fills>0);
console.log('Terre 3D : géométrie OSM, altitude, projection, clipping, marche, silhouettes et caméra OK');
