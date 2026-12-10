const CACHE='personal-financial-v2-shell-v8';
const BASE=new URL('./',self.location.href);
const ASSETS=['./','./index.html','./styles.css','./v1-design.css','./v1-adapter.css','./app.js','./vault.html','./vault.js','./manifest.webmanifest','./icon.svg'].map(x=>new URL(x,BASE).href);
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('personal-financial-v2-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==BASE.origin||!url.pathname.startsWith(BASE.pathname))return;
 if(url.pathname.includes('/macros/'))return;
 if(request.mode==='navigate'){
  const vault=new URL('./vault.html',BASE),index=new URL('./index.html',BASE);
  const shell=url.pathname===vault.pathname?vault:url.pathname===BASE.pathname||url.pathname===index.pathname?index:null;
  if(!shell)return;
  // Canonical, distinct network and offline keys. Never cache an arbitrary navigation under index.html.
  event.respondWith(fetch(new Request(shell.href,{cache:'reload',credentials:'same-origin'})).then(response=>{if(response.ok){const copy=response.clone();void caches.open(CACHE).then(cache=>cache.put(shell.href,copy));}return response;}).catch(()=>caches.open(CACHE).then(cache=>cache.match(shell.href))));
  return;
 }
 event.respondWith(caches.open(CACHE).then(cache=>cache.match(request)).then(cached=>cached||fetch(request)));
});
