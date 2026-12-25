const CACHE_NAME='personal-vault-v4',ASSETS=['./','./index.html','./styles.css','./crypto.js','./skill-validator.js','./sync.js','./app.js','./manifest.json'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE_NAME).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const r=e.request;if(r.method!=='GET')return;
 let u;try{u=new URL(r.url);}catch{return;}
 if(u.hostname.includes('github')||u.origin!==self.location.origin)return;
 e.respondWith(caches.match(r).then(c=>c||fetch(r).then(res=>{if(res&&res.ok){const cl=res.clone();caches.open(CACHE_NAME).then(ca=>ca.put(r,cl));}return res;}).catch(()=>caches.match('./index.html'))));
});
