import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const require = createRequire(resolve("pwa-repositor/package.json"));
const { build } = require("esbuild");
const result = await build({
  stdin: {
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {GestaoMercadoria} from './src/features/picklist-cd/picklist-cd';createRoot(document.getElementById('root')).render(<GestaoMercadoria/>);`,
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
      name: "fixture-data",
      setup(b) {
        b.onResolve({ filter: /^@tanstack\/react-start$/ }, () => ({
          path: "start-hooks",
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: "export const useServerFn=fn=>fn;",
          loader: "js",
        }));
        b.onLoad({ filter: /cd-api\.ts$/ }, () => ({
          contents: `export class CDRequestError extends Error {} export async function cdCall(path){return window.__data(path.startsWith('operations')?'operations':'devices');}`,
          loader: "js",
        }));
        b.onLoad({ filter: /\.functions\.ts$/ }, async (args) => {
          const source = await readFile(args.path, "utf8"),
            names = [...source.matchAll(/export\s+(?:async\s+)?(?:const|function)\s+(\w+)/g)].map(
              (m) => m[1],
            );
          return {
            contents: names
              .map(
                (name) =>
                  `export async function ${name}(){${name === "listarOcorrencias" ? "return window.__data('issues');" : "throw Error('Unexpected action in loading test');"}}`,
              )
              .join("\n"),
            loader: "js",
          };
        });
      },
    },
  ],
});
const server = createServer((req, res) => {
  if (req.url === "/app.js") {
    res.setHeader("Content-Type", "text/javascript");
    res.end(result.outputFiles[0].text);
  } else {
    res.setHeader("Content-Type", "text/html");
    res.end('<div id="root"></div><script type="module" src="/app.js"></script>');
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__waiting = [];
    window.__fail = false;
    window.__released = false;
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(
      new Date(),
    );
    const operation = (id, stage) => ({
      id,
      vm_id: Number(id),
      local_id: id,
      data_rota: date,
      etapa: stage,
      liberada: true,
      rota: "Rota de teste",
      revisao: 1,
      dados: { store: "Loja " + id, products: [], entries: {}, boxes: [], packs: [] },
    });
    window.__data = async (kind) => {
      if (!window.__released)
        await new Promise((resolve) => window.__waiting.push({ kind, resolve }));
      if (window.__fail && kind === "issues") throw Error("Falha de consulta simulada");
      return kind === "operations"
        ? { operations: [operation("1", "estoque_pronto"), operation("2", "entregue")] }
        : kind === "devices"
          ? { devices: [] }
          : { occurrences: [], routes: [], summaries: [] };
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByText("Carregando Gestão de Mercadoria…", { exact: true }).waitFor();
  assert.equal(await page.getByRole("tab").count(), 0);
  await page.waitForFunction(() => window.__waiting.length >= 8);
  await page.evaluate(() => {
    window.__waiting.filter((x) => x.kind !== "issues").forEach((x) => x.resolve());
  });
  assert.equal(
    await page.getByRole("tab").count(),
    0,
    "must not reveal before occurrence counts arrive",
  );
  await page.evaluate(() => {
    window.__released = true;
    window.__waiting.forEach((x) => x.resolve());
  });
  await page.getByRole("tab", { name: "Separação (1)", exact: true }).waitFor();
  await page.getByRole("tab", { name: "Abastecimento (1)", exact: true }).click();
  await page.getByRole("button").filter({ hasText: "Loja 2" }).waitFor();
  assert.equal(await page.getByText("Carregando abastecimento…", { exact: true }).count(), 0);
  await page.getByRole("tab", { name: "Transporte da mercadoria (1)", exact: true }).click();
  await page.getByRole("button").filter({ hasText: "Loja 2" }).waitFor();
  await page.reload();
  await page.waitForFunction(() => window.__waiting.length >= 8);
  await page.evaluate(() => {
    window.__fail = true;
    window.__released = true;
    window.__waiting.forEach((x) => x.resolve());
  });
  await page.getByRole("alert").filter({ hasText: "Não foi possível carregar" }).waitFor();
  assert.equal(
    await page.getByRole("tab").count(),
    0,
    "failed initial data must not appear as empty workspace",
  );
  await page.evaluate(() => {
    window.__fail = false;
  });
  await page.getByRole("button", { name: "Tentar novamente", exact: true }).click();
  await page.getByRole("tab", { name: "Separação (1)", exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: complete initial loading gate, ready counts and cards, tab switching without empty panels, failure and retry.",
  );
} finally {
  await browser.close();
  server.close();
}
