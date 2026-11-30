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
    contents: `import React,{useState,useEffect} from 'react';import{createRoot}from'react-dom/client';import Composer from './src/features/picklist-cd/vm-demand-composer';function App(){const[d,set]=useState([]);useEffect(()=>{window.__drafts=d},[d]);return <Composer options={window.__options} optionsLoading={false} drafts={d} onDrafts={set} onBusy={()=>{}} onCheckpoint={()=>{}} onCreated={()=>{}} onReload={()=>{}} onClose={()=>{window.__closed=true}} device="00000000-0000-4000-8000-000000000001" existing={location.search.includes("conflicts")?[{id:901,locationId:10,categoryId:3,status:"separated"}]:[]}/>;}createRoot(document.getElementById('root')).render(<App/>);`,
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
      name: "test-fixtures",
      setup(b) {
        b.onLoad({ filter: /cd-api\.ts$/ }, () => ({
          contents: "export const cdCall=(path,body)=>window.__api(path,body);",
          loader: "js",
        }));
        b.onLoad({ filter: /\.functions\.ts$/ }, async (args) => {
          const source = await readFile(args.path, "utf8");
          return {
            contents: [...source.matchAll(/export\s+(?:async\s+)?(?:const|function)\s+(\w+)/g)]
              .map((m) => `export const ${m[1]}=input=>window.__routeApi('${m[1]}',input);`)
              .join("\n"),
            loader: "js",
          };
        });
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
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__options = {
      installations: [
        { id: 101, machineId: 1001, locationId: 10, name: "Loja A", place: "" },
        { id: 102, machineId: 1002, locationId: 20, name: "Loja B", place: "" },
      ],
      categories: [
        { id: 3, name: "Mercearia" },
        { id: 4, name: "Bebidas" },
      ],
    };
    window.__creates = [];
    window.__links = [];
    window.__searches = [];
    window.__routeReads = [];
    window.__routeApi = async (name, input) => {
      if (name === "rotasParaPedidos") {
        window.__routeReads.push(input.data);
        return [
          {
            key: "route",
            sessionId: "00000000-0000-4000-8000-000000000099",
            planRouteId: null,
            day: 5,
            date: input.data.mode === "next" ? "2026-11-12" : input.data.date,
            name: "Rota local",
            driverName: "Motorista",
            stores: [
              { id: 10, name: "Loja A" },
              { id: 20, name: "Loja B" },
            ],
          },
        ];
      }
      throw Error(name);
    };
    window.__api = async (path, body) => {
      if (path === "demand-search") {
        window.__searches.push(body);
        return {
          results: body.items.map((i) => ({
            key: i.key,
            preview: {
              machineId: i.locationId === 10 ? 1001 : 1002,
              installationId: i.locationId === 10 ? 101 : 102,
              categoryId: i.categoryId,
              planogramId: 50,
              fingerprint: "a".repeat(64),
              lines: [
                {
                  id: 1,
                  productId: 501,
                  name: "Produto",
                  par: 5,
                  balance: 0,
                  quantity: 5,
                  available: 100,
                  distributionCenterId: 1,
                },
                ...(i.mode === "custom"
                  ? [
                      {
                        id: 2,
                        productId: 502,
                        name: "Outro produto",
                        par: 5,
                        balance: 0,
                        quantity: 5,
                        available: 100,
                        distributionCenterId: 1,
                      },
                    ]
                  : []),
              ],
              excluded: [],
            },
          })),
        };
      }
      if (path === "demand-create") {
        window.__creates.push(body);
        return {
          id: 100 + window.__creates.length,
          recovered: false,
          routeLinked: window.__creates.length !== 2,
          ...(window.__creates.length === 2
            ? { routeError: "Falha simulada no vínculo" }
            : { operationId: "operation" }),
        };
      }
      if (path === "demand-route") {
        window.__links.push(body);
        return { operationId: "operation", routeLinked: true };
      }
      throw Error(path);
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  async function add(method) {
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    await page
      .getByRole("button", {
        name:
          method === "route"
            ? /Gerar picklists de uma rota/
            : method === "products"
              ? /Escolher produtos específicos/
              : /Adicionar picklist isoladamente/,
      })
      .click();
    await page
      .getByRole("combobox", { name: "Rota do caminhão", exact: true })
      .selectOption("route");
  }
  async function categories(name) {
    const searches = await page.evaluate(() => window.__searches.length);
    await page.getByRole("button", { name: "Escolher categorias", exact: true }).click();
    assert.equal(
      await page.getByRole("checkbox", { name, exact: true }).count(),
      1,
      "single store has only one category selector",
    );
    await page.getByRole("checkbox", { name, exact: true }).first().check();
    await page.getByRole("button", { name: "Adicionar pedidos à lista", exact: true }).click();
    await page.waitForTimeout(100);
    assert.equal(
      await page.evaluate(() => window.__searches.length),
      searches,
      "adding orders never searches automatically",
    );
    const queuedKeys = await page.evaluate(() =>
      window.__drafts.filter((d) => d.state === "queued").map((d) => d.key),
    );
    for (const key of queuedKeys)
      assert.equal(
        await page.locator(`[data-picklist="${key}"]`).count(),
        0,
        "queued orders are absent from the right panel",
      );
    await page.getByRole("button", { name: /^Pesquisar lista/ }).click();
    await page.waitForFunction(
      () => window.__drafts.length && window.__drafts.every((d) => d.state === "ready"),
    );
  }
  await add("isolated");
  assert.equal(await page.getByLabel("Quando transportar").inputValue(), "next");
  assert.equal(await page.getByLabel("Data de transporte", { exact: true }).count(), 0);
  assert.match(
    await page.locator('select[aria-label="Rota do caminhão"] option:checked').innerText(),
    /12\/11\/2026/,
  );
  await page.getByLabel("Quando transportar").selectOption("today");
  await page.getByLabel("Rota do caminhão", { exact: true }).selectOption("route");
  assert.equal(await page.evaluate(() => window.__routeReads.at(-1).mode), "today");
  await page.getByLabel("Quando transportar").selectOption("specific");
  await page.getByLabel("Data de transporte", { exact: true }).fill("2026-11-10");
  await page.getByLabel("Rota do caminhão", { exact: true }).selectOption("route");
  assert.equal(await page.evaluate(() => window.__routeReads.at(-1).date), "2026-11-10");
  await page.getByLabel("Quando transportar").selectOption("next");
  await page.getByLabel("Rota do caminhão", { exact: true }).selectOption("route");
  await page.getByRole("combobox", { name: "Loja do pedido", exact: true }).selectOption("10");
  await categories("Mercearia");
  assert.equal(
    await page.evaluate(() => window.__drafts[0].transportDate),
    "2026-11-12",
    "draft uses the selected route date, not today's request date",
  );
  assert.equal(await page.locator('.vm-batch-location-heading[aria-expanded="false"]').count(), 1);
  await add("route");
  await page
    .getByRole("combobox", { name: "Pedido repetido de Loja A", exact: true })
    .selectOption("keep");
  await categories("Bebidas");
  assert.deepEqual(
    await page.evaluate(() => window.__drafts.map((d) => [d.locationId, d.categoryId, d.source])),
    [
      [10, 3, "isolated"],
      [20, 4, "route"],
    ],
  );
  await add("route");
  await page
    .getByRole("combobox", { name: "Pedido repetido de Loja A", exact: true })
    .selectOption("keep");
  await page
    .getByRole("combobox", { name: "Pedido repetido de Loja B", exact: true })
    .selectOption("replace");
  await categories("Mercearia");
  assert.deepEqual(await page.evaluate(() => window.__drafts.map((d) => d.categoryId)), [3, 3]);
  await add("route");
  await page
    .getByRole("combobox", { name: "Pedido repetido de Loja A", exact: true })
    .selectOption("additional");
  await page
    .getByRole("combobox", { name: "Pedido repetido de Loja B", exact: true })
    .selectOption("keep");
  await categories("Mercearia");
  assert.equal(await page.locator(".vm-batch-queue-item").count(), 3);
  assert.equal(await page.locator('.vm-batch-location-heading[aria-expanded="false"]').count(), 3);
  await page.getByRole("button", { name: "Realizar picklists (3)", exact: true }).click();
  await page
    .getByRole("heading", { name: "Criação concluída com pendências", exact: true })
    .waitFor();
  assert.equal(
    await page.evaluate(() => window.__drafts.length),
    1,
    "completed orders cleared while pending route is preserved",
  );
  assert.equal(await page.evaluate(() => window.__creates.length), 3);
  assert.equal(await page.evaluate(() => window.__creates[2].allowAdditional), true);
  await page.getByRole("button", { name: "Revisar pendências", exact: true }).click();
  await add("route");
  assert.equal(
    await page
      .getByRole("combobox", { name: "Pedido repetido de Loja B", exact: true })
      .locator('option[value="replace"]')
      .isDisabled(),
    true,
  );
  await page.getByRole("button", { name: "Fechar adicionar pedidos", exact: true }).click();
  await page.locator(".vm-batch-queue-select").click();
  await page
    .getByRole("button", { name: "Tentar vincular à rota sem recriar picklist", exact: true })
    .click();
  await page.getByRole("region", { name: "Resultado da criação", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.__drafts.length), 0);
  assert.equal(await page.evaluate(() => window.__creates.length), 3);
  assert.equal(await page.evaluate(() => window.__links.length), 1);
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  assert.equal(
    await page.evaluate(() => window.__closed),
    true,
    "completion closes the parent creation dialog",
  );
  await page.reload();
  await add("route");
  await page.getByRole("button", { name: "Escolher categorias", exact: true }).click();
  assert.equal(await page.locator(".vm-category-stores details[open]").count(), 0);
  assert.equal(await page.getByRole("region", { name: "Pedidos já abertos no VM" }).count(), 0);
  await page.getByRole("checkbox", { name: "Mercearia", exact: true }).check();
  await page.getByLabel("Personalizar categorias de Loja A", { exact: true }).click();
  const custom = page.locator(".vm-category-stores details").first();
  await custom.getByRole("checkbox", { name: "Mercearia", exact: true }).uncheck();
  await custom.getByRole("checkbox", { name: "Bebidas", exact: true }).check();
  await page
    .getByRole("group", { name: "Categorias gerais para as lojas", exact: true })
    .getByRole("checkbox", { name: "Bebidas", exact: true })
    .check();
  await page.getByRole("button", { name: "Voltar", exact: true }).click();
  await page.getByRole("button", { name: "Escolher categorias", exact: true }).click();
  await page.getByRole("button", { name: "Adicionar pedidos à lista", exact: true }).click();
  await page.waitForFunction(() => window.__drafts.length === 3);
  assert.deepEqual(
    await page.evaluate(() => window.__drafts.map((d) => [d.locationId, d.categoryId])),
    [
      [10, 4],
      [20, 3],
      [20, 4],
    ],
    "individual categories survive shared changes and back navigation",
  );
  await page.goto(`http://127.0.0.1:${server.address().port}/?conflicts`);
  await add("route");
  await page.getByRole("button", { name: "Escolher categorias", exact: true }).click();
  assert.equal(await page.getByRole("region", { name: "Pedidos já abertos no VM" }).count(), 0);
  await page.getByRole("checkbox", { name: "Mercearia", exact: true }).check();
  await page.getByRole("region", { name: "Pedidos já abertos no VM" }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Adicionar pedidos à lista", exact: true }).isDisabled(),
    true,
    "separated but open VM order needs explicit confirmation",
  );
  await page.getByRole("checkbox", { name: /Adicionar outro pedido de Loja A/ }).check();
  await page.getByRole("button", { name: "Adicionar pedidos à lista", exact: true }).click();
  await page.waitForFunction(() => window.__drafts.length === 2);
  assert.deepEqual(
    await page.evaluate(() => window.__drafts.map((d) => [d.locationId, d.allowAdditional])),
    [
      [10, true],
      [20, false],
    ],
    "additional permission only applies to the actual duplicate",
  );
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await add("products");
  await page.getByRole("combobox", { name: "Loja do pedido", exact: true }).selectOption("10");
  await page.getByRole("button", { name: "Escolher categorias", exact: true }).click();
  assert.equal(
    await page.getByRole("radio").count(),
    0,
    "specific-products shortcut does not ask for PAR mode again",
  );
  await page.getByRole("checkbox", { name: "Mercearia", exact: true }).check();
  await page.getByRole("button", { name: "Escolher produtos", exact: true }).click();
  assert.equal(
    await page.locator(".vm-batch-location").count(),
    0,
    "no right-hand store card before search",
  );
  await page.locator(".vm-batch-queue-select").click();
  assert.equal(
    await page.locator(".vm-batch-location").count(),
    0,
    "sidebar click does not reveal an unsearched store",
  );
  assert.equal(
    await page.getByRole("checkbox", { name: "Selecionar Produto", exact: true }).count(),
    0,
    "product content stays unloaded before Search",
  );
  await page.getByRole("button", { name: /^Pesquisar lista/ }).click();
  await page.locator('.vm-batch-location-heading[aria-expanded="false"]').waitFor();
  assert.equal(
    await page.getByRole("checkbox", { name: "Selecionar Produto", exact: true }).count(),
    0,
    "searched stores remain collapsed until clicked",
  );
  await page.locator(".vm-batch-location-heading").click();
  await page.getByRole("checkbox", { name: "Selecionar Produto", exact: true }).waitFor();
  assert.deepEqual(
    await page.evaluate(() => window.__drafts.map((d) => [d.mode, Object.values(d.quantities)])),
    [["custom", [0, 0]]],
    "starts without automatic product quantities",
  );
  await page.getByRole("checkbox", { name: "Selecionar Produto", exact: true }).check();
  await page.getByRole("textbox", { name: "Buscar produto no resumo", exact: true }).fill("502");
  await page.getByRole("checkbox", { name: "Selecionar Outro produto", exact: true }).waitFor();
  assert.equal(
    await page.getByRole("checkbox", { name: "Selecionar Produto", exact: true }).count(),
    0,
    "search locates product by VM code across review",
  );
  await page.getByRole("button", { name: "Limpar busca de produto", exact: true }).click();
  assert.equal(
    await page.getByRole("checkbox", { name: "Selecionar Produto", exact: true }).isChecked(),
    true,
    "search preserves product selection",
  );
  await page.getByRole("spinbutton", { name: /Quantidade de Produto/ }).fill("2");
  assert.equal(
    await page.getByRole("checkbox", { name: "Selecionar Outro produto", exact: true }).isChecked(),
    false,
  );
  await page.getByRole("button", { name: "Realizar picklists (1)", exact: true }).click();
  await page.waitForFunction(() => window.__creates.length === 1);
  assert.deepEqual(
    await page.evaluate(() => window.__creates[0].lines.filter((line) => line.quantity > 0)),
    [{ id: 1, quantity: 2 }],
    "only specifically selected product is sent to VM",
  );
  await page.getByRole("heading", { name: "Picklists criadas com sucesso", exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => window.__drafts.length),
    0,
    "successful store removed from both panels",
  );
  await page.getByRole("button", { name: "Criar novos pedidos", exact: true }).click();
  await page.getByRole("dialog", { name: "Adicionar pedidos de picklist", exact: true }).waitFor();
  assert.equal(await page.locator(".vm-batch-queue-item").count(), 0);
  await page.getByRole("button", { name: "Fechar adicionar pedidos", exact: true }).click();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: isolated then route orders, preserved categories, replacement and additional orders, unique search keys, initially closed sections and route retry without another VM creation.",
  );
} finally {
  await browser.close();
  server.close();
}
