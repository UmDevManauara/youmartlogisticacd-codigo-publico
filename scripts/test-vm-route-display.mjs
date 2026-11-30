import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const require = createRequire(resolve("pwa-repositor/package.json"));
const { build } = require("esbuild");
const bundle = await build({
  stdin: {
    contents: `import React from 'react';import{createRoot}from'react-dom/client';import Lists from './src/features/picklist-cd/vm-picklists';createRoot(document.getElementById('root')).render(<Lists/>);`,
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
      name: "fixtures",
      setup(b) {
        b.onLoad({ filter: /cd-api\.ts$/ }, () => ({
          contents: "export const cdCall=(path,body)=>window.__api(path,body);",
          loader: "js",
        }));
        b.onLoad({ filter: /\.functions\.ts$/ }, async (args) => ({
          contents: [
            ...(await readFile(args.path, "utf8")).matchAll(
              /export\s+(?:async\s+)?(?:const|function)\s+(\w+)/g,
            ),
          ]
            .map((m) => `export const ${m[1]}=input=>window.__fn('${m[1]}',input);`)
            .join("\n"),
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
      : '<div id="root"></div><script type="module" src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const unlinked = location.search.includes("unlinked");
    window.__calls = [];
    window.__api = async (path, body) => {
      window.__calls.push({ path, body });
      if (path === "devices") return { devices: [{ id: "device", nome: "S24", ativo: true }] };
      if (path.startsWith("vm?"))
        return {
          demands: [
            {
              id: 6055419,
              location: { id: 182548, name: "Youmart CD" },
              created_at: "2026-11-03T12:00:00Z",
              separate_status: "pending",
              operation: unlinked
                ? null
                : {
                    id: "operation",
                    liberada: false,
                    revisao: 0,
                    etapa: "separacao",
                    data_rota: "2026-11-03",
                    rota: "Rota Matheus Motora · 03/11",
                    rota_local_sessao: "session",
                  },
            },
          ],
        };
      if (path.startsWith("vm-detail?")) return { lines: [] };
      throw Error("Unexpected API call: " + path);
    };
    window.__fn = async (name, input) => {
      window.__calls.push({ name, input });
      if (name === "rotasParaPedidos")
        return input.data.date === "2026-11-03"
          ? [
              { name: "Rota local Matheus", stores: [{ id: 182548 }] },
              { name: "Outra loja", stores: [{ id: 99 }] },
            ]
          : [];
      throw Error(name);
    };
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  await page.goto(origin);
  await page.getByRole("button", { name: "Youmart CD", exact: true }).click();
  await page.getByRole("textbox", { name: "Rota", exact: true }).waitFor();
  assert.equal(
    await page.getByRole("textbox", { name: "Rota", exact: true }).inputValue(),
    "Rota Matheus Motora · 03/11",
  );
  assert.equal(
    await page.evaluate(() => window.__calls.some((c) => c.path?.startsWith("truck-routes"))),
    false,
  );
  assert.equal(
    await page.evaluate(() => window.__calls.some((c) => c.name === "rotasParaPedidos")),
    false,
    "saved assignment remains visible even if route is no longer available for new orders",
  );
  await page.goto(origin + "/?unlinked");
  await page.getByRole("button", { name: "Youmart CD", exact: true }).click();
  await page.locator('input[type="date"]').fill("2026-11-03");
  await page.waitForFunction(
    () => document.querySelector("input[readonly]")?.value === "Rota local Matheus",
  );
  await page.locator('input[type="date"]').fill("2026-11-04");
  await page.getByPlaceholder("Sem rota nesta data", { exact: true }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "Rota", exact: true }).inputValue(), "");
  assert.equal(
    await page.evaluate(() => window.__calls.some((c) => c.body)),
    false,
    "display checks never mutate route or picklist",
  );
  console.log(
    "PASS: saved local route, local planning lookup for correct store/date, empty day and no route mutations.",
  );
} finally {
  await browser.close();
  server.close();
}
