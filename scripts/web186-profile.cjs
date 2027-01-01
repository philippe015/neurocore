'use strict';
const patches={
  "index.html": [
    [
      "<script src=\"immersion.js\"></script>",
      "<script src=\"web-world-art.js\"></script>\n<script src=\"immersion.js\"></script>"
    ],
    [
      "    poly(terrainColors[zone],...edge.flatMap(([x,y])=>[300+(x-300)*.94,240+(y-240)*.94]));\n    if(snowy||dry||autumn)poly(snowy?'#e1f6ffe0':dry?'#e19d4b99':'#e6853644',...edge.flat());\n    if(dark)poly('#07163465',...edge.flat());",
      "    const art=window.NeuroCoreWorldArt;\n    const biome=art.mapSurface(ctx,edge,zone,local,dark);\n    if(ctx.canvas.dataset)ctx.canvas.dataset.biome=biome.kind;"
    ],
    [
      "    function pine(x,y,h){\n      oval(x,y,h*.33,h*.1,'#072c3a88');",
      "    function pine(x,y,h){\n      oval(x,y,h*.33,h*.1,'#072c3a88');\n      if(['desert','savanna','canyon','volcanic'].includes(biome.kind)){\n        const leaf=art.css(biome.leaf);\n        line(x,y,x-5,y-h*.65,'#80573b',h*.075);\n        line(x-4,y-h*.32,x-h*.25,y-h*.56,'#80573b',h*.045);\n        oval(x-h*.18,y-h*.61,h*.23,h*.10,leaf);\n        oval(x+3,y-h*.68,h*.29,h*.13,leaf);\n        oval(x-2,y-h*.73,h*.22,h*.075,art.css(art.mix(biome.leaf,biome.light,.35)));\n        return;\n      }\n      if(['lagoon','river','marsh','islands','valley'].includes(biome.kind)&&!snowy){\n        line(x,y,x,y-h*.52,'#68523e',h*.09);\n        const leaf=art.css(biome.leaf);\n        oval(x-10,y-h*.57,h*.28,h*.24,leaf);oval(x+11,y-h*.59,h*.29,h*.22,leaf);\n        oval(x,y-h*.77,h*.28,h*.22,art.css(art.mix(biome.leaf,biome.light,.30)));\n        return;\n      }"
    ],
    [
      "    if(!zone)for(const [x,y] of sites.slice(0,8)){",
      "    // Village paths are visible in developed regions too; geometry and hit targets remain unchanged.\n    if(!zone||w.plots.slice(start,start+6).some(Boolean))for(const [x,y] of sites.slice(0,8)){"
    ],
    [
      "      line(300,246,x,y,'#184e54',18);line(300,246,x,y,'#77aea0',12);",
      "      line(300,246,x,y,'#213b3d88',19);line(300,246,x,y,art.css(art.mix(biome.shore,biome.light,.22)),12);"
    ],
    [
      "      if(!p){\n        label(active?",
      "      if(p&&!view){\n        // Ground-level trim adds depth without hiding construction controls.\n        for(let j=0;j<5;j++)oval(-33+j*16,17,5,2,'#acb8a5');\n      }\n      if(!p){\n        label(active?"
    ]
  ],
  "world3d.js": [
    [
      "const PI=Math.PI,TAU=PI*2,clamp=",
      "const art=typeof module==='object'&&module.exports?require('./web-world-art.js'):globalThis.NeuroCoreWorldArt;\nconst PI=Math.PI,TAU=PI*2,clamp="
    ],
    [
      "const data=[],markers=[],counts={buildings:0,tracks:0,sites:w.mapSize,residents:0};",
      "const data=[],markers=[],counts={buildings:0,tracks:0,sites:w.mapSize,residents:0,scenery:0};"
    ],
    [
      "  for(let z=0;z<centers.length;z++){\n    const [u,v]=centers[z],cl=w.climate(z),color=palette[z];",
      "  function peak(u,v,x,y,r,h,stone,cap){\n    const lower=Array.from({length:7},(_,k)=>local(u,v,x+r*Math.cos(k*TAU/7),y+r*Math.sin(k*TAU/7),.005));\n    const middle=Array.from({length:7},(_,k)=>local(u,v,x+r*.35*Math.cos(k*TAU/7),y+r*.35*Math.sin(k*TAU/7),h*.65));\n    const tip=local(u,v,x+r*.12,y-r*.08,h);\n    lower.forEach((a,k)=>{quad(a,lower[(k+1)%7],middle[(k+1)%7],middle[k],stone,.74+.25*Math.sin(k+.9)**2);tri(middle[k],middle[(k+1)%7],tip,cap,.85+.15*Math.cos(k));});\n  }\n  for(let z=0;z<centers.length;z++){\n    const [u,v]=centers[z],cl=w.climate(z),biome=art.biome(z,cl),color=art.floats(biome.base);"
    ],
    [
      "      const h=.004+.009*(1-k)+((z===3||z===6)?.019*Math.pow(Math.sin(a*3+z),2)*(1-k):0);",
      "      const h=k>1?.0015:.003+.009*(1-k)+.0035*Math.sin(5*a+z)**2*k*(1-k)+(biome.rocky?.004*Math.sin(3*a+z)**2*(1-k):0);"
    ],
    [
      "    for(let ring=0;ring<6;ring++)for(let j=0;j<48;j++){\n      const a=j*TAU/48,b=(j+1)*TAU/48,k=ring/6,l=(ring+1)/6;\n      const noise=.92+.09*Math.sin(j*5.1+ring*3+z);\n      const c=ring===5?[.71,.63,.39]:cl.snow>=15?[.79,.86,.88]:cl.green<30?color.map((x,i)=>x*.6+[.23,.14,.06][i]):color;\n      quad(land(a,k),land(b,k),land(b,l),land(a,l),c,noise);\n    }",
      "    for(let j=0;j<56;j++){\n      const a=j*TAU/56,b=(j+1)*TAU/56;\n      quad(land(a,1),land(b,1),land(b,1.08),land(a,1.08),art.floats(0x398d9b),.92+.08*Math.sin(j+z));\n    }\n    for(let ring=0;ring<7;ring++)for(let j=0;j<56;j++){\n      const a=j*TAU/56,b=(j+1)*TAU/56,k=ring/7,l=(ring+1)/7;\n      const noise=art.hash(z,ring*56+j);\n      const c=ring===6?art.floats(biome.shore):art.floats(art.mix(biome.base,noise>.5?biome.light:biome.shade,Math.abs(noise-.5)*.42));\n      quad(land(a,k),land(b,k),land(b,l),land(a,l),c,.92+.09*Math.sin(j*5.1+ring*3+z));\n    }"
    ],
    [
      "    for(let j=0;j<16;j++){\n      const a=j*2.399+z,x=.37*Math.cos(a),y=.18*Math.sin(a);\n      if(z===3||z===6){roof(u,v,x,y,.075,.055,.055,.009,[.56,.60,.66]);}\n      else if(z!==5){block(u,v,x,y,.012,.012,.034,[.30,.20,.11]);gem(u,v,x,y,.018,[.13,.45+.12*(cl.green/100),.25],.029);}\n      else gem(u,v,x,y,.014,[.83,.69,.38]);\n    }",
      "    for(let j=0;j<20;j++){\n      const a=j*2.399+z,x=(.37+.025*art.hash(z,j))*Math.cos(a),y=(.18+.018*art.hash(z,j+40))*Math.sin(a),s=.8+.36*art.hash(z,j+80);\n      if(biome.rocky){peak(u,v,x,y,.038*s,(biome.kind==='tundra'?.029:.061)*s,art.floats(biome.shade),art.floats(biome.kind==='volcanic'?0xcf7352:biome.kind==='canyon'?biome.light:0xe1e7e5));}\n      else if(biome.kind==='desert'){peak(u,v,x,y,.051*s,.024*s,art.floats(biome.base),art.floats(biome.light));}\n      else{\n        block(u,v,x,y,.010,.010,.025*s,[.30,.20,.11]);\n        gem(u,v,x,y,.021*s,art.floats(biome.leaf),.023*s);\n        if(['forest','taiga','aurora'].includes(biome.kind))gem(u,v,x,y,.015*s,art.floats(art.mix(biome.leaf,biome.light,.25)),.044*s);\n      }\n      counts.scenery++;\n    }\n    if(biome.water)for(let k=0;k<12;k++){\n      const xx=-.35+.025*Math.sin(k*.65),yy=-.13+k*.024;\n      block(u,v,xx,yy,.046,.026,.002,art.floats(0x55bec2),.004);\n    }"
    ],
    [
      "if(plot.kind==='home'){block(a,b,0,0,.071,.062,h,[.75,.64,.45]);roof(a,b,0,0,.083,.073,.032,h,[.72,.25,.20]);block(a,b,0,-.032,.016,.005,.019,[.19,.29,.31]);}",
      "if(plot.kind==='home'){block(a,b,0,0,.082,.073,.005,[.49,.47,.40]);block(a,b,0,0,.071,.062,h,[.79,.70,.53],.005);roof(a,b,0,0,.083,.073,.032,h+.005,[.72,.25,.20]);block(a,b,0,-.032,.016,.005,.019,[.19,.29,.31]);for(const x of [-.022,.022])block(a,b,x,-.033,.013,.005,.011,[1,.84,.42],.012);block(a,b,.026,.013,.012,.012,.023,[.42,.39,.39],h+.019);}"
    ],
    [
      "const vert=make(gl.VERTEX_SHADER,'attribute vec3 pos;attribute vec3 color;uniform vec3 eye,right,up,forward;uniform float scale,aspect;varying vec3 vColor;void main(){vec3 q=pos-eye;float d=dot(q,forward);gl_Position=vec4(dot(q,right)*scale/aspect,dot(q,up)*scale,1.005*d-.0501,d);float l=max(0.,dot(normalize(pos),normalize(vec3(-.5,.8,1.))));vColor=color*(.58+.42*l); }');\n  const frag=make(gl.FRAGMENT_SHADER,'precision mediump float;varying vec3 vColor;void main(){gl_FragColor=vec4(vColor,1.);}');",
      "const vert=make(gl.VERTEX_SHADER,'attribute vec3 pos;attribute vec3 color;uniform vec3 eye,right,up,forward;uniform float scale,aspect;varying vec3 vColor,vPos;varying float rim;void main(){vec3 q=pos-eye;float d=dot(q,forward);gl_Position=vec4(dot(q,right)*scale/aspect,dot(q,up)*scale,1.005*d-.0501,d);vec3 n=normalize(pos);float l=max(0.,dot(n,normalize(vec3(-.5,.8,1.))));vColor=color*(.50+.50*l);vPos=pos;rim=pow(1.-clamp(dot(n,normalize(eye-pos)),0.,1.),3.); }');\n  const frag=make(gl.FRAGMENT_SHADER,'precision mediump float;varying vec3 vColor,vPos;varying float rim;void main(){vec3 col=vColor;float wave=sin(vPos.x*73.+vPos.z*41.)*sin(vPos.y*87.-vPos.x*33.);if(length(vPos)<1.0015){col+=vec3(.012,.036,.048)*wave;}col=mix(col,vec3(.31,.59,.78),rim*.20);gl_FragColor=vec4(clamp(col,0.,1.),1.);}');"
    ],
    [
      "const tri=(a,b,c,color,light=1)=>{for(const p of [a,b,c])data.push(...p,...color.map(v=>clamp(v*light,0,1)));};",
      "const tri=(a,b,c,color,light=1)=>{const r=clamp(color[0]*light,0,1),g=clamp(color[1]*light,0,1),bl=clamp(color[2]*light,0,1);for(const p of [a,b,c])data.push(p[0],p[1],p[2],r,g,bl);};"
    ]
  ],
  "immersion.js": [
    [
      "    const local=w.climate(zone),snow=local.snow>=15,dry=local.green<32;\n    const leaf=foliage(local);\n    const earth=snow?0xd4e7ef:dry?0xd8ad68:[0x54af85,0x268567,0x5abab3,0x768997,0x4a9f79,0xe7b976,0x86859f,0x438d93,0x416d67,0xbb7657,0x529b67,0x388eaa,0xa4b4bd,0xad984c,0x65a855,0x875267][zone];",
      "    const local=w.climate(zone),snow=local.snow>=15,dry=local.green<32,art=window.NeuroCoreWorldArt,biome=art.biome(zone,local);\n    const leaf=biome.leaf,earth=biome.base;"
    ],
    [
      "    for(let j=0;j<26;j++){\n      const a=tau*j/26,h=6+(j*17%13)+(zone===3?6:0),x=42*sin(a),z=42*cos(a);\n      cone(x,0,z,12,h,j%2?0x465f88:0x6688a7,6);\n      cone(x,h*.68,z,3.92,h*.33,0xdcefff,6);\n    }\n    for(let j=0;j<48;j++){\n      const a=tau*j/48,r=22+j*11%13;\n      const x=r*sin(a),z=r*cos(a);\n      if(zone===5)cone(x,0,z,4,1+j%4,0xf1b969);\n      else pine(x,z,3+j%6,leaf);\n    }",
      "    for(let j=0;j<24;j++){\n      const a=tau*j/24,h=4+art.hash(zone,j)*7+(biome.rocky?9:0),x=(43+art.hash(zone,j+30)*5)*sin(a),z=(43+art.hash(zone,j+30)*5)*cos(a);\n      const stone=art.mix(biome.shade,0x54718b,.32);\n      cone(x,0,z,11,h,stone,7);\n      if(snow||biome.kind==='alpine')cone(x,h*.66,z,3.8,h*.34,0xe8f5f6,7);\n      else if(biome.kind==='volcanic')cone(x,h*.61,z,4.4,h*.39,0x9a5349,7);\n      else if(biome.kind==='canyon')cone(x,h*.45,z,6,h*.55,biome.light,6);\n      else cone(x,h*.45,z,5.5,h*.55,art.mix(biome.shade,biome.light,.25),7);\n    }\n    function tree(x,z,h){\n      if(biome.kind==='desert'||biome.kind==='savanna'){\n        box(x,0,z,.22,h*.76,.22,wood);oval(x,h*.82,z,h*.32,h*.15,h*.28,leaf,1,7,3);\n      }else if(biome.sparse){cone(x,0,z,h*.4,h*.5,art.mix(biome.shade,biome.light,.3),6);}\n      else if(['lagoon','river','marsh','islands','valley','meadow'].includes(biome.kind)){\n        box(x,0,z,.22,h*.63,.22,wood);\n        oval(x,h*.63,z,h*.27,h*.32,h*.28,leaf,1,7,3);\n        cone(x-h*.12,h*.58,z,h*.20,h*.38,art.mix(leaf,biome.light,.23),6);\n      }else pine(x,z,h,leaf);\n    }\n    for(let j=0;j<40;j++){\n      const a=tau*j/40,r=22+j*11%13;\n      const x=r*sin(a),z=r*cos(a),h=2.7+art.hash(zone,j+60)*4.1;\n      if(biome.kind==='desert'&&j%3!==0)cone(x,0,z,4,1+j%4,biome.light,7);\n      else tree(x,z,h);\n    }"
    ],
    [
      "    if(zone===2||zone===4)box(-14,.012,0,5,.019,33,0x379fce);",
      "    if(biome.water){\n      // A low, curved stream with coloured banks and shallow water; outside the walkable plot pads.\n      for(let j=0;j<20;j++){\n        const z=-17+j*1.7,next=z+1.7,x=-14+.42*sin(z*.23),u=-14+.42*sin(next*.23);\n        const strip=(r,y,col)=>face([x-r,y,z],[x+r,y,z],[u+r,y,next],[u-r,y,next],col,1);\n        strip(2.6,.010,biome.shore);strip(2.15,.016,0x57b8b2);strip(1.52,.022,0x227fa6);\n        if(j%2===0)box(x+.6*sin(t+j),.027,z,.64,.009,.08,0xa2e3e5,.9);\n      }\n    }"
    ],
    [
      "      cone(x,0,z,.12,.12+j%3*.055,j%3?0x80cc70:0xffd177,4);",
      "      if(biome.sparse)cone(x,0,z,.15,.08+j%3*.04,art.mix(biome.shade,biome.light,.45),5);\n      else cone(x,0,z,.12,.12+j%3*.055,j%3?leaf:biome.light,4);"
    ],
    [
      "    box(0,0,0,31,.025,1.65,0xd1ae79);\n    box(0,.008,0,1.65,.025,25,0xd1ae79);",
      "    box(0,0,0,31,.025,1.74,biome.shade);\n    box(0,.026,0,31,.012,1.46,biome.shore);\n    box(0,.008,0,1.74,.025,25,biome.shade);\n    box(0,.033,0,1.46,.012,25,biome.shore);\n    for(let j=-10;j<=10;j++){const pos=j*1.36;box(pos,.041,0,.66,.012,.90,art.mix(biome.shore,biome.light,.28));if(Math.abs(j)<9)box(0,.046,pos,.90,.012,.66,art.mix(biome.shore,biome.light,.28));}"
    ],
    [
      "      }else if(zone===1||zone===7)pine(x,z,3.5,leaf);",
      "      }else if(zone===1||zone===7)tree(x,z,3.5);"
    ],
    [
      "    for(let j=-1;j<=1;j++){pine(-15+j,1+j*.95,5-j,leaf);gem(15+j*.8,j===0?0:.05,1+j,3.1-Math.abs(j),j?0xb59dff:0x5bfaff)}",
      "    for(let j=-1;j<=1;j++){pine(-15+j,1+j*.95,5-j,leaf);gem(15+j*.8,j===0?0:.05,1+j,3.1-Math.abs(j),j?0xb59dff:0x5bfaff)}\n    for(let j=0;j<18;j++){const a=j*tau/18,x=18*sin(a),z=18*cos(a);if(!biome.sparse&&j%3===0)tree(x,z,2.1);else cone(x,0,z,.24,.14+j%3*.09,art.mix(biome.shade,biome.light,.5),5);}"
    ],
    [
      "    box(x,0,z,3,h,2.8,0xeeb577);",
      "    box(x,0,z,3.28,.13,3.05,0x737d80);\n    box(x,.13,z,3,h-.13,2.8,0xeeb577);"
    ],
    [
      "      box(x,h-.22,z+d*1.42,3.2,.2,.15,wood);",
      "      box(x,h-.22,z+d*1.42,3.2,.2,.15,wood);\n      box(x,h-.08,z+d*1.50,3.50,.095,.15,trim);\n      for(const q of [-1,1])box(x+q,.76,z+d*1.51,.71,.10,.20,trim);"
    ],
    [
      "    canvas.style.background=software.style.background=night?'linear-gradient(#080b29,#535388 55%,#253650)':'linear-gradient(#397ed6,#a8effb 46%,#ffefd1 66%)';",
      "    const weather=w.climate(a.zone).weather,dusk=w.turn%36>=20&&w.turn%36<24;\n    canvas.style.background=software.style.background=night?'linear-gradient(#06091f,#27365f 52%,#624d71 75%)':dusk?'linear-gradient(#263b72,#b77580 52%,#ffcc92 74%)':['Pluie','Neige'].includes(weather)?'linear-gradient(#647d9a,#bbcbd7 50%,#dde4e7 72%)':'linear-gradient(#2c72bb,#75c5e1 40%,#d1eff0 58%,#fff0c2 78%)';"
    ],
    [
      "    wrap.dataset.frames=String(++renderedFrames);",
      "    wrap.dataset.frames=String(++renderedFrames);\n    wrap.dataset.sceneryVertices=String(used/6);"
    ]
  ],
  "planet.js": [
    [
      "    path(contour(1.05),'#75eeef88',2,'#27b7bc');\n    path(contour(1),'#ffe3a3',3,colors[z]);\n    path(contour(.94),null,0,local.snow>=15?'#e5f7ffdf':local.green<32?'#e89b4799':local.season==='Automne'?'#ff8b4055':'#1834461f');",
      "    const art=window.NeuroCoreWorldArt,b=art.biome(z,local);\n    path(contour(1.09),'#82e4ec44',1,'#248f9e');\n    path(contour(1.035),'#c4f4e299',1.5,'#4fc0bc');\n    path(contour(1),art.css(b.shore),2.6,art.css(b.base));\n    path(contour(.88),null,0,art.css(art.mix(b.base,b.shade,.24)));\n    path(contour(.69),null,0,art.css(art.mix(b.base,b.light,.25)));\n    path(contour(.49),null,0,art.css(art.mix(b.base,b.light,.12)));"
    ],
    [
      "      if(z===3||z===6){\n        path([[x-s,y],[x,y-s*1.8],[x+s,y]],null,0,'#495879');\n        path([[x-s*.5,y-s],[x,y-s*1.8],[x+s*.5,y-s]],null,0,'#dae9fa');\n      }else if(z===0||z===1||z===7){",
      "      if(b.rocky||b.kind==='desert'){\n        path([[x-s,y],[x,y-s*1.8],[x+s,y]],null,0,art.css(b.shade));\n        path([[x,y-s*1.8],[x+s,y],[x+.3*s,y]],null,0,art.css(b.light));\n      }else if(!b.sparse){"
    ],
    [
      "        dot(x,y,s,'#12575c');dot(x-1,y-2,s*.69,z===7?'#d7adff':'#8adb81');",
      "        dot(x,y,s,art.css(b.shade));dot(x-1,y-2,s*.69,art.css(b.leaf));"
    ],
    [
      "    if(z===4||z===2)path(sample(32,a=>project(u+.47*(a/PI-1),v+.05*sin(3*a))),'#63efff',4);",
      "    if(b.water){const stream=sample(32,a=>project(u+.42*(a/PI-1),v+.04*sin(3*a)));path(stream,'#b4e5cf',5.5);path(stream,'#39a1c4',3.3);}"
    ]
  ]
};
module.exports=(file,s)=>{for(const [a,b] of patches[file]||[]){if(s.split(a).length!==2)throw Error('Profil 1.86.0 incompatible : '+a.slice(0,80));s=s.replace(a,()=>b);}return file==='index.html'?s.replaceAll('1.85.0','1.86.0'):s;};
