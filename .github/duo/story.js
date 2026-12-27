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
    [0,'NEUROCORE   /   UNE AVENTURE SUR L’ÎLE','NeuroCore','Le cercle de lumière','Avec GIZEMO et Nova'],
    [4,'01    /    LE SIGNAL','Une étoile tombe','« Tu as vu ça, Nova ? »','Une lueur vient des Monts.'],
    [8,'02    /    LE VOYAGE','Cap sur les mines','« Vite, le train ! »','Le dernier wagon les attend au Village.'],
    [13,'03    /    LA DÉCOUVERTE','Des éclats de ciel','GIZEMO ramasse les cristaux.','Nova étudie la lumière de chaque fragment.'],
    [18,'04    /    LE LEXIQUE','Un signe à deux','« Quand je trouve, tu analyses ! »','Trois fois les mêmes gestes, et un signe apparaît.'],
    [24,'05    /    LA MÉMOIRE VISUELLE','Une forme familière','« Je reconnais un cercle ! »','Même avec quelques pixels manquants.'],
    [30,'NEUROCORE    /    v1.51.0','La nuit s’illumine','À vous de les rejoindre','Découvrez GIZEMO et Nova sur Android.']
  ];
  const N=window.NeuroCore,rng=new N.SeededRNG(12),vision=new N.PatternLearner({seed:2028}),names=new Map();
  for(let i=0;i<12;i++)for(const a of ['+','O','/','T']){
    const r=vision.trainPattern(N.generateShapeGrid(a,rng,.08));names.set(r.clusterId,a);
  }
  const noisy=N.generateShapeGrid('O',rng,.10);
  if(names.get(vision.classify(noisy).clusterId)!=='O')throw Error('Cercle non reconnu');
  const ring=N.generateShapeGrid('O',rng,0);
  const tau=2*Math.PI;
  function star(x,y,r,tone){
    c.save();c.translate(x,y);c.fillStyle=tone;c.shadowBlur=16;c.shadowColor=tone;
    c.beginPath();for(let a=0;a<8;a++){
      const b=a*tau/8,R=a%2?r*.29:r;c.lineTo(R*Math.cos(b),R*Math.sin(b));
    }c.closePath();c.fill();c.restore();
  }
  function pair(y,scale,spread,t,hop=0){
    for(let i=0;i<2;i++){
      const x=300+(i?1:-1)*spread;
      c.save();c.translate(x,y+6*Math.sin(3*t+i*2)-hop*Math.abs(Math.sin(t*5+i)));
      c.scale(scale,scale);c.rotate(.045*Math.sin(t*3+i));
      c.fillStyle='#05132499';c.beginPath();c.ellipse(0,38,42,6,0,0,tau);c.fill();
      if(i)drawNova(c,{enabled:true,film:true,mood:'joueuse',name:'Nova'},-155,0,600,480,1.52,0,false,[0,0]);
      else drawIslandGremlin(c,g.getState(),0,0,1.12,mint);
      c.restore();
    }
  }
  function sky(t,j,p){
    c.save();c.translate(-70*p,125);
    islandArt(c,w,g,n,t,0,-1,null,{width:680,offset:340,east:j<3,night:j>=4,sunset:j<2});
    c.restore();
    const grad=c.createLinearGradient(0,125,0,560);
    grad.addColorStop(0,ink);grad.addColorStop(.2,'#07112620');grad.addColorStop(.62,'#07112633');grad.addColorStop(1,ink);
    rect(0,125,600,435,grad);
  }
  function link(t,amount){
    for(let h=0;h<2;h++)for(let i=0;i<25;i++){
      const f=(amount+.98-i*.012)%1, x=300+(h?1:-1)*155*(1-f);
      const y=378-133*Math.sin(f*1.57)+8*Math.sin(10*f+t*4);
      c.globalAlpha=1-i/25;dot(x,y,7-i*.22,h?violet:mint);
    }c.globalAlpha=1;
  }
  window.movieFrame=index=>{
    const t=index/24;gremlinAnimTime=t;
    const j=chapters.reduce((k,a,i)=>t>=a[0]?i:k,0),[start,tag,title,main,sub]=chapters[j];
    const d=t-start,L=(chapters[j+1]?.[0]||36)-start,p=d/L;
    c.setTransform(1.6,0,0,1.6,0,0);
    rect(0,0,600,750,ink);
    for(let i=0;i<100;i++)dot((i*113+15*t)%600,(i*i*13+15)%750,1+i%2*.4,i%2?'#36637b':'#383862');
    w.turn=j>=4?29:9;
    w.rail.tickets=[null,null];w.zones=[0,0];w.pos=[3,5];w.rail.station=0;
    if(j!==2&&j!==3)sky(t,j,p);
    if(j===0){
      for(let i=0;i<28;i++){
        const a=i*tau/28+t*.6;
        star(300+208*Math.cos(a),355+139*Math.sin(a),3+2*Math.sin(t*6+i),i%2?violet:mint);
      }
      pair(403,1.65+.28*ease(d),138+100*(1-ease(d)),t);
      txt('GIZEMO',162,535,19,mint);txt('NOVA',438,535,19,violet);
    }else if(j===1){
      const f=lim((p-.08)*1.27);
      for(let i=32;i>=0;i--){
        const h=lim(f-i*.01);
        star(48+430*h,165+142*h*h,(1-i/33)*(i?6:22),i?gold:ice);
      }
      if(f>.9){c.globalAlpha=1-(f-.9)*10;dot(478,307,(f-.9)*940,ice);c.globalAlpha=1;}
      pair(450,1.62,133+35*p,t,10);
    }else if(j===2){
      w.rail.tickets=[{to:3,onboard:false},{to:3,onboard:false}];
      map(0,1.57+.28*p,403-95*p,357,lim((d-1.4)/3.6));
      if(d<1.65){const f=lim(d/1.65);pair(465-66*f,1.28*(1-f),153-98*f,t,19)}
    }else if(j===3){
      map(3,1.5+1.1*ease(p),172-53*ease(p),298,0);
      rect(0,140,600,430,'#06122a44');
      for(let i=0;i<3;i++){
        const f=lim(d/1.5-i);if(f>0&&f<1)star(138+282*f,386-160*Math.sin(Math.PI*f),14+6*Math.sin(t*4),i===1?violet:mint);
      }
      pair(456,1.58,161,t,9);
    }else if(j===4){
      link(t,d/1.5);pair(447,1.68,160,t);
      const count=Math.min(3,Math.floor(d/1.5));
      for(let i=0;i<3;i++)dot(270+30*i,310,8,i<count?gold:'#34466b');
      if(count===3){dot(300,231,60,ink);txt('D1',300,232,46,gold)}
      else star(300,238,20+13*Math.sin(d*4),ice);
    }else if(j===5){
      const f=ease((d-2.3)/2.7);
      dot(300,290,141,'#05132ad9');
      for(let i=0;i<144;i++){
        const v=noisy[i]*(1-f)+ring[i]*f;
        const x=300+(i%12-5.5)*18,y=290+(Math.floor(i/12)-5.5)*18;
        if(v>0){c.globalAlpha=v;rect(x-7,y-7,14,14,f>.95?gold:i%2?mint:violet);c.globalAlpha=1;}
      }
      const x=300+104*Math.sin(t*3);star(x,290+104*Math.cos(t*3),10,ice);
      pair(463,1.48,187,t);
    }else{
      for(let i=0;i<54;i++){
        const a=i*tau/54+t*.4,R=90+122*ease(d/2);
        star(300+R*Math.cos(a),330+R*.76*Math.sin(a),5+3*Math.sin(t*5+i),[gold,violet,mint][i%3]);
      }
      pair(420,1.52+.34*ease(d),140,t,16);
    }
    c.save();c.globalAlpha=ease((d+.08)*2.8);
    txt(tag,300,43,17,j===6?gold:mint);
    txt(title,300,106,!j?66:46,ice,700,544*ease(d*2+.38));
    c.restore();
    c.save();c.globalAlpha=ease(d*2);
    txt(main,300,615+20*(1-ease(d*2)),32,ice);
    txt(sub,300,662,21,j===6?mint:'#c9dcef',500,541);
    c.restore();
    if(j===6)txt('philippe015.github.io/neurocore',300,706,19,ice,700);
    else{rect(34,710,532,3,'#2c4057');rect(34,710,532*t/36,3,mint);}
    if(j&&d<.28){c.globalAlpha=1-ease(d/.28);rect(0,0,600,750,ink);c.globalAlpha=1;}
    if(t>35.62){c.globalAlpha=lim((t-35.62)/.34);rect(0,0,600,750,'#030819');c.globalAlpha=1;}
    return film.toDataURL('image/jpeg',.94).split(',')[1];
  };
};
