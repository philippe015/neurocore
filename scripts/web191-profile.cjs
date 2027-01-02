'use strict';
const patches={
  "index.html": [
    [
      "<script src=\"immersion.js\"></script>",
      "<script src=\"web-camera.js\"></script>\n<script src=\"immersion.js\"></script>"
    ],
    [
      "  const eyes=window.createIslandView($('islandPanel'),sites,regions);",
      "  const eyes=window.createIslandView($('islandPanel'),sites,regions,{\n    world:()=>engine.island,selected:()=>islandSelected,go:i=>{planetMode(false);pickSite(i);}\n  });"
    ],
    [
      "                <button type=\"button\" aria-pressed=\"false\">Nova</button>",
      "                <button type=\"button\" aria-pressed=\"false\">Nova</button>\n                <button type=\"button\" id=\"cameraToggle\" aria-pressed=\"false\" aria-controls=\"cameraDeck\" title=\"Grimlis et caméra libre\">Caméra</button>"
    ],
    [
      "  <details class=\"card\" id=\"world3dPanel\"",
      "              <section id=\"cameraDeck\" aria-label=\"Caméra des Grimlis\" hidden>\n                <div class=\"cameraPick\">\n                  <select id=\"cameraRegion\" aria-label=\"Région et nombre de Grimlis\"></select>\n                  <select id=\"cameraResident\" aria-label=\"Grimli à observer\"></select>\n                </div>\n                <div class=\"cameraModes\" role=\"group\" aria-label=\"Mode de caméra\">\n                  <button type=\"button\" data-mode=\"eyes\" aria-pressed=\"false\">Ses yeux</button>\n                  <button type=\"button\" data-mode=\"follow\" aria-pressed=\"false\">Suivre</button>\n                  <button type=\"button\" data-mode=\"free\" aria-pressed=\"false\">Libre</button>\n                  <button type=\"button\" id=\"cameraHome\" title=\"Recentrer la caméra\" aria-label=\"Recentrer la caméra\">↺</button>\n                </div>\n                <div id=\"cameraHint\"></div>\n              </section>\n  <details class=\"card\" id=\"world3dPanel\""
    ],
    [
      "                <div id=\"eyeTitle\"></div>",
      "                <div id=\"cameraAim\" aria-hidden=\"true\" hidden></div>\n                <div id=\"cameraControls\" hidden>\n                  <div id=\"cameraStick\" aria-hidden=\"true\"><span></span></div>\n                  <div class=\"cameraAltitude\">\n                    <button id=\"cameraUp\" type=\"button\" aria-label=\"Monter\" title=\"Monter\">↑</button>\n                    <button id=\"cameraDown\" type=\"button\" aria-label=\"Descendre\" title=\"Descendre\">↓</button>\n                  </div>\n                </div>\n                <div id=\"eyeTitle\"></div>"
    ],
    [
      "                  <div id=\"childTraits\"",
      "                  <div class=\"mapNav\">\n                    <button id=\"childEyes\" type=\"button\">Voir par ses yeux</button>\n                    <button id=\"childFollow\" type=\"button\">Le suivre en 3D</button>\n                  </div>\n                  <div id=\"childTraits\""
    ],
    [
      "not(:is(#islandStock,#viewRow,#world3dPanel",
      "not(:is(#islandStock,#viewRow,#cameraDeck,#world3dPanel"
    ],
    [
      "</style>\n</head>",
      "/* Caméra locale · les commandes restent accessibles en immersion. */\n#islandPanel #cameraToggle{color:#ffe1a0;border-color:#a38050}\n#islandPanel #cameraToggle[aria-pressed=true]{color:#241b0a;background:#ffda8b;border-color:#ffe8b7}\n#cameraDeck{max-width:760px;margin:4px auto 8px;padding:8px;background:#10253a;border:1px solid #33586d;border-radius:14px}\n#cameraDeck .cameraPick,#cameraDeck .cameraModes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}\n#cameraDeck .cameraModes{grid-template-columns:1.15fr 1fr 1fr 44px;margin-top:6px}\n#islandPanel #cameraDeck :is(button,select){min-height:44px;width:100%;min-width:0;font-size:13px;padding:5px}\n#islandPanel #cameraDeck select{background:#0b1c2f;text-overflow:ellipsis}\n#islandPanel #cameraDeck button:disabled{opacity:.48;cursor:default}\n#islandPanel #cameraDeck #cameraHome{font-size:21px;line-height:1}\n#cameraHint{font-size:12px;line-height:1.4;color:#c1d9e8;padding:6px 3px 0}\n#eyeWrap.localCamera{border:1px solid #406272}\n#eyeWrap.localCamera #eyeTitle{right:86px;text-align:left;padding:7px 10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n#islandPanel #eyeWrap.localCamera #eyeZoomReset{top:6px;right:6px;min-width:72px}\n#eyeWrap.localCamera #eyeAction{font-size:12px;color:#d9fff6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n#cameraAim{pointer-events:none;position:absolute;left:50%;top:50%;width:7px;height:7px;transform:translate(-50%,-50%);background:#fff;border:1px solid #203645;border-radius:50%;box-shadow:0 0 0 4px #06233850}\n#cameraStick,.cameraAltitude{position:absolute;bottom:40px;touch-action:none;user-select:none;-webkit-user-select:none}\n#cameraStick{left:10px;width:clamp(78px,21%,106px);aspect-ratio:1;border:1px solid #aefff9af;border-radius:50%;display:grid;place-items:center;cursor:move;background:linear-gradient(90deg,transparent 49%,#defcff44 50%,transparent 51%),linear-gradient(0deg,transparent 49%,#defcff44 50%,transparent 51%),#09203790;box-shadow:inset 0 0 0 6px #0e294450}\n#cameraStick span{width:37%;aspect-ratio:1;pointer-events:none;border-radius:50%;background:#afffea;border:2px solid #e8fffa;box-shadow:0 2px 6px #082338a8}\n.cameraAltitude{right:8px;display:grid;gap:4px}\n#islandPanel .cameraAltitude button{touch-action:none;background:#071e32c9;border-color:#9dd6e6;color:#e3fbff;font-size:21px;line-height:1;width:44px;height:44px;padding:0}\n#islandPanel .cameraAltitude button:active{color:#102d37;background:#9bfbe7}\n#islandPanel.isleFull:not(.worldSettings) #eyeWrap.localCamera{width:min(100%,max(286px,calc(142dvh - 385px)))}\n@media(max-width:520px){#viewRow{flex-wrap:wrap}#viewRow #eyeButtons{min-width:100%;order:2}#islandPanel #eyeButtons button{min-height:44px}}\n@media(max-width:365px){#islandPanel #cameraDeck button{font-size:12px;padding:3px}#islandPanel #cameraDeck{padding:5px}#cameraDeck .cameraModes{gap:3px}}\n@media(orientation:landscape) and (max-height:560px) and (min-width:640px){\n #islandPanel.isleFull:not(.worldSettings).cameraOpen #islandStock{display:none}\n #islandPanel.isleFull:not(.worldSettings).cameraOpen .isleGrid>div:first-child{display:grid;grid-template-columns:minmax(235px,34%) minmax(0,1fr);column-gap:8px;align-items:start}\n #islandPanel.isleFull:not(.worldSettings).cameraOpen #viewRow{grid-column:1;grid-row:1;width:100%}\n #islandPanel.isleFull:not(.worldSettings).cameraOpen #eyeButtons{min-width:100%;order:2}\n #islandPanel.isleFull:not(.worldSettings).cameraOpen #cameraDeck{grid-column:1;grid-row:2;width:100%;padding:5px}\n #islandPanel.isleFull:not(.worldSettings).cameraOpen #eyeWrap{grid-column:2;grid-row:1/4;width:min(100%,calc(142dvh - 86px))}\n #islandPanel.isleFull:not(.worldSettings).cameraOpen #eyeError{grid-column:1;grid-row:3}\n #islandPanel.isleFull:not(.worldSettings).cameraOpen #cameraDeck button{font-size:12px;padding:1px}\n}\n</style>\n</head>"
    ],
    [
      "      const jobs=w.decisions(g,c);\n      $('islandBar').value=",
      "      if(!eyes.needsFrame(w,islandTime))return;\n      const jobs=w.decisions(g,c);\n      $('islandBar').value="
    ]
  ],
  "immersion.js": [
    [
      "window.createIslandView=function(root,sites,regions){",
      "window.createIslandView=function(root,sites,regions,source){"
    ],
    [
      "  const status=$('eyeError');",
      "  const status=$('eyeError');\n  let uniforms={},lastTime=-1,lastWorld=null,lightweight=false,request=null;\n  const local=window.NeuroCoreCamera.create({...source,sites,regions,\n    resetLook(){follow=false;drag=eyePinch=null;eyePointers.clear();yaw=pitch=0;setEyeZoom(1);},\n    redraw(){dirty=true;},\n    open(options){request=options;buttons[3].click();request=null;}\n  });\n  function needsFrame(world,t){\n    if(who<0||document.hidden)return false;\n    if(lastWorld!==world||lastTime!==t||dirty||local.moving()){\n      const elapsed=performance.now()-last;\n      return lastWorld!==world||last<0||elapsed>=(backend==='software'?(dirty?78:140):(dirty?24:50));\n    }\n    return false;\n  }\n  window.addEventListener('resize',()=>{dirty=true;});\n  function fitCanvas(){\n    const mobile=window.matchMedia('(pointer:coarse), (max-width:640px)').matches;\n    lightweight=backend==='software'||mobile;\n    const target=backend==='software'?software:canvas;\n    const width=backend==='software'?520:mobile&&window.innerWidth<700?640:800;\n    if(target.width!==width){target.width=width;target.height=width*7/10;}\n    if(backend==='webgl')gl.viewport(0,0,target.width,target.height);\n  }"
    ],
    [
      "    view=gl.getUniformLocation(program,'eye');shade=gl.getUniformLocation(program,'light');",
      "    view=gl.getUniformLocation(program,'eye');shade=gl.getUniformLocation(program,'light');\n    for(const key of ['angle','magnification','atmosphere'])uniforms[key]=gl.getUniformLocation(program,key);"
    ],
    [
      "gl.getUniformLocation(program,'angle')",
      "uniforms.angle"
    ],
    [
      "gl.getUniformLocation(program,'magnification')",
      "uniforms.magnification"
    ],
    [
      "gl.getUniformLocation(program,'atmosphere')",
      "uniforms.atmosphere"
    ],
    [
      "    let prev;\n    for(let j=0;j<=rings;j++){",
      "    if(lightweight&&observer&&Math.hypot(x-observer.x,z-observer.z)>6){\n      n=Math.min(n,7);rings=Math.min(rings,4);\n    }\n    let prev;\n    for(let j=0;j<=rings;j++){"
    ],
    [
      "      const a=w.grimliPose(zone,k,t),x=(a.x-300)/16,z=(246-a.y)/16;",
      "      if(k===observer.hideSlot)return;\n      const a=w.grimliPose(zone,k,t),x=(a.x-300)/16,z=(246-a.y)/16;\n      if(k===observer.tracked){\n        for(let l=0;l<12;l++){\n          const a0=l*tau/12,a1=a0+tau/17;\n          const ring=(angle,r)=>[x+sin(angle)*r,.081,z+cos(angle)*r];\n          face(ring(a0,.57),ring(a0,.62),ring(a1,.62),ring(a1,.57),0x6fffe0,-1);\n        }\n      }"
    ],
    [
      "      const dir=Math.atan2(observer.x-x,observer.z-z);",
      "      const dir=k===observer.tracked?window.NeuroCoreCamera.resident(w,zone,k,t,sites).heading:\n        Math.atan2(observer.x-x,observer.z-z);"
    ],
    [
      "      if(poly.some(p=>p[2]<near))poly=clip(poly);",
      "      // Rejeter les triangles hors champ avant la projection et le tri du rendu logiciel.\n      const zoom=camera.zoom||1;\n      if(poly.every(p=>p[0]*1.12*zoom>p[2])||poly.every(p=>-p[0]*1.12*zoom>p[2])||\n         poly.every(p=>p[1]*1.6*zoom>p[2])||poly.every(p=>-p[1]*1.6*zoom>p[2]))continue;\n      if(poly.some(p=>p[2]<near))poly=clip(poly);"
    ],
    [
      "    if(!dirty && performance.now()-last<(backend==='software'?140:50))return;\n    last=performance.now();dirty=false;w=world;fraction=f;used=0;",
      "    last=performance.now();lastWorld=world;lastTime=t;dirty=false;w=world;fraction=f;used=0;\n    fitCanvas();\n    if(who===2){\n      const camera=local.frame(w,t,last,yaw,pitch,eyeZoom);\n      observer=camera;\n      const {x,y,z,heading,tilt,zone}=camera,night=w.turn%36>=24;\n      sky(camera,t,night,false);\n      terrain(zone,t,false);\n      for(let k=0;k<(c.enabled?2:1);k++){\n        const peer=pose(k,jobs[k]);\n        if(!peer.inside&&peer.zone===zone&&Math.hypot(peer.x-x,peer.z-z)>.78)\n          friend(peer.x,peer.z,k,t,peer.angle,jobs[k]);\n      }\n      if(!drawScene(camera,[night?.23:.66,night?.24:.88,night?.43:.99,night?.46:1],\n        [t%200,[2,4].includes(zone)?1:0,0])){select(-1);return;}\n      wrap.dataset.camera=[x,y,z,heading,tilt].map(v=>v.toFixed(3)).join(',');\n      return;\n    }"
    ],
    [
      "    const weather=w.climate(a.zone).weather,dusk=w.turn%36>=20&&w.turn%36<24;\n    canvas.style.background=software.style.background=night?'linear-gradient(#06091f,#27365f 52%,#624d71 75%)':dusk?'linear-gradient(#263b72,#b77580 52%,#ffcc92 74%)':['Pluie','Neige'].includes(weather)?'linear-gradient(#647d9a,#bbcbd7 50%,#dde4e7 72%)':'linear-gradient(#2c72bb,#75c5e1 40%,#d1eff0 58%,#fff0c2 78%)';\n    if(!a.inside||train){\n      const u=w.turn%36/36*tau;\n      oval(a.x+27*sin(u),13+3*cos(u),a.z+27*cos(u),2,2,2,night?0xebeaff:0xffecad,-1);\n    }\n    if(night)for(let k=0;k<72;k++){\n      const u=k*2.4;cone(36*sin(u),10+k%27,36*cos(u),.135,.23,0xfaffff,4,-1);\n    }\n",
      "    sky(a,t,night,train);\n"
    ],
    [
      "  function render(world,g,c,jobs,t,f){",
      "  function sky(a,t,night,train){\n    const weather=w.climate(a.zone).weather,dusk=w.turn%36>=20&&w.turn%36<24;\n    canvas.style.background=software.style.background=night?'linear-gradient(#06091f,#27365f 52%,#624d71 75%)':dusk?'linear-gradient(#263b72,#b77580 52%,#ffcc92 74%)':['Pluie','Neige'].includes(weather)?'linear-gradient(#647d9a,#bbcbd7 50%,#dde4e7 72%)':'linear-gradient(#2c72bb,#75c5e1 40%,#d1eff0 58%,#fff0c2 78%)';\n    if(!a.inside||train){\n      const u=w.turn%36/36*tau;\n      oval(a.x+27*sin(u),13+3*cos(u),a.z+27*cos(u),2,2,2,night?0xebeaff:0xffecad,-1);\n    }\n    if(night)for(let k=0;k<72;k++){\n      const u=k*2.4;cone(36*sin(u),10+k%27,36*cos(u),.135,.23,0xfaffff,4,-1);\n    }\n  }\n  function render(world,g,c,jobs,t,f){"
    ],
    [
      "    $('eyeOptions').hidden=i<0;",
      "    $('eyeOptions').hidden=i<0||i===2;\n    root.classList.toggle('cameraOpen',i===2);\n    lastWorld=null;delete wrap.dataset.camera;\n    if(i===2){local.enter(request);root.scrollTop=0;}else local.exit();"
    ],
    [
      "  function setEyeZoom(n){eyeZoom=clamp(n,1,3);",
      "  function setEyeZoom(n){eyeZoom=clamp(n,1,who===2?4:3);"
    ],
    [
      "  $('eyeZoomReset').onclick=()=>setEyeZoom(1);",
      "  $('eyeZoomReset').onclick=()=>setEyeZoom(1);\n  function anchoredZoom(target,x,y,next,base){\n    const old=base?.zoom??eyeZoom;\n    setEyeZoom(next);\n    if(who!==2||local.mode==='follow')return;\n    const box=target.getBoundingClientRect();\n    const ray=(p,start,size,factor,zoom)=>Math.atan(((p-start)/Math.max(size,1)-.5)/(factor*zoom));\n    yaw=(base?.yaw??yaw)+ray(base?.x??x,box.left,box.width,.56,old)-ray(x,box.left,box.width,.56,eyeZoom);\n    pitch=clamp((base?.pitch??pitch)-ray(base?.y??y,box.top,box.height,.8,old)+ray(y,box.top,box.height,.8,eyeZoom),-1.25,1.38);\n  }"
    ],
    [
      "    if(eyePointers.size===2){eyePinch={d:eyeDistance(),zoom:eyeZoom};drag=null;}",
      "    if(eyePointers.size===2){\n      const [a,b]=eyePointers.values();\n      eyePinch={d:eyeDistance(),zoom:eyeZoom,yaw,pitch,x:(a.x+b.x)/2,y:(a.y+b.y)/2};drag=null;\n    }"
    ],
    [
      "    if(eyePinch){setEyeZoom(eyePinch.zoom*eyeDistance()/eyePinch.d);return;}",
      "    if(eyePinch){\n      const [a,b]=eyePointers.values();\n      anchoredZoom(target,(a.x+b.x)/2,(a.y+b.y)/2,eyePinch.zoom*eyeDistance()/eyePinch.d,eyePinch);\n      return;\n    }"
    ],
    [
      "    pitch=clamp(drag[3]+(e.clientY-drag[1])*2/Math.max(1,target.clientHeight)/eyeZoom,-.78,.84);dirty=true;",
      "    pitch=clamp(drag[3]+(e.clientY-drag[1])*2/Math.max(1,target.clientHeight)/eyeZoom,who===2?-1.25:-.78,who===2?1.38:.84);dirty=true;"
    ],
    [
      "setEyeZoom(eyeZoom*Math.exp(-e.deltaY*.002));",
      "anchoredZoom(target,e.clientX,e.clientY,eyeZoom*Math.exp(-e.deltaY*.002));"
    ],
    [
      "    pitch=clamp(pitch+(e.key==='ArrowUp'?.12:e.key==='ArrowDown'?-.12:0),-.78,.84);",
      "    if(who===2&&e.key==='Home'){local.clear();return;}\n    pitch=clamp(pitch+(e.key==='ArrowUp'?.12:e.key==='ArrowDown'?-.12:0),who===2?-1.25:-.78,who===2?1.38:.84);"
    ],
    [
      "    w=world;fraction=f;used=0;\n    const zone=Math.floor(site/6)",
      "    w=world;fraction=f;used=0;fitCanvas();\n    const zone=Math.floor(site/6)"
    ],
    [
      "  return {prepareFlight,aerial:guardedAerial,render:guardedRender,get active(){return who>=0},sync(g,c){",
      "  return {needsFrame,prepareFlight,aerial:guardedAerial,render:guardedRender,get active(){return who>=0},sync(g,c){\n    local.sync();"
    ]
  ]
};
module.exports=(file,s)=>{
  for(const [a,b] of patches[file]||[]){
    if(s.split(a).length!==2)throw Error('Profil 1.91.0 incompatible · '+a.slice(0,80));
    s=s.replace(a,()=>b);
  }
  return file==='index.html'?s.replaceAll('1.90.0','1.91.0'):s;
};
