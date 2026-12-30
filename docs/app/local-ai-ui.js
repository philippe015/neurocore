'use strict';
window.NeuroCoreLocalAIUI={mount({context,speak}){
  const $=id=>document.getElementById(id),api=window.neurocoreLocalAI;
  const status=$('localAIStatus'),port=$('localAIPort'),model=$('localAIModel'),speaker=$('localAISpeaker'),prompt=$('localAIPrompt'),log=$('localAILog');
  const history={gizmo:[],nova:[]};let busy=false,connectedPort=null;
  try{const saved=localStorage.getItem('ncLocalAIPort');if(saved&&/^\d{4,5}$/.test(saved))port.value=saved;}catch{}
  function setStatus(text){status.textContent=text;}
  function state(){
    $('localAIConnect').disabled=busy;$('localAISend').disabled=busy||!model.value||connectedPort!==port.value;
    $('localAICancel').disabled=!busy; $('localAIClear').disabled=busy;
    port.disabled=model.disabled=speaker.disabled=busy;
  }
  function render(){
    log.replaceChildren();
    for(const item of history[speaker.value]){
      const line=document.createElement('div');line.style.cssText='padding:8px 10px;border-radius:8px;margin:4px 0;background:'+(item.role==='user'?'rgba(56,189,248,.12)':'rgba(139,247,216,.10)');
      const label=document.createElement('strong');label.textContent=item.role==='user'?'Toi':speaker.value==='nova'?'Nova · IA locale':'Gizmo · IA locale';
      const text=document.createElement('div');text.textContent=item.content;text.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px';
      line.append(label,text);log.append(line);
    }
    log.scrollTop=log.scrollHeight;
  }
  async function connect(){
    if(busy)return;busy=true;connectedPort=null;model.replaceChildren(new Option('Recherche…',''));state();setStatus('Recherche des modèles sur 127.0.0.1:'+port.value+'…');
    try{const r=await api.models({port:port.value});model.replaceChildren(...r.models.map(name=>new Option(name,name)));connectedPort=port.value;try{localStorage.setItem('ncLocalAIPort',port.value);}catch{}setStatus('Connecté · '+r.models.length+' modèle(s).');}
    catch(e){model.replaceChildren(new Option('Non connecté',''));setStatus(e.message.replace(/^.*Error: /,'')+' Le cerveau neuronal reste disponible.');}
    finally{busy=false;state();}
  }
  async function send(){
    const q=prompt.value.trim(),who=speaker.value;
    if(!q||busy||!model.value||connectedPort!==port.value)return;
    const prior=history[who].slice(-6);
    history[who].push({role:'user',content:q});prompt.value='';render();busy=true;state();
    setStatus('Réflexion de '+(who==='nova'?'Nova':'Gizmo')+'… (le délai dépend du modèle)');
    try{
      const r=await api.chat({port:port.value,model:model.value,speaker:who,prompt:q,history:prior,tokens:Number($('localAITokens').value),context:$('localAIContext').checked?context():null});
      history[who].push({role:'assistant',content:r.reply});history[who]=history[who].slice(-40);render();
      setStatus('Réponse en '+(r.ms/1000).toFixed(1)+' s'+(r.limited?' · limite de jetons atteinte.':'.'));
      if($('localAIVoice').checked)Promise.resolve(speak(who,r.reply)).catch(()=>{});
    }catch(e){history[who].pop();prompt.value=q;render();setStatus(e.message.replace(/^.*Error: /,'')+' Le mode neuronal continue de fonctionner.');}
    finally{busy=false;state();}
  }
  port.addEventListener('input',()=>{connectedPort=null;model.replaceChildren(new Option('Non connecté',''));setStatus('Port modifié · teste la connexion.');state();});
  speaker.addEventListener('change',render);
  model.addEventListener('change',state);
  $('localAIConnect').onclick=connect;$('localAISend').onclick=send;
  $('localAICancel').onclick=()=>api.cancel().catch(()=>{});
  $('localAIClear').onclick=()=>{history[speaker.value]=[];render();setStatus('Historique de dialogue effacé (session uniquement).');};
  prompt.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send();}});
  render();state();
}};
