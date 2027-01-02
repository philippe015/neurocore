'use strict';
const patches={
  "neurocore.js": [
    [
      "  const grimliTrades=['Charpentier','Tailleur de cristal','Bâtisseur'];",
      "  const grimliTrades=['Charpentier','Tailleur de cristal','Bâtisseur'];\n  const grimliContexts=8,grimliMemoryLimit=48;\n  const grimliContext=(energy,pleasant,company)=>(energy<.45?1:0)+(pleasant?2:0)+(company?4:0);"
    ],
    [
      "        .map(m=>({turn:m.turn,id:m.id,reward:valid(m.reward,-1,1),expected:valid(m.expected,-1,1)})):[];\n    }\n    learnFromParent",
      "        .map(m=>({turn:m.turn,id:m.id,reward:valid(m.reward,-1,1),expected:valid(m.expected,-1,1)})):[];\n      // Old brains retain every learned weight and trait. Contexts begin empty; no reconstructed memories.\n      const l=data?.learning;\n      const day=v=>Number.isSafeInteger(v)&&v>=0?v:-1;\n      const episodes=(Array.isArray(l?.episodes)?l.episodes.slice(-grimliMemoryLimit):[]).filter(e=>\n        Number.isSafeInteger(e?.turn)&&e.turn>=0&&Number.isInteger(e.id)&&e.id>=0&&e.id<4&&\n        Number.isInteger(e.context)&&e.context>=0&&e.context<grimliContexts&&Array.isArray(e.x)&&e.x.length===5&&e.x.every(Number.isFinite));\n      this.learning={contexts:Array.from({length:grimliContexts},(_,c)=>grimliActions.map((_,j)=>{\n        const cell=l?.contexts?.[c]?.[j];\n        return {n:count(cell?.n),seen:count(cell?.seen),value:valid(cell?.value,-1,1)};\n      })),episodes:episodes.map(e=>({turn:e.turn,id:e.id,context:e.context,x:e.x.map(n=>valid(n,-1,1)),\n        reward:valid(e.reward,-1,1),error:valid(e.error,0,2)})),\n        lived:count(l?.lived),taught:count(l?.taught),replayed:count(l?.replayed),\n        rate:valid(l?.rate,.10,.34,.24),error:valid(l?.error,0,2,.5),\n        lastReplayDay:day(l?.lastReplayDay),lastLesson:day(l?.lastLesson),lastContext:Number.isInteger(l?.lastContext)&&l.lastContext>=0&&l.lastContext<8?l.lastContext:-1};\n    }\n    learnFromParent"
    ],
    [
      "    decide(turn,age,climate,company,signal=null){",
      "    predictGrimli(id,x){\n      return clamp(this.weights[id].reduce((s,w,k)=>s+w*x[k],0),-1,1);\n    }\n    learnGrimli(id,x,reward,rate){\n      const row=this.weights[id],before=this.predictGrimli(id,x);\n      const delta=(reward-before)*rate/Math.max(1,x.reduce((s,v)=>s+v*v,0));\n      const next=row.map((w,k)=>clamp(w+delta*x[k],-1,1));\n      const predicted=clamp(next.reduce((s,w,k)=>s+w*x[k],0),-1,1);\n      if(Math.abs(reward-predicted)+1e-10<Math.abs(reward-before)){\n        this.weights[id]=next;return true;\n      }\n      return false;\n    }\n    observeMentor(turn,signal){\n      const l=this.learning,context=signal?.context,id=signal?.action;\n      if(!signal?.mentor||l.lastLesson>=turn||!Number.isInteger(context)||context<0||context>=grimliContexts||\n        !Number.isInteger(id)||id<0||id>=4||!Number.isFinite(signal.reward))return;\n      const cell=l.contexts[context][id],rate=.12/(1+Math.min(12,cell.n)*.16);\n      cell.value=clamp(cell.value+rate*(clamp(signal.reward,-1,1)-cell.value),-1,1);\n      cell.seen=Math.min(1e9,cell.seen+1);l.taught=Math.min(1e9,l.taught+1);l.lastLesson=turn;\n    }\n    replayGrimli(turn){\n      const l=this.learning,day=Math.floor(turn/36);\n      if(l.lastReplayDay>=day)return;\n      l.lastReplayDay=day;\n      // Two distinct remembered actions per night; use actual reward, never synthetic examples.\n      const selected=new Set();\n      const rank=l.episodes.filter(e=>e.turn<turn&&turn-e.turn<=144).map(e=>({e,error:Math.abs(e.reward-this.predictGrimli(e.id,e.x))}))\n        .sort((a,b)=>b.error-a.error||b.e.turn-a.e.turn);\n      for(const {e,error} of rank){\n        const key=e.context*4+e.id;\n        if(selected.has(key)||error<.025)continue;\n        if(this.learnGrimli(e.id,e.x,e.reward,.085)){\n          l.replayed=Math.min(1e9,l.replayed+1);selected.add(key);\n          if(selected.size>=2)break;\n        }\n      }\n    }\n    learningReport(){\n      const l=this.learning,experienced=l.contexts.filter(row=>row.some(c=>c.n>0)).length;\n      const labels=['Reposé','Fatigué'];\n      const context=l.lastContext<0?'Aucune situation vécue':labels[l.lastContext&1]+(l.lastContext&2?' · climat favorable':' · climat difficile')+(l.lastContext&4?' · en groupe':' · seul');\n      const knowledge=l.lastContext<0?[]:l.contexts[l.lastContext].map((cell,id)=>({cell,id})).filter(({cell})=>cell.n+cell.seen>0);\n      knowledge.sort((a,b)=>b.cell.value-a.cell.value);\n      return ['Mémoire '+l.episodes.length+'/'+grimliMemoryLimit+' · '+l.lived+' expériences vécues',\n        'Situations apprises '+experienced+'/'+grimliContexts+' · '+l.taught+' observations transmises · '+l.replayed+' rejeux nocturnes',\n        'Taux adaptatif '+Math.round(l.rate*100)+' % · erreur de prévision lissée '+l.error.toFixed(2),\n        context,knowledge.length?'Dans cette situation : '+knowledge.map(({cell,id})=>grimliActions[id]+' '+cell.value.toFixed(2)+' ('+cell.n+' vécues / '+cell.seen+' observées)').join(' · '):''].filter(Boolean).join('\\n');\n    }\n    decide(turn,age,climate,company,signal=null){"
    ],
    [
      "        this.potential.fill(0);this.votes.fill(0);\n        return;\n      }\n      if(signal){",
      "        this.potential.fill(0);this.votes.fill(0);\n        this.replayGrimli(turn);\n        return;\n      }\n      if(signal){"
    ],
    [
      "        this.social.signals++;\n      }\n      const pleasant=",
      "        this.social.signals++;\n        this.observeMentor(turn,signal);\n      }\n      const pleasant="
    ],
    [
      "      const expected=this.weights.map(row=>clamp(row.reduce((s,w,k)=>s+w*x[k],0),-1,1));",
      "      const l=this.learning,context=grimliContext(this.energy,pleasant,company);\n      const base=this.weights.map((_,id)=>this.predictGrimli(id,x));\n      const expected=base.map((value,id)=>{\n        const cell=l.contexts[context][id],confidence=Math.min(.42,.055*cell.n+.025*cell.seen);\n        return value*(1-confidence)+cell.value*confidence;\n      });"
    ],
    [
      "      const delta=(reward-expected[winner])*.24/x.reduce((s,v)=>s+v*v,0);\n      const row=this.weights[winner];\n      for(let k=0;k<5;k++)row[k]=clamp(row[k]+delta*x[k],-1,1);\n      this.counts[winner]++;",
      "      const error=Math.abs(reward-expected[winner]),cell=l.contexts[context][winner];\n      l.error=.90*l.error+.10*error;\n      l.rate=clamp(.10+.18*l.error+.06/Math.sqrt(1+cell.n),.10,.34);\n      this.learnGrimli(winner,x,reward,l.rate);\n      cell.value=clamp(cell.value+Math.max(.06,l.rate)*(reward-cell.value),-1,1);\n      cell.n=Math.min(1e9,cell.n+1);l.lived=Math.min(1e9,l.lived+1);\n      l.lastContext=context;\n      l.episodes.push({turn,id:winner,context,x:x.slice(),reward,error});\n      if(l.episodes.length>grimliMemoryLimit)l.episodes.shift();\n      this.traits[winner]=clamp(this.traits[winner]+.008*(reward-this.traits[winner]),-1,1);\n      this.counts[winner]=Math.min(1e9,this.counts[winner]+1);"
    ],
    [
      "        const prior=nest.map(r=>r.mind?.history.at(-1));",
      "        const prior=nest.map(r=>{\n          const mind=r.mind,last=mind?.history.at(-1),episode=mind?.learning.episodes.at(-1);\n          if(!last)return null;\n          return {...last,context:episode?.turn===last.turn&&episode.id===last.id?episode.context:null,\n            mentor:!!mind&&mind.growth(this.turn-r.laid-36)>=72&&mind.learning.lived>=6};\n        });"
    ],
    [
      "              signal={from,action:source.id,turn:this.turn,reward:source.reward};",
      "              signal={from,action:source.id,turn:this.turn,reward:source.reward,context:source.context,mentor:source.mentor};"
    ],
    [
      "        this.social.message=signal;\n        this.social.signals++;\n        this.observeMentor(turn,signal);",
      "        this.social.message={from:signal.from,action:signal.action,turn:signal.turn,reward:signal.reward};\n        this.social.signals++;\n        this.observeMentor(turn,signal);"
    ]
  ],
  "index.html": [
    [
      "                  <strong style=\"color:#89f9dc\">Héritage neuronal</strong>",
      "                  <strong style=\"color:#89f9dc\">Intelligence neuronale individuelle</strong>"
    ],
    [
      "                  <div id=\"childVotes\" style=\"margin:10px 0\"></div>",
      "                  <div id=\"childVotes\" style=\"margin:10px 0\"></div>\n                  <details id=\"childLearning\"><summary>Apprentissage avancé</summary>\n                    <div id=\"childLearningStats\" style=\"white-space:pre-line;line-height:1.55;margin:6px 0;font-size:13px;color:#a6eeda\"></div>\n                    <small>Les expériences réelles influencent les 20 poids et les préférences individuelles ; au maximum deux rejeux correctifs par nuit. Les observations des adultes restent distinctes des expériences vécues.</small>\n                  </details>"
    ],
    [
      "    $('childTraits').textContent=parent+' → '+a.name+' · '+a.age+' tours · '+a.action+'\\n'+mind.report();",
      "    $('childTraits').textContent=parent+' → '+a.name+' · '+a.age+' tours · '+a.action+'\\n'+mind.report();\n    if($('childLearning').open)$('childLearningStats').textContent=mind.learningReport();"
    ],
    [
      "  $('childName').onchange=showChild;",
      "  $('childName').onchange=showChild;\n  $('childLearning').ontoggle=()=>{if($('childLearning').open)showChild();};"
    ],
    [
      "Les préférences du parent sont combinées à une variation individuelle. Le sommeil nocturne est automatique.",
      "Les préférences du parent sont combinées à une variation individuelle et évoluent lentement avec les résultats. Le sommeil nocturne est automatique."
    ]
  ]
};
module.exports=(file,s)=>{for(const [a,b] of patches[file]||[]){if(s.split(a).length!==2)throw Error('Profil 1.89.0 incompatible : '+a.slice(0,80));s=s.replace(a,()=>b);}return file==='index.html'?s.replaceAll('1.88.0','1.89.0'):s;};
