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
      "import React from 'react';import{createRoot}from'react-dom/client';import Composer from './src/features/picklist-cd/vm-demand-composer';function View(){const [drafts,setDrafts]=React.useState(window.__fixtures);return <Composer drafts={drafts} onDrafts={setDrafts} onBusy={()=>{}} onCheckpoint={()=>{}} onCreated={()=>{}} onReload={()=>{}} optionsLoading={false} options={undefined}/>;}createRoot(document.getElementById('root')).render(<View/>);",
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
  const page = await browser.newPage({viewport:{width:1280,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const entry=(key,locationId,locationName,quantity)=>({key,locationId,locationName,categoryName:'Mercearia',categoryId:3,requestId:crypto.randomUUID(),state:'ready',quantities:{41:quantity},preview:{machineId:30,installationId:20,categoryId:3,planogramId:9,fingerprint:'a'.repeat(64),mode:'par',lines:[{id:41,productId:501,name:'Produto compartilhado',par:10,balance:0,quantity:10,available:10,distributionCenterId:2313}],excluded:[]}});
    window.__fixtures=[entry('a',10,'Loja A',6),entry('b',11,'Loja B',4)];
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole('button',{name:'Abrir todos',exact:true}).click();
  await page.getByRole('columnheader',{name:'Destinado a outras lojas',exact:true}).first().waitFor();
  const a=page.getByRole('spinbutton',{name:/Quantidade de Produto compartilhado.*Loja A/});
  const b=page.getByRole('spinbutton',{name:/Quantidade de Produto compartilhado.*Loja B/});
  assert.equal(await a.getAttribute('max'),'6');
  assert.equal(await page.locator('.vm-other-demand.shared').count(),2);
  assert.match(await page.locator('.vm-other-demand.shared span').first().getAttribute('title'),/Loja B: 4/);
  await a.fill('9');assert.equal(await a.inputValue(),'6');
  await b.fill('2');await a.fill('9');assert.equal(await a.inputValue(),'8');
  assert.equal(await page.locator('.vm-other-demand.partial').count(),2);
  await page.getByText('Restam 8 un. para esta loja',{exact:true}).waitFor();
  await b.fill('0');await a.fill('10');
  await page.getByText('Sem saldo para esta loja',{exact:true}).waitFor();
  assert.equal(await page.locator('.vm-other-demand.exhausted').count(),1);
  assert.equal(await page.getByText(/^Sugestão:/).count(),0);
  await mkdir('.local',{recursive:true});
  await page.screenshot({path:'.local/batch-shared-stock.png',fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('PASS: shared stock column, peer stores, live remaining limits and manual edits capped to CD capacity.');
} finally {await browser.close();server.close();}
