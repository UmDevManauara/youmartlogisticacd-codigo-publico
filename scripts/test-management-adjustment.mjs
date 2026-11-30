import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const require = createRequire(resolve("pwa-repositor/package.json"));
const { build } = require("esbuild");
const bundle = await build({
  stdin: {
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {ManagementAdjustment} from './src/features/picklist-cd/management-adjustment';createRoot(document.getElementById('root')).render(<ManagementAdjustment operation={{id:'op',revisao:7,etapa:'estoque_pronto',local_id:'182548',simulacao:!location.search.includes('real'),dados:{storeId:182548}}} supply={location.search.includes('supply')} onBusy={b=>window.__busy=b} onDone={async message=>{document.getElementById('result').textContent=message}}/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  jsx: "automatic",
  alias: { "@": resolve("src") },
  plugins: [
    {
      name: "fixtures",
      setup(b) {
        b.onLoad({ filter: /cd-api\.ts$/ }, () => ({
          contents: `export const cdCall=async(p,b)=>{window.__calls.push({p,b});if(window.__fail){window.__fail=false;throw Error('Resposta perdida; tente novamente');}return {ok:true};}`,
          loader: "js",
        }));
        b.onLoad({ filter: /local-routes\.functions\.ts$/ }, () => ({
          contents: `export const listarRotasLocais=async()=>[{id:'route',route:{title:'Rota nova',date:'2026-11-06',stops:[{vmLocationIds:[182548]}]},summary:{}}];`,
          loader: "js",
        }));
      },
    },
  ],
});
const server = createServer((req, res) => {
  res.setHeader("Content-Type", req.url === "/app.js" ? "text/javascript" : "text/html");
  res.end(
    req.url === "/app.js"
      ? bundle.outputFiles[0].text
      : '<div id="root"></div><p id="result"></p><script>window.__calls=[];window.__fail=true;</script><script type="module" src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const origin = `http://127.0.0.1:${server.address().port}`;
  await page.goto(origin);
  await page.getByLabel("Nova etapa").selectOption("transito");
  await page.getByLabel("Rota", { exact: true }).selectOption("route");
  await page.getByLabel("Motivo").fill("Correção autorizada pela gestão");
  await page.getByRole("button", { name: "Confirmar alteração" }).click();
  await page.getByRole("alert").waitFor();
  await page.getByRole("button", { name: "Confirmar alteração" }).click();
  await page.locator("#result").filter({ hasText: "Etapa atualizada" }).waitFor();
  const calls = await page.evaluate(() => window.__calls);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].b.commandId, calls[1].b.commandId, "retry keeps the same command receipt");
  assert.equal(calls[0].b.routeId, "route");
  assert.equal(calls[0].b.revision, 7);
  await page.goto(origin + "?supply");
  await page.evaluate(() => (window.__fail = false));
  await page.getByLabel("Motivo").fill("Abastecimento autorizado pela gestão");
  await page.getByRole("button", { name: "Confirmar abastecimento simulado" }).click();
  await page.locator("#result").filter({ hasText: "sucesso na simulação" }).waitFor();
  assert.equal(await page.evaluate(() => window.__calls[0].b.target), "supply");
  await page.goto(origin + "?supply&real");
  assert.equal(
    await page.getByRole("button", { name: "Confirmar abastecimento simulado" }).isDisabled(),
    true,
  );
  console.log(
    "PASS: stage/route correction, preserved retry identity, simulated supply and real-write UI guard.",
  );
} finally {
  await browser.close();
  server.close();
}
