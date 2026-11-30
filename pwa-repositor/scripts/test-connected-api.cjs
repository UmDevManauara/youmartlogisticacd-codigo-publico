// Browser integration uses an isolated fake HTTP provider; no VM or production writes.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const Module=require('node:module');
const ts=require('typescript');
require.extensions['.ts']=(loaded,filename)=>loaded._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,filename);
const file=path.resolve(__dirname,'../src/domain.ts');const mod=new Module(file);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,file);const {apply}=mod.exports;
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-features=LocalNetworkAccessChecks']});
 const issues=[];
 try{
  const ctx=await browser.newContext();
  const user={id:'00000000-0000-4000-8000-000000000001',name:'Operador de teste',role:'separador'};
  const device={id:'00000000-0000-4000-8000-000000000002',nome:'S24 de teste',ativo:true};let logged=false;
  let pick={id:'123',operationId:'00000000-0000-4000-8000-000000000003',revision:0,store:'Forest Hill',storeId:12,machine:'App - Forest Hill',route:'Rota A',category:'Mercadoria',createdAt:new Date().toISOString(),status:'pending',products:[{id:'41',vmProductId:555,name:'Arroz de teste',category:'Mercearia',requested:5,barcodes:['7891234567890'],imageUrl:'https://images.example/unavailable.png'}],entries:{},boxes:[],packs:[],vmSync:{status:'pending'}};
  let released=false,sequence=0,stage='separacao';const receipts=new Map();let loseNext=false,writes=0,networkOffline=false;
  const op=()=>({id:pick.operationId,vm_id:123,data_rota:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Manaus'}).format(new Date()),rota:'Rota A',liberada:released,etapa:stage,revisao:pick.revision,pronto_em:stage==='estoque_pronto'?new Date().toISOString():null,dados:{...pick,stage}});
  await ctx.route('**/api/pwa/**',async route=>{
   if(networkOffline)return route.abort('internetdisconnected');
   const request=route.request(),url=new URL(request.url()),endpoint=url.pathname.replace('/api/pwa/','');let body={};try{body=request.postDataJSON()||{};}catch{}
   const json=(value,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
   if(endpoint==='events')return route.fulfill({status:200,contentType:'text/event-stream',body:': fake\n\n'});
   if(endpoint==='login'){logged=true;return json({ok:true});}
   if(endpoint==='me')return json(logged?{user}:{error:'Entre novamente'},logged?200:401);
   if(!endpoint.startsWith('gestao/')&&!logged)return json({error:'Entre novamente'},401);
   if(endpoint==='device')return json({device});
   if(endpoint==='operations')return json({state:{version:1,picks:released?[structuredClone(pick)]:[]}});
   if(endpoint==='gestao/operations')return json({operations:[op()],people:[{user_id:user.id,nome:user.name}]});
   if(endpoint==='gestao/devices')return json({devices:[device]});
   if(endpoint==='gestao/history')return json({events:[{id:'1',at:new Date().toISOString(),action:'close-box',label:'Caixa fechada',actor:user.name}],nextCursor:null});
   if(endpoint==='gestao/label'){assert.ok(request.headers()['x-youmart-geral-token'],'label must use the manager session');const box=pick.boxes.find(b=>b.id===url.searchParams.get('boxId'));assert.equal(box.status,'closed');return json({box,store:pick.store});}
   if(endpoint==='heartbeat')return json({until:new Date(Date.now()+180000).toISOString()});
   if(endpoint==='gestao/command'){
    if(body.action==='liberar')released=body.released;pick.revision++;return json({pick});
   }
   if(endpoint==='command'){
    if(receipts.has(body.commandId))return json({pick:receipts.get(body.commandId)});
    if(body.revision!==pick.revision)return json({error:'revisao alterada'},409);
    const next=apply({version:1,picks:[pick]},body.command).picks[0];next.revision=pick.revision+1;next.ownerId=user.id;next.ownerName=user.name;
    if(body.action==='open-box'){next.boxes.at(-1).code='FH-'+String(++sequence).padStart(6,'0');}
    pick=next;writes++;receipts.set(body.commandId,structuredClone(pick));
    if(loseNext){loseNext=false;return route.abort('failed');}return json({pick});
   }
   if(endpoint==='sync'||endpoint==='gestao/sync'){
    if(pick.status==='separated'){pick.vmSync={status:'confirmed',vmState:'separated'};stage='estoque_pronto';}else pick.vmSync={status:'confirmed',vmState:'in_separation'};
    return json({pick:{...pick,stage}});
   }
   return json({error:'Unhandled fake endpoint '+endpoint},404);
  });
  await ctx.route('https://images.example/**',r=>r.request().url().endsWith('/unavailable.png')?r.fulfill({contentType:'image/png',body:fs.readFileSync(path.resolve(__dirname,'../public/icon-192.png'))}):r.abort());
  await ctx.addInitScript(()=>{localStorage.setItem('youmart-geral-auth',JSON.stringify({access_token:'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTQwMDAtODAwMC0wMDAwMDAwMDAwMDEiLCJleHAiOjQxMDI0NDQ4MDB9.fake',refresh_token:'fake-test',expires_in:3600,expires_at:4102444800,token_type:'bearer',user:{id:'00000000-0000-4000-8000-000000000001',email:'test@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-10-19T00:00:00Z'}}));});
  const management=await ctx.newPage();management.on('pageerror',e=>{issues.push(e.message);console.error('PAGE',e.message);});management.on('console',m=>{if(m.type()==='error')console.error('BROWSER',m.text());});
  await management.route('**/__cd-browser-test',r=>r.fulfill({contentType:'text/html',body:`<div id="root"></div><script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;const React=await import('/node_modules/.vite/deps/react.js');const dom=await import('/node_modules/.vite/deps/react-dom_client.js');const createRoot=dom.createRoot||dom.default.createRoot;const {default:Management}=await import('/src/features/picklist-cd/cd-management.tsx');createRoot(document.getElementById('root')).render((React.createElement||React.default.createElement)(Management));</script>`}));
  await management.goto('http://127.0.0.1:5180/__cd-browser-test');
  await management.getByRole('button').filter({hasText:pick.store}).waitFor();
  const pwa=await ctx.newPage({viewport:{width:412,height:915}});await pwa.setViewportSize({width:412,height:915});pwa.on('pageerror',e=>issues.push(e.message));await pwa.goto('http://127.0.0.1:5185/');
  await pwa.evaluate(()=>navigator.serviceWorker.ready);await pwa.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await pwa.getByLabel('E-mail',{exact:true}).fill('operator@example.invalid');await pwa.getByLabel('Senha',{exact:true}).fill('fake-test-only');await pwa.getByRole('button',{name:'Entrar',exact:true}).click();
  await pwa.locator('.title h1').waitFor();assert.equal(await pwa.locator('.pick-card').count(),0);
  const duplicate=await ctx.newPage();await duplicate.goto('http://127.0.0.1:5185/');await duplicate.getByRole('heading',{name:'O PWA já está aberto.'}).waitFor();await duplicate.close();
  await management.getByRole('button').filter({hasText:'Forest Hill'}).click();await management.getByRole('button',{name:'Liberar para separação',exact:true}).click();
  await pwa.getByRole('button',{name:'Atualizar operação'}).click();await pwa.locator('.pick-card').filter({hasText:'Forest Hill'}).waitFor();
  await pwa.getByRole('button',{name:'Separar',exact:true}).click();await pwa.getByRole('button',{name:'Criar caixa',exact:true}).click();
  await pwa.getByRole('button',{name:'Ampliar foto de Arroz de teste',exact:true}).click();await pwa.getByRole('button',{name:'Fechar foto',exact:true}).click();
  await pwa.locator('.product-photo img').first().evaluate(img=>{img.src='https://images.example/missing.png';});await pwa.locator('.product-photo:disabled').first().waitFor();
  await pwa.locator('.product').filter({hasText:'Arroz de teste'}).getByRole('button',{name:/^(Separar|Continuar separando)$/}).click();
  await pwa.getByRole('spinbutton',{name:'Quantidade nesta caixa',exact:true}).fill('3');
  loseNext=true;await pwa.getByRole('button',{name:'Salvar na caixa',exact:true}).click();
  await pwa.getByRole('button',{name:'Atualizar operação'}).click();
  await pwa.getByRole('button',{name:'Fechar caixa',exact:true}).click();await pwa.getByRole('button',{name:'Fechar e gerar etiqueta',exact:true}).click();
  await pwa.getByText('FH-000001',{exact:true}).last().waitFor();
  await pwa.getByRole('button',{name:'Voltar às caixas',exact:true}).click();await pwa.getByRole('button',{name:'Criar caixa',exact:true}).click();
  await pwa.locator('.product').filter({hasText:'Arroz de teste'}).getByRole('button',{name:/^(Separar|Continuar separando)$/}).click();
  await pwa.getByRole('spinbutton',{name:'Quantidade nesta caixa',exact:true}).fill('2');
  networkOffline=true;await ctx.setOffline(true);await pwa.getByRole('button',{name:'Salvar na caixa',exact:true}).click();
  assert.equal(pick.entries['41'].quantity,3,'offline quantity must not reach provider');
  await pwa.locator('.sync-details summary').getByText('Salvo no aparelho \u00b7 envio pendente',{exact:true}).waitFor();
  await pwa.reload();await pwa.getByRole('button',{name:/Em separação/i}).click();await pwa.locator('.pick-card').getByRole('button',{name:'Continuar',exact:true}).click();
  logged=false;networkOffline=false;await ctx.setOffline(false);
  await pwa.getByLabel('E-mail',{exact:true}).waitFor();await pwa.getByLabel('E-mail',{exact:true}).fill('operator@example.invalid');await pwa.getByLabel('Senha',{exact:true}).fill('fake-test-only');await pwa.getByRole('button',{name:'Entrar',exact:true}).click();
  await pwa.getByRole('button',{name:/Em separação/i}).click();await pwa.locator('.pick-card').getByRole('button',{name:'Continuar',exact:true}).click();await pwa.getByRole('button',{name:'Atualizar operação'}).click();await pwa.getByRole('button',{name:'Continuar caixa 2',exact:true}).click();
  await pwa.waitForFunction(()=>!document.querySelector('.connection-strip')?.textContent?.includes('aguardando envio'));
  await pwa.getByRole('button',{name:'Fechar caixa',exact:true}).click();await pwa.getByRole('button',{name:'Fechar e gerar etiqueta',exact:true}).click();
  await pwa.getByRole('button',{name:'Voltar às caixas',exact:true}).click();await pwa.getByRole('button',{name:'Finalizar separação',exact:true}).click();await pwa.getByRole('button',{name:'Finalizar',exact:true}).click();
  await pwa.getByRole('button',{name:'Atualizar operação'}).click();await management.getByRole('button',{name:'Fechar',exact:true}).click();await management.getByRole('button',{name:'Atualizar',exact:true}).click();
  await management.locator('.cd-column').filter({hasText:'Estoque pronto'}).getByText('Forest Hill',{exact:true}).waitFor();
  await pwa.waitForFunction(()=>!document.querySelector('.sync-details'));
  assert.equal(await pwa.locator('.sync-details').count(),0,'healthy synchronization panel must stay hidden');
  assert.equal(pick.entries['41'].quantity,5);assert.equal(pick.boxes.length,2);assert.equal(sequence,2);assert.equal(writes,8);assert.equal(stage,'estoque_pronto');
  await management.locator('.cd-card').filter({hasText:'Forest Hill'}).click();await management.getByRole('button',{name:'Histórico',exact:true}).click();await management.locator('.cd-history').getByText('Caixa fechada',{exact:true}).waitFor();
  await management.getByRole('button',{name:'Caixas e pendências',exact:true}).click();await management.locator('.cd-boxes').getByRole('button').filter({hasText:'FH-000001'}).click();
  await management.getByRole('region',{name:'Conteúdo da caixa FH-000001'}).getByText('3 un.',{exact:true}).waitFor();
  await management.getByRole('button',{name:'Reimprimir etiqueta',exact:true}).click();const labelFrame=management.frameLocator('iframe[title="Etiqueta FH-000001"]');await labelFrame.locator('.label-code').getByText('FH-000001',{exact:true}).waitFor();await labelFrame.getByRole('button',{name:'Reimprimir etiqueta',exact:true}).waitFor();
  await labelFrame.locator('body').evaluate(()=>{window.print=()=>{window.__managementPrint=1;};});await labelFrame.getByRole('button',{name:'Reimprimir etiqueta',exact:true}).click();await management.waitForFunction(()=>document.querySelector('iframe')?.contentWindow?.__managementPrint===1);
  assert.equal(sequence,2,'management reprints must not allocate another label');assert.equal(writes,8,'history and label queries must be read-only');
  assert.equal(await pwa.evaluate(async()=>{for(const name of await caches.keys()){for(const request of await (await caches.open(name)).keys()){if(new URL(request.url).pathname.startsWith('/api/'))return true;}}return false;}),false,'API/session data must not enter the service worker cache');
  await pwa.screenshot({path:require('node:os').tmpdir()+'/youmart-pwa-connected.png',fullPage:true});await management.screenshot({path:require('node:os').tmpdir()+'/youmart-management-connected.png',fullPage:true});
  assert.deepEqual(issues,[]);console.log('PASS: real management and PWA components; release, claim, lost response replay, offline reload and durable outbox, 2 boxes / 5 units, unique labels, finish and ready stock; fake provider only.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
