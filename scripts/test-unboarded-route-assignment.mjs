import { build } from "esbuild";
import { createServer } from "node:http";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const bundle = await build({
  stdin: {
    contents: `import React from 'react';import{createRoot}from'react-dom/client';import{RouteAssignment}from'./src/features/routes/route-assignment';createRoot(document.getElementById('root')).render(<RouteAssignment operationId="pending-op" revision={7} storeId={41} initialDate="2020-01-01" currentRouteId="source" currentRouteName="Rota anterior" requiresNewRoute onAssigned={async()=>{window.assigned=(window.assigned||0)+1;}}/>);`,
    loader: "tsx",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  alias: { "@": resolve("src") },
  plugins: [
    {
      name: "fixture",
      setup(b) {
        b.onResolve({ filter: /local-routes\.functions|^@tanstack\/react-start$/ }, (a) => ({
          path: a.path,
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: `export const useServerFn=f=>f;export async function listarRotasLocais(){return window.routes;}export async function vincularSeparacaoRotaLocal({data}){window.bindings.push(data);return {ok:true};}`,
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
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(
        new Date(),
      ),
      tomorrow = new Date(Date.parse(today + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
    window.testTomorrow = tomorrow;
    window.bindings = [];
    const route = (id, date, started = false) => ({
      id,
      route: {
        date,
        title: id,
        driver: { name: "Motorista", plate: "ABC" },
        stops: [{ vmLocationIds: [41], status: "pendente" }],
      },
      summary: { trajeto_iniciado: started },
    });
    window.routes = [
      route("source", today),
      route("Hoje disponível", today),
      route("Já saiu", today, true),
      route("Futura disponível", tomorrow),
    ];
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole("heading", { name: "Designar nova rota" }).waitFor();
  const choose = page.getByRole("combobox", { name: "Rota disponível" });
  await choose.locator("option", { hasText: "Hoje disponível" }).waitFor({ state: "attached" });
  assert.equal(await choose.locator("option").count(), 2);
  await choose.selectOption("Hoje disponível");
  await page.getByRole("button", { name: "Confirmar nova rota" }).click();
  await page.waitForFunction(() => window.bindings.length === 1);
  await page.getByLabel("Dia da rota").fill(await page.evaluate(() => window.testTomorrow));
  await choose.selectOption("Futura disponível");
  await page.getByRole("button", { name: "Confirmar nova rota" }).click();
  await page.waitForFunction(() => window.bindings.length === 2);
  assert.deepEqual(await page.evaluate(() => window.bindings.map((r) => r.sessionId)), [
    "Hoje disponível",
    "Futura disponível",
  ]);
  console.log(
    "OK: designar nova rota opens for unboarded store; today and future routes available; current/started routes excluded.",
  );
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
