import { build } from "esbuild";
import { createServer } from "node:http";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const result = await build({
  stdin: {
    contents: `import React from 'react';import{createRoot}from'react-dom/client';import BoxLabel from './pwa-repositor/src/BoxLabel';createRoot(document.getElementById('root')).render(<BoxLabel box={{id:'box',code:'RP-000001',number:1,items:{p:2}}} store="Reserva das Praias" operationId="op"/>);`,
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
        b.onResolve({ filter: /\.\/connection$/ }, () => ({ path: "api", namespace: "fixture" }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: `export async function api(path,data){window.calls.push({path,data});return path==='print'?{jobId:'job-1'}:{status:'impresso'};}`,
        }));
      },
    },
  ],
});
const server = createServer((req, res) => {
  res.setHeader("Content-Type", req.url === "/app.js" ? "text/javascript" : "text/html");
  res.end(
    req.url === "/app.js"
      ? result.outputFiles[0].contents
      : '<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:12px}.print-label{width:100%;aspect-ratio:2/1}.label-artwork{width:100%;height:auto}</style><div id="root"></div><script src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript(() => {
    window.calls = [];
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const img = page.getByRole("img", { name: "Etiqueta RP-000001 para Reserva das Praias" });
  await img.waitFor();
  await img.evaluate((i) => i.decode());
  const box = await img.boundingBox();
  assert.equal(box.width / box.height, 2);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.getByRole("button", { name: "Imprimir etiqueta", exact: true }).click();
  await page.getByRole("button", { name: "Reimprimir etiqueta", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.calls.filter((c) => c.path === "print").length), 1);
  await page.reload();
  await page.getByRole("button", { name: "Reimprimir etiqueta", exact: true }).waitFor();
  await page.getByRole("button", { name: "Reimprimir etiqueta", exact: true }).click();
  await page.getByRole("button", { name: "Reimprimir etiqueta", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.calls.filter((c) => c.path === "print").length), 1);
  console.log(
    "OK: 100x50 mobile preview, original box identity, no horizontal overflow, print confirmation and persisted reprint state.",
  );
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
