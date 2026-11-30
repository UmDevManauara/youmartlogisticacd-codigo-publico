import { build } from "esbuild";
import { createServer } from "node:http";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const bundle = await build({
  stdin: {
    contents: `import React from'react';import{createRoot}from'react-dom/client';import RouteBeverages from './pwa-repositor/src/RouteBeverages';createRoot(document.getElementById('root')).render(<RouteBeverages userId="operator" picks={window.picks} onClose={()=>{}}/>);`,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  alias: { react: resolve("node_modules/react"), "react-dom": resolve("node_modules/react-dom") },
  plugins: [
    {
      name: "api-fixture",
      setup(b) {
        b.onLoad({ filter: /connection.ts$/ }, () => ({
          contents: `export const api=(path,body)=>window.api(path,body);export const deviceId=()=>"device";export const refresh=async()=>{};export const sync=async()=>{};export const connectionStatus=()=>({queued:0,blocked:false});`,
        }));
      },
    },
  ],
});
const server = createServer((req, res) => {
  res.setHeader(
    "Content-Type",
    req.url === "/app.js" ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8",
  );
  res.end(
    req.url === "/app.js"
      ? bundle.outputFiles[0].contents
      : `<div id="root"></div><script>window.posts=[];window.first=true;window.picks=[{id:'123',routeSessionId:'route-exact',routeDate:'2026-11-30',route:'Rota Matheus · 30/11',status:'pending',products:[{category:'Bebidas Não Álcoolicas'}]}];window.api=async(path,body)=>{if(body){window.posts.push(body);if(window.first){window.first=false;throw Error('Resposta perdida; consulte novamente')}return {ok:true}}return {route:{id:'route-exact',title:'Rota Matheus',date:'2026-11-30'},revisions:{'op-a':1,'op-b':2},groups:[{key:'10:6',name:'Água',unitsPerPack:6,requested:18,allocations:[{operationId:'op-a',lineId:'vm-line-a',store:'Loja A',remaining:12},{operationId:'op-b',lineId:'vm-line-b',store:'Loja B',remaining:6}]}]}};</script><script src="/app.js"></script>`,
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("PAGEERROR", e.message);
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole("button", { name: /Rota Matheus/ }).click();
  const confirm = page.getByRole("button", { name: "Confirmar separação das bebidas" });
  await confirm.waitFor();
  assert.equal(await confirm.isDisabled(), true);
  await page.getByLabel("Quantidade de packs").fill("3");
  assert.equal(await confirm.isEnabled(), true);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "INPUT");
  await confirm.click();
  await page.getByRole("alert").waitFor();
  await page.getByRole("button", { name: "Consultar confirmação anterior" }).click();
  await page.getByRole("heading", { name: "Bebidas separadas", exact: true }).waitFor();
  const posts = await page.evaluate(() => window.posts);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].commandId, posts[1].commandId);
  assert.equal(posts[0].routeId, "route-exact");
  assert.deepEqual(posts[0].allocations, [
    { operationId: "op-a", lineId: "vm-line-a", quantity: 12 },
    { operationId: "op-b", lineId: "vm-line-b", quantity: 6 },
  ]);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: mobile consolidated total, original store/line allocations, exact route, safe retry uses the same command.",
  );
} finally {
  await browser.close();
  server.close();
}
