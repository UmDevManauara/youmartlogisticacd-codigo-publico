import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const script = await readFile("public/abastecimento/cleaning.js", "utf8");
const html = `<dialog id="sheet"></dialog><script>window.ymPwaProgress={begin:()=>()=>{}};window.sent=[];window.complete=0;window.failUpload=true;window.openSheet=(title,html)=>{sheet.innerHTML='<div class="row"><h2>'+title+'</h2><button class="close">X</button></div>'+html;sheet.querySelector('.close').onclick=()=>sheet.close();if(!sheet.open)sheet.showModal()};window.options={user:{id:'u'},store:{id:'s',name:'Loja',operations:[{id:'op',stage:'conferindo',boxes:[{code:'A-1',checkedAt:'2026-11-26',checkRevision:1}]}]},api:async(path,body)=>{if(body){if(window.failUpload){window.failUpload=false;throw Error('Sem conexão. Fotos preservadas.')}window.sent.push(body);return {id:body.id}}return {photos:[],missing:window.sent.length>=3?[]:['chao','lixo','prateleira']}},openSheet:window.openSheet,sheet:document.querySelector('#sheet'),onComplete:()=>{window.complete++}};</script><script src="/cleaning.js"></script><script>ymSupplyCleaning.start(options)</script>`;
const server = createServer((req, res) => {
  res.setHeader(
    "Content-Type",
    req.url === "/cleaning.js" ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8",
  );
  res.end(req.url === "/cleaning.js" ? script : html);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const capture = async () => {
    const photo = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 50;
      c.getContext("2d").fillRect(0, 0, 50, 50);
      return c.toDataURL("image/png").split(",")[1];
    });
    await page
      .locator("input[type=file]")
      .setInputFiles({
        name: "photo.png",
        mimeType: "image/png",
        buffer: Buffer.from(photo, "base64"),
      });
    await page.waitForFunction(() => !document.querySelector("[data-clean-next]").disabled);
  };
  await page.locator("[data-clean-next]").waitFor();
  assert.equal(await page.locator("[data-clean-next]").isDisabled(), true);
  await capture();
  await page.reload();
  await page.locator(".cleaning-preview").waitFor();
  assert.equal(
    await page.locator("[data-clean-next]").isEnabled(),
    true,
    "draft survives full reload",
  );
  await page.locator("[data-clean-next]").click();
  assert.equal(
    await page.locator("[data-clean-next]").isDisabled(),
    true,
    "each task requires own photo",
  );
  await capture();
  await page.locator("[data-clean-next]").click();
  await capture();
  await page.locator("[data-clean-next]").click();
  await page.getByText("Sem conexão. Fotos preservadas.").waitFor();
  assert.equal(await page.evaluate(() => complete), 0);
  await page.locator("[data-clean-next]").click();
  await page.waitForFunction(() => complete === 1);
  assert.deepEqual(await page.evaluate(() => sent.map((p) => p.task)), [
    "chao",
    "lixo",
    "prateleira",
  ]);
  assert.ok(
    (await page.evaluate(() => sent)).every(
      (p) => p.photo.startsWith("data:image/jpeg;base64,") && p.manifest.op,
    ),
  );
  console.log(
    "PASS: one photo per task, IndexedDB restore after reload, failed upload blocks completion, retry sends all tasks.",
  );
} finally {
  await browser.close();
  server.close();
}
