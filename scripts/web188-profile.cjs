'use strict';
const patches={
  "neurocore.js": [
    [
      "  const worldZones=worldRegions.length, worldPlots=worldZones*6;",
      "  const worldZones=worldRegions.length, worldPlots=worldZones*6;\n  // Same longitude/latitude adjacency as the planetary atlas; routes remain separate from the historic railway.\n  const civicLinks=[];\n  for(const row of [0,4,8,12])for(let k=0;k<4;k++){\n    const a=row+k,b=row+(k+1)%4;civicLinks.push([Math.min(a,b),Math.max(a,b)]);\n  }\n  for(const [a,b] of [[8,0],[0,4],[4,12]])for(let k=0;k<4;k++){\n    const x=a+k,y=b+k;civicLinks.push([Math.min(x,y),Math.max(x,y)]);\n  }\n  const routeKey=(a,b)=>Math.min(a,b)*worldZones+Math.max(a,b);\n  const civicKeys=new Set(civicLinks.map(([a,b])=>routeKey(a,b)));"
    ],
    [
      "      this.nests=Array.from({length:worldZones},(_,z)=>{",
      "      const urban=o.urban||{};\n      this.urban={enabled:urban.enabled!==false,lastDay:Number.isSafeInteger(urban.lastDay)?clamp(urban.lastDay,-1,Math.floor(this.turn/36)):-1,\n        regions:Array.from({length:worldZones},(_,z)=>{\n          const r=urban.regions?.[z]||{};\n          return {wood:int(r.wood,12),gems:int(r.gems,12),built:int(r.built,1e9),upgrades:int(r.upgrades,1e9),\n            sent:int(r.sent,1e9),received:int(r.received,1e9),last:typeof r.last==='string'?r.last.slice(0,120):''};\n        }),\n        roads:[...new Set((Array.isArray(urban.roads)?urban.roads.slice(0,28):[]).filter(k=>Number.isInteger(k)&&civicKeys.has(k)))]};\n      this.nests=Array.from({length:worldZones},(_,z)=>{"
    ],
    [
      "      if(!this.nests.some(n=>n.length))delete saved.nests;",
      "      if(this.urban.enabled&&this.urban.lastDay===-1&&!this.urban.roads.length&&!this.urban.regions.some(r=>r.wood||r.gems||r.built||r.upgrades||r.sent||r.received))delete saved.urban;\n      if(!this.nests.some(n=>n.length))delete saved.nests;"
    ],
    [
      "      const daily={wood:0,gems:0,food:0};",
      "      const daily={wood:0,gems:0,food:0};\n      const supplied=Array.from({length:worldZones},()=>({wood:0,gems:0}));"
    ],
    [
      "          this[material]++;daily[material]++;",
      "          this[material]++;daily[material]++;\n          if(trade<2)supplied[z][material]++;"
    ],
    [
      "      if(daily.wood||daily.gems||daily.food)notes.push('Villages · production : +'+daily.wood+' bois, +'+daily.gems+' cristal, +'+daily.food+' provisions');\n    }",
      "      if(daily.wood||daily.gems||daily.food)notes.push('Villages · production : +'+daily.wood+' bois, +'+daily.gems+' cristal, +'+daily.food+' provisions');\n      return supplied;\n    }\n    civicRoads(){return this.urban.roads.map(k=>[Math.floor(k/worldZones),k%worldZones]);}\n    civicRegion(z){\n      const r=this.urban.regions[z],base=this.civilizationRegion(z);\n      const links=this.civicRoads().flatMap(([a,b])=>a===z?[b]:b===z?[a]:[]);\n      return {...r,links,stage:base.buildings>=5&&base.adult>=3?'Bourg':base.buildings>=3&&base.adult>=1?'Village':base.adult+base.young?'Hameau':base.buildings?'Avant-poste':'Terre sauvage'};\n    }\n    civicWorkers(z){\n      return this.nests[z].map((r,k)=>({r,k})).filter(({r})=>{\n        const m=r.mind,last=m?.history.at(-1);\n        return m&&m.growth(this.turn-r.laid-36)>=72&&m.energy>=.42&&last?.turn===this.turn&&last.id!==3;\n      }).sort((a,b)=>b.r.mind.energy-a.r.mind.energy||a.k-b.k);\n    }\n    civicCandidate(z){\n      const start=z*6,plots=this.plots.slice(start,start+6);\n      const existing=plots.filter((p,k)=>p&&!this.archivedAt(start+k));\n      const kinds=['home','garden','mill','tower'];\n      const need=kinds.find(kind=>!existing.some(p=>p.kind===kind))||\n        (this.nests[z].length>=4&&existing.filter(p=>p.kind==='home').length<2?'home':\n          existing.filter(p=>p.kind==='garden').length<2?'garden':null);\n      // Do not touch the main companions' active project or an archived plot, even if hidden.\n      const free=plots.findIndex((p,k)=>!p&&!this.reserve[start+k-6]&&this.project?.site!==start+k);\n      if(free>=0&&need)return {site:start+free,kind:need};\n      const options=plots.map((p,k)=>({p,site:start+k})).filter(({p,site})=>p&&p.level<5&&!this.archivedAt(site)&&this.project?.site!==site);\n      options.sort((a,b)=>a.p.level-b.p.level||a.site-b.site);\n      return options.length?{site:options[0].site,kind:options[0].p.kind}:null;\n    }\n    civicSpend(z,wood,gems){\n      const r=this.urban.regions[z],pending=this.cost;\n      const costs={wood,gems},reserve={wood:8+pending[0],gems:4+pending[1]};\n      if(Object.keys(costs).some(k=>costs[k]>r[k]+Math.max(0,this[k]-reserve[k])))return false;\n      for(const k of Object.keys(costs)){\n        const local=Math.min(r[k],costs[k]);r[k]-=local;this[k]-=costs[k]-local;\n      }\n      return true;\n    }\n    advanceUrban(notes,supplied=[]){\n      const u=this.urban,day=Math.floor(this.turn/36);\n      if(!u.enabled||!this.auto||!this.civilization.enabled||this.turn%36!==18||u.lastDay>=day)return;\n      u.lastDay=day;\n      const workers=Array.from({length:worldZones},(_,z)=>this.civicWorkers(z));\n      const order=Array.from({length:worldZones},(_,i)=>(i+day)%worldZones);\n      // Allocate only real newly produced materials, never mint a second unit from cumulative counters.\n      const pending=this.cost;\n      for(const z of order)for(const k of ['wood','gems']){\n        const r=u.regions[z],reserve=k==='wood'?8+pending[0]:4+pending[1];\n        if(supplied[z]?.[k]===1&&r[k]<12&&this[k]>reserve){this[k]--;r[k]++;}\n      }\n      // One shipment per participating village/day, carried along completed routes.\n      const busy=new Set();\n      for(const [a,b] of this.civicRoads()){\n        if(busy.has(a)||busy.has(b)||!workers[a].length||!workers[b].length)continue;\n        let done=false;\n        for(const [from,to] of [[a,b],[b,a]])for(const k of ['wood','gems']){\n          if(done)continue;\n          const source=u.regions[from],target=u.regions[to];\n          if(source[k]<3||target[k]>=2)continue;\n          source[k]--;target[k]++;source.sent=Math.min(1e9,source.sent+1);target.received=Math.min(1e9,target.received+1);\n          busy.add(a);busy.add(b);done=true;\n          notes.push('Commerce · '+worldRegions[from]+' → '+worldRegions[to]+' · 1 '+(k==='wood'?'bois':'cristal'));\n        }\n      }\n      // The council funds one actual plot construction or upgrade per day.\n      const candidates=order.map(z=>({z,worker:workers[z].find(({r})=>r.mind.social.trade===2),plan:this.civicCandidate(z)}))\n        .filter(a=>a.worker&&a.plan).sort((a,b)=>Number(!!this.plots[a.plan.site])-Number(!!this.plots[b.plan.site]));\n      for(const {z,worker,plan} of candidates){\n        const {site,kind}=plan,old=this.plots[site],level=(old?.level||0)+1;\n        const [,wood,gems]=this.recipes[kind];\n        if(!this.civicSpend(z,wood*level,gems*level))continue;\n        this.plots[site]={kind,level};\n        // Adult construction has no invented architect identity; existing designs are preserved on upgrade.\n        if(!old)this.designs[site]=null;\n        const row=u.regions[z],key=old?'upgrades':'built';\n        row[key]=Math.min(1e9,row[key]+1);\n        const name=this.grimli(z,worker.k).name;\n        row.last=name+' · '+this.recipes[kind][0]+' niv. '+level+' · terrain '+(site+1);\n        worker.r.mind.energy=clamp(worker.r.mind.energy-.15,0,1);\n        worker.r.mind.social.work={site,turn:this.turn,material:'wood'};\n        notes.push('Construction autonome · '+worldRegions[z]+' · '+row.last);\n        break;\n      }\n      // At most one new liaison per day, when both ends have active inhabited settlements.\n      const links=civicLinks.slice(day%civicLinks.length).concat(civicLinks.slice(0,day%civicLinks.length));\n      for(const [a,b] of links){\n        const key=routeKey(a,b);\n        if(u.roads.includes(key)||!workers[a].length||!workers[b].length||\n          this.civilizationRegion(a).buildings<2||this.civilizationRegion(b).buildings<2)continue;\n        const source=[a,b].find(z=>workers[z].some(({r})=>r.mind.social.trade===2&&r.mind.energy>=.42));\n        if(source===undefined||!this.civicSpend(source,4,2))continue;\n        const builder=workers[source].find(({r})=>r.mind.social.trade===2&&r.mind.energy>=.42);\n        builder.r.mind.energy=clamp(builder.r.mind.energy-.12,0,1);u.roads.push(key);\n        notes.push('Route ouverte · '+worldRegions[a]+' ↔ '+worldRegions[b]);\n        break;\n      }\n    }"
    ],
    [
      "      this.advanceCivilization(notes);\n      this.advanceRail",
      "      const supplied=this.advanceCivilization(notes);\n      this.advanceUrban(notes,supplied);\n      this.advanceRail"
    ]
  ],
  "index.html": [
    [
      "                <div id=\"civilizationRegions\"",
      "                <label style=\"display:block;margin-top:8px\"><input id=\"urbanAuto\" type=\"checkbox\"> Construction et commerce autonomes</label>\n                <div id=\"urbanSummary\" role=\"status\" style=\"color:#a7fce0;margin:6px 0\"></div>\n                <small>Les bâtisseurs adultes financent les bâtiments et les routes avec les stocks locaux et le surplus commun. Les routes relient deux villages actifs ; les échanges transfèrent réellement le bois ou le cristal. Le chantier de Nova et GIZEMO reste prioritaire.</small>\n                <div id=\"civilizationRegions\""
    ],
    [
      "    $('civilizationWork').disabled=!!window.__neurocoreVisitMode||!!replaying;",
      "    $('civilizationWork').disabled=!!window.__neurocoreVisitMode||!!replaying;\n    $('urbanAuto').checked=w.urban.enabled;\n    $('urbanAuto').disabled=!!window.__neurocoreVisitMode||!!replaying;\n    const urban=regions.map((_,z)=>w.civicRegion(z)),total=k=>urban.reduce((n,r)=>n+r[k],0);\n    $('urbanSummary').textContent=total('built')+' constructions · '+total('upgrades')+' rénovations · '+w.urban.roads.length+' routes · '+total('received')+' livraisons'+(!w.auto||!w.civilization.enabled||!w.urban.enabled?' · En pause':'');"
    ],
    [
      "      const r=rows[z],message=regions[z]+' · '+r.buildings+'/6 bâtis\\n'+r.adult+' adultes · '+r.young+' petits · '+r.eggs+' œufs\\n'+r.wood+' bois · '+r.gems+' cristal · '+r.food+' repas';",
      "      const r=rows[z],u=urban[z],message=regions[z]+' · '+u.stage+' · '+r.buildings+'/6 bâtis\\n'+r.adult+' adultes · '+r.young+' petits · '+r.eggs+' œufs\\n'+r.wood+' bois · '+r.gems+' cristal · '+r.food+' repas\\nStock local : '+u.wood+' bois · '+u.gems+' cristal · '+u.links.length+' route(s)'+(u.last?'\\n'+u.last:'');"
    ],
    [
      "  $('sandboxFrontier').onclick=",
      "  $('urbanAuto').onchange=e=>{\n    if(window.__neurocoreVisitMode||replaying)return;\n    engine.island.urban.enabled=e.target.checked;\n    window.NeuroCoreWorkerBridge?.markIslandDirty();scheduleAutoSave();refreshCivilization(engine.island);\n  };\n  $('sandboxFrontier').onclick="
    ],
    [
      "      ctx.fillStyle=sea;ctx.fillRect(0,0,600,480);\n      for(let j=0;j<regions.length;j++){",
      "      ctx.fillStyle=sea;ctx.fillRect(0,0,600,480);\n      for(const [a,b] of w.civicRoads()){\n        const x=75+a%4*150,y=60+120*Math.floor(a/4),u=75+b%4*150,v=60+120*Math.floor(b/4);\n        line(x,y,u,v,'#d7ad70',5);line(x,y,u,v,'#ffdea4',1.8);\n      }\n      for(let j=0;j<regions.length;j++){"
    ],
    [
      "    if(!zone||w.plots.slice(start,start+6).some(Boolean))for(const [x,y] of sites.slice(0,8)){",
      "    if(!zone||w.plots.slice(start,start+6).some(Boolean)||w.civicRegion(zone).links.length)for(const [x,y] of sites.slice(0,8)){"
    ],
    [
      "    poly('#48cbe6',226,371,260,383,253,417,249,480,215,480,225,409);",
      "    const roads=w.civicRegion(zone).links;\n    if(roads.length){\n      line(300,246,300,399,'#695543',16);line(300,246,300,399,'#d7ad70',11);\n      if(nature.kind!=='Côte'){line(43,246,110,246,'#674d38',19);line(43,246,110,246,'#dca96c',13);for(let j=0;j<8;j++)line(48+j*8,239,48+j*8,253,'#96734c',1.5);}\n      label('Routes · '+roads.length,300,397,'#fff1c8',12);\n    }\n    poly('#48cbe6',226,371,260,383,253,417,249,480,215,480,225,409);"
    ]
  ],
  "immersion.js": [
    [
      "    for(let j=0;j<65;j++){",
      "    if(w.civicRegion(zone).links.length){\n      box(0,.034,-20,1.8,.025,19,0xc3a475);\n      if(nature.kind!=='Côte'){\n        box(-14,.12,0,6,.16,1.7,wood);\n        for(let j=0;j<12;j++)box(-16.75+j*.5,.28,0,.46,.04,1.72,0xd6aa72);\n        for(const side of [-.88,.88]){box(-14,.58,side,6,.09,.08,wood);for(let j=0;j<5;j++)box(-17+j*1.5,.28,side,.12,.42,.12,wood);}\n      }\n    }\n    for(let j=0;j<65;j++){"
    ]
  ],
  "planet.js": [
    [
      "    for(let j=1;j<=w.rail.end+Number(w.rail.loop||w.rail.build>0);j++){",
      "    for(const [a,b] of w.civicRoads()){\n      const [u,v]=centers[a],[x,y]=centers[b],du=Math.atan2(sin(x-u),cos(x-u));\n      const track=sample(48,t=>project(u+du*t/tau,v+(y-v)*t/tau+.02*sin(t/2)));\n      path(track,'#5e422e',4);path(track,'#e5b975',2);\n    }\n    for(let j=1;j<=w.rail.end+Number(w.rail.loop||w.rail.build>0);j++){"
    ]
  ],
  "world3d.js": [
    [
      "counts={buildings:0,tracks:0,sites:w.mapSize,residents:0,scenery:0}",
      "counts={buildings:0,tracks:0,roads:0,sites:w.mapSize,residents:0,scenery:0}"
    ],
    [
      "  const route=(a,b,works)=>{",
      "  const route=(a,b,works,road=false)=>{"
    ],
    [
      "const at=(t,offset)=>mul(norm(add(add(mul(A,Math.sin((1-t)*angle)/Math.sin(angle)),mul(B,Math.sin(t*angle)/Math.sin(angle))),mul(axis,offset))),1.027);",
      "const at=(t,offset)=>mul(norm(add(add(mul(A,Math.sin((1-t)*angle)/Math.sin(angle)),mul(B,Math.sin(t*angle)/Math.sin(angle))),mul(axis,offset+(road?.034:0)))),road?1.029:1.027);"
    ],
    [
      "      quad(at(a,-.016),at(b,-.016),at(b,.016),at(a,.016),works?[.9,.48,.14]:[.16,.20,.24]);\n      for(const k of [-.009,.009])quad(at(a,k-.002),at(b,k-.002),at(b,k+.002),at(a,k+.002),[.89,.79,.52]);",
      "      quad(at(a,-.016),at(b,-.016),at(b,.016),at(a,.016),road?[.72,.51,.28]:works?[.9,.48,.14]:[.16,.20,.24]);\n      if(road){if(j%3===0)quad(at(a,-.002),at(b,-.002),at(b,.002),at(a,.002),[.98,.85,.58]);}\n      else for(const k of [-.009,.009])quad(at(a,k-.002),at(b,k-.002),at(b,k+.002),at(a,k+.002),[.89,.79,.52]);"
    ],
    [
      "    if(!works)counts.tracks++;\n  };",
      "    if(road)counts.roads++;else if(!works)counts.tracks++;\n  };\n  for(const [a,b] of w.civicRoads())route(a,b,false,true);"
    ]
  ],
  "world3d-ui.js": [
    [
      "w.rail.station,e.companion.enabled,...w.pos",
      "w.rail.station,...w.urban.roads,e.companion.enabled,...w.pos"
    ],
    [
      "+renderer.info.counts.tracks+' liaisons ferroviaires | '",
      "+renderer.info.counts.tracks+' liaisons ferroviaires · '+renderer.info.counts.roads+' routes | '"
    ]
  ]
};
module.exports=(file,s)=>{for(const [a,b] of patches[file]||[]){if(s.split(a).length!==2)throw Error('Profil 1.88.0 incompatible : '+a.slice(0,80));s=s.replace(a,()=>b);}return file==='index.html'?s.replaceAll('1.87.0','1.88.0'):s;};
