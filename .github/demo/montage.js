(()=>{
  const canvas=document.createElement('canvas');
  canvas.width=960;canvas.height=1200;
  const ctx=canvas.getContext('2d');
  const scenes=[
    [0,'NeuroCore','GIZEMO décide de manger','Suivez les impulsions sur douze pas.',0],
    [5,'Stimuler un neurone','Un autre choix se dessine','On touche « Bâtir » pour comparer les décisions.',12],
    [10,'Le dialogue neuronal','Deux messages en un tour','1 indique une impulsion, 0 un silence.',24],
    [14,'30 tours plus tard','Les premiers signes du duo','Trois fois la même paire de gestes crée un signe.',25],
    [18,'Encore 30 tours','Le lexique évolue','Chaque signe associe deux gestes simultanés.',26],
    [22,'Mémoire visuelle','Reconnaître une croix','Le réseau a appris quatre formes sans leur nom.',27],
    [25,'Mémoire visuelle','Repérer le cercle','Environ un pixel sur dix a été inversé.',28],
    [28,'Mémoire visuelle','Retrouver la diagonale','Le groupe le plus actif donne sa réponse.',29],
    [31,'Mémoire visuelle','Distinguer la lettre T','Chaque essai utilise une nouvelle grille.',30],
    [34,'À vous de jouer','NeuroCore v1.51.0','philippe015.github.io/neurocore',0]
  ];
  function label(str,y,size,color,weight=700){
    ctx.font=weight+' '+size+'px DejaVu Sans, sans-serif';
    ctx.textAlign='center';ctx.fillStyle=color;ctx.fillText(str,480,y,888);
  }
  window.movieFrame=i=>{
    const t=i/24;
    let n=scenes.findLastIndex(a=>a[0]<=t);
    const [start,title,sub,note,id]=scenes[n],age=t-start,end=scenes[n+1]?.[0]||36;
    const u=age/(end-start),mint='#84f6da',lilac='#cfb0ff',white='#f4f7ff';
    const color=n%2?lilac:mint;
    const bg=ctx.createRadialGradient(480,530,10,480,530,780);
    bg.addColorStop(0,n%2?'#372458':'#104458');bg.addColorStop(1,'#060c1f');
    ctx.fillStyle=bg;ctx.fillRect(0,0,960,1200);
    label('NEUROCORE   /   v1.51.0      •      DÉMO WEB',57,24,color);
    label(title,151,66,white);
    const k=id<24?Math.min(11,Math.floor(u*12)):0;
    const img=shots[id+k];
    const scale=Math.min(878/img.width,735/img.height)*(.97+.03*u);
    const w=img.width*scale,h=img.height*scale;
    ctx.save();
    ctx.translate(480+55*Math.max(0,1-age*5)**2,560);
    ctx.beginPath();ctx.roundRect(-w/2,-h/2,w,h,24);ctx.clip();
    ctx.drawImage(img,-w/2,-h/2,w,h);ctx.restore();
    label(id<24?'PAS  '+(k+1)+' / 12':id<27?'TOUR  '+(1+30*(id-24)):'GRILLE  12 × 12',974,26,color);
    label(sub,1048,47,white);label(note,1111,34,'#d2deef',400);
    for(let j=0;j<10;j++){
      ctx.fillStyle=j<n?mint:'#293956';ctx.fillRect(35+j*90,1162,82,6);
      if(j===n){ctx.fillStyle=color;ctx.fillRect(35+j*90,1162,82*u,6)}
    }
    ctx.fillStyle='rgba(6,12,31,'+Math.max(0,1-(end-t)*7)+')';ctx.fillRect(0,0,960,1200);
    return canvas.toDataURL('image/jpeg',.95).split(',')[1];
  };
})();