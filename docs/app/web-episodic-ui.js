'use strict';
(function(){
  const panel=document.getElementById('webEpisodicPanel'),out=document.getElementById('webEpisodicReports');
  if(!panel||!out)return;
  const names={walk:'Exploration',eat:'Repas',harvest:'Récolte',study:'Étude',gather:'Collecte',build:'Construction',computer:'Ordinateur'};
  const number=n=>n.toLocaleString('fr-FR');
  function refresh(){
    if(!panel.open)return;
    if(window.__neurocoreVisitMode){out.textContent='Souvenirs privés indisponibles en mode visite.';return;}
    const island=window.__neurocoreEngine?.island;
    if(!island)return;
    const fragment=document.createDocumentFragment();
    for(const [i,name] of ['GIZEMO','Nova'].entries()){
      const a=island.minds[i].episodic;
      const section=document.createElement('section');
      section.style.cssText='border:1px solid var(--border);border-radius:8px;padding:10px;min-width:0;overflow-wrap:anywhere';
      const add=(tag,t)=>{const e=document.createElement(tag);e.textContent=t;if(tag==='p')e.className='hint';section.append(e);return e;};
      add('strong',name);
      add('p',number(a.episodes.length)+' / 192 souvenirs · '+number(a.sessions)+' entrées au refuge · '+number(a.consolidated)+' rejeux réussis');
      if(a.last.length){
        add('p','Dernière consolidation : '+a.last.map(r=>(names[r.action]||r.action)+' (tour '+number(r.turn)+') : erreur '+r.before.toFixed(3)+' → '+r.after.toFixed(3)).join(' · '));
      }else add('p',a.sessions?'Aucun souvenir à corriger lors du dernier repos.':'En attente du prochain sommeil.');
      if(a.episodes.length){
        add('strong','Derniers souvenirs retenus');
        const ul=add('ul','');ul.style.cssText='padding-inline-start:20px;margin:6px 0';
        for(const e of a.episodes.slice(-5).reverse()){
          const li=document.createElement('li');
          li.textContent='Tour '+number(e.turn)+' · '+(names[e.action]||e.action)+' · '+(['Bois','Cristal','Ordinateur'][e.site-island.mapSize]||'case '+(e.site+1))+' · résultat '+(e.reward>=0?'+':'')+e.reward.toFixed(2)+' · '+number(e.replays)+' rejeu(x)';
          ul.append(li);
        }
      }else add('p','Les expériences à impact significatif apparaîtront au fil des tours.');
      fragment.append(section);
    }
    out.replaceChildren(fragment);
  }
  panel.addEventListener('toggle',refresh);
  setInterval(refresh,2000);
})();
