// Scène locale de présentation. Aucun accès aux sauvegardes ni aux recherches Web.
(()=>{
  const $=id=>document.getElementById(id);
  const surface=$('surface'),orbital=$('orbital'),region=$('novaRegion'),cv=$('novaGlobe'),ctx=cv.getContext('2d');
  const regions=['Village','Forêt','Lagune','Monts','Rivière','Dunes','Falaises','Aurore'];
  const sites=[[182,188],[300,145],[418,188],[170,306],[300,350],[430,306],[74,246],[526,246],[300,246]];
  const e=new NeuroCore.NeuroCoreEngine({seed:2026}),w=e.island,g=e.gremlin,c=e.companion;
  c.enabled=true;
  Object.assign(w,{auto:false,turn:9,tech:[3,3,3],food:5,ripe:4,pos:[3,45],zones:[0,7]});
  w.rail.end=7;w.rail.mines[3]=2;w.rail.mines[6]=1;
  for(let i=0;i<48;i++){
    const kind=['home','garden','mill','tower','home','garden'][(i+Math.floor(i/6))%6];
    w.plots[i]={kind,level:2+i%4};
    w.designs[i]=w.designFor(kind,i%2);
  }
  const jobs=w.decisions(g,c),frame=document.createElement('canvas');
  frame.width=800;frame.height=560;
  const camera=createIslandView($('planete'),sites,regions,frame);
  const hint=$('orbitHint'),prompt=hint.textContent;
  regions.forEach((name,i)=>region.add(new Option(name,String(i))));
  const globe=createPlanet(cv,regions,fly,i=>region.value=String(i),z=>{
    $('scaleNova').textContent=Math.round(100*z)+' %';
    $('farther').disabled=z<=1;
    $('nearer').disabled=z>=4;
  });
  globe.focus(0,true);
  $('farther').disabled=true;
  $('farther').onclick=()=>globe.zoomBy(1/1.5);
  $('nearer').onclick=()=>globe.zoomBy(1.5);
  $('scaleNova').onclick=()=>globe.zoomBy(1);
  region.onchange=()=>globe.focus(Number(region.value));
  $('descend').onclick=()=>fly(Number(region.value)*6);
  $('ascend').onclick=()=>globe.reverse();
  $('depth').oninput=event=>globe.altitude(Number(event.target.value)/100);
  function fly(i){
    const z=Math.floor(i/6),name=regions[z]+' · '+w.blueprints[w.plots[i].kind].name;
    if(!camera.prepareFlight()){
      hint.textContent=name+'. Le survol 3D nécessite WebGL. Le globe reste disponible.';
      return;
    }
    $('landmark').textContent=name;
    surface.hidden=false;orbital.hidden=true;
    hint.textContent='Glissez pour tourner ou incliner la caméra. Déplacez le curseur pour modifier la hauteur.';
    globe.fly(i);
  }
  let visible=false,last=0;
  function loop(now){
    if(!visible)return;
    requestAnimationFrame(loop);
    if(now-last<(globe.flying?34:60))return;
    last=now;
    const t=now/1000,flight=globe.advance();
    const view={planet:true};
    const tau=Math.PI*2, sin=Math.sin;
    const poly=(color,...pts)=>{
      ctx.beginPath();ctx.moveTo(pts[0],pts[1]);
      for(let i=2;i<pts.length;i+=2)ctx.lineTo(pts[i],pts[i+1]);
      ctx.closePath();ctx.fillStyle=color;ctx.fill();
    };
    const oval=(x,y,a,b,color)=>{
      ctx.beginPath();ctx.ellipse(x,y,a,b,0,0,tau);ctx.fillStyle=color;ctx.fill();
    };
    const line=(x,y,u,v,col,size=2)=>{
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.lineWidth=size;ctx.strokeStyle=col;ctx.stroke();
    };
    function label(str,x,y,col,size=16) {
      ctx.font='bold '+size+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillStyle=col;ctx.fillText(str,x,y,112);
    }
    function drawPlot(i,x,y,scale){
      const p=w.plots[i],active=w.project?.site===i;
      ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
      oval(0,4,50,24,'#0e3549aa');
      if(!view)oval(0,0,49,23,i===selected?'#fff39c':active?'#51fff3':'#94d4ae');
      oval(0,0,45,view?13:20,view?'#26554d':'#285456');
      if(!p){
        label(active?'◆':'+',0,-2,active?'#93fffb':'#e0ffde',29);
        if(active){line(-30,0,-30,-44,'#522c36',4);poly('#ffb050',-30,-44,-6,-37,-30,-28);}
      }else{
        const h=22+Math.min(3,p.level)*7;
        const style=w.designs[i]?.style;
        const roof=style===0?'#279c68':style===1?'#bd5939':style===2?'#3254a2':null;
        if(p.kind==='garden'){
          for(let j=0;j<3;j++){
            const v=j*10-13;
            line(-30,v,30,v,'#74453b',9);
            for(let k=0;k<5;k++){
              const u=k*13-26;
              line(u,v,u,v-14,'#5add79',3);
              oval(u-3,v-8,5,2,'#acfa86');if(w.ripe)oval(u,v-14,4,4,['#ffc766','#ff8198','#fff3ae'][j]);
            }
          }
        }else if(p.kind==='tower'){
          poly('#94a6dd',-19,4,-13,-h,13,-h,19,4);
          for(let j=0;j<Math.min(3,p.level);j++)line(-11,-9-j*10,11,-9-j*10,'#314876',5);
          oval(0,-h,24,19,roof||'#9b93ff');oval(-6,-h-4,9,8,'#daffff');
          line(6,-h,31,-h-16,'#303a68',11);oval(31,-h-16,6,7,'#88ffff');
        }else{
          poly('#e7a969',-29,3,-29,-h,9,-h,9,8);
          poly('#9f5651',9,8,9,-h,32,-h-6,32,1);
          poly('#fff1bd',-29,-h,-10,-h-22,9,-h);
          poly(roof||(p.kind==='home'?'#ff785f':'#55ceed'),-10,-h-22,16,-h-26,40,-h-4,9,-h+2);
          line(-35,-h+3,-10,-h-22,'#693455',5);line(-10,-h-22,10,-h+2,'#693455',5);
          line(-11,3,-11,-13,'#432d48',12);line(16,-h+10,26,-h+7,'#fff7a4',9);
          if(p.kind==='mill'){
            ctx.save();ctx.translate(-9,-h+1);ctx.rotate(t);
            for(let j=0;j<4;j++){ctx.rotate(Math.PI/2);poly('#fff3bc',0,0,3,-25,11,-25,7,-8);}
            oval(0,0,5,5,'#905d46');ctx.restore();
          }
        }
        // Décor local au terrain, sans changer les zones tactiles.
        const base=p.kind==='garden'?-20:-h;
        if(style===0){
          line(-30,2,-30,base-6,'#24573d',5);
          for(let j=0;j<6;j++){
            const u=-30+j*7,v=base-8-4*Math.sin(j);
            oval(u,v,8,6,j%2?'#50be72':'#208555');
            oval(u-1,v-3,3,2,'#b3ed85');
            if(j%2)oval(u+2,v,2,2,'#fff09a');
          }
          for(let j=0;j<3;j++)oval(-30+j%2*4,base+5+j*6,5,4,'#67d98e');
        }else if(style===1){
          const x=p.kind==='garden'?-25:21;
          line(x,base+5,x,base-24,'#784333',8);
          line(x-5,base-24,x+5,base-24,'#ffd191',4);
          if(p.kind==='garden'||p.kind==='tower'){
            poly('#bc6a3e',-40,base,-27,base-15,-12,base);
            line(-34,base,-34,3,'#da9a57',4);
            line(-18,base,-18,3,'#da9a57',4);
          }else{
            for(let j=0;j<3;j++)line(-27,-5-j*6,-19,-5-j*6,'#985336',3);
            line(-32,base+1,-10,base-20,'#ffe0a2',3);
          }
        }else if(style===2){
          const y=p.kind==='garden'?-28:-18;
          line(31,y+4,31,3,'#8dcad8',4);
          poly('#132f69',17,y-5,40,y-10,46,y+3,23,y+8);
          for(let j=0;j<=3;j++)line(17+j*8,y-5-j*1.7,23+j*8,y+8-j*1.7,'#75e7ff',1.4);
          line(20,y+1,43,y-4,'#a8e9ff',1.5);
          line(17,y-5,40,y-10,'#b9ffff',2);
        }
        if(w.designs[i]?.architecture){
          if(p.kind==='garden'){
            for(const x of [-25,25])line(x,-32,x,2,'#f3c780',3);
            line(-29,-31,29,-31,'#a7643c',7);
            for(let x=-24;x<=24;x+=8)oval(x,-35,5,6,'#77f9ad');
          }else if(p.kind==='home'){
            for(const x of [-33,-17,5])line(x,-17,x,5,'#ffdda9',3);
            poly('#ae493b',-37,-16,-30,-25,10,-25,6,-16);
          }else if(p.kind==='mill'){
            for(const x of [13,25]){line(x,-h-12,x,-h-35,'#565882',8);line(x-5,-h-35,x+5,-h-35,'#ffc578',4);}
          }else{
            oval(0,-h-8,25,24,'#31519d');oval(-6,-h-15,11,10,'#60c9f5');
            line(-26,-h,26,-h,'#f6d389',4);label('✦',7,-h-10,'#fffac9',18);
          }
        }
        if(p.level<=3){
          for(let j=0;j<p.level;j++)oval((j-(p.level-1)/2)*10,13,3,3,'#ffe885');
        }else{
          oval(0,13,30,10,'#101e38');
          label('N'+p.level,0,13,'#ffe885',p.level>=10000?10:13);
        }
      }
      if(!view && p?.kind==='home'){
        const inside=w.beds.map((bed,k)=>bed===i&&(k===0||c.enabled)?(k?c.name:g.name):'').filter(Boolean);
        if(inside.length){
          oval(0,-(22+Math.min(3,p.level)*7)-31,53,14,'#12162e');
          label(inside.join(' + ')+'  zZ',0,-(22+Math.min(3,p.level)*7)-31,'#fee6a1',15);
          oval(-10,-8,5,7,'#ffec93');
        }
      }
      if(p?.kind==='tower'&&w.visits[0]+w.visits[1]>0){
        ctx.strokeStyle='#c4eaff';ctx.lineWidth=2;
        ctx.beginPath();ctx.arc(0,-28-Math.min(3,p.level)*7,25+sin(t*3)*3,0,tau);ctx.stroke();
      }
      if(!view)label(String(i+1),0,34,'#ffffff',15);
      ctx.restore();
    }

    if(!flight&&!surface.hidden){surface.hidden=true;orbital.hidden=false;hint.textContent=prompt}
    if(!flight||flight.blend<1)globe.render(w,g,c,drawPlot);
    if(flight){
      $('depth').value=Math.round(flight.progress*100);
      if(flight.blend>0){
        const scene=camera.aerial(w,c,jobs,t,0,flight.site,flight.approach,flight.orbit,flight.tilt);
        if(!scene){globe.stop();return}
        ctx.save();ctx.globalAlpha=flight.blend;
        ctx.drawImage(scene,50,0,700,560,0,0,cv.width,cv.height);ctx.restore();
      }
    }

  }
  new IntersectionObserver(([entry])=>{
    if(entry.isIntersecting===visible)return;
    visible=entry.isIntersecting;
    if(visible)requestAnimationFrame(loop);
  }).observe(cv);
})();
