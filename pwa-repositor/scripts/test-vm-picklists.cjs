// Browser test only. No live VM/backend calls or production mutations.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const os=require('node:os');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const ctx=await browser.newContext({viewport:{width:1400,height:900}}), page=await ctx.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await ctx.addInitScript(()=>localStorage.setItem('youmart-geral-auth',JSON.stringify({access_token:'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTQwMDAtODAwMC0wMDAwMDAwMDAwMDEiLCJleHAiOjQxMDI0NDQ4MDB9.fake',refresh_token:'fake',expires_at:4102444800,expires_in:3600,token_type:'bearer',user:{id:'00000000-0000-4000-8000-000000000001',email:'test@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-10-19T00:00:00Z'}})));
  let imported=false,released=false,created=0,createAttempts=0,ambiguous=false,resolutions=0,previews=0,failPreview=true,uncertain=false;const writes=[];
  const row=()=>({id:123,location:{id:10,name:'Loja de teste'},supply_category:{id:3,name:'Mercadoria'},created_at:'2026-10-19T12:00:00Z',routes:[{id:99,name:'Usuario VM incorreto'}],separate_status:'pending',operation:imported?{id:'00000000-0000-4000-8000-000000000003',revisao:released?1:0,liberada:released,etapa:'separacao',data_rota:'2026-10-19'}:null});
  const preview={machineId:30,installationId:20,categoryId:3,planogramId:10,source:'integration',asOf:new Date().toISOString(),fingerprint:'a'.repeat(64),lines:[{id:41,productId:501,name:'Produto de teste',par:12,balance:5,quantity:7}],excluded:[]};
  await ctx.route('**/api/pwa/gestao/**',async route=>{
   const r=route.request(),path=new URL(r.url()).pathname.split('/').at(-1),body=r.method()==='POST'?r.postDataJSON():null;
   assert.ok(r.headers()['x-youmart-geral-token']);
   const json=value=>route.fulfill({contentType:'application/json',body:JSON.stringify(value)});
   if(body)writes.push({path,body});
   if(path==='devices')return json({devices:[{id:'00000000-0000-4000-8000-000000000002',nome:'Aparelho de teste',ativo:true}]});
   if(path==='vm')return json({demands:[{...row(),id:124,location:{id:11,name:'Outra loja'},separate_status:'in_separation',operation:null},row()]});
   if(path==='truck-routes')return json({routes:[{locationId:10,routeId:'truck-1',label:'Caminhao real'}]});
   if(path==='vm-detail')return json({lines:[{id:41,good:{id:501,name:'Produto de teste'},quantity:7}]});
   if(path==='import'){assert.equal(body.vmId,123);assert.equal(body.route,'Caminhao real');imported=true;return json({id:'00000000-0000-4000-8000-000000000003'});}
   if(path==='command'){assert.equal(body.action,'liberar');assert.equal(body.released,true);released=true;return json({ok:true});}
   if(path==='demand-options')return json({installations:[{id:20,machineId:30,locationId:10,name:'Loja de teste',place:'Principal'},{id:21,machineId:31,locationId:10,name:'Loja de teste',place:'Bebidas'},{id:22,machineId:32,locationId:11,name:'Outra loja',place:''},{id:23,machineId:33,locationId:11,name:'Outra loja',place:'Fisica'}],categories:[{id:3,name:'Mercadoria'},{id:4,name:'Bebidas'}]});
   if(path==='demand-search'){
    previews++;assert.ok(body.items.length>0);
    if(failPreview){failPreview=false;return route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({error:'VM unavailable'})});}
    return json({results:body.items.map(i=>{
     const key=i.locationId+'-'+i.categoryId;
     if(i.locationId===11&&!i.installationId)return {key,resolution:{locationId:11,selectedId:null,reason:'different_planograms',candidates:[{id:22,machineId:32,label:'App - Outra loja',virtual:true},{id:23,machineId:33,label:'Fisica',virtual:false}]}};
     return {key,preview:{...preview,categoryId:i.categoryId,...(i.categoryId===4?{lines:[{...preview.lines[0],name:'Pastilha GAROTO',par:45,balance:0,rawBalance:-10,quantity:40,available:680,distributionCenterId:2313,packing:{id:2080,name:'Embalagem com 40',quantity:40}}]}:{})}};
    })});
   }
   if(path==='demand-create'){
    createAttempts++;assert.ok(body.requestId);
    if(body.categoryId===4){
     assert.deepEqual(body.lines,[{id:41,quantity:40}]);
     if(!uncertain){uncertain=true;return route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({error:'Resposta perdida'})});}
     const same=writes.filter(w=>w.path==='demand-create'&&w.body.categoryId===4);assert.deepEqual(same[0].body,same[1].body);created++;return json({id:126,recovered:true});
    }
    assert.deepEqual(body.lines,[{id:41,quantity:6}]);
    const attempts=writes.filter(w=>w.path==='demand-create'&&w.body.categoryId===3);
    if(attempts.length===1)return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:'Saldo alterado; revise as quantidades.',preview:{...preview,source:'vm',fingerprint:'b'.repeat(64),lines:[{...preview.lines[0],par:14,quantity:9}]}})});
    assert.equal(body.fingerprint,'b'.repeat(64));assert.notEqual(body.requestId,attempts[0].body.requestId);created++;return json({id:125,recovered:false});
   }
   throw Error('Unexpected endpoint '+path);
  });
  await page.route('**/__vm-test',r=>r.fulfill({contentType:'text/html',body:`<div id="root"></div><script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;const React=await import('/node_modules/.vite/deps/react.js');const dom=await import('/node_modules/.vite/deps/react-dom_client.js');const createRoot=dom.createRoot||dom.default.createRoot;const {default:Lists}=await import('/src/features/picklist-cd/vm-picklists.tsx');createRoot(document.getElementById('root')).render((React.createElement||React.default.createElement)(Lists));</script>`}));
  await page.goto('http://127.0.0.1:5180/__vm-test');
  await page.getByRole('button',{name:'Enviar ao PWA',exact:true}).waitFor();
  assert.match(await page.locator('.vm-board-card').first().innerText(),/Loja de teste/);
  await page.getByRole('button',{name:'Enviar ao PWA',exact:true}).click();await page.getByText('Produto de teste',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Enviar para separação no PWA',exact:true}).click();await page.getByText('Picklist #123 disponível no PWA.',{exact:true}).waitFor();assert.equal(imported,true);assert.equal(released,true);
  await page.getByRole('button',{name:'Criar picklist de demanda',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Criar picklist de demanda',exact:true});
  const addModal=()=>page.getByRole('dialog',{name:'Adicionar demanda',exact:true});
  async function chooseCategory(name){
   await dialog.getByRole('button',{name:'Adicionar',exact:true}).click();
   await addModal().getByRole('textbox',{name:'Buscar loja'}).fill('loja de teste');
   await addModal().getByRole('button',{name:'Loja de teste',exact:true}).click();
   await addModal().getByRole('group',{name:'Categoria de abastecimento'}).getByRole('button',{name,exact:true}).click();
  }
  await chooseCategory('Mercadoria');
  assert.equal(resolutions,0);assert.equal(previews,0,'Filters must not fetch products before adding');
  await addModal().getByRole('button',{name:'Adicionar à lista',exact:true}).click();
  await addModal().waitFor({state:'hidden'});
  assert.equal(previews,0,'Adding a pair never loads its products');
  assert.equal(await dialog.getByRole('spinbutton').count(),0);
  const first=dialog.locator('.vm-batch-draft').first();
  await chooseCategory('Bebidas');
  assert.equal(await addModal().getByRole('button',{name:/Mercadoria.*Já adicionada/}).isDisabled(),true,'Duplicate local/category blocked');
  await addModal().getByRole('button',{name:'Adicionar à lista',exact:true}).click();
  await addModal().waitFor({state:'hidden'});
  assert.equal(previews,0,'Stage all locations/categories before a single search');
  await dialog.getByRole('button',{name:'Pesquisar lista (2)',exact:true}).click();
  await dialog.getByText('VM unavailable',{exact:true}).first().waitFor();
  assert.equal(await dialog.locator('.vm-batch-queue-item').count(),2,'Search failure keeps staged list');
  await dialog.getByRole('button',{name:'Pesquisar lista (2)',exact:true}).click();
  await first.getByRole('spinbutton',{name:/Quantidade de/}).fill('6');
  assert.equal(await dialog.locator('.vm-batch-draft').last().getByRole('spinbutton',{name:/Packs de/}).inputValue(),'1','Packing field is a count of packs');
  const packDraft=dialog.locator('.vm-batch-draft').last();
  assert.equal(await first.getByRole('spinbutton',{name:/Packs de/}).isDisabled(),true);
  assert.equal(await first.getByRole('spinbutton',{name:/Packs de/}).inputValue(),'');
  assert.equal(await first.getByRole('spinbutton',{name:/Packs de/}).getAttribute('placeholder'),null,'Inactive pack cell stays empty without escaped text');
  assert.equal(await packDraft.getByRole('spinbutton',{name:/Quantidade de/}).isDisabled(),true);
  assert.equal(await packDraft.getByRole('spinbutton',{name:/Quantidade de/}).inputValue(),'40');
  await packDraft.getByRole('spinbutton',{name:/Packs de/}).fill('0');
  assert.equal(await packDraft.getByRole('spinbutton',{name:/Quantidade de/}).inputValue(),'0');
  await packDraft.getByRole('spinbutton',{name:/Packs de/}).fill('1');
  assert.deepEqual(writes.filter(w=>w.path==='demand-search')[0].body.items,[{locationId:10,categoryId:3,mode:"par"},{locationId:10,categoryId:4,mode:"par"}]);
  assert.equal(await dialog.locator('.vm-batch-queue-item').count(),2);
  assert.equal(await dialog.locator('.vm-batch-location').count(),1,'Summary groups categories by location');
  const left=await dialog.locator('.vm-batch-sidebar').boundingBox(),right=await dialog.locator('.vm-composer-review').boundingBox();
  assert.ok(right.x>=left.x+left.width-1,'Queue left and summary right');
  await dialog.getByRole('button',{name:/Loja de teste.*2 picklist/}).click();
  assert.equal(await dialog.locator('.vm-batch-draft').count(),0,'Location collapses');
  await dialog.getByRole('button',{name:/Loja de teste.*2 picklist/}).click();
  await page.screenshot({path:os.tmpdir()+'/youmart-vm-demand-batch-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert.equal(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth),true,'No horizontal mobile overflow');
  await page.screenshot({path:os.tmpdir()+'/youmart-vm-demand-batch-mobile.png',fullPage:true});
  await page.setViewportSize({width:1400,height:900});
  await dialog.getByRole('button',{name:'Criar todas as picklists (2)',exact:true}).click();
  await dialog.locator('.vm-batch-message').filter({hasText:'Resposta perdida'}).waitFor();
  assert.equal(created,0);assert.equal(createAttempts,2,'Continue to next item after review rejection');
  assert.equal(await first.getByRole('spinbutton',{name:/Quantidade de/}).inputValue(),'6');
  assert.equal(await first.getByRole('spinbutton',{name:/Quantidade de/}).getAttribute('max'),'9');
  assert.equal(await dialog.getByRole('button',{name:'Criar pendentes (0)',exact:true}).isDisabled(),true,'Review required and uncertain not retried automatically');
  await dialog.getByRole('button',{name:'Revisei as alterações',exact:true}).click();
  await dialog.getByRole('button',{name:'Criar pendentes (1)',exact:true}).click();
  await first.getByText('Criada no VM',{exact:true}).waitFor();
  assert.equal(created,1);
  await dialog.getByRole('button',{name:'Conferir resultado no VM',exact:true}).click();
  await dialog.getByText('Criação confirmada no VM',{exact:true}).waitFor();
  assert.equal(created,2);assert.equal(createAttempts,4);
  assert.equal(await dialog.getByRole('spinbutton').first().isDisabled(),true);
  await page.getByRole('button',{name:'Fechar',exact:true}).click();
  await page.getByRole('button',{name:'Criar picklist de demanda',exact:true}).click();
  assert.equal(await dialog.locator('.vm-batch-queue-item').count(),2,'Closing keeps draft results in current session');
  await dialog.getByRole('button',{name:'Adicionar',exact:true}).click();
  await addModal().getByRole('button',{name:'Outra loja',exact:true}).click();
  await addModal().getByRole('button',{name:'Mercadoria',exact:true}).click();
  await addModal().getByRole('button',{name:'Personalizada',exact:true}).click();
  await addModal().getByRole('button',{name:'Adicionar \u00e0 lista',exact:true}).click();
  await addModal().waitFor({state:'hidden'});
  await dialog.getByRole('button',{name:'Pesquisar lista (1)',exact:true}).click();
  await dialog.getByRole('button',{name:'App - Outra loja',exact:true}).click();
  await dialog.getByRole('button',{name:'Pesquisar lista (1)',exact:true}).click();
  await dialog.locator('.vm-batch-draft').last().getByRole('spinbutton',{name:/Quantidade de/}).waitFor();
  assert.equal(await dialog.locator('.vm-batch-location').count(),2);
  const other=dialog.locator('.vm-batch-draft').last();
  assert.equal(await other.getByRole('spinbutton',{name:/Quantidade de/}).inputValue(),'0','Custom picklist starts with no products selected');
  assert.equal(await other.getByRole('spinbutton',{name:/Quantidade de/}).isDisabled(),true);
  await other.getByRole('checkbox',{name:'Selecionar Produto de teste'}).check();
  await other.getByRole('spinbutton',{name:/Quantidade de/}).fill('3');
  assert.equal(await other.getByRole('spinbutton',{name:/Quantidade de/}).inputValue(),'3');
  await other.getByRole('checkbox',{name:'Selecionar Produto de teste'}).uncheck();
  assert.equal(await dialog.getByRole('button',{name:'Criar pendentes (0)',exact:true}).isDisabled(),true,'Zero quantity cannot create an empty demand');
  await dialog.getByRole('button',{name:'Remover Outra loja \u2014 Mercadoria',exact:true}).click();
  assert.equal(await dialog.locator('.vm-batch-location').count(),1);
  await dialog.getByRole('button',{name:'Adicionar',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await addModal().evaluate(e=>e.scrollWidth<=e.clientWidth),true,'No horizontal picker overflow');
  await page.screenshot({path:os.tmpdir()+'/youmart-vm-demand-add-mobile.png',fullPage:true});
  await page.keyboard.press('Escape');
  await addModal().waitFor({state:'hidden'});
  assert.equal(await dialog.isVisible(),true,'Escape closes only the inner modal');
  await page.getByRole('button',{name:'Fechar',exact:true}).click();
  assert.deepEqual(errors,[]);
  console.log('PASS: batch queue, nested picker, duplicate prevention, grouped review, live changes, partial results, identical recovery and mobile layout; isolated providers only.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
