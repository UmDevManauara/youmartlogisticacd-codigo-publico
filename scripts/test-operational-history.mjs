import {createServer} from 'node:http';
import {readFile,readdir,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {chromium} from '../pwa-repositor/node_modules/playwright/index.mjs';
const require=createRequire(resolve('pwa-repositor/package.json'));
const {build}=require('esbuild');
const bundle=await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import{OperationalErrors}from'./src/features/operational-errors/operational-errors';createRoot(document.getElementById('root')).render(<OperationalErrors/>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,format:'esm',platform:'browser',jsx:'automatic',alias:{'@':resolve('src')},plugins:[{name:'fixtures',setup(b){b.onLoad({filter:/\.functions\.ts$/},async a=>({contents:[...(await readFile(a.path,'utf8')).matchAll(/export\s+(?:async\s+)?(?:const|function)\s+(\w+)/g)].map(m=>`export const ${m[1]}=(x)=>window.__fn('${m[1]}',x);`).join('\n'),loader:'js'}));}}]});
const css=(await Promise.all((await readdir('.output/public/assets')).filter(f=>f.endsWith('.css')).map(f=>readFile('.output/public/assets/'+f,'utf8')))).join('\n');
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/app.js'?'text/javascript':req.url==='/app.css'?'text/css':'text/html');res.end(req.url==='/app.js'?bundle.outputFiles[0].text:req.url==='/app.css'?css:'<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><body class="theme-light" style="padding:20px"><div id="root"></div><script type="module" src="/app.js"></script>');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:1400,height:900}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  const rows=[{id:'q',source:'quantity',stage:'abastecimento_visita',date:'2026-11-05T12:00:00Z',store:'Loja Abastecimento',box:'YC-3',picklist:8,product:'Palitos',description:'Faltaram 1 un. · Enviado: 2 · Conferido: 1',actor:'Ana',state:'pendente',closed:false,simulation:true},{id:'i',source:'occurrence',stage:'motorista',date:'2026-11-05T13:00:00Z',store:'Loja Transporte',box:'YC-2',picklist:9,product:'',description:'Caixa não encontrada na descarga',actor:'João',state:'aberta',closed:false,simulation:true},{id:'s',source:'quantity',stage:'separacao',date:'2026-11-05T11:00:00Z',store:'Loja Separação',box:'',picklist:10,product:'Arroz',description:'Faltaram 2 un. · Solicitado: 3 · Separado: 1',actor:'Maria',state:'resolvido',closed:true,simulation:false}];
  window.__fn=async(name,args)=>{
   if(name==='listarHistoricoOperacional'){const d=args.data;const filtered=rows.filter(r=>(d.stage==='all'||r.stage===d.stage)&&(d.mode==='all'||r.simulation===(d.mode==='simulation'))&&(d.status==='all'||r.closed===(d.status==='closed'))&&JSON.stringify(r).toLowerCase().includes(d.search.toLowerCase()));return{rows:filtered,total:filtered.length};}
   if(name==='detalharOcorrencia')return{occurrence:{id:'i',tipo:'outro',caixa:'YC-2',motivo:'Caixa não encontrada na descarga',status:'aberta',dados:{},criado_em:'2026-11-05T13:00:00Z'},history:[{id:'e',acao:'aberta',ator:'actor-id',criado_em:'2026-11-05T13:00:00Z',detalhes:{motivo:'Registro feito pelo motorista'}}]};
   if(name==='detalharErroOperacional')return{error:{local_nome:'Loja Abastecimento',produto_nome:'Palitos',vm_id:8,codigo:'YC-3',criado_em:'2026-11-05T12:00:00Z',enviado:2,conferido_inicial:1,conferido_atual:1,estado:'pendente',causa:'nao_apurada'},events:[],members:[],application:null};
   throw Error('Unexpected call: '+name);
  };
 });
 await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.getByRole('button',{name:'Loja Transporte',exact:true}).waitFor();
 assert.equal(await page.getByRole('table').count(),1);
 assert.equal(await page.getByText('Onde as divergências aparecem mais').count(),0);
 await page.getByRole('button',{name:'Motorista',exact:true}).click();
 await page.getByRole('button',{name:'Loja Transporte',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Loja Abastecimento',exact:true}).count(),0);
 await page.getByRole('button',{name:'Loja Transporte',exact:true}).click();
 await page.getByRole('dialog').getByText('Registro feito pelo motorista').waitFor();
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Abastecimento',exact:true}).click();
 await page.getByRole('button',{name:'Loja Abastecimento',exact:true}).click();
 await page.getByRole('dialog').getByText('Análise do gestor', {exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Todos os registros',exact:true}).click();
 await page.getByLabel('Operações reais ou simuladas').selectOption('real');
 await page.getByRole('button',{name:'Loja Separação',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Loja Transporte',exact:true}).count(),0);
 await page.getByLabel('Operações reais ou simuladas').selectOption('all');
 await page.getByLabel('Buscar ocorrência').fill('YC-2');
 await page.waitForTimeout(450);
 assert.equal(await page.getByRole('button',{name:'Loja Transporte',exact:true}).count(),1);
 assert.equal(await page.getByRole('button',{name:'Loja Abastecimento',exact:true}).count(),0);
 await page.getByLabel('Buscar ocorrência').fill('');
 await page.waitForTimeout(450);
 await mkdir('.local',{recursive:true});await page.screenshot({path:'.local/operational-history.png',fullPage:true});
 assert.deepEqual(errors,[]);console.log('PASS: compact three-PWA history, stage/mode/search filters, occurrence timeline and quantity analysis dialogs.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
