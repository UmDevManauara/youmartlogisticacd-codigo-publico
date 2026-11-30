import { writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
import renderer from "../emissor-electron/src/box-label.cjs";
// Export only: never queues or sends a print job.
const [
  store = "Reserva das Praias",
  code = "MODELO-000001",
  output = ".local/etiqueta-caixa-100x50",
] = process.argv.slice(2);
const label = renderer.renderBoxLabel(store, code);
await mkdir(resolve(output, ".."), { recursive: true });
const html = `<!doctype html><meta charset="utf-8"><style>@page{size:100mm 50mm;margin:0}html,body{margin:0;background:white}svg{display:block;width:800px;height:400px}@media print{svg{width:100mm;height:50mm}}</style>${label.svg}`;
await writeFile(output + ".html", html, "utf8");
await writeFile(output + ".zpl", label.zpl, "ascii");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 800, height: 400 },
    deviceScaleFactor: 1,
  });
  await page.setContent(html);
  await page.screenshot({ path: output + ".png" });
} finally {
  await browser.close();
}
console.log(
  JSON.stringify({
    preview: output + ".png",
    template: output + ".html",
    zpl: output + ".zpl",
    size: label.size,
    qr: code,
    printed: false,
  }),
);
