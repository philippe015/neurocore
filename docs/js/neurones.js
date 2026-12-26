(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const names=['GIZEMO','Nova'];
  const actions=['walk','eat','sleep','harvest','study','gather','build','computer'];
  const labels=['Explore','Mange','Dort','Récolte','Étudie','Collecte','Construit','Lit'];
  const short=['Marche','Repas','Repos','Fruits','Étude','Stock','Bâtir','PC'];
  const scenes={
    choice:[.56,.48,.76,.84,'Jour · Deux portions et un observatoire. Qui va étudier ou manger ?'],
    pc:[.15,.22,.85,.85,'Ordinateur · GIZEMO consulte le terminal. Aucune recherche Internet ne sera lancée.'],
    food:[.94,.88,.64,.65,'Jour · Faim urgente, deux portions disponibles. Le repas est prioritaire.'],
    night:[.27,.33,.32,.54,'Nuit · Énergie basse, refuge disponible. Le repos est prioritaire.'],
    fruit:[.25,.25,.82,.86,'Jour · Six fruits mûrs et aucune réserve. Une seule récolte est possible.'],
    build:[.21,.32,.86,.93,'Jour · Le bois et le cristal sont prêts pour construire un atelier.']
  };
  function describe(j){
    if(j<8)return 'Action · '+labels[j];
    const k=j-8;
    return (k<12?'Jour':'Nuit')+' · faim '+Math.round(k%4*100/3)+' % · fatigue '+(Math.floor(k/4)%3)*50+' %';
  }
  let engine,scene='choice',round=0,traces=[],timer;
  const panels=names.map((name,i)=>{
    const card=document.createElement('article');
    card.innerHTML='<h3>'+name+'<span></span></h3><div class="labInfo"></div><div class="pairLabel"><span>Jour</span><span>Nuit</span></div><div class="band"></div><div class="pairLabel">8 neurones de décision</div><div class="band"></div><p class="labRead"></p>';
    $('labPair').append(card);
    const bands=card.querySelectorAll('.band'),cells=[];
    const order=Array.from({length:24},(_,k)=>8+Math.floor(k/8)*4+k%4+(k%8>=4?12:0)).concat(actions.map((_,k)=>k));
    for(const j of order){
      const b=document.createElement('button'),v=document.createElement('span');
      b.type='button';b.title=name+' · '+describe(j);b.append(v);
      if(j<8){const l=document.createElement('small');l.textContent=short[j];b.append(l);}
      b.onclick=()=>run(i,j);
      cells[j]={b,v};
      bands[j<8?1:0].append(b);
    }
    return {cells,choice:card.querySelector('h3 span'),info:card.querySelector('.labInfo'),read:card.querySelector('.labRead')};
  });
  function play(){
    clearTimeout(timer);
    let frame=0;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function tick(){
      panels.forEach((p,i)=>p.cells.forEach(({b},j)=>b.classList.toggle('hit',!!traces[i][frame]?.includes(j))));
      if(frame++<12)timer=setTimeout(tick,200);
    }
    $('labReplay').disabled=reduced;
    if(!reduced)tick();
    else panels.forEach(p=>p.cells.forEach(({b})=>b.classList.remove('hit')));
  }
  function run(who=-1,id=-1){
    const w=engine.island,g=engine.gremlin,c=engine.companion;
    const [hg,hc,eg,ec,context]=scenes[scene];
    Object.assign(w,{auto:false,food:scene==='fruit'?0:2,ripe:scene==='fruit'?6:0,turn:scene==='night'?25:1,
      wood:4,gems:3,project:null,beds:[null,null],nextStudy:[1,1],growth:0,novaHunger:hc,
      plots:['home','garden','tower'].map(kind=>({kind,level:1})).concat([null,null,null])});
    if(scene==='build')w.plan(3,'mill');
    w.terminalUser=scene==='pc'?0:null;
    g.hunger=hg;g.energy=eg;c.energy=ec;
    $('labContext').textContent=context+(round===0?' Premier essai conseillé · touchez Étude chez GIZEMO.':'');
    const base=w.decisions(g,c);
    traces=[[],[]];
    w.minds.forEach((m,i)=>{m.probe={id:who===i?id:-1,trace:traces[i]};});
    try{w.step(g,c);}finally{w.minds.forEach(m=>delete m.probe);}
    const changes=[];
    panels.forEach((p,i)=>{
      const m=w.minds[i],last=m.memory[m.memory.length-1],choice=actions.indexOf(last.action);
      const counts=Array(32).fill(0);
      traces[i].forEach(row=>row.forEach(j=>counts[j]++));
      p.cells.forEach(({b,v},j)=>{
        v.textContent=counts[j];
        b.classList.toggle('on',counts[j]>0);
        b.classList.toggle('chosen',j===choice);
        b.classList.toggle('stim',i===who&&j===id);
        b.setAttribute('aria-label','Stimuler '+b.title+' · '+counts[j]+' impulsions');
      });
      p.choice.textContent=labels[choice];
      p.info.textContent='Départ · Faim '+Math.round((i?hc:hg)*100)+' % · Énergie '+Math.round((i?ec:eg)*100)+' %';
      p.read.textContent=m.spikes+' impulsions · '+counts.filter(Boolean).length+'/32 actifs · '+m.learnedLinks+' liens appris';
      if(base[i].action!==last.action)changes.push(names[i]+' passe de « '+labels[actions.indexOf(base[i].action)]+' » à « '+labels[choice]+' »');
    });
    let text='Essai '+(++round)+' · ';
    if(who>=0){
      const m=w.minds[who],count=traces[who].filter(row=>row.includes(id)).length;
      text+=names[who]+' · '+describe(id)+' · '+count+' impulsions sur ce neurone. '+(changes.join(' · ')||'Même choix que sans stimulation.')+
        ' · Adaptation SFA '+m.state[id][0].toFixed(3).replace('.',',')+' · Seuil θ +'+m.state[id][1].toFixed(3).replace('.',',');
    }else text+='Touchez un cercle pour tester son influence. Le contour doré indique la décision.';
    $('labResult').textContent=text;
    play();
  }
  function select(key){
    scene=key;
    document.querySelectorAll('#neuroLab [data-scene]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scene===scene)));
    run();
  }
  function reset(){engine=new NeuroCore.NeuroCoreEngine();round=0;select('choice');}
  document.querySelectorAll('#neuroLab [data-scene]').forEach(b=>b.onclick=()=>select(b.dataset.scene));
  $('labRun').onclick=()=>run();
  $('labReplay').onclick=play;
  $('labReset').onclick=reset;
  reset();
})();