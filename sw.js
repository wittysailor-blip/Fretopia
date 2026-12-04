// Pages, scripts and data are re-checked with the server; sounds and fonts come from the phone's copy once it has one.
// If the server refuses (a rate limit, an outage) or can't be reached, the app opens from the copy it already has.
const CACHE='fretopia-xt-v10';
const ASSETS=[...['E2','G2','A2','B2','D3','E3','G3','A3','B3','C4','D4','E4','F4','G4','A4','B4','C5'].map(n=>`./sounds/guitar/${n}.mp3`),'./fonts/inter.woff2'];
const SHELL=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png',...ASSETS];
/* install: reuse what an older copy already holds, and fetch only what's missing (an update shouldn't re-download every sound) */
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(async c=>{
    for(const url of SHELL){const old=ASSETS.includes(url)?await caches.match(url):null;
      if(old){await c.put(url,old.clone());continue;}
      try{const res=await fetch(url,{cache:'no-cache'});if(res.ok)await c.put(url,res);}catch(err){}}
  }).catch(()=>{}).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);if(u.origin!==location.origin)return;
  if(/\.(mp4|webm)$/i.test(u.pathname))return; /* video: let the browser stream it (iOS needs range requests) */
  const asset=/\/(sounds|fonts)\//.test(u.pathname),fallback=()=>caches.match(r,{ignoreSearch:true}).then(m=>m||(r.mode==='navigate'?caches.match('./index.html'):null));
  if(asset){e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c)).catch(()=>{});}return res;})));return;}
  e.respondWith(fetch(u.href,{cache:'no-cache',credentials:'same-origin'}).then(res=>{
      if(res.ok){if(!u.pathname.endsWith('version.json')){const c=res.clone();caches.open(CACHE).then(x=>x.put(r,c)).catch(()=>{});}return res;}
      /* 429 rate limit or a server error: keep using the copy on the phone when there is one */
      return fallback().then(m=>m||res);})
    .catch(()=>fallback().then(m=>m||Response.error())));});
