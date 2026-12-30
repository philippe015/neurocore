(() => {
  'use strict';
  const button=document.getElementById('webInstallButton');
  const status=document.getElementById('webOfflineStatus');
  let prompt;
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();prompt=event;button.hidden=false;
  });
  button.addEventListener('click',async()=>{
    if(!prompt)return;
    try{await prompt.prompt();await prompt.userChoice;}catch{}
    finally{prompt=null;button.hidden=true;}
  });
  window.addEventListener('appinstalled',()=>{button.hidden=true;});
  if(!('serviceWorker' in navigator)){
    status.textContent='Le mode hors connexion n’est pas disponible dans ce navigateur.';return;
  }
  let hadController=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(hadController)status.textContent='Nouvelle version prête : sauvegardez puis rechargez NeuroCore.';
    hadController=true;
  });
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready).then(()=>{
    status.textContent='Mode hors connexion prêt. Les recherches Internet nécessitent une connexion.';
  }).catch(()=>{status.textContent='Mode hors connexion indisponible. Vous pouvez utiliser NeuroCore en ligne.';});
})();
