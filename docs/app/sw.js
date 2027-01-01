'use strict';
const CACHE='neurocore-web-1.84.0-r1';
const ASSETS=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./web-install.js','./neurocore.js','./web-plasticity.js','./web-plasticity-ui.js','./web-episodic-ui.js','./immersion.js','./planet.js','./cognition-ui.js','./world3d.js','./world3d-ui.js','./web-voice.js','./web-local-ai.js','./local-ai-ui.js','./snn-worker.js','./web-worker-bridge.js','./web-browser-ai.js','./web-visit.js','./web-mic.js','./web-earth.js','./web-earth3d.js','./web-earth-colony.js'];
const keys=new Set(ASSETS.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(p=>new Request(p,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('neurocore-web-')&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);u.search='';u.hash='';
  if(!keys.has(u.href))return;
  e.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    return (await cache.match(u.href))||fetch(e.request);
  })());
});
