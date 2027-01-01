/* NeuroCore · procedural scenery, purely visual. No external assets or simulation writes. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.NeuroCoreWorldArt=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const palettes=[
 ['meadow',0x69a76a,0x346d53,0x9aca78,0xc6b185,0x2d8363],
 ['forest',0x387d53,0x184f42,0x91b279,0x927c59,0x267253],
 ['lagoon',0x75b7a0,0x2d847a,0xd4e7a3,0xe7d1a2,0x348b76],
 ['alpine',0x86958b,0x566976,0xc5cfc4,0xb6aaa0,0x566f59],
 ['river',0x66ad75,0x327969,0xb6cf87,0xb5ab77,0x368569],
 ['desert',0xd3a361,0x9b6946,0xf2ce84,0xe6bf82,0x798753],
 ['cliff',0x8b849b,0x55546d,0xb8a5ae,0xa99999,0x557b6e],
 ['aurora',0x6e9a83,0x3c696c,0xa8d4a9,0xa8b5a2,0x4d9586],
 ['taiga',0x638d79,0x385d58,0xb4c6a9,0xb2b5a3,0x426e5f],
 ['canyon',0xc08255,0x91503e,0xe7b27c,0xcaa174,0x8d875d],
 ['marsh',0x789f61,0x416e49,0xaed079,0x9ba578,0x4d8c59],
 ['islands',0x73b79a,0x368978,0xcddf97,0xe3c88e,0x419c76],
 ['tundra',0xa8b6b5,0x6c8289,0xd7e2db,0xb7c7c7,0x859e88],
 ['savanna',0xb7a45e,0x7d7548,0xe0c77b,0xc9ac73,0x768d52],
 ['valley',0x82b46b,0x44784b,0xc9df8d,0xbbbd8a,0x4c985d],
 ['volcanic',0x806573,0x4f414e,0xbd9290,0x9a8580,0x786355]
];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const rgb=c=>[c>>16&255,c>>8&255,c&255];
const floats=c=>rgb(c).map(n=>n/255);
const mix=(a,b,t)=>rgb(a).map((v,i)=>Math.round(v+(rgb(b)[i]-v)*clamp(t,0,1))).reduce((n,v)=>(n<<8)|v,0);
const css=c=>'#'+c.toString(16).padStart(6,'0');
function hash(z,k){let x=(Math.imul(z+1,0x9e3779b1)^Math.imul(k+1,0x85ebca6b))>>>0;x=Math.imul(x^(x>>>16),0x7feb352d);x=Math.imul(x^(x>>>15),0x846ca68b);return ((x^(x>>>16))>>>0)/4294967296;}
function biome(z,c={}){
 const [kind,base,shade,light,shore,leaf]=palettes[z]||palettes[0];
 const snow=Number(c.snow)>=15,dry=Number(c.green)<32,fall=c.season==='Automne';
 return {kind,base:snow?mix(base,0xe4eff1,.8):dry?mix(base,0xdeaf70,.45):fall?mix(base,0xc98e59,.25):base,
 shade:snow?mix(shade,0x9fbcc9,.6):shade,light:snow?0xf7fbf9:light,shore,
 leaf:snow?0xd4e8e7:fall?mix(leaf,0xe6a24f,.6):dry?mix(leaf,0xbcaa62,.5):leaf,
 rocky:['alpine','cliff','canyon','volcanic','tundra'].includes(kind),water:['lagoon','river','marsh','islands'].includes(kind),
 sparse:['desert','tundra','canyon','volcanic'].includes(kind)};
}
function mapSurface(ctx,edge,z,c,dark){
 const b=biome(z,c);ctx.save();ctx.beginPath();
 edge.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.clip();
 const gradient=ctx.createLinearGradient(90,95,510,420);gradient.addColorStop(0,css(mix(b.light,b.base,.45)));gradient.addColorStop(.52,css(b.base));gradient.addColorStop(1,css(b.shade));
 ctx.fillStyle=gradient;ctx.fillRect(0,80,600,350);
 // Contour-like bands, subtle soil detail, all clipped to the land.
 for(let i=0;i<38;i++){
  const x=45+hash(z,i*3)*510,y=100+hash(z,i*3+1)*310,r=12+hash(z,i*3+2)*48;
  ctx.fillStyle=css(i%2?b.light:b.shade);ctx.globalAlpha=.07+(i%3)*.035;
  ctx.beginPath();ctx.ellipse(x,y,r,r*.44,0,0,Math.PI*2);ctx.fill();
 }
 ctx.globalAlpha=.23;ctx.strokeStyle=css(b.shore);ctx.lineWidth=1.1;
 for(let k=0;k<8;k++){ctx.beginPath();const y=108+k*44;for(let x=0;x<=600;x+=12){const yy=y+10*Math.sin(x/54+k+z)+4*Math.cos(x/23+k);if(!x)ctx.moveTo(x,yy);else ctx.lineTo(x,yy);}ctx.stroke();}
 ctx.globalAlpha=1;
 ctx.beginPath();edge.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.strokeStyle=css(b.shore);ctx.lineWidth=9;ctx.stroke();
 if(dark){ctx.fillStyle='#06133148';ctx.fillRect(0,80,600,350);}
 ctx.restore();return b;
}
// Shared moving representatives, not one mesh per animal. Stable paths, bounded counts.
function wildlife(zone,n,t=0){
 const animals=[];
 for(const [kind,count,cap] of [['bird',n.birds,4],['grazer',n.grazers,4],['fish',n.fish,3]]){
  const shown=Math.min(cap,Math.ceil(count/4));
  for(let j=0;j<shown;j++){
   const k=j+(kind==='bird'?100:kind==='fish'?200:300),a=hash(zone,k)*Math.PI*2+t*(kind==='bird'?.24:.12);
   animals.push({kind,x:kind==='fish'?-14+.57*Math.sin(a):18*Math.cos(a),
    z:kind==='fish'?9*Math.sin(a):16*Math.sin(a),
    y:kind==='bird'?4+hash(zone,k+1)*3:kind==='fish'?.08:0,wing:Math.sin(t*7+j)});
  }
 }
 return animals;
}
function waterColor(n){return n.frozen?0xc2e8ef:mix(0x5ca7a5,0x236eab,n.level/100);}
return {biome,hash,rgb,floats,mix,css,mapSurface,wildlife,waterColor};
});
