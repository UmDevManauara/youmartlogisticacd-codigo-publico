import { build } from "esbuild";
import { createServer } from "node:http";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";

// Exercises the actual React screen, replacing only authenticated server calls.
const output = await build({
  stdin: {
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {StockDivergences} from './src/features/operational-errors/stock-divergences';createRoot(document.getElementById('root')).render(<StockDivergences refreshKey={0} focus={location.search?{storeId:'loja',storeName:'Loja teste'}:undefined}/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  alias: { "@": resolve("src") },
  plugins: [
    {
      name: "server-fixture",
      setup(b) {
        b.onResolve({ filter: /(stock-divergences|store-history)\.functions/ }, (a) => ({
          path: a.path,
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: `
      export async function listarDivergenciasEstoque({data}){window.listCalls.push(data);const pending=window.rows.filter(r=>!r.ajustado_em).length;return window.rows.filter(r=>data.status==='all'||(data.status==='resolved'?r.ajustado_em:!r.ajustado_em)).map(r=>({...r,resumo_loja:{total:window.rows.length,pendentes:pending,resolvidas:window.rows.length-pending,extras:0,contagem:pending}}));}
      export async function detalharHistoricoLoja(){return {divergences:window.rows.map(r=>({box:r.caixa,lineId:r.linha,cdStock:54,storeBefore:1,par:4}))};}
      export async function ajustarEstoqueSimulado({data}){window.calls.push(data);await new Promise(r=>window.release=r);if(window.fail)throw Error('Saldo simulado insuficiente no CD');let row=window.rows.find(r=>r.linha===data.lineId);Object.assign(row,{ajustado_em:new Date().toISOString(),antes:54,depois:53,motivo:data.reason,ator_nome:'Gestor teste'});return {ok:true};}
    `,
        }));
      },
    },
  ],
});
const server = createServer((req, res) => {
  res.setHeader("Content-Type", req.url === "/app.js" ? "text/javascript" : "text/html");
  res.end(
    req.url === "/app.js"
      ? output.outputFiles[0].contents
      : '<html><body><div id="root"></div><script src="/app.js"></script></body></html>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.calls = [];
    window.listCalls = [];
    window.rows = [
      {
        operacao_id: "op",
        local_id: "loja",
        local_nome: "Loja teste",
        vm_id: 123,
        rota: "Rota teste",
        simulacao: true,
        caixa: "CX1",
        linha: "1",
        produto: "Produto com sobra",
        enviado: 2,
        conferido: 3,
        diferenca: 1,
        tipo: "mais",
      },
      {
        operacao_id: "op",
        local_id: "loja",
        local_nome: "Loja teste",
        vm_id: 123,
        rota: "Rota teste",
        simulacao: true,
        caixa: "CX1",
        linha: "2",
        produto: "Produto faltante",
        enviado: 3,
        conferido: 1,
        diferenca: -2,
        tipo: "faltou",
      },
    ];
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole("button", { name: /Loja teste/ }).click();
  await page.getByRole("button", { name: "Devolver 2 ao CD" }).click();
  await page.getByRole("textbox", { name: "Motivo do ajuste" }).fill("Retornou ao depósito");
  assert.equal(
    await page.getByRole("button", { name: "Confirmar ajuste simulado" }).isDisabled(),
    true,
  );
  await page.getByRole("checkbox").check();
  assert.equal(
    await page.getByRole("button", { name: "Confirmar ajuste simulado" }).isEnabled(),
    true,
  );
  await page.getByRole("button", { name: "Voltar", exact: true }).click();
  await page.getByRole("button", { name: "Retirar 1 do CD" }).click();
  await page.getByRole("textbox", { name: "Motivo do ajuste" }).fill("Produto extra recebido");
  await page.getByRole("button", { name: "Confirmar ajuste simulado" }).click();
  await page.getByRole("button", { name: "Ajustando…" }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("dialog").count(), 1);
  await page.evaluate(() => window.release());
  await page.getByRole("button", { name: "Devolver 2 ao CD" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Retirar 1 do CD" }).count(), 0);
  assert.equal(await page.evaluate(() => window.calls.length), 1);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("combobox", { name: "Situação das divergências" }).selectOption("resolved");
  await page.getByRole("button", { name: /Loja teste/ }).click();
  await page.getByText("Ajustado · 54 → 53 un.").waitFor();
  await page.getByText("Responsável: Gestor teste").waitFor();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  assert.equal(
    await page.getByText("Resolvido ✓", { exact: true }).count(),
    0,
    "a partial adjustment cannot resolve the store",
  );
  await page.getByRole("combobox", { name: "Situação das divergências" }).selectOption("all");
  await page.getByRole("button", { name: /Loja teste/ }).click();
  await page.getByRole("button", { name: "Devolver 2 ao CD" }).click();
  await page
    .getByRole("textbox", { name: "Motivo do ajuste" })
    .fill("Retorno físico confirmado no teste");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Confirmar ajuste simulado" }).click();
  await page.getByRole("button", { name: "Ajustando…" }).waitFor();
  await page.evaluate(() => window.release());
  await page.getByRole("button", { name: "Retirar 1 do CD" }).waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByText("Resolvido ✓", { exact: true }).waitFor();
  await page.goto(`http://127.0.0.1:${server.address().port}/?focus=loja`);
  await page.getByRole("heading", { name: "Loja teste", exact: true }).waitFor();
  assert.ok(
    await page.evaluate(() => window.listCalls.some((c) => c.storeId === "loja")),
    "focused navigation queries the store directly",
  );
  console.log(
    "OK: compact store list, physical-return confirmation, blocking save, pending removal, adjustment receipt and actor.",
  );
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
