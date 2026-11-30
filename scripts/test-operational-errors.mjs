import { createServer } from "node:http";
import { readFile, readdir, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const require = createRequire(resolve("pwa-repositor/package.json")),
  { build } = require("esbuild");
const built = await build({
  stdin: {
    contents:
      "import React from 'react';import{createRoot}from'react-dom/client';import{OperationalErrors}from'./src/features/operational-errors/operational-errors';createRoot(document.getElementById('root')).render(<OperationalErrors/>);",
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
        b.onLoad({ filter: /operational-errors\.functions\.ts$/ }, () => ({
          contents:
            "export const listarErrosOperacionais=x=>window.__fn('list',x);export const detalharErroOperacional=x=>window.__fn('detail',x);export const analisarErroOperacional=x=>window.__fn('save',x);",
          loader: "js",
        }));
      },
    },
  ],
});
const cssFiles = (await readdir(".output/public/assets")).filter((f) => f.endsWith(".css"));
const css = (
  await Promise.all(cssFiles.map((f) => readFile(".output/public/assets/" + f, "utf8")))
).join("\n");
const server = createServer((req, res) => {
  res.setHeader(
    "Content-Type",
    req.url === "/app.js" ? "text/javascript" : req.url === "/app.css" ? "text/css" : "text/html",
  );
  res.end(
    req.url === "/app.js"
      ? built.outputFiles[0].text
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
  await page.addInitScript(() => {
    const base = {
      operacao_id: "operation",
      codigo: "YC-000001",
      linha_id: "1",
      vm_id: 6055419,
      local_nome: "Youmart CD",
      produto_nome: "Palitos",
      produto_id: 5813703,
      enviado: 2,
      conferido_inicial: 1,
      conferido_atual: 1,
      detectado_por: "person",
      separador_id: "person",
      estado: "pendente",
      causa: "nao_apurada",
      responsavel_id: null,
      motivo: null,
      criado_em: "2026-11-03T12:00:00Z",
      atualizado_em: "2026-11-03T12:00:00Z",
      conferente: "Repositor",
      separador: "Separador",
      responsavel: "Não atribuído",
      vm_estado: "confirmado",
    };
    const rows = [
      { ...base, id: "sep", origem: "separacao", codigo: "" },
      { ...base, id: "supply", origem: "abastecimento_visita" },
    ];
    window.__saves = [];
    window.__fn = async (name, { data }) => {
      if (name === "list") {
        const filtered = rows.filter((r) => data.origin === "all" || r.origem === data.origin);
        return {
          summary: {
            total: filtered.length,
            separacao: filtered.filter((r) => r.origem === "separacao").length,
            abastecimento: filtered.filter((r) => r.origem !== "separacao").length,
            pendentes: filtered.filter((r) => r.estado !== "resolvido").length,
            faltas: filtered.length,
            sobras: 0,
            corrigidos: 0,
          },
          rows: filtered,
          total: filtered.length,
          page: 0,
          ranking: {
            stores: [{ name: "Youmart CD", count: filtered.length, units: filtered.length }],
            products: [{ name: "Palitos", count: filtered.length, units: filtered.length }],
            people: [{ name: "Repositor", count: filtered.length, units: filtered.length }],
          },
        };
      }
      if (name === "detail")
        return {
          error: rows.find((r) => r.id === data.id),
          events: [
            {
              id: "event",
              nome_ator: "Repositor",
              acao: "diferenca_confirmada",
              dados: { conferido: 1 },
              criado_em: base.criado_em,
            },
          ],
          application: { estado: "confirmado", erro: null },
          members: [{ user_id: "person", nome: "Repositor", perfil: "repositor" }],
        };
      if (name === "save") {
        window.__saves.push(data);
        Object.assign(
          rows.find((r) => r.id === data.id),
          {
            estado: data.state,
            causa: data.cause,
            responsavel_id: data.responsible,
            motivo: data.reason,
          },
        );
        return { ok: true };
      }
      throw Error(name);
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole("button", { name: /Histórico da separação/ }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: "Histórico da separação", exact: true }).waitFor();
  assert.equal(await dialog.locator("tbody tr").count(), 1);
  await dialog.getByRole("button", { name: "Youmart CD", exact: true }).click();
  await dialog.getByRole("heading", { name: "Análise do gestor", exact: true }).waitFor();
  await dialog.getByLabel("Estado", { exact: true }).selectOption("em_analise");
  await dialog.getByLabel("Causa", { exact: true }).selectOption("falta_estoque");
  assert.equal(
    await dialog.getByLabel("Responsável pelo erro", { exact: true }).inputValue(),
    "",
    "detector is not automatically blamed",
  );
  await dialog
    .getByLabel("Justificativa", { exact: true })
    .fill("Faltou saldo no estoque central.");
  await dialog.getByRole("button", { name: "Salvar análise", exact: true }).click();
  await page.waitForFunction(() => window.__saves.length === 1);
  assert.equal(await page.evaluate(() => window.__saves[0].responsible), null);
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("button")).some(
      (b) => b.textContent === "Salvar análise" && !b.disabled,
    ),
  );
  await mkdir(".local", { recursive: true });
  await page.screenshot({ path: ".local/operational-error-detail.png", animations: "disabled" });
  await dialog.getByRole("button", { name: "Voltar ao histórico", exact: true }).click();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /Histórico do abastecimento e visitas/ }).click();
  dialog = page.getByRole("dialog");
  await dialog
    .getByRole("heading", { name: "Histórico do abastecimento e visitas", exact: true })
    .waitFor();
  await dialog.getByText("YC-000001 · Repositor", { exact: false }).waitFor();
  assert.equal(await dialog.locator("tbody tr").count(), 1);
  await page.screenshot({
    path: ".local/operational-errors-supply-history.png",
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.screenshot({ path: ".local/operational-errors-overview.png", animations: "disabled" });
  assert.deepEqual(errors, []);
  console.log(
    "PASS: two source histories, divergence details, explicit cause/responsibility and manager analysis without stock mutation.",
  );
} finally {
  await browser.close();
  server.close();
}
