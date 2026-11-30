import { build } from 'esbuild';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { chromium } from '../pwa-repositor/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
const output = await build({ stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import{QuebrasSobras}from'./src/features/quebras-sobras/quebras-sobras';createRoot(document.getElementById('root')).render(<QuebrasSobras/>);`, resolveDir: process.cwd(), loader:'tsx' }, bundle:true, write:false, format:'iife', jsx:'automatic', alias:{'@':resolve('src')}, plugins:[{name:'fixture',setup(b){
  b.onResolve({filter:/@tanstack\/react-start/},()=>({path:'mock-start',namespace:'mock'}));
  b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const useServerFn=fn=>fn;'}));
  b.onLoad({filter:/quebras-sobras.functions.ts$/},()=>({contents:`export const carregarPainelQuebrasSobras=async({data})=>{window.calls.push(data);await new Promise(r=>setTimeout(r,data.filtroCategoria==='SOMENTE_SORVETE'?150:10));return {...data,atualizadoEm:null,dadosAte:null,faturamentoGeral:100000,avisos:[],linhas:[{localId:'1',local:'Loja '+data.filtroCategoria,tipoLocal:'',totalMes:100,previousTotalMes:null,mediaDiaria:100,faturamentoMes:100000,faturamentoMesAnterior:null,diasMes:1,ciclos:[],semanas:[],valorIncompleto:false}],paginas:1};};export const carregarTopProdutos=async()=>({produtos:[],categorias:[],rotas:[]});export const carregarImpacto=async()=>({ciclos:[],avisos:[]});`}));
}}] });
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/app.js'?'text/javascript':'text/html');res.end(req.url==='/app.js'?output.outputFiles[0].contents:'<div id="root"></div><script>window.calls=[];</script><script src="/app.js"></script>');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try {
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.getByText('Loja TODOS',{exact:true}).first().waitFor();
 const choose=async(text)=>{await page.getByRole('combobox',{name:'Categoria dos produtos'}).click();await page.getByRole('option',{name:text,exact:true}).click();};
 await choose('Somente sorvete');await choose('Exceto sorvete');await page.getByText('Loja EXCETO_SORVETE',{exact:true}).first().waitFor();await page.waitForTimeout(250);
 assert.equal(await page.getByText('Loja SOMENTE_SORVETE',{exact:true}).count(),0);
 await choose('Todos');await page.getByText('Loja TODOS',{exact:true}).first().waitFor();
 const calls=await page.evaluate(()=>window.calls);assert.deepEqual([...new Set(calls.map(c=>c.filtroCategoria))],['TODOS','SOMENTE_SORVETE','EXCETO_SORVETE']);assert.equal(calls.filter(c=>c.filtroCategoria==='TODOS').length,1);
 assert.deepEqual(errors,[]);console.log('PASS: three options, category cache isolation, late responses discarded.');
} finally {await browser.close();server.close();}
