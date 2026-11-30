import { build } from "esbuild";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const output = await build({
  stdin: {
    contents: `import React from'react';import{createRoot}from'react-dom/client';import{RoutePicklistsDialog}from'./src/features/routes/route-picklists-dialog';createRoot(document.getElementById('root')).render(<RoutePicklistsDialog open initialDate="2026-11-10" onClose={()=>{}}/>);`,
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
      name: "auth-fixture",
      setup(b) {
        b.onResolve({ filter: /route-checklist\.functions|^@tanstack\/react-start$/ }, (a) => ({
          path: a.path,
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: `export const useServerFn=f=>f;export async function listarPicklistsDeRota({data}){return window.routes.filter(r=>r.date===data.date)};export async function conferirManifestoRota({data}){window.checks.push(data);if(!window.serverReady)throw Error('Nem todos os pedidos da rota estão concluídos. Atualize a lista antes de gerar o PDF.');return window.routes.find(r=>r.id===data.id);}`,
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
      : '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.serverReady = false;
    window.checks = [];
    window.routes = [
      {
        id: "route",
        title: "Rota Matheus",
        date: "2026-11-10",
        driver: "Matheus",
        plate: "ABC1D23",
        ready: false,
        total: 2,
        completed: 1,
        boxes: 1,
        packs: 3,
        stores: [
          {
            id: "41",
            name: "Youmart CD",
            picklists: [123],
            volumes: [
              { kind: "box", label: "YC-000001", count: 1, units: 2 },
              { kind: "pack", label: "Água · 6 un./pack", count: 3, units: 18 },
            ],
          },
        ],
        orders: [
          {
            id: "1",
            picklist: 123,
            store: "Youmart CD",
            ready: false,
            issues: ["Separação não concluída"],
          },
        ],
        generatedAt: "2026-11-09T18:00:00Z",
      },
    ];
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const button = page.getByRole("button", { name: "Checagem para o caminhão · PDF", exact: true });
  await button.waitFor();
  assert.equal(await button.isDisabled(), true);
  await page.evaluate(() => {
    window.routes[0].ready = true;
    window.routes[0].completed = 2;
  });
  await page.getByRole("button", { name: "Atualizar", exact: true }).click();
  await button.waitFor();
  await button.click();
  await page.getByRole("alert").waitFor();
  assert.equal(
    await page.evaluate(() => window.checks.length),
    1,
    "PDF gate rechecks current server state",
  );
  await page.evaluate(() => (window.serverReady = true));
  const downloaded = page.waitForEvent("download");
  await button.click();
  const file = await downloaded;
  assert.match(file.suggestedFilename(), /checagem-rota-matheus-2026-11-10.pdf/);
  await mkdir(".local", { recursive: true });
  await file.saveAs(".local/test-route-checklist-download.pdf");
  await page.getByLabel("Dia da rota", { exact: true }).fill("2026-11-11");
  await page.getByText("Nenhuma rota programada para este dia.", { exact: true }).waitFor();
  assert.equal(await button.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: route readiness blocks PDF, server revalidation catches stale ready state, valid PDF downloads, date filter isolates routes.",
  );
} finally {
  await browser.close();
  server.close();
}
