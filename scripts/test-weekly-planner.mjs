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
    contents: `import React from 'react';import {createRoot} from 'react-dom/client';import {LocalRoutes} from './src/features/routes/local-routes';createRoot(document.getElementById('root')).render(<LocalRoutes/>);`,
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
      name: "local-only-fixture",
      setup(b) {
        b.onResolve({ filter: /^@tanstack\/react-start$/ }, () => ({
          path: "hooks",
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents: "export const useServerFn=fn=>fn;",
          loader: "js",
        }));
        b.onLoad({ filter: /\.functions\.ts$/ }, async (args) => {
          const source = await readFile(args.path, "utf8");
          const names = [
            ...source.matchAll(/export\s+(?:async\s+)?(?:const|function)\s+(\w+)/g),
          ].map((m) => m[1]);
          return {
            contents: names
              .map(
                (n) =>
                  `export async function ${n}(input){return window.__plannerCall('${n}',input);}`,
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
  const page = await browser.newPage({ acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__calls = [];
    const stores = [
      {
        id: "00000000-0000-4000-8000-000000000001",
        nome: "Youmart CD",
        endereco: "Avenida de teste",
        latitude: -3.098,
        longitude: -60.013,
      },
      {
        id: "00000000-0000-4000-8000-000000000002",
        nome: "Loja Local B",
        endereco: "Rua de teste",
        latitude: -3.11,
        longitude: -60.02,
      },
    ];
    window.__plans = {
      caminhao: {
        members: [{ id: "driver", nome: "Motorista Local", placa: "ABC1D23", ativo: true }],
        stores,
        routes: [],
        published: [],
      },
      repositor: {
        members: [{ id: "rep", nome: "Repositor Local", placa: "", ativo: true }],
        stores,
        routes: [],
        published: [],
      },
    };
    window.__plannerCall = async (name, input) => {
      const p = input?.data;
      window.__calls.push({ name, data: p });
      if (name === "listarPlanejamento") return structuredClone(window.__plans[p.type]);
      if (name === "salvarDiaPlanejamento") {
        const data = window.__plans[p.type];
        let r = data.routes.find((r) => r.responsavel_id === p.memberId);
        if (!r) {
          r = {
            id: "route-" + p.type,
            tipo: p.type,
            responsavel_id: p.memberId,
            semana_inicio: p.week,
            revisao: 0,
            stops: [],
          };
          data.routes.push(r);
        }
        r.stops = r.stops.filter((s) => s.dia_semana !== p.day);
        r.stops.push(
          ...p.stops.map((s, i) => ({
            id: "stop-" + s.storeId,
            route_id: r.id,
            store_id: s.storeId,
            dia_semana: p.day,
            ordem: i + 1,
            status: "pendente",
            tipo_servico: s.service,
            hora_checkin: null,
            hora_checkout: null,
          })),
        );
        r.revisao++;
        return { routeId: r.id };
      }
      if (name === "copiarSemanaPlanejamento") return { count: 2 };
      if (name === "publicarDiaPlanejamento") return { sessionId: "daily" };
      throw Error("Unexpected call " + name);
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByRole("button", { name: "Abrir todos", exact: true }).click();
  await page.getByRole("button", { name: "Editar Motorista Local Segunda", exact: true }).waitFor();
  await page.getByRole("tab", { name: "Repositores", exact: true }).click();
  await page.getByRole("button", { name: "Fechar todos", exact: true }).click();
  assert.equal(
    await page.getByRole("button", { name: "Editar Repositor Local Terça", exact: true }).count(),
    0,
  );
  await page.getByRole("button", { name: "Abrir todos", exact: true }).click();
  await page.getByRole("button", { name: "Editar Repositor Local Terça", exact: true }).click();
  await page.getByRole("button").filter({ hasText: "+ Youmart CD" }).click();
  await page.getByRole("button").filter({ hasText: "+ Loja Local B" }).click();
  await page.getByRole("combobox", { name: "Serviço em Youmart CD" }).selectOption("visita");
  await page.getByRole("button", { name: "Subir Loja Local B", exact: true }).click();
  await page.getByRole("button", { name: "Salvar programação", exact: true }).click();
  await page.getByRole("button", { name: "Editar Repositor Local Terça", exact: true }).waitFor();
  const save = await page.evaluate(
    () => window.__calls.find((c) => c.name === "salvarDiaPlanejamento").data,
  );
  assert.equal(save.type, "repositor");
  assert.equal(save.day, 2);
  assert.deepEqual(
    save.stops.map((s) => s.service),
    ["abastecimento", "visita"],
  );
  await page.getByRole("combobox", { name: "Visualização do planejamento" }).selectOption("dia");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar imagem", exact: true }).nth(1).click();
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /^rotas-repositor-.*\.png$/);
  await page.getByRole("button", { name: "Copiar semana anterior", exact: true }).first().click();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await page.waitForFunction(() =>
    window.__calls.some((c) => c.name === "copiarSemanaPlanejamento"),
  );
  await page.getByRole("tab", { name: "Caminhão", exact: true }).click();
  await page.getByRole("button", { name: "Abrir todos", exact: true }).click();
  await page.getByRole("button", { name: "Editar Motorista Local Segunda", exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: truck/repositor tabs, weekly/day views, local store ordering, service types, save, copy confirmation and PNG export.",
  );
} finally {
  await browser.close();
  server.close();
}
