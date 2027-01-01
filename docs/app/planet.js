// Orthographic projection. This viewer reads the island and never advances it.
window.createPlanet=function(canvas,names,visit,onRegion,onZoom){
  const {sin,cos,hypot,PI}=Math,tau=2*PI,R=211,X=300,Y=239;
  const centers=names.map((_,z)=>[(z%4)*Math.PI/2+(z>=8?Math.PI/4:0),z<4?.33:z<8?-.33:z<12?1.00:-1.00]);
  const colors=['#65bf80','#2c9b73','#37c7af','#8c9bbb','#51b6a2','#dfae69','#aa94b1','#988ee5','#83c4b9','#c88c66','#8fbd72','#50a7c8','#d0e1e7','#d4bc68','#8cc687','#bb788a'];
  const ctx=canvas.getContext('2d');
  let lon=0,lat=0,drag=null,hits=[],selected=0,last=-1,dirty=true;
  const clamp=(n,max)=>Math.max(-max,Math.min(max,n));
  const pointers=new Map();
  let zoom=1,panX=0,panY=0,pinch=null;
  // A reversible flight starts at the exact orientation and scale of the globe.
  let flight=null;
  function fly(site){
    const [u,v]=centers[Math.floor(site/6)];
    flight={site,lon,lat,zoom,panX,panY,delta:Math.atan2(sin(u-lon),cos(u-lon)),v,
      time:performance.now(),progress:0,direction:1,orbit:0,tilt:0};
    dirty=true;
  }
  function stop(){
    if(!flight)return;
    ({lon,lat,zoom,panX,panY}=flight);canvas.dataset.zoom=String(zoom);onZoom?.(zoom);
    flight=null;dirty=true;
    pointers.clear();pinch=drag=null;
  }
  function altitude(value){
    if(!flight)return;
    flight.direction=0;
    flight.progress=Math.max(0,Math.min(1,value));
    dirty=true;
  }
  function reverse(){
    if(!flight)return;
    flight.direction=-1;flight.time=performance.now();
  }
  function advance(){
    if(!flight)return null;
    const a=flight,now=performance.now();
    const speed=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?1:Math.min(100,now-a.time)/2300;
    a.time=now;
    a.progress=Math.max(0,Math.min(1,a.progress+speed*a.direction));
    if(a.direction<0 && !a.progress){stop();return null}
    if(a.progress===1)a.direction=0;
    const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
    const q=smooth(a.progress/.43);
    lon=a.lon+a.delta*q;lat=a.lat+(a.v-a.lat)*q;
    panX=a.panX*(1-q);panY=a.panY*(1-q);
    zoom=a.zoom+(3.3-a.zoom)*q;
    dirty=true;
    return {...a,blend:smooth((a.progress-.29)/.17),approach:smooth((a.progress-.36)/.64)};
  }
  function transform(){
    const a=canvas.width/600,b=canvas.height/480;
    ctx.setTransform(a*zoom,0,0,b*zoom,a*(X*(1-zoom)+panX),b*(Y*(1-zoom)+panY));
  }
  function changeZoom(value,x=0,y=0){
    zoom=Math.max(1,Math.min(4,value));
    // Keep the viewport inside the original star field.
    panX=clamp(x,X*(zoom-1));panY=clamp(y,Y*(zoom-1));
    dirty=true;
    canvas.dataset.zoom=String(zoom);onZoom?.(zoom);
  }
  function zoomBy(factor){
    if(factor===1)return changeZoom(1);
    // The buttons enlarge the selected region, even from the wide view.
    if(zoom===1 && factor>1)focus(selected);
    const next=Math.max(1,Math.min(4,zoom*factor));
    changeZoom(next,panX*next/zoom,panY*next/zoom);
  }
  function focus(z,overview=false){
    panX=panY=0;
    if(zoom>1)overview=false;
    selected=z;
    const [u,v]=centers[z];
    lon=u+(overview?.53:0);lat=v*(overview?.36:1);
    dirty=true;
  }
  function project(u,v){
    const a=cos(v)*cos(u-lon),b=sin(v);
    return [X+R*cos(v)*sin(u-lon),Y-R*(b*cos(lat)-a*sin(lat)),a*cos(lat)+b*sin(lat)];
  }
  function nearest(){
    let max=-1;
    centers.forEach(([u,v],z)=>{
      const depth=project(u,v)[2];
      if(depth>max){max=depth;selected=z}
    });
    onRegion?.(selected);
  }
  function dot(x,y,r,color){
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill();
  }
  function path(points,stroke,width,fill){
    ctx.beginPath();
    for(let i=0;i<points.length;i++){
      const [x,y,d]=points[i];
      if(!fill&&d<0)continue;
      if(!i||(!fill&&points[i-1][2]<0))ctx.moveTo(x,y);else ctx.lineTo(x,y);
    }
    if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
    if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke()}
  }
  const sample=(n,fn)=>Array.from({length:n},(_,i)=>fn(i/n*tau));
  function land(z,u,v,local){
    const edge=sample(84,a=>{
      const r=1+.09*sin(5*a+z)+.055*cos(9*a-z)+.045*sin(17*a+z);
      return [.51*r*cos(a),.28*r*sin(a)];
    });
    // Clip the coastline against the horizon before projecting the hidden side.
    function contour(scale){
      const pts=edge.map(([a,b])=>project(u+a*scale,v+b*scale));
      if(!pts.some(p=>p[2]>=0))return [];
      return pts.map(([x,y,d])=>{
        if(d>=0)return [x,y,d];
        const f=R/hypot(x-X,y-Y);
        return [X+(x-X)*f,Y+(y-Y)*f,0];
      });
    }
    const art=window.NeuroCoreWorldArt,b=art.biome(z,local);
    path(contour(1.09),'#82e4ec44',1,'#248f9e');
    path(contour(1.035),'#c4f4e299',1.5,'#4fc0bc');
    path(contour(1),art.css(b.shore),2.6,art.css(b.base));
    path(contour(.88),null,0,art.css(art.mix(b.base,b.shade,.24)));
    path(contour(.69),null,0,art.css(art.mix(b.base,b.light,.25)));
    path(contour(.49),null,0,art.css(art.mix(b.base,b.light,.12)));
    for(let j=0;j<24;j++){
      const a=j*2.4+z,d=.8+.1*sin(j+z);
      const [x,y,k]=project(u+.42*d*cos(a),v+.23*d*sin(a));
      if(k<.09)continue;
      const s=2+3*k;
      if(b.rocky||b.kind==='desert'){
        path([[x-s,y],[x,y-s*1.8],[x+s,y]],null,0,art.css(b.shade));
        path([[x,y-s*1.8],[x+s,y],[x+.3*s,y]],null,0,art.css(b.light));
      }else if(!b.sparse){
        dot(x,y,s,art.css(b.shade));dot(x-1,y-2,s*.69,art.css(b.leaf));
      }else dot(x,y,s*.7,z===5?'#fedc8a':'#93f1da');
    }
    if([2,4,10,11,14].includes(z)){
      const n={level:local.water,frozen:local.snow>=25},width=1.4+local.water*.035;
      const stream=sample(32,a=>project(u-.35+.022*sin(3*a),v+.14*(a/PI-1)));
      path(stream,'#b4e5cf',width+2);path(stream,art.css(art.waterColor(n)),width);
      if(z!==4){const lake=sample(32,a=>project(u-.35+(.025+local.water*.0004)*cos(a),v+.05*sin(a)));if(lake.every(p=>p[2]>=0))path(lake,'#b4e5cf',1,art.css(art.waterColor(n)));}
    }
  }
  function render(w,g,c,drawPlot){
    const now=performance.now();
    if(!dirty&&now-last<65)return;
    last=now;dirty=false;hits=[];
    ctx.save();transform();
    const space=ctx.createRadialGradient(X,Y,130,X,Y,330);
    space.addColorStop(0,'#185276');space.addColorStop(.52,'#101e43');space.addColorStop(1,'#040b1e');
    ctx.fillStyle=space;ctx.fillRect(0,0,600,480);
    for(let i=0;i<215;i++)dot((i*137.58)%600,(i*i*73.9)%480,i%8===0?1.6:.8,'#c7e9ffc0');
    ctx.shadowColor='#36daff';ctx.shadowBlur=25;
    dot(X,Y,R+3,'#85efff');ctx.shadowBlur=0;
    const sea=ctx.createRadialGradient(221,122,10,290,240,R+12);
    sea.addColorStop(0,'#29bfd2');sea.addColorStop(.58,'#1479b3');sea.addColorStop(1,'#082454');
    dot(X,Y,R,sea);ctx.clip();
    for(let j=-4;j<=4;j++)path(sample(100,a=>project(a,j*.31)),'#affaff36',1);
    for(let j=0;j<16;j++)path(sample(60,a=>project(j*PI/8,(a-PI)/2)),'#affaff30',1);
    for(const sign of [-1,1]){
      const rim=sample(96,a=>project(a,sign*(1.29+.05*sin(5*a)+.035*sin(11*a))));
      for(let j=0;j<96;j++){
        const p=[project(0,sign*PI/2),rim[j],rim[(j+1)%96]];
        if(p.every(pt=>pt[2]>=0))path(p,'#c9eeff',1,'#c9eeff');
      }
    }
    const items=[],badges=[];
    centers.forEach(([u,v],z)=>{
      const [x,y,d]=project(u,v);
      if(d<-.67)return;
      land(z,u,v,w.climate(z));
      for(let j=0;j<6;j++){
        const [px,py,k]=project(u+(j%3-1)*.25,v+(j<3?.085:-.10));
        if(k>.13)items.push({x:px,y:py,d:k,i:6*z+j});
      }
      if(d>.32)badges.push({x,y,d,z});
    });
    for(const [a,b] of w.civicRoads()){
      const [u,v]=centers[a],[x,y]=centers[b],du=Math.atan2(sin(x-u),cos(x-u));
      const track=sample(48,t=>project(u+du*t/tau,v+(y-v)*t/tau+.02*sin(t/2)));
      path(track,'#5e422e',4);path(track,'#e5b975',2);
    }
    for(let j=1;j<=w.rail.end+Number(w.rail.loop||w.rail.build>0);j++){
      const [a,b]=centers[j-1],[u,v]=centers[j%8];
      const track=sample(36,t=>project(a+(u-a)*t/tau,b+(v-b)*t/tau));
      const works=j>w.rail.end && !w.rail.loop;
      if(!works)path(track,'#162a46',5);
      ctx.setLineDash([4,5]);path(track,works?'#ff9645':'#ffecaf',works?4:2);ctx.setLineDash([]);
    }
    const shade=ctx.createRadialGradient(237,150,78,300,238,R);
    shade.addColorStop(0,'#14205500');shade.addColorStop(.67,'#090d351a');shade.addColorStop(.94,'#08132f78');shade.addColorStop(1,'#77cfff88');
    dot(X,Y,R,shade);ctx.restore();
    ctx.save();transform();
    for(const {x,y,d,i} of items.sort((a,b)=>a.y-b.y)){
      const s=.17+.435*d;
      if(w.plots[i]||w.project?.site===i)drawPlot(i,x,y,s);
      else dot(x,y,6*s,'#edffffb0');
      if(w.project?.site===i){
        ctx.strokeStyle='#ffde65';ctx.lineWidth=3;ctx.beginPath();ctx.arc(x,y-12,27*s+9,0,tau);ctx.stroke();
      }
      hits.push({x,y:y-(w.plots[i]?15*s:0),i,r:Math.max(12,40*s)});
    }
    for(const {x,y,d,z} of badges){
      const px=clamp(x-X,183)+X,py=Math.max(24,Math.min(460,y+30*d+35));
      const active=z===selected;
      ctx.font='bold 18px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      const text=w.climate(z).icon+' '+names[z],width=ctx.measureText(text).width+26;
      ctx.lineWidth=29;ctx.lineCap='round';ctx.strokeStyle=active?'#affeeb':'#06152cee';
      ctx.beginPath();ctx.moveTo(px-width/2+12,py);ctx.lineTo(px+width/2-12,py);ctx.stroke();
      ctx.fillStyle=active?'#073238':'#effaff';ctx.fillText(text,px,py);
      hits.push({x:px,y:py,i:z*6,r:width/2,label:true});
      if(w.rail.mines[z]){
        const mx=px-width/2-14;
        path([[mx-14,py+9],[mx-6,py-10],[mx+5,py-12],[mx+14,py+9]],'#fac478',2,'#30304b');
        dot(mx,py+3,6,'#080e23');
      }
      const markers=[];
      if(w.zones[0]===z)markers.push([g.name[0],'#63fada']);
      if(c.enabled&&w.zones[1]===z)markers.push([c.name[0],'#deb3ff']);
      if(w.rail.end&&w.rail.station===z)markers.push(['T','#ffda7c']);
      markers.forEach(([letter,col],j)=>{
        const mx=Math.min(585-(markers.length-1)*23,px+width/2+12)+j*23;
        dot(mx,py,12,'#071933');ctx.fillStyle=col;ctx.fillText(letter,mx,py);
      });
    }
    ctx.restore();
  }
  function point(e){
    const rect=canvas.getBoundingClientRect();
    return {x:(e.clientX-rect.left)*600/rect.width-X,y:(e.clientY-rect.top)*480/rect.height-Y};
  }
  function pair(){
    const [a,b]=pointers.values();
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,hypot(a.x-b.x,a.y-b.y))};
  }
  canvas.onpointerdown=e=>{
    if(pointers.size>=2||e.button!==0)return;
    try{canvas.setPointerCapture(e.pointerId);}catch(_){}
    const p=point(e);
    pointers.set(e.pointerId,p);
    if(pointers.size===2){
      const m=pair();
      pinch={progress:flight?.progress,d:m.d,zoom,x:(m.x-panX)/zoom,y:(m.y-panY)/zoom};
      drag=null;
    }else drag={...p,lon,lat,orbit:flight?.orbit,tilt:flight?.tilt};
  };
  canvas.onpointermove=e=>{
    if(!pointers.has(e.pointerId))return;
    const p=point(e);
    pointers.set(e.pointerId,p);
    if(pinch){
      const m=pair(),next=Math.max(1,Math.min(4,pinch.zoom*m.d/pinch.d));
      if(flight){altitude(pinch.progress+Math.log(m.d/pinch.d)*.45);return}
      changeZoom(next,m.x-pinch.x*next,m.y-pinch.y*next);
      return;
    }
    if(!drag)return;
    const dx=p.x-drag.x,dy=p.y-drag.y;
    if(hypot(dx,dy)>6)drag.moved=true;
    if(!drag.moved)return;
    if(flight){
      flight.orbit=drag.orbit-dx*.009;
      flight.tilt=clamp(drag.tilt+dy*.004,1.2);
      return;
    }
    lon=drag.lon-dx*.006/zoom;
    lat=clamp(drag.lat+dy*.006/zoom,1.3);
    dirty=true;
  };
  function finish(e){
    if(!pointers.delete(e.pointerId))return;
    if(pinch){
      pinch=null;
      drag={...pointers.values().next().value,lon,lat,orbit:flight?.orbit,tilt:flight?.tilt,moved:true};
      return;
    }
    const tap=e.type==='pointerup'&&drag&&!drag.moved;
    drag=null;
    if(flight)return;
    if(!tap){nearest();dirty=true;return;}
    const p=point(e),x=X+(p.x-panX)/zoom,y=Y+(p.y-panY)/zoom;
    const hit=hits.slice().reverse().find(p=>p.label?Math.abs(p.y-y)<16&&Math.abs(p.x-x)<p.r:hypot(x-p.x,y-p.y)<p.r);
    if(hit)visit(hit.i);
  }
  canvas.onpointerup=canvas.onlostpointercapture=canvas.onpointercancel=finish;
  canvas.addEventListener('wheel',e=>{e.preventDefault();if(flight){altitude(flight.progress-e.deltaY*.001);return;}const p=point(e),next=Math.max(1,Math.min(4,zoom*Math.exp(-e.deltaY*.002)));changeZoom(next,p.x-(p.x-panX)*next/zoom,p.y-(p.y-panY)*next/zoom);},{passive:false});
  canvas.onkeydown=e=>{
    if(flight){
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','0'].includes(e.key))e.preventDefault();
      if(e.key==='0')reverse();
      if(['+','=','-'].includes(e.key))altitude(flight.progress+(e.key==='-'?-.1:.1));
      if(e.key==='ArrowRight'||e.key==='ArrowLeft')flight.orbit+=e.key==='ArrowRight'?.2:-.2;
      if(e.key==='ArrowUp'||e.key==='ArrowDown')flight.tilt=clamp(flight.tilt+(e.key==='ArrowUp'?.12:-.12),1.2);
      return;
    }
    if(['+','=','-','0'].includes(e.key)){
      e.preventDefault();zoomBy(e.key==='0'?1:e.key==='-'?1/1.5:1.5);return;
    }
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();lon+=e.key==='ArrowRight'?.2:e.key==='ArrowLeft'?-.2:0;
    lat=clamp(lat+(e.key==='ArrowUp'?.15:e.key==='ArrowDown'?-.15:0),1.3);nearest();dirty=true;
  };
  return {focus,render,zoomBy,fly,advance,reverse,altitude,stop,get flying(){return !!flight}};
};
