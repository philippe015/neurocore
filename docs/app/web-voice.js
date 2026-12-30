'use strict';
(function(root){
  // Voice names are hints: Web Speech does not expose a reliable gender field.
  const male=/\b(thomas|henri|paul|daniel|olivier|jean|nicolas|antoine|homme|male|masculin)\b/i;
  const female=/\b(amelie|audrey|marie|denise|julie|virginie|celine|lea|sophie|charlotte|femme|female|feminin)\b/i;
  function gender(v){
    const g=String(v?.gender||'').toLowerCase();
    if(g==='male'||g==='female')return g;
    const name=String(v?.name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    // Test female first (avoid substring collisions); unknown names stay unknown.
    return female.test(name)?'female':male.test(name)?'male':'unknown';
  }
  function pick(voices,saved,wanted,avoid=''){
    const list=(Array.isArray(voices)?voices:[]).filter(v=>v?.voiceURI);
    const chosen=list.find(v=>v.voiceURI===saved);
    if(chosen)return chosen;
    const local=list.filter(v=>v.local!==false),fr=v=>/^fr(?:[-_]|$)/i.test(v.lang||'');
    const groups=[local.filter(fr),list.filter(fr)];
    for(const group of groups){
      const exact=group.find(v=>v.voiceURI!==avoid&&gender(v)===wanted);
      if(exact)return exact;
      const different=group.find(v=>v.voiceURI!==avoid&&gender(v)==='unknown');
      if(different)return different;
    }
    return list.find(v=>v.voiceURI!==avoid&&fr(v))||list.find(fr)||local.find(v=>v.voiceURI!==avoid&&gender(v)===wanted)||list.find(v=>v.voiceURI!==avoid&&gender(v)===wanted)||list.find(v=>v.voiceURI!==avoid)||list[0]||null;
  }
  root.NeuroCoreWebVoice={gender,pick};
})(typeof window==='object'?window:globalThis);
