(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const names=['GIZEMO','Nova'];
  const actions=['walk','eat','sleep','harvest','study','gather','build','computer'];
  const stations=['Village','Forêt','Lagune','Monts','Rivière','Dunes','Falaises','Aurore'];
  const labels=['Explore','Mange','Dort','Récolte','Étudie','Collecte','Construit','Lit'];
  const short=['Marche','Repas','Repos','Fruits','Étude','Stock','Bâtir','PC'];
  const scenes={
    rail:[.18,.22,.94,.9,'Huit gares reliées et deux mines. Les compagnons choisissent librement leurs trajets.'],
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

  const lab=$('neuroLab');
  let engine,scene='choice',frameTimer,autoTimer,frames,selected=[4,4],running=false;
  const order=Array.from({length:24},(_,k)=>8+Math.floor(k/8)*4+k%4+(k%8>=4?12:0)).concat(actions.map((_,k)=>k));
  const fmt=n=>n.toFixed(2).replace('.',',');
  const pct=n=>Math.round(n*100)+' %';
  const panels=names.map((name,i)=>{
    const card=document.createElement('article');
    card.innerHTML='<h3>'+name+'<span></span></h3><div class="labInfo"></div><p class="labWhy"></p><div class="pairLabel"><span>Jour</span><span>Nuit</span></div><div class="band"></div><div class="pairLabel">8 neurones de décision</div><div class="band"></div><svg class="labGrid" role="img" viewBox="0 0 384 144"></svg><p class="labFocus"></p><p class="labRead"></p>';
    $('labPair').append(card);
    const find=q=>card.querySelector(q),bands=card.querySelectorAll('.band'),cells=[];
    for(const j of order){
      const b=document.createElement('button'),v=document.createElement('span');
      b.type='button';b.title=name+' · '+describe(j);b.append(v);
      if(j<8){const l=document.createElement('small');l.textContent=short[j];b.append(l);}
      b.onclick=()=>{pause();selected[i]=j;run(i,j);};
      cells[j]={b,v};
      bands[j<8?1:0].append(b);
    }
    return {cells,choice:find('h3 span'),info:find('.labInfo'),why:find('.labWhy'),
      read:find('.labRead'),grid:find('.labGrid'),focus:find('.labFocus')};
  });
  function raster(p,trace,total){
    let svg='<rect class="cursor" width="24" height="144"/>';
    for(let k=0;k<12;k++){
      const x=84+25*k;
      svg+='<path stroke="#24354e" d="M'+x+' 0v144"/>';
      svg+='<text x="'+(x+12)+'" y="13" fill="#9dacca" font-size="11" text-anchor="middle">'+(k+1)+'</text>';
      for(const id of trace[k]?.fired||[]){
        const row=id<8?id+24:id-8;
        svg+='<rect class="spark" x="'+(x+6)+'" y="'+(18+row*3.8)+'" width="13" height="3" rx="1"/>';
      }
    }
    for(const [label,y] of [['Jour',18],['Nuit',63.6],['Actions',109.2]]){
      svg+='<path stroke="#314760" d="M0 '+y+'h384"/><text x="8" y="'+(y+21)+'" fill="#becde2" font-size="13">'+label+'</text>';
    }
    p.grid.innerHTML=svg;
    p.grid.setAttribute('aria-label',total+' impulsions sur 12 pas de calcul');
  }
  function draw(k){
    $('labFrame').value=k+1;
    $('labTime').textContent='Pas '+(k+1)+' / 12';
    panels.forEach((p,i)=>{
      const step=frames[i][k],j=selected[i];
      p.cells.forEach(({b},n)=>b.classList.toggle('hit',!!step?.fired.includes(n)));
      p.grid.querySelector('.cursor').setAttribute('x',84+25*k);
      p.focus.textContent=step?describe(j)+' · Potentiel '+fmt(step.voltage[j])+' · Seuil '+fmt(step.threshold[j])+
        (step.fired.includes(j)?' · Décharge et remise à zéro':''):'Aucun calcul neuronal ce tour.';
    });
  }
  function play(){
    clearTimeout(frameTimer);
    if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){draw(11);return;}
    let k=0;
    function tick(){draw(k);if(++k<12)frameTimer=setTimeout(tick,180);}
    tick();
  }
  function pause(){
    clearInterval(autoTimer);running=false;
    $('labAuto').textContent='Lecture auto';
    $('labAuto').setAttribute('aria-pressed','false');
  }
  function showAction(job){
    return job.journey?'Départ choisi':job.action==='off'?'Transport':labels[actions.indexOf(job.action)];
  }
  function run(who=-1,id=-1){
    const w=engine.island,g=engine.gremlin,c=engine.companion;
    const start=w.turn, power=Number($('labPower').value);
    const before=[g,c].map((a,i)=>[w.hunger(i,g),a.energy]);
    w.choose(g,c);
    const base=w.decisions(g,c);
    let jobs;
    frames=[[],[]];
    w.onDecision=actual=>{jobs=actual;};
    w.minds.forEach((m,i)=>{m.probe={id:who===i?id:-1,power,frames:frames[i]};});
    try{w.step(g,c);}finally{w.minds.forEach(m=>delete m.probe);delete w.onDecision;}
    w.terminalUser=null;
    $('labContext').textContent='Tour '+w.turn+' · '+(start%36>=24?'Nuit':'Jour')+' · '+w.food+' portions · '+w.wood+' bois · '+w.gems+' cristaux'+
      (w.turn===1||scene==='night'&&w.turn===26?' — '+scenes[scene][4]:'');
    const changes=[];
    panels.forEach((p,i)=>{
      const job=jobs[i],m=w.minds[i],trace=frames[i],choice=actions.indexOf(job.action);
      const counts=Array(32).fill(0);
      for(const step of trace)for(const j of step.fired)counts[j]++;
      const total=counts.reduce((a,b)=>a+b,0);
      if(choice>=0&&(trace.length!==12||total!==job.spikes))throw new Error('Trace neuronale incomplète');
      if(who!==i&&choice>=0)selected[i]=choice;
      p.cells.forEach(({b,v},j)=>{
        v.textContent=counts[j];
        b.classList.toggle('on',counts[j]>0);
        b.classList.toggle('chosen',j===choice);
        b.classList.toggle('stim',i===who&&j===id);
        b.disabled=!!w.rail.tickets[i];
        b.setAttribute('aria-label','Stimuler '+b.title+' · '+counts[j]+' impulsions');
      });
      p.choice.textContent=job.action==='off'&&!w.rail.tickets[i]?'Arrivée':showAction(job);
      p.info.textContent='Faim '+pct(before[i][0])+' → '+pct(w.hunger(i,g))+' · Énergie '+pct(before[i][1])+' → '+pct((i?c:g).energy);
      const ticket=w.rail.tickets[i];
      p.why.textContent=job.cause||(ticket?(ticket.onboard?'En route vers ':'Au quai pour ')+stations[ticket.to]:'Arrivée à '+stations[w.zones[i]]);
      raster(p,trace,total);
      const last=m.memory[m.memory.length-1];
      p.read.textContent=total+' impulsions · '+counts.filter(Boolean).length+'/32 actifs · '+m.learnedLinks+' liens appris · '+
        m.memory.length+' souvenirs · '+m.sleepUpdates+' corrections au repos'+(choice>=0?' · Bilan '+fmt(last.reward):'');
      if(job.action!==base[i].action)changes.push(names[i]+' passe de « '+showAction(base[i])+' » à « '+showAction(job)+' »');
    });
    $('labSignals').textContent=w.minds.map((mind,i)=>{
      const packet=mind.packet;
      if(packet?.turn!==w.turn)return names[i]+' · Aucun envoi ce tour';
      const bits=packet.bits.toString(2).padStart(12,'0').split('').reverse().join('');
      const symbol=actions.indexOf(packet.action);
      return names[i]+' → '+names[1-i]+' · A'+symbol+' · '+short[symbol]+' · '+bits+' · Bilan '+fmt(packet.reward);
    }).join('\n');
    const lex=w.language;
    $('labForecast').textContent=lex.diagnostics(names);
    const examples=lex.words.map((item,i)=>item.count<3?'':'D'+(i+1)+' · '+
      item.pair.map(a=>short[actions.indexOf(a)]).join(' + ')).filter(Boolean);
    $('labWords').textContent=lex.report(w.minds,w.turn,short)+
      (examples.length?'\nExemples du duo\n'+examples.slice(-3).join('\n'):'');
    $('labReception').textContent=jobs.map((job,i)=>names[i]+' · '+
      (job.strength?'signal A'+job.source+' pris en compte':'choix sans signal')+
      (job.sign?' · '+job.sign:'')+' · '+w.minds[i].exchanges+' ajustements').join('\n');
    $('labResult').textContent=who<0&&frames.every(f=>!f.length)?'Le train suit les décisions déjà prises. Avancez pour retrouver les voyageurs à destination.':who<0?
      (scene==='choice'&&w.turn===1?'Essayez de toucher « Bâtir » chez GIZEMO. Comparez son choix avec et sans stimulation.':
        'Le cercle doré indique la décision. Touchez un neurone pour tester son influence.'):
      !frames[who].length?'Le voyage ne nécessite pas de décision neuronale. Aucune stimulation appliquée.':
      names[who]+' · '+describe(id)+' · courant ajouté '+fmt(power)+' sur 4 pas · '+frames[who].filter(f=>f.fired.includes(id)).length+
      ' impulsions sur ce neurone. '+(changes.join(' · ')||'Même décision que sans stimulation.');
    play();
  }
  function reset(key){
    pause();scene=key;
    engine=new window.NeuroCore.NeuroCoreEngine({seed:2026});
    const w=engine.island,g=engine.gremlin,c=engine.companion;
    const [hg,hc,eg,ec]=scenes[scene];
    Object.assign(w,{auto:false,food:key==='fruit'?0:2,ripe:key==='fruit'?6:0,turn:key==='night'?25:0,
      wood:4,gems:3,novaHunger:hc,nextStudy:[0,0]});
    ['home','garden','tower'].forEach((kind,i)=>w.plots[i]={kind,level:1});
    if(key==='build')w.plan(3,'mill');
    if(key==='pc')w.terminalUser=0;
    if(key==='rail'){w.rail.station=1;w.rail.dir=-1;w.rail.end=7;w.rail.mines[3]=w.rail.mines[7]=1;}
    g.hunger=hg;g.energy=eg;c.energy=ec;c.enabled=true;
    lab.querySelectorAll('[data-scene]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scene===key)));
    run();
    w.auto=true;
  }
  lab.querySelectorAll('[data-scene]').forEach(b=>b.onclick=()=>reset(b.dataset.scene));
  $('labPower').oninput=()=>{$('labPowerValue').textContent=fmt(Number($('labPower').value));};
  $('labFrame').oninput=()=>{pause();clearTimeout(frameTimer);draw(Number($('labFrame').value)-1);};
  $('labRun').onclick=()=>{pause();run();};
  $('labReplay').onclick=()=>{pause();play();};
  $('labReset').onclick=()=>reset(scene);
  $('labAuto').onclick=()=>{
    if(running){pause();return;}
    running=true;$('labAuto').textContent='Pause';$('labAuto').setAttribute('aria-pressed','true');
    run();autoTimer=setInterval(()=>run(),5000);
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
  function advance(turns){
    pause();
    for(let i=1;i<turns;i++)engine.island.step(engine.gremlin,engine.companion);
    run();
  };
  $('labLearn').onclick=()=>advance(30);
  $('labLong').onclick=()=>advance(300);
  const N=window.NeuroCore;
  const rng=new N.SeededRNG(12), palette=new Map();
  const buttons=Array.from(lab.querySelectorAll('[data-shape]'));
  let vision;
  for(const button of buttons)button.onclick=()=>{
    pause();
    if(!vision){
      vision=new N.PatternLearner({seed:2028});
      for(let t=0;t<12;t++)for(const b of buttons){
        const grid=N.generateShapeGrid(b.dataset.shape,rng,.08);
        const result=vision.trainPattern(grid);
        palette.set(result.clusterId,b.textContent);
      }
    }
    const grid=N.generateShapeGrid(button.dataset.shape,rng,.10);
    const ctx=$('visionGrid').getContext('2d');
    grid.forEach((v,k)=>{
      ctx.fillStyle=v?'#81f5db':'#102438';
      ctx.fillRect(k%12*16,Math.floor(k/12)*16,15,15);
    });
    const r=vision.classify(grid);
    const name=palette.get(r.clusterId)||'Inconnu';
    $('visionResult').textContent='Dessin demandé · '+button.textContent+' — Réponse · '+name+
      ' — Groupe '+(r.clusterId+1)+' · '+r.spikeCounts[r.clusterId]+' impulsions sur '+r.totalSpikes;
  };
  reset('choice');
})();
