const CACHE='finora-shell-v2-2-release1';
const SHELL=['./index.html','./style.css','./model.js','./app.js','./manifest.json','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL.map(path=>new Request(path,{cache:'reload'}))))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('finora-shell-')&&k!==CACHE).map(k=>caches.delete(k))))));
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==self.location.origin)return;
 if(req.mode==='navigate'&&url.href.startsWith(self.registration.scope)){
 event.respondWith(caches.open(CACHE).then(c=>c.match('./index.html')).then(r=>r||fetch(req)));return;
 }
 if(SHELL.some(p=>new URL(p,self.registration.scope).href===url.href))event.respondWith(caches.open(CACHE).then(c=>c.match(req)).then(r=>r||fetch(req)));
});
