// Aperçu du Village. Fonctions de dessin reprises de l’application Android v1.36.0.
(()=>{
  'use strict';
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const gremlinAnimTime=1.4,gremlinBlinkOpen=1,gremlinSmoothPos={x:.36,y:.6},gremlinIsSpeaking=false;
  const engine={agent:null},gremlinVoice={speaking:false},novaPulseUntil=0;
  let novaSide=1,novaTurn=1;
  function paintGremlin(ctx,g,gx,gy,scale,moodColor,speed,breath,hop,cx,cy) {
    // Aura synaptique proportionnelle au taux de décharge SNN
    const hz = g.brain.firingRateHz || 0;
    const auraR = (54 + Math.min(26, hz * 0.35)) * scale;
    const auraGrad = ctx.createRadialGradient(cx, cy - 8 * scale, 8, cx, cy - 8 * scale, auraR);
    auraGrad.addColorStop(0, moodColor + '44');
    auraGrad.addColorStop(1, moodColor + '00');
    ctx.fillStyle = auraGrad;
    ctx.beginPath(); ctx.arc(cx, cy - 8 * scale, auraR, 0, Math.PI * 2); ctx.fill();

    // Particules d'étincelles synaptiques en orbite autour de la tête
    const nSparks = Math.max(4, Math.min(14, Math.round(4 + hz / 12)));
    for (let i = 0; i < nSparks; i++) {
      const ang = gremlinAnimTime * (0.9 + Math.min(2.2, hz / 40)) + (i * Math.PI * 2) / nSparks;
      const rx = (42 + 6 * Math.sin(gremlinAnimTime * 2 + i)) * scale;
      const ry = (24 + 4 * Math.cos(gremlinAnimTime * 2 + i)) * scale;
      const sx = cx + Math.cos(ang) * rx;
      const sy = (cy - 18 * scale) + Math.sin(ang) * ry;
      ctx.fillStyle = moodColor;
      ctx.globalAlpha = 0.45 + 0.45 * Math.sin(gremlinAnimTime * 5 + i);
      ctx.beginPath(); ctx.arc(sx, sy, (i % 3 === 0 ? 2.6 : 1.7) * scale, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Ombre douce au sol
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(gx, gy + 32 * scale, (32 - hop * 0.5) * scale, 9 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Queue bio-luminescente qui frétille
    const tailWag = g.sleeping ? 0.1 : Math.sin(gremlinAnimTime * (g.mood === 'joyeuse' || g.mood === 'joueuse' ? 11 : 4.5)) * 0.45;
    const tailDir = -g.facing;
    ctx.save();
    ctx.translate(tailDir * 24, 14);
    ctx.rotate(tailWag);
    ctx.strokeStyle = '#334e6e';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(tailDir * 16, -6, tailDir * 22, -18);
    ctx.stroke();
    ctx.fillStyle = moodColor;
    ctx.beginPath(); ctx.arc(tailDir * 22, -18, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Grandes oreilles articulées de Gremlin
    let earAngle = -0.35; // curieuse / normale
    if (g.mood === 'joyeuse' || g.mood === 'joueuse') earAngle = -0.52 + Math.sin(gremlinAnimTime * 7) * 0.08;
    else if (g.mood === 'surprise') earAngle = -0.68;
    else if (g.mood === 'alerte') earAngle = -0.74 + Math.sin(gremlinAnimTime * 16) * 0.06;
    else if (g.mood === 'boudeuse' || g.mood === 'fatiguée') earAngle = 0.25;
    else if (g.sleeping) earAngle = 0.42;

    function drawEar(side) {
      ctx.save();
      ctx.translate(side * 24, -18);
      ctx.rotate(side * earAngle);
      // Oreille externe
      const eg = ctx.createLinearGradient(0, 0, side * 38, -20);
      eg.addColorStop(0, '#2a4365');
      eg.addColorStop(1, '#1e2f47');
      ctx.fillStyle = eg;
      ctx.strokeStyle = moodColor + '88';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 4);
      ctx.quadraticCurveTo(side * 24, -22, side * 44, -12);
      ctx.quadraticCurveTo(side * 28, 12, 0, 12);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      // Intérieur lumineux de l'oreille
      ctx.fillStyle = moodColor + '45';
      ctx.beginPath();
      ctx.moveTo(side * 5, 5);
      ctx.quadraticCurveTo(side * 22, -12, side * 35, -7);
      ctx.quadraticCurveTo(side * 22, 7, side * 5, 9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    drawEar(-1);
    drawEar(1);

    // Petits pieds / pattes
    const stepSwing = g.sleeping ? 0 : Math.sin(gremlinAnimTime * 11) * Math.min(5, speed * 140);
    ctx.fillStyle = '#1e324a';
    ctx.beginPath(); ctx.ellipse(-13, 28 + stepSwing, 10, 6, -0.1, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(13, 28 - stepSwing, 10, 6, 0.1, 0, Math.PI * 2); ctx.fill();

    // Corps doux et arrondi
    const bodyGrad = ctx.createRadialGradient(-10, -16, 6, 0, 4, 42);
    bodyGrad.addColorStop(0, '#3b5d85');
    bodyGrad.addColorStop(0.65, '#253c59');
    bodyGrad.addColorStop(1, '#18283d');
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = moodColor + '77';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 2, 33, 30 + breath * 0.35, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();

    // Touffe de poils bio-luminescente sur le sommet du crâne
    ctx.fillStyle = moodColor;
    ctx.beginPath();
    ctx.moveTo(-6, -26);
    ctx.quadraticCurveTo(0, -40, 5, -27);
    ctx.quadraticCurveTo(10, -35, 11, -24);
    ctx.closePath();
    ctx.fill();

    // Ventre clair
    ctx.fillStyle = 'rgba(186, 230, 253, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, 13, 19, 13, 0, 0, Math.PI * 2);
    ctx.fill();

    // Joues rosées (quand joyeuse / caressée)
    if (g.mood === 'joyeuse' || g.mood === 'joueuse' || g.affection > 0.65) {
      ctx.fillStyle = 'rgba(244, 114, 182, 0.38)';
      ctx.beginPath(); ctx.ellipse(-18, 2, 6.5, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(18, 2, 6.5, 4, 0, 0, Math.PI * 2); ctx.fill();
    }

    // Grands yeux brillants suivant le regard (doigt / nourriture / jouet)
    const lookDx = clamp((g.gazeTarget.x - gremlinSmoothPos.x) * 14, -3.5, 3.5);
    const lookDy = clamp((g.gazeTarget.y - gremlinSmoothPos.y) * 12, -3.0, 3.0);

    function drawEye(ex) {
      if (g.sleeping || gremlinBlinkOpen < 0.18) {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ex, -7, 7, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
        return;
      }
      ctx.save();
      ctx.translate(ex, -8);
      ctx.scale(1, gremlinBlinkOpen);
      // Sclère
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.ellipse(0, 0, 9.5, 10.2, 0, 0, Math.PI * 2); ctx.fill();
      // Iris teinté par l'humeur
      ctx.fillStyle = moodColor;
      ctx.beginPath(); ctx.arc(lookDx * 0.7, lookDy * 0.7, 6.4, 0, Math.PI * 2); ctx.fill();
      // Pupille (dilatation réaliste pilotée par la noradrénaline / alerte vigilance)
      const naVal = engine.agent ? (engine.agent.noradrenaline || 0.3) : 0.3;
      const isAlertEye = !!(g.vigilanceState && g.vigilanceState.isAlert);
      const pupilR = clamp(3.7 + (naVal - 0.3) * 2.6 + (isAlertEye ? 1.1 : 0), 3.4, 5.8);
      ctx.fillStyle = '#090d14';
      ctx.beginPath(); ctx.arc(lookDx, lookDy, pupilR, 0, Math.PI * 2); ctx.fill();
      // Reflets spéculaires
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(lookDx - 2.3, lookDy - 2.5, 2.0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(lookDx + 2.2, lookDy + 1.8, 1.0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    drawEye(-12);
    drawEye(12);

    // Sourcils expressifs
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    if (g.mood === 'boudeuse') {
      ctx.beginPath(); ctx.moveTo(-19, -20); ctx.lineTo(-7, -16); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(19, -20); ctx.lineTo(7, -16); ctx.stroke();
    } else if (g.mood === 'surprise') {
      ctx.beginPath(); ctx.arc(-12, -21, 6, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      ctx.beginPath(); ctx.arc(12, -21, 6, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    }

    // Halo synaptique autour du Gremlin pendant la parole
    if (gremlinIsSpeaking) {
      const pulse = 0.5 + 0.5 * Math.sin(gremlinAnimTime * 16);
      ctx.save();
      ctx.strokeStyle = 'rgba(56,189,248,' + (0.28 + pulse * 0.42).toFixed(2) + ')';
      ctx.lineWidth = 2.2 + pulse * 1.6;
      ctx.beginPath();
      ctx.arc(0, -2, 39 + pulse * 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Bouche expressive + animation réelle pendant la parole
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    if (gremlinIsSpeaking && !g.sleeping) {
      const openH = 2.6 + Math.abs(Math.sin(gremlinAnimTime * 19)) * 6.4;
      const openW = 5.4 + Math.abs(Math.cos(gremlinAnimTime * 13)) * 2.2;
      ctx.fillStyle = '#0b1020';
      ctx.beginPath();
      ctx.ellipse(0, 7, openW, openH, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f472b6';
      ctx.beginPath();
      ctx.ellipse(0, 7 + openH * 0.35, openW * 0.55, Math.max(1.2, openH * 0.32), 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (g.sleeping) {
      ctx.beginPath(); ctx.arc(0, 6, 3.2, 0, Math.PI * 2); ctx.stroke();
    } else if (g.mood === 'joyeuse' || g.mood === 'joueuse') {
      ctx.beginPath(); ctx.arc(0, 2, 8.5, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      // Petite dent de gremlin mignon
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(3, 8); ctx.lineTo(6, 12); ctx.lineTo(7.5, 7.5); ctx.closePath(); ctx.fill();
    } else if (g.mood === 'boudeuse') {
      ctx.beginPath(); ctx.arc(0, 11, 6, 1.15 * Math.PI, 1.85 * Math.PI); ctx.stroke();
    } else if (g.mood === 'surprise' || g.mood === 'affamée') {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.ellipse(0, 7, 4.2, 5.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else {
      // Petit sourire curieux
      ctx.beginPath(); ctx.arc(0, 3, 6.2, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
    }
    ctx.restore();

  }
  function drawNova(ctx, comp, gx, gy, W, H, scale, dt, asleep, islandPos) {
    if (!comp || !comp.enabled) return;
    const t = gremlinAnimTime;
    const s = Math.min(scale, W / 270, H / 210);
    const pulse = !asleep && performance.now() < novaPulseUntil;
    const playful = comp.mood === 'joueuse';
    const beat = Math.sin(t * (asleep ? 1.5 : playful ? 4 : 2.6));
    // Hystérésis au centre, passage en arc quand le Gremlin approche un bord.
    const margin = 124 * s;
    if (!islandPos && gx > W - margin) novaSide = -1;
    else if (!islandPos && gx < margin) novaSide = 1;
    novaTurn += clamp(novaSide - novaTurn, -dt * 3.5, dt * 3.5);
    const arc = Math.sqrt(Math.max(0, 1 - novaTurn * novaTurn));
    const x = islandPos ? islandPos[0] : clamp(gx + novaTurn * (99 + 4 * Math.sin(t * 1.3)) * s, 43*s, W - 43*s);
    const y = islandPos ? islandPos[1]+beat*3 : clamp(gy + s * (beat * (asleep ? 1 : 5) - 12 +
      arc * (gy > H * 0.53 ? -96 : 110)), 48*s + (x < 180 ? 30 : 0), H - 48*s);
    const look = clamp((gx - x) / 40, -1, 1);
    ctx.save();
    if (pulse) {
      ctx.strokeStyle = '#99f6e4aa';
      ctx.lineWidth = 1.6*s;
      ctx.setLineDash([3*s,5*s]);
      ctx.lineDashOffset = -t*32*s;
      ctx.beginPath(); ctx.moveTo(x,y); ctx.quadraticCurveTo((gx+x)/2, Math.min(gy,y)-32*s,gx,gy); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.translate(x,y);
    ctx.scale(s,s);
    function oval(a,b,w,h,color,angle=0) {
      ctx.beginPath(); ctx.ellipse(a,b,w,h,angle,0,Math.PI*2);
      ctx.fillStyle=color; ctx.fill();
    }
    const glow = ctx.createRadialGradient(0,0,10,0,0,45);
    glow.addColorStop(0,pulse ? '#5eead499' : '#c084fc77');
    glow.addColorStop(1,'#9333ea00');
    oval(0,0,45,45,glow);
    ctx.save();
    ctx.rotate(look * (comp.mood === 'curieuse' ? 0.15 : 0.05) + beat * 0.04);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle='#c4b5fd'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.moveTo(0,-15); ctx.quadraticCurveTo(-3,-25,beat*4,-31); ctx.stroke();
    oval(beat*4,-31,pulse?7:5,pulse?7:5,'#5eead450');
    oval(beat*4,-31,3,3,'#5eead4');
    oval(beat*4-1,-32,1,1,'#fff');
    for (const dir of [-1,1]) {
      ctx.save(); ctx.scale(dir,1);
      oval(20,10,10,5,'#a78bfa',-0.42-beat*0.25);
      oval(10,20,6,4,'#c4b5fd');
      ctx.beginPath(); ctx.moveTo(5,-14); ctx.quadraticCurveTo(16,-26,25,-25);
      ctx.quadraticCurveTo(25,-12,18,-5); ctx.closePath();
      ctx.fillStyle='#8b5cf6'; ctx.fill(); ctx.stroke();
      oval(18,-16,3,7,'#f0abfc',0.65);
      ctx.restore();
    }
    const body = ctx.createLinearGradient(0,-21,0,22);
    body.addColorStop(0,'#e9d5ff'); body.addColorStop(0.35,'#a855f7'); body.addColorStop(1,'#5b21b6');
    oval(0,1,22,20,body); ctx.stroke();
    oval(0,0,19,14,'#211447');
    for (const d of [-1,1]) {
      const ex = d*8 + look*1.6;
      if (asleep || Math.sin(t*1.9)>0.994) {
        ctx.strokeStyle='#ccfbf1'; ctx.lineWidth=2;
        ctx.beginPath(); ctx.moveTo(ex-3,-1); ctx.quadraticCurveTo(ex,2,ex+3,-1); ctx.stroke();
      } else {
        oval(ex,-2,3.8,5.6,'#5eead4');
        oval(ex+look,-2,2.1,3.7,'#172554');
        oval(ex-0.6,-4,1.3,1.3,'white');
      }
      oval(d*12,5,3,1.3,'#f9a8d4');
    }
    if (!asleep && gremlinVoice.speaking && gremlinVoice.currentSpeaker === 'nova') oval(0,7,3,2+1.6*Math.sin(t*22),'#f9a8d4');
    else {
      ctx.strokeStyle='#f5d0fe'; ctx.lineWidth=1.6;
      ctx.beginPath(); ctx.moveTo(-3,6); ctx.quadraticCurveTo(0,9,3,6); ctx.stroke();
    }
    ctx.restore();
    ctx.font='bold 12px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle';
    const label=comp.name || 'Nova';
    const half=Math.min(40,ctx.measureText(label).width/2+8);
    ctx.fillStyle='#140d2eef'; ctx.fillRect(-half,27,half*2,17);
    ctx.fillStyle=pulse?'#99f6e4':'#e9d5ff'; ctx.fillText(label,0,36,66);
    ctx.restore();
  }

  function islandArt(ctx,w,g,c,t,f,selected,drawPair,view=null) {
    const tau=Math.PI*2, sin=Math.sin;
    const poly=(color,...pts)=>{
      ctx.beginPath();ctx.moveTo(pts[0],pts[1]);
      for(let i=2;i<pts.length;i+=2)ctx.lineTo(pts[i],pts[i+1]);
      ctx.closePath();ctx.fillStyle=color;ctx.fill();
    };
    const oval=(x,y,a,b,color)=>{
      ctx.beginPath();ctx.ellipse(x,y,a,b,0,0,tau);ctx.fillStyle=color;ctx.fill();
    };
    const line=(x,y,u,v,col,size=2)=>{
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.lineWidth=size;ctx.strokeStyle=col;ctx.stroke();
    };
    function label(str,x,y,col,size=16) {
      ctx.font='bold '+size+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillStyle=col;ctx.fillText(str,x,y,112);
    }
    function drawPlot(i,x,y,scale){
      const p=w.plots[i],active=w.project?.site===i;
      ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
      oval(0,4,50,24,'#0e3549aa');
      if(!view)oval(0,0,49,23,i===selected?'#fff39c':active?'#51fff3':'#94d4ae');
      oval(0,0,45,view?13:20,view?'#26554d':'#285456');
      if(!p){
        label(active?'◆':'+',0,-2,active?'#93fffb':'#e0ffde',29);
        if(active){line(-30,0,-30,-44,'#522c36',4);poly('#ffb050',-30,-44,-6,-37,-30,-28);}
      }else{
        const h=22+Math.min(3,p.level)*7;
        const style=w.designs[i]?.style;
        const roof=style===0?'#279c68':style===1?'#bd5939':style===2?'#3254a2':null;
        if(p.kind==='garden'){
          for(let j=0;j<3;j++){
            const v=j*10-13;
            line(-30,v,30,v,'#74453b',9);
            for(let k=0;k<5;k++){
              const u=k*13-26;
              line(u,v,u,v-14,'#5add79',3);
              oval(u-3,v-8,5,2,'#acfa86');if(w.ripe)oval(u,v-14,4,4,['#ffc766','#ff8198','#fff3ae'][j]);
            }
          }
        }else if(p.kind==='tower'){
          poly('#94a6dd',-19,4,-13,-h,13,-h,19,4);
          for(let j=0;j<Math.min(3,p.level);j++)line(-11,-9-j*10,11,-9-j*10,'#314876',5);
          oval(0,-h,24,19,roof||'#9b93ff');oval(-6,-h-4,9,8,'#daffff');
          line(6,-h,31,-h-16,'#303a68',11);oval(31,-h-16,6,7,'#88ffff');
        }else{
          poly('#e7a969',-29,3,-29,-h,9,-h,9,8);
          poly('#9f5651',9,8,9,-h,32,-h-6,32,1);
          poly('#fff1bd',-29,-h,-10,-h-22,9,-h);
          poly(roof||(p.kind==='home'?'#ff785f':'#55ceed'),-10,-h-22,16,-h-26,40,-h-4,9,-h+2);
          line(-35,-h+3,-10,-h-22,'#693455',5);line(-10,-h-22,10,-h+2,'#693455',5);
          line(-11,3,-11,-13,'#432d48',12);line(16,-h+10,26,-h+7,'#fff7a4',9);
          if(p.kind==='mill'){
            ctx.save();ctx.translate(-9,-h+1);ctx.rotate(t);
            for(let j=0;j<4;j++){ctx.rotate(Math.PI/2);poly('#fff3bc',0,0,3,-25,11,-25,7,-8);}
            oval(0,0,5,5,'#905d46');ctx.restore();
          }
        }
        // Décor local au terrain, sans changer les zones tactiles.
        const base=p.kind==='garden'?-20:-h;
        if(style===0){
          line(-30,2,-30,base-6,'#24573d',5);
          for(let j=0;j<6;j++){
            const u=-30+j*7,v=base-8-4*Math.sin(j);
            oval(u,v,8,6,j%2?'#50be72':'#208555');
            oval(u-1,v-3,3,2,'#b3ed85');
            if(j%2)oval(u+2,v,2,2,'#fff09a');
          }
          for(let j=0;j<3;j++)oval(-30+j%2*4,base+5+j*6,5,4,'#67d98e');
        }else if(style===1){
          const x=p.kind==='garden'?-25:21;
          line(x,base+5,x,base-24,'#784333',8);
          line(x-5,base-24,x+5,base-24,'#ffd191',4);
          if(p.kind==='garden'||p.kind==='tower'){
            poly('#bc6a3e',-40,base,-27,base-15,-12,base);
            line(-34,base,-34,3,'#da9a57',4);
            line(-18,base,-18,3,'#da9a57',4);
          }else{
            for(let j=0;j<3;j++)line(-27,-5-j*6,-19,-5-j*6,'#985336',3);
            line(-32,base+1,-10,base-20,'#ffe0a2',3);
          }
        }else if(style===2){
          const y=p.kind==='garden'?-28:-18;
          line(31,y+4,31,3,'#8dcad8',4);
          poly('#132f69',17,y-5,40,y-10,46,y+3,23,y+8);
          for(let j=0;j<=3;j++)line(17+j*8,y-5-j*1.7,23+j*8,y+8-j*1.7,'#75e7ff',1.4);
          line(20,y+1,43,y-4,'#a8e9ff',1.5);
          line(17,y-5,40,y-10,'#b9ffff',2);
        }
        if(p.level<=3){
          for(let j=0;j<p.level;j++)oval((j-(p.level-1)/2)*10,13,3,3,'#ffe885');
        }else{
          oval(0,13,30,10,'#101e38');
          label('N'+p.level,0,13,'#ffe885',p.level>=10000?10:13);
        }
      }
      if(!view && p?.kind==='home'){
        const inside=w.beds.map((bed,k)=>bed===i&&(k===0||c.enabled)?(k?c.name:g.name):'').filter(Boolean);
        if(inside.length){
          oval(0,-(22+Math.min(3,p.level)*7)-31,53,14,'#12162e');
          label(inside.join(' + ')+'  zZ',0,-(22+Math.min(3,p.level)*7)-31,'#fee6a1',15);
          oval(-10,-8,5,7,'#ffec93');
        }
      }
      if(p?.kind==='tower'&&w.visits[0]+w.visits[1]>0){
        ctx.strokeStyle='#c4eaff';ctx.lineWidth=2;
        ctx.beginPath();ctx.arc(0,-28-Math.min(3,p.level)*7,25+sin(t*3)*3,0,tau);ctx.stroke();
      }
      if(!view)label(String(i+1),0,34,'#ffffff',15);
      ctx.restore();
    }
    if(view){
      const {width:W,offset:O,east,night,sunset}=view;
      const base=O-6,unit=Math.min(W/650,(O-34)/100,1.9);
      ctx.save();
      const sky=ctx.createLinearGradient(0,0,0,O+25);
      sky.addColorStop(0,night?'#090e31':sunset?'#36204e':'#143360');
      sky.addColorStop(.7,night?'#374677':sunset?'#eb8b75':'#65bdce');
      sky.addColorStop(1,'#153f4e');
      ctx.fillStyle=sky;ctx.fillRect(0,0,W,O);
      if(night)for(let k=0;k<62;k++)oval(W*(k*37%101)/101,O*(k*11%63)/100,1,1,'#dcf7ff99');
      const sunX=W*(east ? .35 : .65);
      oval(sunX,O*.43,16*unit,16*unit,night?'#e1efff':'#fff0ab');
      for(let j=0;j<12;j++){
        const x=(east?j:11-j)*W/10,y=O*(.38+.12*sin(j*12.3));
        poly(night?'#1a2b54':'#416585',x-W*.17,O,x,y,x+W*.15,O);
        poly(night?'#788bad':'#cfe8ee',x-W*.025,y+(O-y)*.15,x,y,x+W*.024,y+(O-y)*.16,x,y+O*.06);
      }
      for(let j=0;j<44;j++){
        const x=j*W/43,y=O*.85,h=O*(.13+.16*(1+sin(j*3.8))*.5);
        poly('#103d45',x-h*.36,y,x,y-h,x+h*.36,y);
      }
      const hill=ctx.createLinearGradient(0,O*.74,0,O+30);
      hill.addColorStop(0,night?'#19374b':'#287167');hill.addColorStop(1,'#10273700');
      ctx.fillStyle=hill;ctx.fillRect(0,O*.74,W,O*.26+30);
      // Projection latérale des deux rangées, décalées pour garder six silhouettes lisibles.
      const order=east?[3,0,4,1,5,2]:[2,5,1,4,0,3];
      for(const depth of [1,0])order.forEach((i,j)=>{
        if(j%2!==depth)return;
        const x=W*(j+.5)/6, y=base-(depth?unit*24:0);
        if(w.plots[i] || w.project?.site===i)drawPlot(i,x,y,unit*(depth ? .84 : 1));
        else for(let r=-1;r<=1;r++)oval(x+r*7*unit,y,5*unit,3*unit,'#5eac73');
      });
      ctx.restore();return;
    }
  }
  const canvas=document.getElementById('villageCanvas'),ctx=canvas.getContext('2d');
  const west=document.getElementById('westSide'),east=document.getElementById('eastSide');
  const w={plots:['home','garden','mill','tower','garden','home'].map((kind,i)=>({kind,level:[5,4,3,6,2,4][i]})),
    designs:[1,0,2,2,0,0].map(style=>({style})),visits:[3,4],ripe:4,beds:[null,null]};
  const g={brain:{firingRateHz:5},mood:'joyeuse',gazeTarget:{x:.55,y:.62}},c={enabled:true,name:'Nova',mood:'curieuse'};
  let side=false;
  function render(right){
    side=right;
    ctx.setTransform(2,0,0,2,0,0);
    const floor=ctx.createLinearGradient(0,155,0,360);
    floor.addColorStop(0,'#184455');floor.addColorStop(1,'#08152b');
    ctx.fillStyle=floor;ctx.fillRect(0,0,640,360);
    for(let j=0;j<=12;j++){
      ctx.strokeStyle='#75e8ff18';ctx.beginPath();ctx.moveTo(j*54,168);ctx.lineTo((j-6)*94+320,360);ctx.stroke();
    }
    islandArt(ctx,w,g,c,1,0,-1,null,{width:640,offset:165,east:right,night:false,sunset:true});
    paintGremlin(ctx,g,231,256,1.53,'#ffd568',0,0,0,231,256);
    drawNova(ctx,c,231,256,640,360,1.65,0,false,[411,240]);
    west.setAttribute('aria-pressed',String(!right));east.setAttribute('aria-pressed',String(right));
    document.getElementById('viewReadout').textContent=right?'Vue Est · l’observatoire est à gauche.':'Vue Ouest · l’observatoire est à droite.';
  }
  west.onclick=()=>render(false);east.onclick=()=>render(true);
  document.getElementById('villageFlip').onclick=()=>render(!side);
  render(false);
})();