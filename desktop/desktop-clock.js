(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.NeuroCoreDesktopClock=factory();})(globalThis,function(){
'use strict';
class Clock{
  constructor(interval=5000){this.interval=interval;this.last=null;}
  reset(now){this.last=now;}
  fraction(now){return this.last===null?0:Math.max(0,Math.min(1,(now-this.last)/this.interval));}
  tick(now,enabled,advance){
    if(!enabled||this.last===null||now<this.last){this.reset(now);return false;}
    if(now-this.last<this.interval)return false;
    this.reset(now);advance();return true;
  }
}
return Clock;
});
