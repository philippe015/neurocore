'use strict';
const patches={
  "neurocore.js": [
    [
      "      this.nests=Array.from({length:worldZones},(_,z)=>{",
      "      // Regional education and relationships are separate from neural weights.\n      const education=o.education||{},day=Math.floor(this.turn/36);\n      this.education={enabled:education.enabled!==false,regions:Array.from({length:worldZones},(_,z)=>{\n        const r=education.regions?.[z]||{},slot=k=>Number.isInteger(k)&&k>=0&&k<6;\n        const archive=(Array.isArray(r.archive)?r.archive.slice(-24):[]).filter(a=>a&&\n          Number.isSafeInteger(a.turn)&&a.turn>=0&&a.turn<=this.turn&&a.turn%36===12&&\n          Number.isInteger(a.site)&&Math.floor(a.site/6)===z&&slot(a.teacher)&&\n          Array.isArray(a.pupils)&&a.pupils.length>0&&a.pupils.length<=2&&a.pupils.every(k=>slot(k)&&k!==a.teacher)&&\n          Number.isSafeInteger(a.sourceTurn)&&a.sourceTurn>=0&&a.sourceTurn<a.turn&&\n          Number.isInteger(a.context)&&a.context>=0&&a.context<8&&Number.isInteger(a.id)&&a.id>=0&&a.id<4&&Number.isFinite(a.reward))\n          .map(a=>({turn:a.turn,site:a.site,teacher:a.teacher,pupils:[...new Set(a.pupils)],sourceTurn:a.sourceTurn,\n            context:a.context,id:a.id,reward:clamp(a.reward,-1,1)}));\n        return {day:Number.isSafeInteger(r.day)?clamp(r.day,-1,day):-1,sessions:int(r.sessions,1e9),\n          pupils:Array.from({length:6},(_,k)=>int(r.pupils?.[k],1e9)),teachers:Array.from({length:6},(_,k)=>int(r.teachers?.[k],1e9)),\n          bonds:Array.from({length:6},(_,a)=>Array.from({length:a},(_,b)=>int(r.bonds?.[a]?.[b],1e9))),archive};\n      })};\n      this.nests=Array.from({length:worldZones},(_,z)=>{"
    ],
    [
      "      if(!this.nests.some(n=>n.length))delete saved.nests;",
      "      if(this.education.enabled&&!this.education.regions.some(r=>r.sessions||r.archive.length||r.bonds.some(row=>row.some(Boolean))))delete saved.education;\n      if(!this.nests.some(n=>n.length))delete saved.nests;"
    ],
    [
      "    grimli(z,k){",
      "    schoolSite(z){\n      // A shared observatory or refuge is reused: never replace an existing building or archived plot.\n      const start=z*6,occupied=this.nests[z].some(r=>this.turn-r.laid>=36);\n      if(!occupied)return null;\n      for(const kind of ['tower','home'])for(let i=start;i<start+6;i++){\n        if(this.plots[i]?.kind===kind&&!this.archivedAt(i))return i;\n      }\n      return null;\n    }\n    socialBond(z,a,b){\n      return a===b?0:this.education.regions[z].bonds[Math.max(a,b)]?.[Math.min(a,b)]||0;\n    }\n    recordSocial(z,a,b){\n      if(a===b||!this.education.enabled)return;\n      const row=this.education.regions[z].bonds[Math.max(a,b)],k=Math.min(a,b);\n      row[k]=Math.min(1e9,row[k]+1);\n    }\n    schoolSession(z){\n      const session=this.education.regions[z].archive.at(-1);\n      return this.education.enabled&&session?.turn===this.turn&&session.site===this.schoolSite(z)?session:null;\n    }\n    schoolReport(z){\n      const r=this.education.regions[z],site=this.schoolSite(z),last=r.archive.at(-1);\n      const residents=this.nests[z].map((_,k)=>this.grimli(z,k));\n      const bonds=[];\n      for(let a=1;a<residents.length;a++)for(let b=0;b<a;b++){\n        const count=this.socialBond(z,a,b);\n        if(count&&residents[a].age>=0&&residents[b].age>=0)bonds.push({a,b,count});\n      }\n      bonds.sort((a,b)=>b.count-a.count);\n      return {site,sessions:r.sessions,lessons:r.pupils.reduce((a,b)=>a+b,0),archive:r.archive.length,\n        text:[!this.education.enabled?'Éducation et liens sociaux suspendus':site===null?'École en attente d’un refuge ou observatoire habité':'École du village · terrain '+(site+1),\n          r.sessions+' cours · '+r.pupils.reduce((a,b)=>a+b,0)+' participations · '+r.archive.length+'/24 savoirs archivés',\n          last&&residents[last.teacher]?'Dernier cours : '+residents[last.teacher].name+' → '+last.pupils.map(k=>residents[k]?.name||'Grimli').join(', ')+' · '+grimliActions[last.id]+' · bilan '+last.reward.toFixed(2):'En attente d’un adulte expérimenté et de petits disponibles',\n          bonds.length?'Liens les plus actifs : '+bonds.slice(0,3).map(({a,b,count})=>residents[a].name+' ↔ '+residents[b].name+' ('+count+' échanges)').join(' · '):'Aucun échange enregistré'].join('\\n')};\n    }\n    advanceEducation(z,notes){\n      const r=this.education.regions[z],day=Math.floor(this.turn/36);\n      if(!this.education.enabled||this.turn%36!==12||r.day>=day)return;\n      r.day=day;\n      const site=this.schoolSite(z);if(site===null)return;\n      const residents=this.nests[z].map((a,k)=>({k,m:a.mind,age:a.mind?.growth(this.turn-a.laid-36)??-1}));\n      const pupils=residents.filter(a=>a.age>=0&&a.age<72&&a.m.energy>=.35&&a.m.learning.lastLesson<this.turn)\n        .sort((a,b)=>r.pupils[a.k]-r.pupils[b.k]||a.k-b.k).slice(0,2);\n      if(!pupils.length)return;\n      const teachers=residents.filter(a=>a.age>=72&&a.m.energy>=.48&&a.m.learning.lived>=6)\n        .sort((a,b)=>r.teachers[a.k]-r.teachers[b.k]||b.m.energy-a.m.energy||a.k-b.k);\n      for(const teacher of teachers){\n        const previous=r.archive.filter(a=>a.teacher===teacher.k).at(-1)?.sourceTurn??-1;\n        const episode=teacher.m.learning.episodes.slice().reverse().find(a=>a.turn>previous&&a.turn<this.turn);\n        if(!episode)continue;\n        const session={turn:this.turn,site,teacher:teacher.k,pupils:[],sourceTurn:episode.turn,context:episode.context,id:episode.id,reward:episode.reward};\n        for(const pupil of pupils){\n          pupil.m.observeMentor(this.turn,{mentor:true,context:episode.context,action:episode.id,reward:episode.reward});\n          if(pupil.m.learning.lastLesson!==this.turn)continue;\n          pupil.m.energy=clamp(pupil.m.energy-.025,0,1);\n          r.pupils[pupil.k]=Math.min(1e9,r.pupils[pupil.k]+1);\n          this.recordSocial(z,teacher.k,pupil.k);session.pupils.push(pupil.k);\n        }\n        if(!session.pupils.length)continue;\n        teacher.m.energy=clamp(teacher.m.energy-.08,0,1);\n        r.teachers[teacher.k]=Math.min(1e9,r.teachers[teacher.k]+1);r.sessions=Math.min(1e9,r.sessions+1);\n        r.archive.push(session);if(r.archive.length>24)r.archive.shift();\n        notes.push('École · '+worldRegions[z]+' · '+this.grimli(z,teacher.k).name+' accompagne '+session.pupils.length+' petit(s)');\n        break;\n      }\n    }\n    grimli(z,k){"
    ],
    [
      "      return {name,parent,age,growth,stage,trade,helping,action:helping?'Aide au chantier':action};",
      "      const session=this.schoolSession(z),educating=session?.teacher===k,studying=!!session?.pupils.includes(k);\n      return {name,parent,age,growth,stage,trade,helping,educating,studying,action:helping?'Aide au chantier':educating?'Enseigne':studying?'À l’école':action};"
    ],
    [
      "      return {...resident,x,y,egg,small,sleeping,moving};",
      "      if(resident.educating||resident.studying){\n        const [u,v]=landmark(this.schoolSession(z).site);\n        return {...resident,x:u-28+k*11,y:v+42,egg,small,sleeping:false,moving:false};\n      }\n      return {...resident,x,y,egg,small,sleeping,moving};"
    ],
    [
      "        const trades=nest.map(r=>r.mind?.social.trade).filter(Number.isInteger);",
      "        this.advanceEducation(z,notes);\n        const trades=nest.map(r=>r.mind?.social.trade).filter(Number.isInteger);"
    ],
    [
      "          mind.decide(this.turn,growth,local,size>1,signal);",
      "          if(signal&&this.turn%36<24)this.recordSocial(z,k,signal.from);\n          mind.decide(this.turn,growth,local,size>1,signal);"
    ]
  ],
  "index.html": [
    [
      "                <section style=\"background:#26334a;border:1px solid #9a8b61;",
      "                <details id=\"schoolPanel\" style=\"background:#123343;border-radius:12px;padding:10px;margin:10px 0\">\n                  <summary>École et générations</summary>\n                  <label><input id=\"educationAuto\" type=\"checkbox\"> Éducation et liens sociaux autonomes</label>\n                  <div id=\"schoolStats\" role=\"status\" style=\"white-space:pre-line;line-height:1.55;margin:6px 0\"></div>\n                  <button id=\"schoolLocate\" type=\"button\">Voir le bâtiment de l’école</button>\n                  <details id=\"schoolArchive\"><summary>Registre des savoirs</summary><div id=\"schoolArchiveList\" style=\"white-space:pre-line;line-height:1.55;max-height:30vh;overflow:auto\"></div></details>\n                  <small>Un adulte expérimenté transmet une expérience vécue à deux petits au maximum, lors d’un cours quotidien. L’école partage un refuge ou un observatoire existant. Les liens comptent les échanges, pas des émotions humaines.</small>\n                </details>\n                <section style=\"background:#26334a;border:1px solid #9a8b61;"
    ],
    [
      "      a.trade+' · '+s.lessons+' observations de '+parent,",
      "      a.trade+' · '+s.lessons+' observations de '+parent,\n      w.education.regions[z].pupils[k]+' cours suivis · '+w.education.regions[z].teachers[k]+' cours donnés',"
    ],
    [
      "    $('layEggs').checked=w.laying;",
      "    $('layEggs').checked=w.laying;\n    if($('schoolPanel').open){\n      const school=w.schoolReport(z);\n      $('educationAuto').checked=w.education.enabled;\n      $('educationAuto').disabled=!!window.__neurocoreVisitMode||!!replaying;\n      $('schoolStats').textContent=school.text;\n      $('schoolLocate').hidden=school.site===null;\n      if($('schoolArchive').open)$('schoolArchiveList').textContent=w.education.regions[z].archive.slice().reverse().map(a=>\n        'Jour '+(Math.floor(a.turn/36)+1)+' · '+(w.nests[z][a.teacher]?w.grimli(z,a.teacher).name:'Grimli')+' → '+a.pupils.map(k=>w.nests[z][k]?w.grimli(z,k).name:'Grimli').join(', ')+' · '+['Explore','Observe','Joue','Se repose'][a.id]+' · bilan '+a.reward.toFixed(2)+' · expérience du tour '+a.sourceTurn).join('\\n')||'Aucun cours archivé.';\n    }"
    ],
    [
      "  $('nursery').ontoggle=showNests;",
      "  $('nursery').ontoggle=showNests;\n  $('schoolPanel').ontoggle=()=>{if($('schoolPanel').open)showNests();};\n  $('schoolArchive').ontoggle=()=>{if($('schoolArchive').open)showNests();};\n  $('educationAuto').onchange=e=>{\n    if(window.__neurocoreVisitMode||replaying)return;\n    engine.island.education.enabled=e.target.checked;\n    window.NeuroCoreWorkerBridge?.markIslandDirty();scheduleAutoSave();showNests();\n  };\n  $('schoolLocate').onclick=()=>{const site=engine.island.schoolSite(Math.floor(islandSelected/6));if(site!==null)pickSite(site);};"
    ],
    [
      "    w.nests[zone].forEach((_,k)=>{\n      const a=w.grimliPose(zone,k,t),color=",
      "    const school=w.schoolSite(zone);\n    if(school!==null&&w.education.enabled){\n      const [x,y]=sites[school%6];rect(x-34,y-55,68,16,'#123b4c');label('ÉCOLE',x,y-47,'#ffe7a4',11);\n    }\n    w.nests[zone].forEach((_,k)=>{\n      const a=w.grimliPose(zone,k,t),color="
    ],
    [
      "        if(a.action==='Joue')oval(14,-5-12*Math.abs(sin(4*t+k)),4,4,'#ffba55');",
      "        if(a.educating||a.studying)label('✦',0,-32,'#ffe7a4',16);\n        if(a.action==='Joue')oval(14,-5-12*Math.abs(sin(4*t+k)),4,4,'#ffba55');"
    ]
  ],
  "immersion.js": [
    [
      "      if(a.action==='Joue')oval(x+.56,",
      "      if(a.educating||a.studying)box(x+.28,.5,z,.24,.14,.12,0xffd675);\n      if(a.action==='Joue')oval(x+.56,"
    ]
  ]
};
module.exports=(file,s)=>{for(const [a,b] of patches[file]||[]){if(s.split(a).length!==2)throw Error('Profil 1.90.0 incompatible : '+a.slice(0,80));s=s.replace(a,()=>b);}return file==='index.html'?s.replaceAll('1.89.0','1.90.0'):s;};
