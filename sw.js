const CACHE='finora-shell-v3-1-release1';
const SHELL=['./index.html','./style.css?v=31','./model.js?v=31','./app.js?v=31','./manifest.json','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=>event.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(SHELL.map(p=>new Request(p,{cache:'reload'})));await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
 if(req.mode==='navigate') {event.respondWith((async()=>{try{const r=await fetch(req,{cache:'no-store'});if(r.ok)return r;}catch(e){}const c=await caches.open(CACHE);return (await c.match('./index.html'))||Response.error();})());return;}
 if(SHELL.some(p=>new URL(p,self.registration.scope).href===url.href))event.respondWith((async()=>{const c=await caches.open(CACHE);return (await c.match(req))||fetch(req);})());
});
