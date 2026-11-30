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
  page.on("pageerror", (e) => errors.push(e.message));
  let reads = 0;
  await page.route("**/api/pwa/**", async (route) => {
    const path = new URL(route.request().url()).pathname.split("/").at(-1);
    if (path === "events") return route.abort();
    if (path === "operations") {
      reads++;
      await new Promise((r) => setTimeout(r, 150));
    }
    const json =
      path === "me"
        ? { user: { id: "resume-fixture", name: "Fixture", role: "separador" } }
        : path === "device"
          ? { device: { id: "device-fixture", nome: "Fixture", ativo: true } }
          : path === "operations"
            ? { state: { version: 1, picks: [] } }
            : {};
    await route.fulfill({ json });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/separacao/index.html`);
  const search = page.getByLabel("Buscar picklist");
  await search.fill("rascunho da busca");
  const before = reads;
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.locator(".resume-barrier").waitFor();
  await page.locator(".resume-barrier").waitFor({ state: "detached" });
  assert.ok(reads > before, "resume checks server state");
  assert.equal(
    await search.inputValue(),
    "rascunho da busca",
    "resume retains the current screen and input",
  );
  await page.getByLabel("Preferências", { exact: true }).click();
  assert.equal(
    await page.evaluate(() => document.activeElement?.matches("input,textarea,select")),
    false,
    "opening a modal does not focus an input",
  );
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event("controllerchange")));
  assert.equal(
    await page.getByRole("dialog").count(),
    1,
    "a worker update does not reload an active operation",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: separation resume barrier, fresh server read, preserved view/input, no automatic input focus and no reload during active work.",
  );
} finally {
  await browser.close();
  server.close();
}
