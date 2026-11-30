// Real PWA, isolated HTTP provider. No real VM, stock or printer commands.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,f);
const {apply}=require('../src/domain.ts');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const ctx=await browser.newContext({viewport:{width:412,height:915},isMobile:true,hasTouch:true});
  const user={id:'00000000-0000-4000-8000-000000000001',name:'Ana fixture',role:'separador'};
  let logged=false,offline=false,sequence=0,writes=0;
  let pick={id:'123',operationId:'00000000-0000-4000-8000-000000000003',revision:0,ownerId:user.id,ownerName:user.name,store:'Loja fixture',machine:'Loja fixture',route:'Rota fixture',category:'Mercearia',createdAt:new Date().toISOString(),status:'in_separation',products:[{id:'41',name:'Arroz fixture',category:'Mercearia',requested:3,barcodes:['123']},{id:'42',name:'Feijão fixture',category:'Mercearia',requested:2,barcodes:['456']}],entries:{},boxes:[],packs:[],vmSync:{status:'confirmed',vmState:'in_separation'}};
  const receipts=new Map();
  await ctx.route('**/api/pwa/**',async route=>{
   if(offline)return route.abort('internetdisconnected');
   const req=route.request(),endpoint=new URL(req.url()).pathname.replace('/api/pwa/','');
   let body={};try{body=req.postDataJSON()||{};}catch{}
   const json=(value,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
   if(endpoint==='login'){logged=true;return json({ok:true});}
   if(endpoint==='me')return json(logged?{user}:{error:'Entre novamente'},logged?200:401);
   if(endpoint==='diagnostics')return json({ok:true});
   if(!logged)return json({error:'Entre novamente'},401);
   if(endpoint==='device')return json({device:{id:'00000000-0000-4000-8000-000000000002',nome:'Fixture',ativo:true}});
   if(endpoint==='events')return route.fulfill({contentType:'text/event-stream',body:': fixture\n\n'});
   if(endpoint==='operations')return json({state:{version:1,picks:[structuredClone(pick)]}});
   if(endpoint==='heartbeat')return json({until:new Date(Date.now()+180000).toISOString()});
   if(endpoint==='sync'){pick.vmSync={status:'confirmed',vmState:pick.status==='separated'?'separated':'in_separation'};return json({pick:structuredClone(pick)});}
   if(endpoint==='command'){
    if(receipts.has(body.commandId))return json({pick:receipts.get(body.commandId)});
    if(body.revision!==pick.revision)return json({error:'Revisão alterada'},409);
    const next=apply({version:1,picks:[pick]},body.command).picks[0];next.revision=pick.revision+1;
    if(body.action==='open-box'){const box=next.boxes.at(-1);box.code='FX-'+String(++sequence).padStart(6,'0');}
    pick=next;writes++;receipts.set(body.commandId,structuredClone(pick));return json({pick:structuredClone(pick)});
   }
   return json({error:'Unhandled fixture endpoint '+endpoint},404);
  });
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:5185/');await page.evaluate(()=>navigator.serviceWorker.ready);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await page.getByLabel('E-mail',{exact:true}).fill('test@example.invalid');await page.getByLabel('Senha',{exact:true}).fill('fixture-only');await page.getByRole('button',{name:'Entrar',exact:true}).click();
  const reopen=async()=>{await page.getByRole('button',{name:/Em separação/i}).click();await page.locator('.pick-card').getByRole('button',{name:'Continuar',exact:true}).click();};
  await reopen();assert.equal(await page.locator('.product').count(),0);
  await page.getByRole('heading',{name:'Loja fixture',exact:true}).waitFor();
  assert.equal(await page.locator('.store-card').count(),0);
  assert.equal(await page.locator('.separating-heading h1').evaluate(el=>getComputedStyle(el).textAlign),'center');
  await page.locator('.boxes-caption').getByText('2',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Criar caixa',exact:true}).click();
  const product=name=>page.locator('.product').filter({hasText:name});
  const save=async(name,q)=>{await product(name).getByRole('button',{name:/^(Separar|Continuar separando)$/}).click();await page.getByRole('spinbutton',{name:'Quantidade nesta caixa',exact:true}).fill(String(q));await page.getByRole('button',{name:'Salvar na caixa',exact:true}).click();};
  await save('Arroz fixture',1);
  await page.getByRole('button',{name:'Voltar às caixas',exact:true}).click();
  assert.equal(await page.locator('.box-remaining').count(),0);
  assert.equal(await page.locator('.bottom').count(),0);
  await page.screenshot({path:path.resolve(__dirname,'../../.local/clean-separating-boxes.png'),fullPage:true});
  assert.equal(await page.getByRole('button',{name:'Ver etiqueta da caixa 1',exact:true}).isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'Criar caixa',exact:true}).count(),0);
  await page.locator('.boxes-caption').getByText('2',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Continuar caixa 1',exact:true}).click();
  const close=async()=>{await page.getByRole('button',{name:'Fechar caixa',exact:true}).click();await page.getByRole('button',{name:'Fechar e gerar etiqueta',exact:true}).click();await page.locator('.label-qr').waitFor();};
  await close();const code=await page.locator('.label-code').innerText();
  await page.getByRole('button',{name:'Voltar às caixas',exact:true}).click();
  await page.getByRole('button',{name:'Ver etiqueta da caixa 1',exact:true}).click();
  assert.equal(await page.locator('.label-code').innerText(),code);
  await page.getByRole('button',{name:'Fechar',exact:true}).click();
  await page.getByRole('button',{name:'Criar caixa',exact:true}).click();
  await product('Arroz fixture').getByText('Restam 2',{exact:true}).waitFor();
  await save('Arroz fixture',2);
  offline=true;await ctx.setOffline(true);await save('Feijão fixture',2);
  assert.equal(pick.entries['42'],undefined);
  await page.reload();await reopen();
  assert.equal(await page.locator('.store-box-row').count(),2);
  await page.getByRole('button',{name:'Continuar caixa 2',exact:true}).click();
  await page.getByRole('button',{name:'Separados',exact:false}).click();
  await product('Feijão fixture').getByText('Separado: 2',{exact:true}).waitFor();
  offline=false;await ctx.setOffline(false);await page.getByRole('button',{name:'Atualizar operação'}).click();
  await page.waitForFunction(()=>!document.querySelector('.sync-details summary')?.textContent?.includes('envio pendente'));
  await close();await page.getByRole('button',{name:'Voltar às caixas',exact:true}).click();
  await page.locator('.boxes-caption').getByText('0',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:path.resolve(__dirname,'../../.local/separating-boxes.png'),fullPage:true});
  await page.getByRole('button',{name:'Finalizar separação',exact:true}).click();
  const finished=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/pwa/command' && r.request().postDataJSON()?.action==='finish' && r.status()===200);
  await page.getByRole('button',{name:'Finalizar',exact:true}).click();await finished;
  assert.equal(pick.status,'separated');assert.equal(pick.entries['41'].quantity,3);assert.equal(pick.entries['42'].quantity,2);
  assert.equal(pick.boxes[0].items['41'],1);assert.equal(pick.boxes[1].items['41'],2);assert.equal(sequence,2);assert.equal(writes,8);assert.deepEqual(errors,[]);
  console.log('PASS: connected Separando store → boxes → products → close → label; global remaining quantities; labels disabled while open; reprint keeps code; offline reload preserves two boxes and counts; finalization. Fake provider only.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
