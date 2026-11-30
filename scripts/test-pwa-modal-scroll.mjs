import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const browser = await chromium.launch();
try {
  for (const name of ["abastecimento", "motorista"]) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: false,
    });
    const css = await readFile(`public/${name}/style.css`, "utf8");
    await page.setContent(
      `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}body{min-height:4000px}dialog{height:300px}dialog section{height:1400px}</style><main>Background</main><dialog id="one"><section>Scrollable contents</section></dialog><dialog id="two">Second modal</dialog>`,
    );
    await page.addScriptTag({ path: `public/${name}/modal-scroll.js` });
    await page.evaluate(() => scrollTo(0, 550));
    const start = await page.evaluate(() => scrollY);
    await page.evaluate(() => document.querySelector("#one").showModal());
    await page.waitForFunction(() => document.body.style.position === "fixed");
    const anchor = await page.evaluate(() => document.body.style.top);
    assert.equal(anchor, `-${start}px`);
    const rect = await page.locator("#one").boundingBox();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + 100);
    await page.mouse.wheel(0, 350);
    await page.waitForFunction(() => document.querySelector("#one").scrollTop > 0);
    await page.mouse.move(10, 10);
    await page.mouse.wheel(0, 600);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: 15, y: 120 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: 15, y: 30 }],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    assert.equal(
      await page.evaluate(() => document.body.style.top),
      anchor,
      "background anchor held",
    );
    await page.evaluate(() => document.querySelector("#two").showModal());
    await page.evaluate(() => document.querySelector("#two").close());
    assert.equal(
      await page.evaluate(() => document.body.style.position),
      "fixed",
      "stacked dialog keeps lock",
    );
    await page.evaluate(() => document.querySelector("#one").close());
    await page.waitForFunction(() => document.body.style.position === "");
    assert.equal(await page.evaluate(() => scrollY), start, "previous scroll restored");
    await page.close();
  }
  console.log(
    "PASS: native PWA modals block background touch/wheel, keep inner scroll and restore page position with stacked dialogs.",
  );
} finally {
  await browser.close();
}
