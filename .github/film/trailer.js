// This function is inserted into the app closure for the capture only.
window.initTrailer=()=>{
  const film=document.createElement('canvas');
  film.width=960;film.height=1200;
  const c=film.getContext('2d',{alpha:false});
  const E=window.NeuroCore.NeuroCoreEngine;
  const e=new E(), w=e.island,g=e.gremlin,n=e.companion;
  n.enabled=true;
  const mint='#72fbe0',violet='#d0a3ff',ice='#f4f8ff',gold='#ffce80',ink='#071126';
  const rect=(x,y,b,h,t)=>{c.fillStyle=t;c.fillRect(x,y,b,h)};
  const dot=(x,y,r,t)=>{c.fillStyle=t;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()};
  function txt(s,x,y,size,color=ice,weight=700,max=530,align='center'){
    c.textAlign=align;c.textBaseline='middle';c.fillStyle=color;
    c.font=weight+' '+size+'px "DejaVu Sans",sans-serif';c.fillText(s,x,y,max);
  }
  const lim=x=>Math.max(0,Math.min(1,x)),ease=x=>1-(1-lim(x))**4;
  const setups=['home','garden','tower','mill','home','garden'];
  setups.forEach((kind,i)=>{w.plots[i]={kind,level:i%3+1};w.designs[i]={style:i%3,who:i%2}});
  w.rail.end=7;w.rail.mines[3]=3;w.rail.mines[5]=2;w.rail.mines[7]=1;
  w.rail.station=0;w.rail.dir=1;w.food=4;w.ripe=4;w.pos=[3,5];w.zones=[0,0];
  const lab=new E(),brain=lab.island,frames=[[],[]];
  brain.plots[0]={kind:'home',level:1};brain.plots[1]={kind:'garden',level:1};
  brain.plots[2]={kind:'tower',level:1};brain.food=2;brain.auto=false;
  lab.gremlin.hunger=.94;brain.novaHunger=.88;lab.companion.enabled=true;
  brain.minds.forEach((m,i)=>m.probe={frames:frames[i],id:-1,power:0});
  brain.step(lab.gremlin,lab.companion);
  if(frames.some(a=>a.length!==12))throw Error('Missing LIF trace');
  function duo(y,scale,t){
    c.save();c.translate(300,y);c.scale(scale,scale);
    drawIslandGremlin(c,g.getState(),-72,0,1.12,mint);
    drawNova(c,n,-72,0,600,480,1.52,0,false,[72,0]);c.restore();
  }
  function map(z,zoom,x,y,f,people=false){
    c.save();c.beginPath();c.rect(0,118,600,464);c.clip();
    c.translate(300,350);c.scale(zoom,zoom);c.translate(-x,-y);
    islandArt(c,w,g,n,gremlinAnimTime,f,z*6,(_,pts)=>{
      if(!people)return;
      if(pts[0])drawIslandGremlin(c,g.getState(),...pts[0],.66,mint);
      if(pts[1])drawNova(c,n,260,200,600,480,.94,0,false,pts[1]);
    });
    c.restore();
    const fade=c.createLinearGradient(0,118,0,582);
    fade.addColorStop(0,ink);fade.addColorStop(.14,'#07112600');fade.addColorStop(.84,'#07112600');fade.addColorStop(1,ink);
    rect(0,118,600,464,fade);
  }
  const chapters=[
    [0,'NEUROCORE   /   ANDROID','NeuroCore','Deux compagnons. Une île.','GIZEMO et Nova font leurs propres choix.'],
    [4,'01    /    LE VILLAGE','Une île à construire','Récolter, étudier ou bâtir ?','Leurs priorités changent avec leurs besoins.'],
    [10,'02    /    SOUS LE CAPOT','64 neurones en action','La faim décide du prochain geste.','Chaque point lumineux indique une impulsion.'],
    [16,'03    /    EXPLORATION','Huit cartes à explorer','Du minerai aux premiers rails','Les mines fournissent du fer et du cristal.'],
    [22,'04    /    VOYAGES AUTONOMES','Le train arrive','Qui va monter à bord ?','Chacun choisit sa gare et son moment.'],
    [28,'05    /    APPRENTISSAGE','La nuit au refuge','Revoir ses erreurs pour progresser','Leurs souvenirs orientent les choix suivants.'],
    [32,'PHILOU CYBERPUNK    /    ANDROID','NeuroCore','Découvrez l’île de Nova','Version 1.49.0    •    APK Android'],
  ];
  window.movieFrame=index=>{
    const t=index/24;gremlinAnimTime=t;
    const j=chapters.reduce((k,a,i)=>t>=a[0]?i:k,0),[start,tag,title,main,sub]=chapters[j];
    const d=t-start,L=(chapters[j+1]?.[0]||36)-start,p=d/L;
    c.setTransform(1.6,0,0,1.6,0,0);
    rect(0,0,600,750,ink);
    for(let i=0;i<100;i++)dot((i*113+15*t)%600,(i*i*13+15)%750,1+i%2*.4,i%2?'#36637b':'#383862');
    w.turn=j===5?29:9;
    w.rail.tickets=[null,null];w.zones=[0,0];w.pos=[3,5];w.rail.station=0;
    if(j===0||j===6){
      c.save();c.translate(0,145);
      islandArt(c,w,g,n,t,0,-1,null,{width:600,offset:315,east:j===0,night:j===6,sunset:j===0});c.restore();
      const grad=c.createLinearGradient(0,145,0,535);
      grad.addColorStop(0,ink);grad.addColorStop(.22,'#07112620');grad.addColorStop(.63,'#07112633');grad.addColorStop(1,ink);
      rect(0,145,600,390,grad);
      duo(415+6*Math.sin(t*3),1.6+.23*ease(d*2)+.04*Math.sin(t*3),t);
      txt('GIZEMO',166,548,18,mint);txt('NOVA',434,548,18,violet);
    }else if(j===1){
      const shot=Math.floor(d/2),k=d%2/2;
      if(shot===0)map(0,1+.16*k,300,240,k,true);
      else if(shot===1)map(0,1.7,246+94*k,220,k,true);
      else map(0,1.45-.43*k,304,255,k,true);
    }else if(j===2){
      const step=Math.min(11,Math.floor(d*2));
      for(let a=0;a<2;a++){
        const tone=a?violet:mint,y=167+a*205;
        txt(a?'NOVA':'GIZEMO',42,y,17,tone,700,180,'left');
        const count=frames[a].slice(0,step+1).reduce((s,row)=>s+row.fired.length,0);
        txt(count+' impulsions',558,y,17,ice,500,230,'right');
        for(let i=0;i<32;i++){
          const x=64+i%8*67,v=y+36+Math.floor(i/8)*38;
          const hit=frames[a][step].fired.includes(i);
          if(hit){c.shadowColor=tone;c.shadowBlur=20;}
          dot(x,v,hit?14:10,hit?tone:'#243857');c.shadowBlur=0;
          if(i===1){c.strokeStyle=gold;c.lineWidth=2;c.beginPath();c.arc(x,v,17,0,Math.PI*2);c.stroke()}
        }
      }
      txt('PAS '+(step+1)+' / 12     •     ACTION : MANGER',300,565,16,gold);
    }else if(j===3){
      if(d<2){atlas=true;map(0,1,300,240,0);atlas=false;}
      else if(d<4){map(3,1.05+.44*(d-2),300-83*(d-2),240+24*(d-2),0);}
      else{map(3,2.65+.18*(d-4),115,318,0);txt('MONTS    /    MINE NIVEAU 3',300,549,17,gold);}
    }else if(j===4){
      w.rail.station=0;w.zones=[0,0];w.rail.tickets=[{to:1,onboard:false},{to:2,onboard:false}];
      if(d<2){map(0,1.85,435-25*d,364,0);}
      else if(d<4){map(0,1.85,340,358,.43*(d-2));}
      else{w.rail.station=1;w.zones=[1,1];w.rail.tickets=[null,{to:2,onboard:true}];map(1,1.5,300,325,(d-4)*.52);}
    }else{
      map(0,1.14+.17*d,300-28*d,225,0,true);
      txt('MÉMOIRE LOCALE    /    512 EXPÉRIENCES PAR COMPAGNON',300,554,15,mint);
    }
    c.save();c.globalAlpha=ease((d+.08)*2.8);
    txt(tag,300,43,17,j===6?gold:mint);
    txt(title,300,106,j===6||!j?66:46,ice,700,544*ease(d*2+.38));
    c.restore();
    c.save();c.globalAlpha=ease(d*2);
    txt(main,300,615+20*(1-ease(d*2)),32,ice);
    txt(sub,300,662,21,j===6?mint:'#c9dcef',500,541);
    c.restore();
    if(j===6)txt('philippe015.github.io/neurocore',300,706,19,ice,700);
    else{rect(34,710,532,3,'#2c4057');rect(34,710,532*t/36,3,mint);}
    if(j&&d<.25)rect(0,0,600*(1-ease(d*4)),750,mint);
    if(t>35.62){c.globalAlpha=lim((t-35.62)/.34);rect(0,0,600,750,'#030819');c.globalAlpha=1;}
    return film.toDataURL('image/jpeg',.94).split(',')[1];
  };
};
