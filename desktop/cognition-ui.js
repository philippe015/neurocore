'use strict';
window.NeuroCoreCognitionUI={mount(getEngine,onSave){
  const panel=document.getElementById('cognitionPanel'),toggle=document.getElementById('cognitionEnabled'),host=document.getElementById('cognitionReports');
  const verbs=['Explorer','Manger','Dormir','Récolter','Étudier','Collecter','Construire','Ordinateur'];
  const fmt=n=>Number.isFinite(n)?n.toFixed(2).replace('.',','):'—';
  function refresh(){
    if(!panel.open||document.hidden)return;
    const e=getEngine(),w=e.island;
    toggle.checked=w.cognitionEnabled;
    host.replaceChildren();
    w.profiles.forEach((p,i)=>{
      const c=p.cognition,l=c.last,section=document.createElement('section');
      section.style.cssText='border:1px solid rgba(148,163,184,.25);border-radius:10px;padding:10px;min-width:0';
      const add=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;section.append(node);return node;};
      add('strong',(i?e.companion:e.gremlin).name);
      add('p',p.steps+' décisions du profil · '+c.cells.reduce((n,v)=>n+v.n,0)+' comparaisons contextuelles');
      add('p',l?'Tour '+l.turn+' · '+verbs[l.k%8]+' · '+(l.k>=8?'nuit':'jour')+' · '+l.samples+' souvenirs proches':'En observation : pas encore assez de souvenirs comparables.');
      if(l){
        add('p','Prévision initiale '+fmt(l.base)+' · contextuelle '+fmt(l.recall)+' · retenue '+fmt(l.used)+' · résultat '+fmt(l.reward));
        add('p','Poids utilisé : '+Math.round(l.weight*100)+' %');
      }
      const table=document.createElement('table');table.style.cssText='width:100%;font-size:12px;text-align:right';
      function row(values,heading=false){const tr=document.createElement('tr');values.forEach((text,j)=>{const td=document.createElement(heading?'th':'td');td.textContent=text;if(!j)td.style.textAlign='left';tr.append(td);});table.append(tr);}
      row(['Action','Essais','Base','Contexte','Poids'],true);
      c.cells.forEach((v,k)=>{if(v.n)row([verbs[k%8]+(k>=8?' · nuit':''),String(v.n),fmt(v.base),fmt(v.recall),Math.round(c.weight(k)*100)+' %']);});
      section.append(table);host.append(section);
    });
  }
  toggle.onchange=()=>{getEngine().island.cognitionEnabled=toggle.checked;onSave();refresh();};
  panel.addEventListener('toggle',refresh);
  setInterval(refresh,2000);
}};
