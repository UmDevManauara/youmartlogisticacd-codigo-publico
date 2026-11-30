import { createServer } from "node:http";
import { readFile, readdir, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const require = createRequire(resolve("pwa-repositor/package.json")),
  { build } = require("esbuild");
const bundle = await build({
  stdin: {
    contents:
      "import React from 'react';import{createRoot}from'react-dom/client';import Lists from './src/features/picklist-cd/vm-picklists';createRoot(document.getElementById('root')).render(<Lists/>);",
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
          contents: "export const cdCall=(p,b)=>window.__api(p,b);",
          loader: "js",
        }));
        b.onLoad({ filter: /\.functions\.ts$/ }, async (a) => ({
          contents: [
            ...(await readFile(a.path, "utf8")).matchAll(
              /export\s+(?:async\s+)?(?:const|function)\s+(\w+)/g,
            ),
          ]
            .map((m) => `export const ${m[1]}=()=>Promise.resolve([]);`)
            .join("\n"),
          loader: "js",
        }));
      },
    },
  ],
});
const css = (
  await Promise.all(
    (await readdir(".output/public/assets"))
      .filter((f) => f.endsWith(".css"))
      .map((f) => readFile(".output/public/assets/" + f, "utf8")),
  )
).join("\n");
const server = createServer((req, res) => {
  res.setHeader(
    "Content-Type",
    req.url === "/app.js" ? "text/javascript" : req.url === "/app.css" ? "text/css" : "text/html",
  );
  res.end(
    req.url === "/app.js"
      ? bundle.outputFiles[0].text
      : req.url === "/app.css"
        ? css
        : '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><body class="theme-light" style="padding:20px"><div id="root"></div><script type="module" src="/app.js"></script></body>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", () => {
    throw Error("Unexpected browser popup");
  });
  await page.addInitScript(() => {
    window.__cancelCalls = [];
    let removed = false;
    window.__api = async (path, body) => {
      if (path === "devices") return { devices: [{ id: "device", nome: "S24", ativo: true }] };
      if (path.startsWith("vm?"))
        return {
          demands: removed
            ? []
            : [
                {
                  id: 42,
                  location: { id: 12, name: "Youmart CD" },
                  supply_category: { id: 1, name: "Mercearia" },
                  created_at: "2026-11-03T12:00:00Z",
                  separate_status: "pending",
                  operation: null,
                },
                {
                  id:8000000000000,simulation:true,writeBlocked:false,
                  location:{id:999,name:"Loja simulada"},supply_category:{id:1,name:"Mercearia"},
                  created_at:"2026-11-03T12:00:00Z",separate_status:"pending",operation:null,
                },
                {
                  id:43,simulation:false,writeBlocked:true,
                  location:{id:998,name:"Loja real preservada"},supply_category:{id:1,name:"Mercearia"},
                  created_at:"2026-11-03T12:00:00Z",separate_status:"pending",operation:null,
                },
              ],
        };
      if (path === "vm-cancel") {
        window.__cancelCalls.push(body);
        if (location.search.includes("refused"))
          return { status: "refused", message: "O VM não autorizou o cancelamento." };
        removed = true;
        return { status: "done" };
      }
      throw Error(path);
    };
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  await page.goto(base);
  await page.locator(".mode-seal.simulation").waitFor();
  assert.equal(await page.locator(".vm-board-card .mode-seal.simulation").count(),1);
  assert.equal(await page.locator(".vm-board-card .mode-seal.real").count(),2);
  const blocked=page.locator(".vm-board-card").filter({hasText:"Loja real preservada"});
  assert.equal(await blocked.getByRole("button",{name:"Mover para App Separação",exact:true}).isDisabled(),true);
  const open = async () => {
    await page.getByRole("button", { name: "Opções da picklist #42", exact: true }).click();
    await page.getByRole("menuitem", { name: "Cancelar picklist", exact: true }).click();
    await page.getByRole("dialog", { name: "Cancelar picklist", exact: true }).waitFor();
  };
  await open();
  let dialog = page.getByRole("dialog");
  assert.equal(
    await dialog.getByRole("button", { name: "Confirmar cancelamento", exact: true }).isDisabled(),
    true,
  );
  await dialog.getByRole("button", { name: "Voltar", exact: true }).click();
  assert.equal(await page.evaluate(() => window.__cancelCalls.length), 0);
  await open();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Motivo do cancelamento").fill("Pedido de teste que será recriado.");
  await mkdir(".local", { recursive: true });
  await page.screenshot({ path: ".local/vm-cancel-confirm.png", animations: "disabled" });
  await dialog.getByRole("button", { name: "Confirmar cancelamento", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByText("Picklist #42 cancelada no VM.", { exact: false }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Opções da picklist #42", exact: true }).count(),
    0,
  );
  assert.equal(await page.evaluate(() => window.__cancelCalls.length), 1);
  assert.equal(await page.evaluate(() => window.__cancelCalls[0].vmId), 42);
  await page.goto(base + "?refused");
  await open();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Motivo do cancelamento").fill("Pedido que permanece aberto.");
  await dialog.getByRole("button", { name: "Confirmar cancelamento", exact: true }).click();
  await dialog.getByRole("alert").filter({ hasText: "O VM não autorizou" }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Opções da picklist #42", exact: true }).count(),
    1,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: submenu, reason required, dismiss without mutation, successful removal and refusal without false success.",
  );
} finally {
  await browser.close();
  server.close();
}
