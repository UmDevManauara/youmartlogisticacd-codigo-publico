import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, extname } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const root = resolve("public");
const server = createServer(async (req, res) => {
  try {
    const file = resolve(root, "." + new URL(req.url, "http://fixture").pathname);
    if (!file.startsWith(root + "\\") && !file.startsWith(root + "/")) throw Error();
    res.setHeader(
      "Content-Type",
      { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" }[extname(file)] ||
        "application/octet-stream",
    );
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      serviceWorkers: "block",
    }),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let printCalls = 0,
    processed = false;
  await page.route("**/api/pwa/**", async (route) => {
    const path = new URL(route.request().url()).pathname.split("/").at(-1);
    if (path === "print") {
      printCalls++;
      return route.fulfill({ json: { jobId: "fixture-job" } });
    }
    if (path === "status")
      return route.fulfill({ json: { status: processed ? "impresso" : "pendente" } });
    return route.fulfill({ json: {} });
  });
  const url = `http://127.0.0.1:${server.address().port}/separacao/index.html?demo=1`;
  await page.goto(url);
  await page.getByLabel("Buscar picklist").waitFor();
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("youmart-vmstock-emulator-v1", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("state");
      r.onsuccess = () => resolve(r.result);
      r.onerror = reject;
    });
    const now = new Date().toISOString();
    const pick = {
      id: "fixture",
      operationId: "00000000-0000-4000-8000-000000000001",
      storeId: 999,
      store: "Loja Fixture",
      machine: "Loja Fixture",
      route: "Teste",
      category: "Teste",
      createdAt: now,
      startedAt: now,
      status: "in_separation",
      products: [
        { id: "a", name: "Produto pendente", category: "Teste", requested: 1, barcodes: ["7891"] },
        { id: "b", name: "Produto separado", category: "Teste", requested: 2, barcodes: ["7892"] },
      ],
      entries: { b: { quantity: 2, by: "Fixture", at: now, confirmed: true } },
      boxes: [
        { id: "box", number: 1, code: "FX-000001", status: "open", openedAt: now, items: { b: 2 } },
      ],
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction("state", "readwrite");
      tx.objectStore("state").put({ version: 1, picks: [pick] }, "current");
      tx.oncomplete = resolve;
      tx.onerror = reject;
    });
    db.close();
  });
  await page.reload();
  await page.getByRole("button", { name: /^Em Separação/ }).click();
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByRole("button", { name: "Continuar caixa 1", exact: true }).click();
  await page.getByText("Produto pendente", { exact: true }).waitFor();
  assert.equal(
    await page.getByText("Produto separado", { exact: true }).isVisible(),
    false,
    "packed products belong to their own tab",
  );
  await page.getByRole("tab", { name: /Separados nesta caixa/ }).click();
  await page.getByText("Produto separado", { exact: true }).waitFor();
  assert.equal(await page.getByText("Produto pendente", { exact: true }).isVisible(), false);
  await page.getByRole("tab", { name: /A separar/ }).click();
  await page.getByRole("button", { name: "Separar", exact: true }).click();
  await page.locator(".work-sheet").waitFor();
  assert.equal(
    await page.getByLabel("Quantidade nesta caixa").evaluate((e) => document.activeElement === e),
    false,
  );
  await page.getByRole("button", { name: "Salvar na caixa", exact: true }).click();
  await page.locator(".work-sheet").waitFor({ state: "detached" });
  await page.getByText("Todos os produtos separados", { exact: true }).waitFor();
  await page.getByRole("tab", { name: /Separados nesta caixa/ }).click();
  await page.getByText("Produto pendente", { exact: true }).waitFor();
  await page.getByText("Produto separado", { exact: true }).waitFor();
  assert.equal(await page.locator(".completed-products").count(), 0, "no collapsed product list");
  const header = await page.locator(".packing-workspace .page-bar").boundingBox();
  const footer = await page.locator(".packing-workspace .bottom").boundingBox();
  assert.ok(header.y < 2, "header stays at the top of the phone");
  assert.ok(footer.y + footer.height >= 842, "close box stays at the bottom");
  await page.getByRole("button", { name: "Fechar caixa", exact: true }).waitFor();
  await mkdir(".local", { recursive: true });
  await page.screenshot({ path: ".local/separation-mobile-flow.png", fullPage: true });
  await page.getByRole("button", { name: "Fechar caixa", exact: true }).click();
  await page
    .getByRole("button", { name: "Fechar caixa FX-000001 e gerar etiqueta", exact: true })
    .click();
  await page.getByRole("button", { name: "Imprimir etiqueta", exact: true }).click();
  await page.getByText("Impressão solicitada. Aguardando o computador.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  await page.getByRole("button", { name: "Ver etiqueta da caixa 1", exact: true }).click();
  await page.getByRole("button", { name: "Consultar impressão solicitada", exact: true }).waitFor();
  processed = true;
  await page.getByRole("button", { name: "Consultar impressão solicitada", exact: true }).click();
  await page
    .getByText("Processado pelo computador. Confira a etiqueta impressa e fixe na caixa.", {
      exact: true,
    })
    .waitFor();
  assert.equal(
    printCalls,
    1,
    "consulting an acknowledged pending print does not create a duplicate job",
  );
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  await page.getByRole("button", { name: "Finalizar separação", exact: true }).click();
  await page
    .getByRole("button", { name: "Concluir separação de Loja Fixture", exact: true })
    .click();
  await page
    .getByRole("heading", { name: /Separação/ })
    .first()
    .waitFor();
  assert.deepEqual(errors, []);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  console.log(
    "PASS: separate product tabs, fixed header/footer, full-screen quantity without keyboard, box confirmation, persistent print request and store completion.",
  );
} finally {
  await browser.close();
  server.close();
}
