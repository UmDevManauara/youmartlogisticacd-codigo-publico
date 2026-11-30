import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
async function list(path, prefix = '') {
  const files = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) files.push(...await list(`${path}/${entry.name}`, `${name}/`));
    else if (entry.name !== 'sw.js') files.push(name);
  }
  return files;
}
const files = await list('dist');
const hash = createHash('sha256').update(await readFile('dist/index.html')).update(await readFile('dist/instalar.html')).update(await readFile('dist/instalar.js')).digest('hex').slice(0,12);
await writeFile('dist/sw.js', `const CACHE='youmart-separacao-${hash}';
const ASSETS=${JSON.stringify(files.map(f => './' + f))};
const LOCAL=['localhost','127.0.0.1'].includes(self.location.hostname);
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(Promise.all([caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('youmart-separacao-')&&k!==CACHE).map(k=>caches.delete(k)))),self.clients.claim()])));
self.addEventListener('fetch',e=>{
 if(new URL(e.request.url).pathname.startsWith('/api/')||e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
 e.respondWith((async()=>{
  try{
   const response=await fetch(e.request,{cache:'no-store'});
   if(!response.ok)throw new Error('Unavailable');
   const cache=await caches.open(CACHE);
   const appEntry=e.request.mode==='navigate'&&[new URL('./',self.registration.scope).pathname,new URL('./index.html',self.registration.scope).pathname].includes(new URL(e.request.url).pathname);
   await cache.put(appEntry?new URL('./index.html',self.registration.scope).href:e.request,response.clone());
   return response;
  }catch{
   return (await caches.match(e.request,{ignoreVary:true})) || (e.request.mode==='navigate'?await caches.match(new URL('./index.html',self.registration.scope).href,{ignoreVary:true}):null) || Response.error();
  }
 })());
});`);
console.log(`Offline shell: ${files.length} files precached (${hash}).`);
