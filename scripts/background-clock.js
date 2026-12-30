/* Keep the existing away timestamp as the sole progress cursor. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.NeuroCoreBackgroundClock=api;})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  function advance(w,g,c,now=Date.now(),batch=50){
    if(!w.awayEnabled||!Number.isFinite(now)||now<=0)return {turns:0,left:0};
    if(!w.awaySince||w.awaySince>now){w.leaveIslandRunning(now);if(w.awaySince>now)w.awaySince=now;return {turns:0,left:0};}
    const due=Math.min(5760,Math.floor((now-w.awaySince)/5000));
    if(due<=0)return {turns:0,left:0};
    // Discard only excess beyond the established 8-hour rattrapage, never duplicate ticks.
    if(now-w.awaySince>5760*5000)w.awaySince=now-due*5000;
    let turns=0;
    w.terminalUser=null;
    while(turns<due&&turns<batch){
      if(!w.step(g,c)){w.awaySince=now;return {turns,left:0};}
      w.choose(g,c);turns++;w.awaySince+=5000;
    }
    return {turns,left:due-turns};
  }
  return {advance};
});
