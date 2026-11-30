import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, resolve, relative, sep } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const root=fileURLToPath(new URL('../dist/',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(!url.pathname.startsWith('/separacao/')){res.writeHead(404).end();return;}
  const file=resolve(root,url.pathname.slice('/separacao/'.length)||'index.html');
  const rel=relative(root,file);
  if(rel==='..'||rel.startsWith('..'+sep)){res.writeHead(403).end();return;}
  try{res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(await readFile(file));}
  catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
  browser=await chromium.launch({headless:true,...(process.platform==='win32'?{channel:'msedge'}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true});
  const page=await context.newPage();const errors=[],api=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/'))api.push(r.url());});
  const origin=`http://127.0.0.1:${server.address().port}`;
  await page.goto(origin+'/separacao/instalar.html');
  await page.locator('h1').waitFor();
  assert.match(await page.title(),/Instalar App/);
  await page.waitForFunction(async()=>!!await caches.match(new URL('/separacao/index.html',location.origin).href));
  await page.reload();await page.locator('h1').waitFor();
  const cacheCorreto=await page.evaluate(async()=>{
    const r=await caches.match(new URL('/separacao/index.html',location.origin).href);
    return !(await r.text()).includes('Instalar App');
  });
  assert.ok(cacheCorreto,'A pagina de instalacao nao pode substituir o app no cache');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.evaluate(()=>{
    const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=async()=>{};
    e.userChoice=Promise.resolve({outcome:'accepted'});window.dispatchEvent(e);
  });
  await page.locator('#instalar').click();
  await page.locator('#status').filter({hasText:/solicitada/}).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
  await page.locator('#status').filter({hasText:/instalado/}).waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(api,[]);
  console.log('OK: mobile, install prompt, sem API operacional e cache do app preservado.');
}finally{
  await browser?.close();
  await new Promise(r=>server.close(r));
}
