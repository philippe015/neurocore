'use strict';
(function(){
  const panel=document.getElementById('webPlasticityPanel');
  const out=document.getElementById('webPlasticityReports');
  if(!panel||!out) return;
  function refresh(){
    if(!panel.open) return;
    const engine=window.__neurocoreEngine;
    if(!engine) return;
    if(window.__neurocoreVisitMode) {out.textContent='Indicateurs privés indisponibles en mode visite.';return;}
    const nets=[
      ['GIZEMO · langage',engine.sequence.net],
      ['GIZEMO · motricité',engine.agent.net],
      ['GIZEMO · vision',engine.pattern.net],
      ['GIZEMO · anomalies',engine.anomaly.net],
      ['Nova · langage',engine.companion.sequence.net]
    ];
    const fragment=document.createDocumentFragment();
    for(const [name,net] of nets){
      const s=NeuroCorePlasticity.report(net);
      const section=document.createElement('section');
      section.style.cssText='border:1px solid var(--border);border-radius:8px;padding:10px;min-width:0';
      const heading=document.createElement('strong');heading.textContent=name;
      const lines=document.createElement('p');lines.className='hint';
      lines.textContent='Gain STDP ×'+s.gain.toFixed(2)+' · '+s.learnedTicks.toLocaleString('fr-FR')+' ticks appris';
      const delta=document.createElement('p');delta.className='hint';
      delta.textContent=s.sampleSize?'↑ '+s.strengthened+' / ↓ '+s.weakened+' sur '+s.sampleSize+' synapses suivies · Δ moyen '+s.meanDelta.toFixed(5):'En attente d’une fenêtre de mesure.';
      section.append(heading,lines,delta);fragment.append(section);
    }
    out.replaceChildren(fragment);
  }
  panel.addEventListener('toggle',refresh);
  setInterval(refresh,2000);
})();
