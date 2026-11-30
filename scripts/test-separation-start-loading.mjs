import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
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
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let releaseStart,
    calls = 0;
  const pick = {
    id: "loading-fixture",
    operationId: "00000000-0000-4000-8000-000000000045",
    revision: 1,
    store: "Youmart CD",
    machine: "Youmart CD",
    route: "Rota de teste",
    category: "Mercearia",
    createdAt: new Date().toISOString(),
    status: "pending",
    products: [
      {
        id: "product",
        name: "Produto de teste",
        requested: 2,
        category: "Mercearia",
        barcodes: [],
      },
    ],
    entries: {},
    boxes: [],
    packs: [],
    ownerId: null,
    vmSync: { status: "confirmed", vmState: "pending" },
  };
  await page.route("**/api/pwa/**", async (route) => {
    const path = new URL(route.request().url()).pathname.split("/").at(-1);
    if (path === "events") return route.abort();
    if (path === "command") {
      calls++;
      await new Promise((resolve) => {
        releaseStart = resolve;
      });
      if (route.request().postDataJSON().action === "open-box")
        pick.boxes = [
          {
            id: route.request().postDataJSON().command.boxId,
            code: "YC-TEST",
            number: 1,
            status: "open",
            items: {},
            openedAt: new Date().toISOString(),
          },
        ];
      Object.assign(pick, {
        status: "in_separation",
        ownerId: "loading-user",
        revision: pick.revision + 1,
      });
      return route.fulfill({ json: { pick } });
    }
    const json =
      path === "me"
        ? { user: { id: "loading-user", name: "Operador de teste", role: "separador" } }
        : path === "device"
          ? { device: { id: "device-fixture", nome: "Fixture", ativo: true } }
          : path === "operations"
            ? { state: { version: 1, picks: [pick] } }
            : {};
    return route.fulfill({ json });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/separacao/index.html`);
  await page.getByRole("button", { name: "Separar", exact: true }).click();
  await page.getByRole("heading", { name: "Iniciando separação…", exact: true }).waitFor();
  assert.equal(await page.getByRole("dialog").count(), 1);
  assert.equal(
    await page.getByRole("button", { name: /Criar caixa/ }).count(),
    0,
    "store only opens after start is confirmed",
  );
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".starting-separation").isVisible(), true);
  assert.equal(
    await page.evaluate(() => document.activeElement?.matches("input,textarea,select")),
    false,
  );
  await page.screenshot({ path: ".local/separation-start-loading.png" });
  while (!releaseStart) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(await page.locator(".sync-cloud-spinner").count(), 1, "cloud shows save in progress");
  assert.equal(calls, 1, "only one start command is submitted");
  releaseStart();
  await page.locator(".starting-separation").waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Criar caixa/ }).waitFor();
  releaseStart = null;
  await page.getByRole("button", { name: /Criar caixa/ }).click();
  await page.getByRole("heading", { name: "Abrindo caixa…", exact: true }).waitFor();
  while (!releaseStart) await new Promise((resolve) => setTimeout(resolve, 10));
  releaseStart();
  await page.locator(".starting-separation").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Fechar caixa", exact: true }).waitFor();
  assert.equal(calls, 2, "opening a box sends one command and shows its own loading state");
  await page.getByLabel("Sincronização: Sincronizado", { exact: true }).waitFor();
  assert.equal(await page.locator(".connection-strip").count(), 0, "no extra synchronization bar");
  assert.equal(await page.locator(".vm-state").count(), 0, "no simulation banner");
  assert.equal(await page.locator(".packing-header-actions .sync-cloud").count(), 1, "cloud is in the fixed header");
  await page.getByLabel("Sincronização: Sincronizado", { exact: true }).click();
  await page.getByRole("button", { name: "Atualizar operação", exact: true }).waitFor();
  await page.getByLabel("Sincronização: Sincronizado", { exact: true }).click();
  await page.context().setOffline(true);
  await page.getByLabel("Sincronização: Offline · rascunho neste aparelho", { exact: true }).waitFor();
  await page.context().setOffline(false);
  await page.getByLabel("Sincronização: Sincronizado", { exact: true }).waitFor();
  await page.screenshot({ path: ".local/separation-compact-cloud-header.png", animations: "disabled" });
  assert.deepEqual(errors, []);
  console.log(
    "PASS: start shows immediate full-screen loading, blocks premature navigation, preserves mobile focus and opens store after server confirmation.",
  );
} finally {
  await browser.close();
  server.close();
}
