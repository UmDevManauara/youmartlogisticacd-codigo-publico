import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const require = createRequire(resolve("pwa-repositor/package.json"));
const { build } = require("esbuild");
const bundle = await build({
  stdin: {
    contents: `import React from 'react';import{createRoot}from'react-dom/client';import Management from './src/features/picklist-cd/cd-management';createRoot(document.getElementById('root')).render(<Management view={new URLSearchParams(location.search).get('view')||'separacao'}/>);`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  outdir: ".local/modal-test",
  format: "esm",
  platform: "browser",
  jsx: "automatic",
  alias: { "@": resolve("src") },
  plugins: [
    {
      name: "fixtures",
      setup(b) {
        b.onResolve({ filter: /^@tanstack\/react-start$/ }, () => ({
          path: "start",
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: "export const useServerFn=fn=>fn;",
        }));
        b.onLoad({ filter: /cd-api\.ts$/ }, () => ({
          contents: "export const cdCall=(path,body)=>window.__api(path,body);",
          loader: "js",
        }));
        b.onLoad({ filter: /geral-auth\.ts$/ }, () => ({
          contents:
            "export const geralAuth=()=>({auth:{getSession:async()=>({data:{session:null}})}});",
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
const js = bundle.outputFiles.find((f) => f.path.endsWith(".js")).text,
  css = bundle.outputFiles.find((f) => f.path.endsWith(".css"))?.text || "";
const server = createServer((req, res) => {
  res.setHeader(
    "Content-Type",
    req.url === "/app.js" ? "text/javascript" : req.url === "/app.css" ? "text/css" : "text/html",
  );
  res.end(
    req.url.startsWith("/separacao/")
      ? "<p>Etiqueta de teste</p>"
      : req.url === "/app.js"
        ? js
        : req.url === "/app.css"
          ? css
          : '<meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{font-family:system-ui;margin:16px}.sr-only{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip:rect(0,0,0,0)}button{font:inherit} [hidden]{display:none!important}</style><link rel="stylesheet" href="/app.css"><div id="root"></div><script type="module" src="/app.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 } }),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(
      new Date(),
    );
    window.__calls = [];
    window.__op = {
      id: "operation",
      vm_id: 6027016,
      local_id: "182548",
      data_rota: "2026-10-26",
      rota_data: today,
      rota: "Rota Matheus",
      rota_local_sessao: "old",
      liberada: true,
      etapa: location.search.includes("abastecimento") ? "conferindo" : "estoque_pronto",
      revisao: 13,
      criado_em: "2026-10-26T12:00:00Z",
      pronto_em: "2026-10-26T13:00:00Z",
      dados: {
        store: "Youmart CD",
        storeId: 182548,
        status: "separated",
        ownerName: "Matheus",
        products: [{ id: "p", name: "Palitos de dente", requested: 3, category: "Mercearia" }],
        entries: { p: { quantity: 2, confirmed: true } },
        boxes: [
          { id: "box", code: "YC-000001", status: "closed", items: { p: 2 }, closedBy: "Matheus" },
        ],
        packs: [],
        vmSync: { status: "confirmed", vmState: "separated" },
        ...(location.search.includes("abastecimento") ? { storeCheck: { entries: { p: 1 } } } : {}),
      },
    };
    window.__issues = [];
    window.__api = async (path, body) => {
      window.__calls.push({ path, body });
      if (path.startsWith("operations")) return { operations: [window.__op] };
      if (path === "devices") return { devices: [{ id: "device", ativo: true }] };
      if (path.startsWith("history")) return { events: [], nextCursor: null };
      if (path === "command") {
        if (body.action === "concluir-abastecimento") window.__op.etapa = "abastecido";
        return { pick: { revision: 14 } };
      }
      if (path === "sync") return { ok: true };
      throw Error("Unexpected API: " + path);
    };
    window.__fn = async (name, input) => {
      window.__calls.push({ name, input });
      if (name === "listarOcorrencias") return { occurrences: window.__issues };
      if (name === "listarRotasLocais")
        return [
          {
            id: "new",
            summary: { trajeto_iniciado: false, encerramento: null },
            route: {
              date: today,
              title: "Nova rota",
              driver: { name: "Motorista", plate: "TEST" },
              stops: [{ status: "pendente", vmLocationIds: [182548] }],
            },
          },
        ];
      if (name === "vincularSeparacaoRotaLocal") {
        window.__op.rota_local_sessao = "new";
        window.__op.rota = "Nova rota";
        return {};
      }
      if (name === "criarOcorrenciaGestor") {
        window.__issues = [
          {
            id: "issue",
            operacao_id: "operation",
            tipo: "outro",
            status: "aberta",
            motivo: input.data.reason,
          },
        ];
        return {};
      }
      throw Error("Unexpected function: " + name);
    };
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  await page.goto(origin);
  await page.locator(".cd-card").click();
  const dialog = page.getByRole("dialog", { name: "Youmart CD", exact: true });
  await dialog.getByRole("button", { name: "Caixas e etiquetas", exact: true }).waitFor();
  assert.equal(await dialog.locator(".cd-product-list").isVisible(), false);
  assert.equal(await dialog.getByLabel("Dia da rota").count(), 0);
  assert.equal(
    await dialog.getByRole("button", { name: "Conferir sincronização VM", exact: true }).count(),
    0,
  );
  assert.equal(await dialog.getByText(/A rota, a chegada/).count(), 0);
  await mkdir(".local", { recursive: true });
  await page.screenshot({ path: ".local/merchandise-summary.png" });
  await dialog.getByRole("button", { name: /produto.*com falta/ }).click();
  await dialog.getByText("Faltam 1", { exact: true }).waitFor();
  const back = () => dialog.getByRole("button", { name: "Voltar", exact: true }).click();
  const menu = async (name) => {
    await dialog.getByRole("button", { name: "Mais opções da mercadoria" }).click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  await back();
  await dialog.getByRole("button", { name: "Ver produtos", exact: true }).click();
  assert.match(await dialog.locator(".cd-product-list").innerText(), /3 solicitados/);
  assert.equal(await dialog.locator(".cd-product-list input").count(), 0);
  await back();
  await dialog.getByRole("button", { name: "Caixas e etiquetas", exact: true }).click();
  await dialog.getByRole("button", { name: /YC-000001/ }).click();
  await dialog.getByRole("button", { name: "Reimprimir etiqueta" }).waitFor();
  assert.match(
    await dialog.getByLabel("Conteúdo da caixa YC-000001").innerText(),
    /Palitos de dente/,
  );
  await back();
  await menu("Registrar ocorrência");
  assert.equal(await page.getByRole("dialog").count(), 1, "occurrence stays in the same modal");
  await dialog.locator('textarea[name="reason"]').fill("Embalagem com sinal de umidade");
  await back();
  await menu("Registrar ocorrência");
  assert.equal(
    await dialog.locator('textarea[name="reason"]').inputValue(),
    "Embalagem com sinal de umidade",
  );
  await dialog.getByRole("button", { name: "Registrar", exact: true }).click();
  await dialog.getByRole("button", { name: "Caixas e etiquetas", exact: true }).waitFor();
  assert.equal(
    await page.evaluate(
      () => window.__calls.filter((c) => c.name === "criarOcorrenciaGestor").length,
    ),
    1,
  );
  await menu("Reprogramar rota");
  await dialog.getByLabel("Rota disponível").selectOption("new");
  await dialog.getByRole("button", { name: "Confirmar reprogramação" }).click();
  await dialog.getByRole("button", { name: "Caixas e etiquetas", exact: true }).waitFor();
  assert.equal(await dialog.getByLabel("Dia da rota").count(), 0, "route form closes after save");
  await menu("Conferir sincronização VM");
  assert.equal(
    await page.evaluate(() => window.__calls.filter((c) => c.path === "sync").length),
    0,
    "opening details does not mutate VM",
  );
  await dialog.getByRole("button", { name: "Conferir sincronização VM", exact: true }).click();
  assert.equal(
    await page.evaluate(() => window.__calls.filter((c) => c.path === "sync").length),
    1,
  );
  await back();
  await menu("Histórico");
  await dialog.getByText("Nenhum evento registrado.", { exact: true }).waitFor();
  await back();
  await dialog.getByRole("button", { name: "Informações da operação" }).click();
  await dialog.getByText(/A rota, a chegada/).waitFor();
  await back();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth > el.clientWidth),
    false,
    "no mobile overflow",
  );
  await page.screenshot({ path: ".local/merchandise-summary-mobile.png" });
  await dialog.getByRole("button", { name: "Fechar", exact: true }).click();
  await page.evaluate(() => {
    window.__op.vm_estado = { status: "applied", checkedAt: new Date().toISOString() };
  });
  await page.getByRole("button", { name: "Atualizar", exact: true }).click();
  await page.locator(".cd-card-vm-external").waitFor();
  await page.getByText("Aplicado diretamente pelo VM", { exact: true }).waitFor();
  await page.locator(".cd-card-vm-external").click();
  await dialog.getByRole("button", { name: "Caixas e etiquetas", exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Mais opções da mercadoria" }).click();
  assert.equal(
    await page.getByRole("menuitem", { name: "Reprogramar rota", exact: true }).count(),
    0,
  );
  await page.getByRole("menuitem", { name: "Conferir sincronização VM", exact: true }).click();
  assert.equal(
    await dialog
      .getByRole("button", { name: "Conferir sincronização VM", exact: true })
      .isDisabled(),
    true,
  );
  assert.equal(
    await page.evaluate(() => window.__op.etapa),
    "estoque_pronto",
    "external application does not complete physical journey",
  );
  await back();
  await dialog.getByRole("button", { name: "Caixas e etiquetas", exact: true }).click();
  await dialog.getByRole("button", { name: /YC-000001/ }).waitFor();
  await page.goto(origin + "/?view=abastecimento");
  await page.locator(".cd-card").click();
  await page.getByRole("button", { name: "Conferência dos produtos", exact: true }).click();
  await page.locator(".cd-store-check-row.has-difference").waitFor();
  await page.getByRole("button", { name: "Concluir abastecimento", exact: true }).click();
  await page.waitForFunction(() =>
    window.__calls.some((c) => c.path === "command" && c.body.action === "concluir-abastecimento"),
  );
  await page.waitForFunction(() => !document.querySelector('[aria-label="Fechar"]').disabled);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Caixas e etiquetas", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("dialog").count(), 0, "Escape returns to summary, then closes");
  assert.notEqual(
    await page.evaluate(() => document.body.style.overflow),
    "hidden",
    "page scroll restored",
  );
  await page.goto(origin + "/?view=historico");
  await page.getByRole("heading", { name: "Histórico de Mercadoria", exact: true }).waitFor();
  assert.equal(await page.locator(".cd-history-row").count(), 0, "open orders are not archived");
  await page.evaluate(() => {
    window.__op.vm_estado = {
      status: "applied",
      checkedAt: new Date().toISOString(),
      identifiedAt: "2026-10-27T18:37:44Z",
    };
  });
  await page.getByRole("button", { name: "Atualizar", exact: true }).click();
  await page.locator(".cd-history-row").waitFor();
  await page.getByLabel("Forma de aplicação", { exact: true }).selectOption("app");
  assert.equal(
    await page.locator(".cd-history-row").count(),
    0,
    "VM application is not falsely attributed to the app",
  );
  await page.getByRole("button", { name: "Limpar filtros", exact: true }).click();
  await page.getByLabel("Situação", { exact: true }).selectOption("cancelled");
  assert.equal(await page.locator(".cd-history-row").count(), 0);
  await page.getByRole("button", { name: "Limpar filtros", exact: true }).click();
  await page.locator(".cd-history-row").click();
  await page
    .getByText("Não informado pelo VM / sem registro de criação no Logística", { exact: true })
    .waitFor();
  assert.ok(
    await page.locator(".cd-history-difference").count(),
    "differences highlighted in product rows",
  );
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth > el.clientWidth),
    false,
    "history fits mobile dialog",
  );
  await page.screenshot({ path: ".local/merchandise-history-mobile.png" });
  await page.setViewportSize({ width: 1300, height: 900 });
  await page.screenshot({ path: ".local/merchandise-history-details.png" });
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  await page.evaluate(() => {
    window.__op.vm_estado.status = "cancelled";
  });
  await page.getByRole("button", { name: "Atualizar", exact: true }).click();
  await page.locator(".cd-history-row").getByText(/Cancelado/).waitFor();
  await page.screenshot({ path: ".local/merchandise-history-list.png" });
  assert.deepEqual(errors, []);
  console.log(
    "PASS: clean summary, shortages, read-only products, boxes/reprint access, single-modal occurrence with preserved draft, route refresh, explicit VM sync, history, mobile layout and replenishment differences/action.",
  );
} finally {
  await browser.close();
  server.close();
}
