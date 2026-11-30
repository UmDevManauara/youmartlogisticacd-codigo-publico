import { build } from "esbuild";
import { createServer } from "node:http";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const bundle = await build({
  stdin: {
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {StoreDialog} from './src/features/operational-errors/logistics-history';createRoot(document.getElementById('root')).render(<StoreDialog row={{operationId:'test',store:'Loja teste'}} revision={0} onClose={()=>{}} onManage={()=>{}}/>);`,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  format: "iife",
  alias: { "@": resolve("src") },
  loader: { ".css": "empty" },
  plugins: [
    {
      name: "fixture",
      setup(b) {
        b.onResolve(
          { filter: /store-history\.functions|pending-boxes-history|\.\/stock-divergences$/ },
          (a) => ({ path: a.path, namespace: "fixture" }),
        );
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: `export async function detalharHistoricoLoja(){return window.detail;}export async function listarHistoricoLojas(){return {rows:[]};}export function PendingBoxesHistory(){return null;}export function StockDivergences(){return null;}`,
        }));
      },
    },
  ],
});
const server = createServer((req, res) => {
  res.setHeader("Content-Type", req.url === "/app.js" ? "text/javascript" : "text/html");
  res.end(
    req.url === "/app.js"
      ? bundle.outputFiles[0].contents
      : '<div id="root"></div><script src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.detail = {
      items: [
        { box: "CX1", lineId: "p", product: "Produto A", expected: 2, counted: 1, extra: false },
        { box: "CX2", lineId: "p", product: "Produto A", expected: 3, counted: null, extra: false },
        {
          box: "CX2",
          lineId: "extra:2",
          product: "Produto B",
          expected: 0,
          counted: 2,
          extra: true,
        },
      ],
      trajectory: [
        {
          code: "CX1",
          steps: [
            {
              id: "issue",
              date: "2026-11-09T12:00:00Z",
              issue: true,
              title: "Caixa faltante",
              actor: "Motorista",
              note: "Conferir no CD",
            },
            {
              id: "ok",
              date: "2026-11-09T11:00:00Z",
              issue: false,
              title: "Embarque confirmado",
              actor: "Motorista",
            },
          ],
        },
      ],
      general: [],
      divergences: [],
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByText("Fora da picklist").waitFor();
  assert.equal(
    await page.getByRole("tab", { name: "Lista de produtos" }).getAttribute("aria-selected"),
    "true",
  );
  assert.equal(await page.locator("thead th").first().textContent(), "Caixa");
  assert.equal(await page.locator("tbody tr").count(), 3);
  assert.equal(await page.getByText("Não conferido", { exact: true }).count(), 1);
  assert.equal(await page.locator("details").count(), 0);
  await page.getByRole("tab", { name: "Divergências das caixas" }).click();
  await page.getByText("Caixa faltante").waitFor();
  assert.equal(await page.getByText("Embarque confirmado", { exact: true }).count(), 0);
  await page.getByRole("checkbox", { name: "Mostrar todos os eventos" }).check();
  await page.getByText("Embarque confirmado", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "Divergências (0)", exact: true }).click();
  await page.getByText("Nenhuma divergência no abastecimento desta loja.").waitFor();
  console.log(
    "OK: products open by default; box first; per-box quantities; unknown counts preserved; extra products; flat box issues; complete event history accessible.",
  );
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
