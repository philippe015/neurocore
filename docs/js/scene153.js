(()=>{
  const $=id=>document.getElementById(id);
  const panel=$('immersion');
  const camera=createIslandView(panel,[[182,188],[300,145],[418,188],[170,306],[300,350],[430,306],[74,246],[526,246],[300,246]],
    ['Village','Forêt','Lagune','Monts','Rivière','Dunes','Falaises','Aurore']);
  let w,g,c,jobs,time=0,last=0,visible=false,raf;
  function preset(){
    const e=new NeuroCore.NeuroCoreEngine({seed:2026});
    w=e.island;g=e.gremlin;c=e.companion;
    c.enabled=true;
    ['home','garden','tower','mill','garden','home'].forEach((kind,k)=>w.plots[k]={kind,level:1});
    Object.assign(w,{auto:false,food:3,ripe:4,novaHunger:.25,pos:[3,4],zones:[0,0]});
    g.hunger=.85;g.energy=.86;c.energy=.91;
    w.rail.end=7;w.rail.mines[3]=2;
    const key=$('scene153').value;
    if(key==='train')w.rail.tickets=[{to:3,onboard:true},{to:3,onboard:true}];
    if(key==='home'){w.turn=26;w.beds=[0,0];w.pos=[0,0];g.energy=c.energy=.28}
    if(key==='mine'){
      w.zones=[3,3];w.pos=[21,22];w.rail.stock[3]=4;g.hunger=.15;
      w.rail.dest=[18,18];
    }
    camera.sync(g,c);time=0;last=0;
    jobs=w.decisions(g,c);
  }
  function loop(now){
    if(!visible||!camera.active)return;
    if(last&&!$('stop153').checked)time+=Math.min(.1,(now-last)/1000);
    last=now;
    if(time>=5){
      time-=5;w.step(g,c);jobs=w.decisions(g,c);
    }
    camera.render(w,g,c,jobs,w.turn*5+time,time/5);
    raf=requestAnimationFrame(loop);
  }
  function start(){
    cancelAnimationFrame(raf);last=0;
    if(visible&&camera.active)raf=requestAnimationFrame(loop);
  }
  function reset(){
    preset();
    if(!camera.active)$('eyeButtons').children[1].click();
    start();
  }
  $('eyeButtons').addEventListener('click',()=>{if(!w)preset();start()});
  $('scene153').onchange=reset;
  $('again153').onclick=reset;
  new IntersectionObserver(entries=>{
    visible=entries[0].isIntersecting;
    if(visible&&!w)reset();else start();
  }).observe(panel);
})();

// Les captures de la page d’accueil ouvrent la scène correspondante.
document.querySelectorAll('#views154 [data-start]').forEach(link=>{
  link.addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    document.getElementById('scene153').value=link.dataset.start;
    document.getElementById('stop153').checked=false;
    document.getElementById('again153').click();
    document.querySelector('#eyeButtons button:nth-child(2)').click();
    if(link.dataset.start==='train'){
      const peer=document.getElementById('eyePeer');
      peer.disabled=false;
      peer.click();
    }
  });
});
