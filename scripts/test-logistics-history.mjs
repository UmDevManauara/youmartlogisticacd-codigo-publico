import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const require = createRequire(resolve("pwa-repositor/package.json")),
  { build } = require("esbuild");
const bundle = await build({
  stdin: {
    contents:
      "import React from 'react';import{createRoot}from'react-dom/client';import{LogisticsHistory}from'./src/features/operational-errors/logistics-history';createRoot(document.getElementById('root')).render(<LogisticsHistory/>);",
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
        b.onLoad({ filter: /\.functions\.ts$/ }, async (a) => ({
          contents: [
            ...(await readFile(a.path, "utf8")).matchAll(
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
        : '<link rel="stylesheet" href="/app.css"><div id="root" style="padding:24px"></div><script type="module" src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const position = {
      latitude: -3.1,
      longitude: -60.2,
      accuracy: 12,
      capturedAt: "2026-11-05T16:48:00Z",
    };
    const base = {
      operationId: "op",
      store: "Acácias Dois 2",
      route: "Rota Matheus · 05/11",
      picklist: 8000000000010,
      actor: "Matheus",
      simulation: true,
      occurrence: false,
      state: "registrado",
      summary: "",
      box: "",
      date: "2026-11-05T16:48:00Z",
      position: null,
    };
    const rows = [
      {
        ...base,
        id: "created",
        source: "created",
        tab: "picklist",
        action: "picklist-created",
        title: "Picklist criada",
      },
      {
        ...base,
        id: "close",
        source: "operation",
        tab: "separacao",
        action: "close-box",
        title: "Caixa fechada",
      },
      {
        ...base,
        id: "deliver",
        source: "driver",
        tab: "caminhao",
        action: "deliver",
        title: "Entrega finalizada",
        position,
      },
      {
        ...base,
        id: "incident",
        source: "occurrence",
        tab: "caminhao",
        action: "entrega_frustrada",
        title: "Entrega sem sucesso",
        occurrence: true,
        state: "aberta",
        summary: "Faltou a caixa AD-2",
      },
      {
        ...base,
        id: "supply",
        source: "supply",
        tab: "abastecimento",
        action: "vm-aplicado",
        title: "Abastecimento confirmado",
        late: true,
        plannedDate: "2026-11-04",
      },
    ];
    window.__fn = async (name, { data }) => {
      if (name === "listarRotasLocais") return [];
      if (name === "listarCaixasPendentes")
        return {
          rows: [
            {
              id: "pending",
              codigo: "AD-2",
              estado: "aguardando_gestao",
              found: { nome: "Loja onde foi encontrada" },
              destination: { nome: "Acácias Dois 2" },
              occurrence: { motivo: "Caixa de outra loja", position },
            },
          ],
          total: 1,
        };
      if (name === "encaminharCaixaPendente") {
        window.__forwarded = data;
        return { ok: true };
      }
      if (name === "listarHistoricoLogistica") {
        const filtered = rows.filter((r) => !data.incidentsOnly || r.occurrence);
        const tab = filtered.filter((r) => r.tab === data.tab);
        return {
          rows: tab,
          total: tab.length,
          counts: Object.fromEntries(
            ["picklist", "separacao", "caminhao", "abastecimento"].map((t) => [
              t,
              filtered.filter((r) => r.tab === t).length,
            ]),
          ),
        };
      }
      if (name === "detalharHistoricoLogistica")
        return {
          selected: rows.find((r) => r.id === data.id),
          completionPosition: data.id === "supply" ? position : null,
          facts: [
            {
              label: "Motivo",
              value: data.id === "incident" ? "Faltou a caixa AD-2" : "Ação confirmada",
            },
          ],
          products: [{ name: "Produto", requested: 5, separated: 5 }],
          boxes: [{ code: "AD-1", units: 5, status: "closed" }],
          timeline: rows,
          timelineTotal: rows.length,
        };
      throw Error(name);
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole("heading", { name: "Histórico", exact: true }).waitFor();
  assert.equal(await page.getByRole("tab").count(), 5);
  await page.getByRole("tab", { name: /Caminhão/ }).click();
  await page.getByText("Ocorrência · Aberta", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Acácias Dois 2", exact: true }).first().click();
  await page.getByRole("heading", { name: "Entrega finalizada", exact: true }).waitFor();
  const map = page.getByRole("link", { name: /Abrir localização no mapa/ });
  assert.equal(await map.getAttribute("href"), "https://www.google.com/maps?q=-3.1,-60.2");
  await page.getByText("Linha do tempo da mercadoria", { exact: true }).waitFor();
  await page.screenshot({ path: ".local/logistics-history-detail.png", fullPage: true });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Acácias Dois 2", exact: true }).nth(1).click();
  await page.getByRole("heading", { name: "Entrega sem sucesso", exact: true }).waitFor();
  await page.getByText("Localização não registrada nesta ação.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("link", { name: /Abrir localização/ }).count(), 0);
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: /Abastecimento/ }).click();
  await page.getByText("Concluído após o dia previsto", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Acácias Dois 2", exact: true }).click();
  await page
    .getByText("Localização capturada na solicitação desta finalização.", { exact: true })
    .waitFor();
  assert.equal(await page.getByRole("link", { name: /Abrir localização/ }).count(), 1);
  await page.keyboard.press("Escape");
  await page.getByRole("checkbox", { name: "Só ocorrências / divergências" }).check();
  await page.getByText("Nenhum evento neste filtro.", { exact: true }).waitFor();
  await page.getByRole("tab", { name: /Caminhão/ }).click();
  await page.getByText("Ocorrência · Aberta", { exact: true }).waitFor();
  await page.screenshot({ path: ".local/logistics-history-list.png", fullPage: true });
  await page.getByRole("tab", { name: "Caixas com pendências", exact: true }).click();
  await page.getByRole("button", { name: "AD-2", exact: true }).click();
  await page.getByRole("heading", { name: "Caixa AD-2", exact: true }).waitFor();
  await page.getByRole("link", { name: /Ver localização registrada/ }).waitFor();
  await page.getByLabel("Orientação / motivo").fill("Programar recolhimento desta caixa");
  await page.getByRole("button", { name: "Registrar encaminhamento", exact: true }).click();
  assert.equal(await page.evaluate(() => window.__forwarded.action), "recoleta");
  assert.deepEqual(errors, []);
  console.log(
    "PASS: four compact history tabs, incident chips, event details, timeline, recorded GPS, missing GPS and replenishment completion location.",
  );
} finally {
  await browser.close();
  server.close();
}
