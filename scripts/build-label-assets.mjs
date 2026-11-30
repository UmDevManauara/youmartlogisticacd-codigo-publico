import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
// Compile the approved artwork and font into portable monochrome printer assets.
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 800, height: 400 },
    deviceScaleFactor: 1,
  });
  const logo =
    "data:image/png;base64," +
    (await readFile("public/separacao/youmart-logo.png")).toString("base64");
  const source = (await readFile("templates/box-label-100x50.html", "utf8"))
    .replace("{{LOGO}}", logo)
    .replace("{{QR}}", logo)
    .replace("{{STORE}}", "")
    .replace("{{CODE}}", "");
  await page.setContent(source);
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((i) => i.decode()));
    document.querySelector(".identity").style.display = "none";
    document.querySelector(".qr").style.display = "none";
  });
  const png = await page.locator("#label").screenshot();
  const assets = await page.evaluate(
    async (data) => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 400;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, 800, 400);
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, 800, 400).data;
      const background = [];
      for (let y = 0; y < 400; y++) {
        let start = -1;
        for (let x = 0; x <= 800; x++) {
          const i = (y * 800 + x) * 4,
            black = x < 800 && pixels[i] + pixels[i + 1] + pixels[i + 2] < 480;
          if (black && start < 0) start = x;
          if (!black && start >= 0) {
            background.push([y, start, x - start]);
            start = -1;
          }
        }
      }
      canvas.width = 110;
      canvas.height = 80;
      ctx.font = "800 52px Arial";
      const glyphs = {};
      const chars = Array.from({ length: 224 }, (_, i) => String.fromCharCode(i + 32));
      chars.push("—", "–", "º", "ª", "…");
      for (const char of chars) {
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, 110, 80);
        ctx.fillStyle = "black";
        ctx.fillText(char, 4, 58);
        const advance = ctx.measureText(char).width,
          p = ctx.getImageData(0, 0, 110, 80).data;
        const runs = [];
        for (let y = 0; y < 80; y++) {
          let start = -1;
          for (let x = 0; x <= 110; x++) {
            const i = (y * 110 + x) * 4,
              black = x < 110 && p[i] + p[i + 1] + p[i + 2] < 480;
            if (black && start < 0) start = x;
            if (!black && start >= 0) {
              runs.push([y - 58, start - 4, x - start]);
              start = -1;
            }
          }
        }
        glyphs[char] = { advance, runs };
      }
      return { background, glyphs };
    },
    "data:image/png;base64," + png.toString("base64"),
  );
  await mkdir("shared", { recursive: true });
  await writeFile("shared/box-label-assets.json", JSON.stringify(assets) + "\n");
  console.log("Compiled approved logo/frame and monochrome font.");
} finally {
  await browser.close();
}
