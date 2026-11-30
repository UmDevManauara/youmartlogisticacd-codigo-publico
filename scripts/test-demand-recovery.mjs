import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {chromium} from '../pwa-repositor/node_modules/playwright/index.mjs';
const require=createRequire(resolve('pwa-repositor/package.json'));
const {build}=require('esbuild');
const bundle=await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import Lists from './src/features/picklist-cd/vm-picklists';createRoot(document.getElementById('root')).render(<Lists/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'esm',platform:'browser',jsx:'automatic',alias:{'@':resolve('src')},loader:{'.css':'empty'},plugins:[{name:'fixtures',setup(b){b.onLoad({filter:/cd-api\.ts$/},()=>({contents:'export const cdCall=(p,b)=>window.__api(p,b);',loader:'js'}));b.onLoad({filter:/\.functions\.ts$/},async a=>({contents:[...(await readFile(a.path,'utf8')).matchAll(/export\s+(?:async\s+)?(?:const|function)\s+(\w+)/g)].map(m=>`export const ${m[1]}=()=>Promise.resolve([]);`).join('\n'),loader:'js'}));}}]});
const css=(await Promise.all((await readdir('.output/public/assets')).filter(f=>f.endsWith('.css')).map(f=>readFile('.output/public/assets/'+f,'utf8')))).join('\n');
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/app.js'?'text/javascript':req.url==='/app.css'?'text/css':'text/html');res.end(req.url==='/app.js'?bundle.outputFiles[0].text:req.url==='/app.css'?css:'<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><body class="theme-light" style="padding:20px"><div id="root"></div><script type="module" src="/app.js"></script>');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.addInitScript(()=>{
  const key='youmart-demand-journal-v1:manager';
  if(!localStorage.getItem('seeded')){
   const drafts=[1,2,3].map(i=>({key:String(i),requestId:`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`,locationId:i,locationName:`Loja ${i}`,categoryId:3,categoryName:'Mercearia',state:'ready',quantities:{41:2},preview:{machineId:30,installationId:20+i,categoryId:3,planogramId:9,fingerprint:'a'.repeat(64),lines:[{id:41,productId:501,name:'Arroz',par:10,balance:0,quantity:10}],excluded:[]}}));
   localStorage.setItem(key,JSON.stringify({version:1,drafts}));localStorage.setItem('seeded','1');localStorage.setItem('posts','[]');localStorage.setItem('server','{}');
  }
  window.__api=async(path,body)=>{
   if(path==='devices')return{managerId:'manager',devices:[{id:'device',nome:'S24',ativo:true}]};
   if(path.startsWith('vm?'))return{demands:[]};
   if(path==='demand-options')return{installations:[],categories:[]};
   if(path==='demand-create'){
    const saved=JSON.parse(localStorage.getItem(key));
    if(!saved.drafts.some(d=>d.requestId===body.requestId && d.state==='sending'))throw Error('POST happened before durable checkpoint');
    const posts=JSON.parse(localStorage.getItem('posts'));posts.push(body);localStorage.setItem('posts',JSON.stringify(posts));
    const id=100+posts.length,server=JSON.parse(localStorage.getItem('server'));server[body.requestId]=id;localStorage.setItem('server',JSON.stringify(server));
    // The second server write succeeds, but its response never reaches this page.
    if(posts.length===2)return new Promise(()=>{});
    return{id,recovered:false,simulation:true};
   }
   if(path==='demand-status'){
    window.__checks=(window.__checks||0)+1;
    const id=JSON.parse(localStorage.getItem('server'))[body.requestId];
    return id?{found:true,id,recovered:true,simulation:true}:{found:false};
   }
   throw Error('Unexpected request '+path);
  };
 });
 await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.getByRole('button',{name:'Retomar criação (3)',exact:true}).click();
 await page.getByRole('button',{name:'Criar todas as picklists (3)',exact:true}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('posts')).length===2);
 assert.equal(await page.getByRole('dialog').getByRole('button',{name:'Fechar',exact:true}).count(),0);
 await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),1);
 await page.locator('.cd-overlay').click({position:{x:2,y:2},force:true});assert.equal(await page.getByRole('dialog').count(),1);
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('youmart-demand-journal-v1:manager')));
 assert.deepEqual(saved.drafts.map(d=>d.state),['created','sending','ready']);
 await page.reload();
 await page.getByRole('button',{name:'Retomar criação (2)',exact:true}).click();
 await page.getByRole('button',{name:'Abrir todos',exact:true}).click();
 await page.getByRole('button',{name:'Conferir resultado no VM',exact:true}).click();
 await page.getByRole('button',{name:'Revisar pendências',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('posts')).length),2);
 assert.equal(await page.evaluate(()=>window.__checks),1);
 await page.getByRole('button',{name:'Revisar pendências',exact:true}).click();
 await page.getByRole('button',{name:'Criar todas as picklists (1)',exact:true}).click();
 await page.getByText('Picklists criadas com sucesso',{exact:true}).waitFor();
 const posts=await page.evaluate(()=>JSON.parse(localStorage.getItem('posts')));
 assert.equal(posts.length,3);assert.equal(new Set(posts.map(p=>p.requestId)).size,3);
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('youmart-demand-journal-v1:manager')).drafts),[]);
 assert.equal(await page.getByRole('dialog').getByRole('button',{name:'Fechar',exact:true}).count(),2);
 // If durable storage fails, even the first POST must not happen.
 await page.evaluate(d=>localStorage.setItem('youmart-demand-journal-v1:manager',JSON.stringify({version:1,drafts:[d]})),{...saved.drafts[2],requestId:'00000000-0000-4000-8000-000000000004'});
 await page.reload();
 await page.getByRole('button',{name:'Retomar criação (1)',exact:true}).click();
 await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.startsWith('youmart-demand-journal'))throw new DOMException('Storage quota fixture','QuotaExceededError');return original.call(this,k,v);};});
 await page.getByRole('button',{name:'Criar todas as picklists (1)',exact:true}).click();
 await page.getByRole('dialog').getByRole('alert').waitFor();
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('posts')).length),3);
 assert.deepEqual(errors,[]);
 console.log('PASS: close/Escape/backdrop blocked during creation; reload restores batch; lost response recovered through reads only; unsent request explicitly continued; no duplicate POSTs; unavailable storage blocks POSTs.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
