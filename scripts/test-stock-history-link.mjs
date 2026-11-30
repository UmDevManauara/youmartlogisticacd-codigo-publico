import { build } from "esbuild";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const output = await build({
  stdin: {
    contents: `import React from 'react';import{createRoot}from'react-dom/client';import{LogisticsHistory}from'./src/features/operational-errors/logistics-history';import{openStockHistory}from'./src/features/operational-errors/history-navigation';window.openStockHistory=openStockHistory;openStockHistory({storeId:'42',storeName:'Youmart CD',simulation:true});createRoot(document.getElementById('root')).render(<LogisticsHistory/>);`,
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
      name: "authenticated-fixtures",
      setup(b) {
        b.onLoad({ filter: /\.functions\.ts$/ }, async (a) => ({
          contents: [
            ...(await readFile(a.path, "utf8")).matchAll(
              /export\s+(?:async\s+)?(?:const|function)\s+(\w+)/g,
            ),
          ]
            .map((m) => `export const ${m[1]}=input=>window.fn('${m[1]}',input);`)
            .join("\n"),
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
      : '<div id="root"></div><script src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("PAGE ERROR:", e.message);
  });
  await page.addInitScript(() => {
    window.calls = [];
    window.fn = async (name, input) => {
      window.calls.push({ name, data: input?.data });
      if (name === "listarDivergenciasEstoque") {
        const store = input.data.storeId;
        return [
          {
            operacao_id: "op",
            local_id: store,
            local_nome: store === "42" ? "Youmart CD" : "Outra loja",
            vm_id: 8000000000046,
            simulacao: input.data.simulation,
            caixa: "YC-000006",
            linha: "extra:1",
            produto: "Produto extra",
            tipo: "extra",
            enviado: 0,
            conferido: 2,
            diferenca: 2,
            resumo_loja: { extras: 1, contagem: 0, pendentes: 1, resolvidas: 0, total: 1 },
          },
        ];
      }
      if (name === "detalharHistoricoLoja") return { divergences: [] };
      throw Error("Unexpected function " + name);
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page
    .locator("[role=tab]")
    .filter({ hasText: "Divergências de estoque" })
    .waitFor({ state: "attached" });
  assert.equal(
    await page
      .locator("[role=tab]")
      .filter({ hasText: "Divergências de estoque" })
      .getAttribute("aria-selected"),
    "true",
  );
  await page.getByRole("heading", { name: "Youmart CD", exact: true }).waitFor();
  assert.ok(
    await page.evaluate(() =>
      window.calls.some(
        (c) =>
          c.name === "listarDivergenciasEstoque" &&
          c.data.storeId === "42" &&
          c.data.simulation === true,
      ),
    ),
  );
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("youmart-stock-history-target")),
    null,
    "target consumed when history mounts",
  );
  await page.evaluate(() =>
    window.openStockHistory({ storeId: "43", storeName: "Outra loja", simulation: false }),
  );
  await page.getByRole("heading", { name: "Outra loja", exact: true }).waitFor();
  assert.ok(
    await page.evaluate(() =>
      window.calls.some(
        (c) =>
          c.name === "listarDivergenciasEstoque" &&
          c.data.storeId === "43" &&
          c.data.simulation === false,
      ),
    ),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: stock-history deep link selects the correct tab and store, preserves real/simulation scope and supports another navigation while mounted.",
  );
} finally {
  await browser.close();
  server.close();
}
