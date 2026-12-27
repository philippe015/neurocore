(() => {
  'use strict';
  const get=id=>document.getElementById(id+'149');
  const names=['Village','Forêt','Lagune','Monts','Rivière','Dunes','Falaises','Aurore'];
  const motives={visite:'changer de secteur',mine:'visiter la mine',explorer:'découvrir un secteur',chantier:'rejoindre le chantier'};
  const stops=names.map(name=>{
    const li=document.createElement('li');
    li.textContent=name;
    get('stops').appendChild(li);
    return li;
  });
  let e,w;
  function step(){w.step(e.gremlin,e.companion);}
  function render(){
    const r=w.rail;
    stops.forEach((li,z)=>{
      if(z===r.station)li.setAttribute('aria-current','location');
      else li.removeAttribute('aria-current');
    });
    get('turn').textContent='Tour '+w.turn+' · Train à '+names[r.station]+' · '+r.cargo+' lots à bord';
    ['g','n'].forEach((id,i)=>{
      const j=r.journeys[i],t=r.tickets[i];
      const state=!t?'Sur place à '+names[w.zones[i]]:t.from!==undefined?'À pied vers '+names[t.from]:
        t.onboard?'À bord':w.boarding(i)?'Départ imminent':'À quai';
      get(id).textContent=(i?'Nova':'GIZEMO')+' · '+state+(t?' → '+names[t.to]:'')+
        (j?' · '+(t?'Objectif':'Dernier voyage')+' · '+motives[j.reason]+(t?'':' ('+names[j.to]+')'):'');
    });
  }
  function reset(){
    e=new window.NeuroCore.NeuroCoreEngine();
    e.companion.enabled=true;
    w=e.island;
    w.rail.end=7;
    w.rail.mines[3]=w.rail.mines[7]=1;
    for(let k=0;k<56;k++)step();
    render();
  }
  get('tick').onclick=()=>{step();render();};
  get('reset').onclick=reset;
  get('next').onclick=()=>{
    for(let k=0;k<180;k++){
      step();
      if([0,1].some(i=>w.boarding(i)&&!w.rail.tickets[i].onboard)){
        render();return;
      }
    }
    render();
    get('turn').textContent+=' · Aucun départ imminent après 180 tours';
  };
  reset();
})();
