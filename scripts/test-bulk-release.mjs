import { createServer } from "node:http";
import { readFile, readdir, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const require = createRequire(resolve("pwa-repositor/package.json")),
  { build } = require("esbuild");
const bundle = await build({
  stdin: {
    contents:
      "import React from 'react';import{createRoot}from'react-dom/client';import Lists from './src/features/picklist-cd/vm-picklists';createRoot(document.getElementById('root')).render(<Lists/>);",
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  jsx: "automatic",
  alias: { "@": resolve("src") },
  loader: { ".css": "empty" },
  plugins: [
    {
      name: "fixtures",
      setup(b) {
        b.onLoad({ filter: /cd-api\.ts$/ }, () => ({
          contents: "export const cdCall=(p,b)=>window.__api(p,b);",
          loader: "js",
        }));
        b.onLoad({ filter: /\.functions\.ts$/ }, async (a) => ({
          contents: [
            ...(await readFile(a.path, "utf8")).matchAll(
              /export\s+(?:async\s+)?(?:const|function)\s+(\w+)/g,
            ),
          ]
            .map((m) => `export const ${m[1]}=()=>Promise.resolve([]);`)
            .join("\n"),
          loader: "js",
        }));
      },
    },
  ],
});
const css = (
  await Promise.all(
    (await readdir(".output/public/assets"))
      .filter((f) => f.endsWith(".css"))
      .map((f) => readFile(".output/public/assets/" + f, "utf8")),
  )
).join("\n");
const server = createServer((req, res) => {
  res.setHeader(
    "Content-Type",
    req.url === "/app.js" ? "text/javascript" : req.url === "/app.css" ? "text/css" : "text/html",
  );
  res.end(
    req.url === "/app.js"
      ? bundle.outputFiles[0].text
      : req.url === "/app.css"
        ? css
        : '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><body class="theme-light" style="padding:20px"><div id="root"></div><script type="module" src="/app.js"></script></body>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    window.__commands=[];let fail=true;const released=new Set([4]);
    const rows=[1,2,3,4].map(id=>({id,simulation:id!==3,writeBlocked:id===3,location:{id,name:`Loja ${id}`},supply_category:{id:1,name:'Mercearia'},created_at:'2026-11-04T12:00:00Z',separate_status:'pending',operation:{id:`op-${id}`,revisao:1,liberada:released.has(id),etapa:'separacao',data_rota:'2026-11-04',rota:'Rota fixture'}}));
    window.__api=async(path,body)=>{
      if(path==='devices')return {devices:[{id:'device',nome:'Device fixture',ativo:true}]};
      if(path.startsWith('vm?')) {
        if(window.__holdReads) return new Promise(resolve=>{window.__releaseList=()=>resolve({demands:rows});});
        return {demands:rows.map(r=>({...r,operation:{...r.operation,liberada:released.has(r.id)}}))};
      }
      if(path==='command'){
        window.__commands.push(body);
        if(location.search.includes('fail') && body.operationId==='op-2' && fail){fail=false;throw Error('Connection interrupted');}
        released.add(Number(body.operationId.split('-')[1]));return {pick:{revision:2}};
      }
      throw Error(path);
    };
  });
  const base=`http://127.0.0.1:${server.address().port}`;
  await page.goto(base);
  await page.getByLabel('Selecionar pedidos dispon\u00edveis nesta lista').check();
  assert.equal(await page.getByLabel('Selecionar picklist #3 de Loja 3').isDisabled(),true);
  assert.equal(await page.getByLabel('Selecionar picklist #4 de Loja 4').count(),0);
  await page.getByRole('button',{name:/^Mover para separa.*\(2\)/}).click();
  let dialog=page.getByRole('dialog');await dialog.waitFor();
  assert.equal(await dialog.locator('li').count(),2);
  await dialog.getByRole('button',{name:'Voltar',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__commands.length),0);
  await page.getByRole('button',{name:/^Mover para separa.*\(2\)/}).click();
  await page.evaluate(()=>{window.__holdReads=true;});
  await page.getByRole('button',{name:'Confirmar envio (2)',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('[role=dialog]'));
  assert.equal(await page.evaluate(()=>window.__commands.length),2);
  assert.equal(await page.getByLabel('Selecionar picklist #1 de Loja 1').count(),0);
  await page.waitForFunction(()=>!!window.__releaseList);
  await page.evaluate(()=>{window.__releaseList();});
  await page.waitForTimeout(100);
  assert.equal(await page.getByLabel('Selecionar picklist #1 de Loja 1').count(),0,'a delayed stale list must not revert a confirmed move');
  await page.goto(base+'?fail');
  await page.getByLabel('Selecionar pedidos dispon\u00edveis nesta lista').check();
  await page.getByRole('button',{name:/^Mover para separa.*\(2\)/}).click();
  await page.getByRole('button',{name:'Confirmar envio (2)',exact:true}).click();
  await page.getByRole('button',{name:'Confirmar envio (1)',exact:true}).waitFor();
  await page.getByRole('button',{name:'Confirmar envio (1)',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('[role=dialog]'));
  const calls=await page.evaluate(()=>window.__commands);
  assert.equal(calls.length,3);assert.deepEqual(calls[1],calls[2]);
  assert.deepEqual(errors,[]);
  console.log('PASS: multi-select, blocked/released exclusions, summary/cancel, confirmation and partial retry without duplicate commands.');
} finally {await browser.close();server.close();}
