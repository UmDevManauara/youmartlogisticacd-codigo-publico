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
  await page.goto(`http://127.0.0.1:${server.address().port}/motorista/instalar.html`);
  await page.setContent(
    '<label>Quantidade<input id="draft" value="7"></label><button id="save">Salvar</button>',
  );
  await page.addScriptTag({ url: `http://127.0.0.1:${server.address().port}/pwa-progress.js` });
  await page.locator("#draft").focus();
  await page.evaluate(() => {
    window.progressResult = window.ymPwaProgress
      .run(
        "Salvando etapa…",
        () =>
          new Promise((resolve, reject) => {
            window.failProgress = () => reject(Error("Falha simulada"));
          }),
      )
      .catch((error) => error.message);
  });
  await page.getByRole("heading", { name: "Salvando etapa…" }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(
    await page.locator("dialog.ym-progress[open]").count(),
    1,
    "in-flight loading cannot be dismissed",
  );
  await page.evaluate(() => window.failProgress());
  assert.equal(await page.evaluate(() => window.progressResult), "Falha simulada");
  assert.equal(
    await page.locator("dialog.ym-progress").count(),
    0,
    "failure always removes the loading barrier",
  );
  assert.equal(await page.locator("#draft").inputValue(), "7");
  assert.equal(
    await page.locator("#draft").evaluate((el) => el === document.activeElement),
    false,
    "closing loading does not reopen the keyboard",
  );
  console.log(
    "PASS: shared mobile loading blocks premature dismissal, cleans up on failure and preserves input without keyboard focus.",
  );
} finally {
  await browser.close();
  server.close();
}
