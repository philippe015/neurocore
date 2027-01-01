'use strict';
const patches={
  "neurocore.js": [
    [
      "      this.awayEnabled=o.awayEnabled!==false;",
      "      // Wildlife is independent of the neuronal RNG and does not consume player resources.\n      const eco=o.ecosystem||{};\n      this.ecosystem={lastDay:Number.isSafeInteger(eco.lastDay)?clamp(eco.lastDay,-1,Math.floor(this.turn/36)):-1,\n        regions:this.biomes.map((b,z)=>{\n          const target=this.natureTarget(z,b),row=eco.regions?.[z];\n          return Object.fromEntries(Object.keys(target).map(k=>[k,Number.isInteger(row?.[k])?int(row[k],24):target[k]]));\n        })};\n      this.awayEnabled=o.awayEnabled!==false;"
    ],
    [
      "      if(!this.turn)delete saved.biomes;",
      "      if(this.ecosystem.lastDay===-1)delete saved.ecosystem;\n      if(!this.turn)delete saved.biomes;"
    ],
    [
      "    advanceBiomes(){",
      "    natureTarget(z,b){\n      const waterZones=[2,4,10,11,14],wet=waterZones.includes(z);\n      const vegetation=clamp(b.green-b.snow*.55,0,100);\n      return {birds:clamp(Math.round(vegetation*.17+b.water*.05),0,24),\n        grazers:clamp(Math.round(vegetation*.14),0,24),\n        fish:wet?clamp(Math.round(b.water*.24),0,24):0};\n    }\n    nature(z){\n      const b=this.biomes[z],kind=({2:'Lagon',4:'Rivière',10:'Marais',11:'Lac côtier',14:'Lac'})[z]||'Côte';\n      return {...this.ecosystem.regions[z],kind,level:kind==='Côte'?100:b.water,\n        frozen:kind!=='Côte'&&b.snow>=25,vegetation:b.green};\n    }\n    advanceNature(){\n      const day=Math.floor(this.turn/36),eco=this.ecosystem;\n      if(eco.lastDay>=day)return;\n      eco.lastDay=day;\n      this.biomes.forEach((b,z)=>{\n        const target=this.natureTarget(z,b),r=eco.regions[z];\n        // Natural recruitment/migration and habitat losses are limited per simulated day.\n        for(const k of Object.keys(target))r[k]+=clamp(target[k]-r[k],-2,1);\n      });\n    }\n    advanceBiomes(){"
    ],
    [
      "        b.green+=clamp(target-b.green,-2,3);\n      }\n    }",
      "        b.green+=clamp(target-b.green,-2,3);\n      }\n      this.advanceNature();\n    }"
    ]
  ],
  "index.html": [
    [
      "    if(zone===2||zone===5)for(let i=0;i<3;i++)oval(300,387-i*4,87-i*6,16-i*2,['#edcf92','#80e6ce','#269cb5'][i]);\n    if(zone===4)for(let i=0;i<95;i++)oval(242+21*sin(i*.08),110+i*2.85,10,5,'#57dff2');",
      "    const nature=w.nature(zone),water=art.css(art.waterColor(nature)),width=5+nature.level*.10;\n    if(nature.kind!=='Côte'){\n      for(let j=0;j<70;j++){\n        const y=113+j*3.65,x=76+8*sin(j*.12);\n        oval(x,y,width+5,4,'#c7c394');oval(x,y,width,3.8,water);\n      }\n      if(zone!==4){const r=9+nature.level*.16;oval(76,246,r+4,r*1.6+4,'#d0c497');oval(76,246,r,r*1.6,water);}\n      if(!nature.frozen)for(let j=0;j<8;j++){const y=117+(j*31+t*22)%252;line(72,y,80,y+4,'#c0f6ee99',1.5);}\n    }"
    ],
    [
      "    function pine(x,y,h){\n      oval(x,y,h*.33,h*.1",
      "    function pine(x,y,h){\n      h*=.48+.65*local.green/100;\n      oval(x,y,h*.33,h*.1"
    ],
    [
      "    drawPair(ctx,points);\n    if(local.weather",
      "    for(const a of art.wildlife(zone,nature,t)){\n      const x=300+a.x*15,y=246-a.z*8-a.y*7;\n      if(a.kind==='bird'){line(x-8,y+a.wing*4,x,y,'#fff0c8',2);line(x,y,x+8,y+a.wing*4,'#fff0c8',2);}\n      else if(a.kind==='fish'){if(!nature.frozen){const fx=76+Math.sin(a.z)*width*.5;oval(fx,y,4,2,'#d3f0c2');poly('#d3f0c2',fx-3,y,fx-7,y-2,fx-7,y+2);}}\n      else {oval(x,y,7,3,'#28382a66');oval(x,y-5,6,3.7,'#c69a66');oval(x+5,y-8,3,3,'#e1ba86');line(x-3,y-3,x-3,y+1,'#674b39',1.5);line(x+3,y-3,x+3,y+1,'#674b39',1.5);}\n    }\n    if(ctx.canvas.dataset)ctx.canvas.dataset.wildlife=String(nature.birds+nature.grazers+nature.fish);\n    drawPair(ctx,points);\n    if(local.weather"
    ],
    [
      "<div id=\"biomeStats\" style=\"white-space:pre-line;line-height:1.6\"></div>",
      "<div id=\"biomeStats\" style=\"white-space:pre-line;line-height:1.6\"></div>\n                <div id=\"natureStats\" style=\"white-space:pre-line;line-height:1.6;color:#a7fce0;margin:6px 0\"></div>\n                <small>La faune se renouvelle chaque jour selon l’eau, la végétation et la neige ; seuls quelques animaux sont dessinés pour garder la carte fluide.</small>"
    ],
    [
      "    $('biomeStats').textContent=[regions[z]",
      "    const nature=w.nature(z);\n    $('natureStats').textContent=nature.kind+(nature.kind==='Côte'?' · Océan':' · Niveau '+nature.level+' %'+(nature.frozen?' · Gelé':''))+'\\nOiseaux '+nature.birds+' · Herbivores '+nature.grazers+' · Poissons '+nature.fish;\n    $('biomeStats').textContent=[regions[z]"
    ]
  ],
  "immersion.js": [
    [
      "    const leaf=biome.leaf,earth=biome.base;",
      "    const leaf=biome.leaf,earth=biome.base,nature=w.nature(zone);"
    ],
    [
      "h=2.7+art.hash(zone,j+60)*4.1;",
      "h=(2.7+art.hash(zone,j+60)*4.1)*(.48+.65*local.green/100);"
    ],
    [
      "    if(biome.water){\n      // A low, curved stream",
      "    if(nature.kind!=='Côte'){\n      const width=.6+1.6*nature.level/100,water=art.waterColor(nature);\n      // A low, curved stream"
    ],
    [
      "        strip(2.6,.010,biome.shore);strip(2.15,.016,0x57b8b2);strip(1.52,.022,0x227fa6);\n        if(j%2===0)box(x+.6*sin(t+j),.027,z,.64,.009,.08,0xa2e3e5,.9);\n      }\n    }",
      "        strip(width+.45,.010,biome.shore);strip(width+.2,.016,0x57b8b2);strip(width,.022,water);\n        if(!nature.frozen&&j%2===0)box(x+.5*sin(t+j),.027,z,.64,.009,.08,0xa2e3e5,.9);\n      }\n      if(zone!==4){oval(-15,.035,0,width*1.65,.018,5.6,water,1,16,2);}\n      // Waterfall outside the construction pads, fed by the regional stream.\n      if(zone===4&&!nature.frozen){box(-14,0,-18,3.4,2.4,.65,biome.shade);box(-14,.03,-17.57,width*1.5,2.3,.19,water);for(let j=0;j<5;j++)box(-14-width*.6+j*width*.3,(t*2+j*.51)%2.2,-17.42,.09,.38,.07,0xd1ffff);}\n    }\n    for(const a of art.wildlife(zone,nature,t)){\n      const {x,y,z}=a;\n      if(a.kind==='bird'){\n        const h=a.wing*.17;\n        face([x,y,z],[x-.55,y+h,z-.08],[x-.18,y,z+.23],[x,y,z+.14],0xffe6b9,1);\n        face([x,y,z],[x+.55,y+h,z-.08],[x+.18,y,z+.23],[x,y,z+.14],0xffe6b9,1);\n      }else if(a.kind==='grazer'){\n        oval(x,.35,z,.4,.23,.23,0xba8d59,1,7,3);oval(x+.36,.56,z,.17,.19,.16,0xe2ba84,1,6,3);\n        for(const dx of [-.22,.22])for(const dz of [-.12,.12])box(x+dx,0,z+dz,.07,.29,.07,wood);\n      }else if(!nature.frozen){oval(x,.06,z,.24,.055,.10,0xc0e4b7,1,6,3);}\n    }"
    ],
    [
      "    box(0,train?-.65:-.3,0,120,.29,120,earth);",
      "    box(0,-.8,0,180,.12,180,0x337fa6);\n    box(0,train?-.65:-.3,0,96,.29,96,earth);"
    ]
  ],
  "world3d.js": [
    [
      "    if(biome.water)for(let k=0;k<12;k++){\n      const xx=-.35+.025*Math.sin(k*.65),yy=-.13+k*.024;\n      block(u,v,xx,yy,.046,.026,.002,art.floats(0x55bec2),.004);\n    }",
      "    const nature=w.nature(z);\n    if(nature.kind!=='Côte')for(let k=0;k<12;k++){\n      const xx=-.35+.025*Math.sin(k*.65),yy=-.13+k*.024;\n      const width=(.018+.035*nature.level/100)*(z!==4&&k>=4&&k<=7?1.8:1);\n      block(u,v,xx,yy,width,.028,.002,art.floats(art.waterColor(nature)),.004);\n    }"
    ],
    [
      "s=.8+.36*art.hash(z,j+80);",
      "s=(.8+.36*art.hash(z,j+80))*(biome.rocky?1:.48+.65*cl.green/100);"
    ]
  ],
  "planet.js": [
    [
      "    if(b.water){const stream=sample(32,a=>project(u+.42*(a/PI-1),v+.04*sin(3*a)));path(stream,'#b4e5cf',5.5);path(stream,'#39a1c4',3.3);}",
      "    if([2,4,10,11,14].includes(z)){\n      const n={level:local.water,frozen:local.snow>=25},width=1.4+local.water*.035;\n      const stream=sample(32,a=>project(u-.35+.022*sin(3*a),v+.14*(a/PI-1)));\n      path(stream,'#b4e5cf',width+2);path(stream,art.css(art.waterColor(n)),width);\n      if(z!==4){const lake=sample(32,a=>project(u-.35+(.025+local.water*.0004)*cos(a),v+.05*sin(a)));path(lake,'#b4e5cf',1,art.css(art.waterColor(n)));}\n    }"
    ],
    [
      "path(lake,'#b4e5cf',1,art.css(art.waterColor(n)));",
      "if(lake.every(p=>p[2]>=0))path(lake,'#b4e5cf',1,art.css(art.waterColor(n)));"
    ]
  ]
};
module.exports=(file,s)=>{for(const [a,b] of patches[file]||[]){if(s.split(a).length!==2)throw Error('Profil 1.87.0 incompatible : '+a.slice(0,80));s=s.replace(a,()=>b);}return file==='index.html'?s.replaceAll('1.86.0','1.87.0'):s;};
