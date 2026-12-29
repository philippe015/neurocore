// Injected into the Windows engine factory. No filesystem, timers or network.
class ContextCognition {
  constructor(data={}) {
    const count=v=>Number.isSafeInteger(v)&&v>=0?Math.min(v,1e12):0;
    const error=v=>Number.isFinite(v)?Math.max(0,Math.min(2,v)):0;
    this.cells=Array.from({length:16},(_,k)=>{
      const v=data?.cells?.[k];
      return {n:count(v?.n),base:error(v?.base),recall:error(v?.recall),used:error(v?.used)};
    });
    const l=data?.last;
    this.last=l&&Number.isSafeInteger(l.turn)&&l.turn>=0&&Number.isInteger(l.k)&&l.k>=0&&l.k<16&&
      [l.base,l.recall,l.used,l.reward,l.weight,l.samples].every(Number.isFinite)?
      {turn:l.turn,k:l.k,base:Math.max(-1,Math.min(1,l.base)),recall:Math.max(-1,Math.min(1,l.recall)),used:Math.max(-1,Math.min(1,l.used)),reward:Math.max(-1,Math.min(1,l.reward)),weight:Math.max(0,Math.min(.6,l.weight)),samples:count(l.samples)}:null;
  }
  estimate(memory,action,x) {
    if(!Array.isArray(memory)||!Array.isArray(x)||x.length!==6)return null;
    let total=0,sum=0,n=0;
    // Same day/night and building context; nearby hunger, fatigue and crops.
    // Use bounded recent memory, without mutating the SNN or its episodes.
    for(let j=memory.length-1;j>=Math.max(0,memory.length-128);j--){
      const m=memory[j];
      if(m?.action!==action||!Array.isArray(m.x)||m.x.length!==6||m.x[3]!==x[3]||m.x[5]!==x[5]||!Number.isFinite(m.reward))continue;
      const d=Math.abs(x[1]-m.x[1])+Math.abs(x[2]-m.x[2])+.35*Math.abs(x[4]-m.x[4]);
      if(!Number.isFinite(d)||d>.55)continue;
      const weight=(1-d/.65)/(1+(memory.length-1-j)/96);
      total+=weight;sum+=weight*Math.max(-1,Math.min(1,m.reward));n++;
    }
    return n>=4&&total>=1?{value:sum/total,samples:n}:null;
  }
  weight(k) {
    const c=this.cells[k];
    return c&&c.n>=5?Math.max(0,Math.min(.6,(c.base-c.recall-.02)*3)):0;
  }
  forecast(k,baseline,estimate) {
    if(!estimate||!Number.isFinite(baseline))return null;
    const weight=this.weight(k);
    return {k,base:baseline,recall:estimate.value,weight,samples:estimate.samples,used:baseline+weight*(estimate.value-baseline)};
  }
  bias(k,estimate,baseline) {
    if(!estimate||!Number.isFinite(baseline))return 0;
    return Math.max(-.045,Math.min(.045,(estimate.value-baseline)*this.weight(k)*.08));
  }
  observe(turn,f,reward) {
    if(!f||!Number.isFinite(reward)||!Number.isSafeInteger(turn)||turn<=0)return;
    const c=this.cells[f.k];if(!c)return;
    const n=Math.min(c.n+1,1e12),rate=1/Math.min(n,16);
    c.n=n;
    for(const key of ['base','recall','used'])c[key]+=rate*(Math.abs(f[key]-reward)-c[key]);
    this.last={...f,turn,reward};
  }
}
