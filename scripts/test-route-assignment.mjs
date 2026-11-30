import { createServer } from "node:http";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const require = createRequire(resolve("pwa-repositor/package.json"));
const { build } = require("esbuild");
const result = await build({
  stdin: {
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{RouteAssignment}from'./src/features/routes/route-assignment';function App(){const[current,set]=useState('old');return <RouteAssignment operationId="operation" revision={7} storeId={182548} initialDate="2026-01-01" currentRouteId={current} currentRouteName={current==='old'?'Rota antiga':'Nova rota'} onAssigned={async()=>{set('new');window.__updated=true}}/>;}createRoot(document.getElementById('root')).render(<App/>);`,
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
      name: "mock-server",
      setup(b) {
        b.onResolve({ filter: /^@tanstack\/react-start$/ }, () => ({
          path: "start",
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: "export const useServerFn=fn=>fn;",
        }));
        b.onLoad({ filter: /local-routes\.functions\.ts$/ }, () => ({
          contents:
            "export const listarRotasLocais=async()=>window.__routes;export const vincularSeparacaoRotaLocal=async(input)=>{window.__binding=input.data;};",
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
      ? result.outputFiles[0].text
      : '<div id="root"></div><script type="module" src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(
      new Date(),
    );
    const route = (id, title, summary = {}, location = 182548) => ({
      id,
      summary,
      route: {
        date,
        title,
        driver: { name: "Motorista", plate: "TEST" },
        stops: [{ status: "pendente", vmLocationIds: [location] }],
      },
    });
    window.__routes = [
      route("old", "Rota antiga"),
      route("new", "Nova rota"),
      route("departed", "Saiu", { trajeto_iniciado: true }),
      route("closed", "Encerrada", { encerramento: {} }),
      route("wrong", "Outra loja", {}, 99),
    ];
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole("heading", { name: "Reprogramar rota" }).waitFor();
  const select = page.getByLabel("Rota disponível");
  await page.waitForFunction(() => document.querySelectorAll("select option").length === 2);
  assert.deepEqual(await select.locator("option").evaluateAll((rows) => rows.map((r) => r.value)), [
    "",
    "new",
  ]);
  const expected = await page.evaluate(() =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date()),
  );
  assert.equal(await page.getByLabel("Dia da rota").inputValue(), expected);
  await select.selectOption("new");
  await page.getByRole("button", { name: "Confirmar reprogramação" }).click();
  await page.getByText(/Rota atualizada para/).waitFor();
  assert.deepEqual(await page.evaluate(() => window.__binding), {
    operationId: "operation",
    revision: 7,
    sessionId: "new",
  });
  assert.equal(await page.evaluate(() => window.__updated), true);
  assert.match(await page.getByText(/Rota atual:/).innerText(), /Nova rota/);
  console.log(
    "PASS: existing assignment can be reprogrammed; current, departed, closed and wrong-store routes excluded; today's default and refreshed binding verified.",
  );
} finally {
  await browser.close();
  server.close();
}
