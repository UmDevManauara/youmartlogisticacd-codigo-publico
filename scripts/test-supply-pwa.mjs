import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";
const browser = await chromium.launch();
const simulation = process.env.SUPPLY_SIMULATION === "1";
const noDriver = process.env.SUPPLY_NO_DRIVER === "1";
const cleaningPhotos = new Map();
const received = new Set(),
  incidents = [];
const diagnosticEvents = new Map();
let diagnosticAttempts = 0,
  catalogCalls = 0;
let checkpointFailed = false;
const storeName = simulation ? "Loja simulada" : "Youmart CD";
let signed = false,
  finished = false,
  finishCalls = 0;
const checks = new Map(),
  counts = new Map(),
  tickets = new Map();
const storeId = "00000000-0000-4000-8000-000000000002",
  opId = "00000000-0000-4000-8000-000000000003";
const server = createServer(async (req, res) => {
  if (req.url.startsWith("/api/abastecimento/")) {
    let raw = "";
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {},
      path = req.url.replace("/api/abastecimento/", "");
    const json = (x, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(x));
    };
    const store = {
      id: storeId,
      name: storeName,
      operations: [
        {
          id: opId,
          simulation,
          vmId: 123,
          stage: finished ? "abastecido" : noDriver ? "transito" : "entregue",
          unlabelled: false,
          job: null,
          boxes: ["YC-000001", "YC-000002"].map((code) => ({
            code,
            delivered: !noDriver,
            received: received.has(code),
            checked: checks.has(code),
            differences: !!checks.get(code)?.difference,
          })),
        },
      ],
    };
    if (path === "diagnostics") {
      diagnosticAttempts++;
      for (const e of body.events) diagnosticEvents.set(e.id, e);
      if (diagnosticAttempts === 1) return json({ error: "Acknowledgement lost" }, 503);
      return json({ saved: body.events.map((e) => e.id) });
    }
    if (path.startsWith("catalog?")) {
      const cursor = new URL(req.url, "http://fixture").searchParams.get("cursor");
      if (!cursor) catalogCalls++;
      if (process.env.SUPPLY_CATALOG_CHECKPOINT === "1") {
        if (!cursor)
          return json({
            pending: true,
            cursor: "00000000-0000-4000-8000-000000000099",
            checked: 0,
            total: 3,
            phase: "products",
          });
        if (!checkpointFailed) {
          checkpointFailed = true;
          return json({ error: "Consulta de teste interrompida; retome o progresso" }, 503);
        }
      }
      const known = new URL(req.url, "http://fixture").searchParams.get("known");
      if (known)
        return json({
          id: "00000000-0000-4000-8000-" + String(4 + catalogCalls).padStart(12, "0"),
          baseId: known,
          asOf: new Date().toISOString(),
          upsert: [
            { id: 1, name: "Palitos de dente", barcodes: ["7891", "78910"] },
            { id: 4, name: "Novo produto", barcodes: ["7894"] },
          ],
          removed: [5],
        });
      return json({
        id: "00000000-0000-4000-8000-000000000004",
        asOf: new Date().toISOString(),
        products: [
          { id: 1, name: "Palitos de dente", barcodes: ["7891"] },
          { id: 2, name: "Arroz", barcodes: ["7892"] },
          { id: 3, name: "Wafer chocolate", barcodes: ["7893"] },
          { id: 5, name: "Produto retirado", barcodes: ["7895"] },
        ],
      });
    }
    if (path === "login") {
      signed = true;
      return json({});
    }
    if (!signed) return json({ error: "Entre com seu acesso." }, 401);
    if (path === "today")
      return json({
        user: { id: "test-user", name: "Repositor teste" },
        date: "2026-11-03",
        stores: [store],
      });
    if (path.startsWith("store?")) return json(store);
    if (path === "scan" || path.startsWith("box?")) {
      if (path.startsWith("box?"))
        Object.assign(body, Object.fromEntries(new URL(req.url, "http://fixture").searchParams));
      if (!["YC-000001", "YC-000002"].includes(body.code)) {
        if (!incidents.some((i) => i.incidentId === body.eventId))
          incidents.push({ incidentId: body.eventId, code: body.code });
        return json({
          wrongStore: true,
          incidentId: body.eventId,
          code: body.code,
          foundStore: storeName,
          destination: "Outra loja",
        });
      }
      received.add(body.code);
      return json({
        operationId: opId,
        code: body.code,
        products: [
          {
            id: "p",
            vmProductId: 1,
            name: "Palitos de dente",
            counted: counts.has(body.code + ":p"),
            previousQuantity: counts.get(body.code + ":p"),
          },
          {
            id: "q",
            vmProductId: 2,
            name: "Arroz",
            counted: counts.has(body.code + ":q"),
            previousQuantity: counts.get(body.code + ":q"),
          },
        ],
        revision: checks.get(body.code)?.revision || 0,
        previousCounts: checks.get(body.code)?.counts || null,
        readOnly: finished,
        ...(noDriver ? { plannedDate: "2026-11-02" } : {}),
      });
    }
    if (path === "incident") {
      const incident = incidents.find((i) => i.incidentId === body.eventId);
      if (incident) incident.reason = body.reason;
      return json({ ok: true });
    }
    if (path === "product") {
      const id =
        body.barcode === "7891"
          ? "p"
          : body.barcode === "7892"
            ? "q"
            : body.barcode === "7893"
              ? "extra:3"
              : null;
      if (!id) return json({ unavailable: true });
      if (body.expectedLine && body.expectedLine !== id) return json({ wrongProduct: true });
      tickets.set(body.eventId, { code: body.code, id });
      return json({
        ticket: body.eventId,
        product: {
          id,
          name: id === "p" ? "Palitos de dente" : id === "q" ? "Arroz" : "Wafer chocolate",
          previousQuantity: counts.get(body.code + ":" + id),
        },
      });
    }
    if (path === "product-count") {
      const t = tickets.get(body.ticket),
        mismatch = body.quantity !== (t.id === "p" ? 2 : 1);
      if (t.attempted !== undefined && t.attempted !== body.quantity)
        return json({ error: "Para recontar, leia o produto novamente" }, 409);
      t.attempted = body.quantity;
      if (mismatch && !body.acceptDifference) return json({ saved: false, mismatch: true });
      counts.set(t.code + ":" + t.id, body.quantity);
      return json({ saved: true, mismatch });
    }
    if (path === "check") {
      const values = { p: counts.get(body.code + ":p"), q: counts.get(body.code + ":q") };
      if (body.acknowledgeUnchecked) {
        values.p ??= 0;
        values.q ??= 0;
      }
      assert.equal(typeof values.p, "number");
      assert.equal(typeof values.q, "number");
      assert.equal(body.counts, undefined, "client does not submit unchecked quantities");
      checks.set(body.code, {
        counts: values,
        difference: values.p !== 2 || values.q !== 1,
        revision: (checks.get(body.code)?.revision || 0) + 1,
      });
      return json({ saved: true });
    }
    if (path.startsWith("cleaning?")) return json({photos:[...cleaningPhotos.values()],missing:["chao","lixo","prateleira"].filter(t=>!cleaningPhotos.has(t))});
    if (path === "cleaning") { assert.match(body.photo,/^data:image\/jpeg;base64,/);assert.ok(body.manifest[opId]);cleaningPhotos.set(body.task,{id:body.id,task:body.task,url:body.photo});return json({id:body.id}); }
    if (path === "finish") {
      assert.equal(cleaningPhotos.size,3,"server confirmed all cleaning tasks before stock application");
      assert.match(body.eventId, /^[a-f0-9-]{36}$/);
      assert.equal(body.position.latitude, -3.1);
      assert.equal(body.position.longitude, -60.2);
      finishCalls++;
      finished = true;
      return json({ status: "done", results: [{ id: opId, status: "done" }] });
    }
    return json({ error: path }, 404);
  }
  try {
    const path = req.url.split("?")[0].replace("/abastecimento/", ""),
      file = await readFile(
        path === "/pwa-progress.js" ? "public/pwa-progress.js" : "public/abastecimento/" + path,
      );
    res.setHeader(
      "Content-Type",
      path.endsWith(".js")
        ? "application/javascript"
        : path.endsWith(".css")
          ? "text/css"
          : path.endsWith(".svg")
            ? "image/svg+xml"
            : path.endsWith(".png")
              ? "image/png"
              : "text/html",
    );
    res.end(file);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
try {
  const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      geolocation: { latitude: -3.1, longitude: -60.2 },
      permissions: ["geolocation"],
    }),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.cameraStarts = 0;
    window.cameraStreams = [];
    window.BarcodeDetector = class {
      static async getSupportedFormats() {
        return ["ean_13", "qr_code"];
      }
      async detect() {
        return [];
      }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 320;
      canvas.getContext("2d").fillRect(0, 0, 320, 320);
      const stream = canvas.captureStream(5);
      window.cameraStarts++;
      window.cameraStreams.push(stream);
      return stream;
    };
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/abastecimento/index.html`);
  await page.getByLabel("E-mail", { exact: true }).fill("teste@teste.invalid");
  await page.getByLabel("Senha", { exact: true }).fill("test12345");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.getByRole("heading", { name: "Escolher rota", exact: true }).waitFor();
  await page.locator("[data-route]").click();
  if (await page.locator("#tutorial-next").count()) {
    await page.locator("#tutorial-next").click();
    await page.locator("#tutorial-next").click();
    await page.getByText(/Conte somente esta caixa/, { exact: true }).waitFor();
    await page.locator("#tutorial-next").click();
  }
  await page.getByRole("heading", { name: "Lojas de hoje", exact: true }).waitFor();
  await page.locator("[data-store]").click();
  if (process.env.SUPPLY_CATALOG_CHECKPOINT === "1") {
    await page.locator("#retry-catalog").click();
    assert.equal(catalogCalls, 1, "retry resumes the saved cursor instead of starting again");
  }
  await page.waitForFunction(() => !document.querySelector("#sheet").open);
  assert.equal(await page.locator("#finish").count(), 0);
  async function scan(code) {
    for (let i = 0; i < 3 && (await page.locator("#sheet[open]").count()); i++)
      await page.locator("#sheet .close").click();
    await page.locator("#scan").click();
    await page.getByRole("button", { name: "Digitar manualmente", exact: true }).click();
    await page.getByLabel("Código da etiqueta", { exact: true }).fill(code);
    await page.getByRole("button", { name: "Localizar caixa", exact: true }).click();
    if (noDriver && code !== "OTHER-1" && !finished)
      await page.getByRole("button", { name: "Continuar conferência", exact: true }).click();
  }
  await scan("OTHER-1");
  await page
    .getByRole("heading", { name: "Caixa de outra loja encontrada", exact: true })
    .waitFor();
  assert.equal(incidents.length, 1, "incident is saved before the required form");
  await page.getByText("Deixe a caixa na loja, em segurança, e peça instruções ao setor de Logística da Youmart.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Fechar", exact: true }).isVisible(), false);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#sheet[open]").count(), 1);
  await page.reload();
  await page
    .getByRole("heading", { name: "Caixa de outra loja encontrada", exact: true })
    .waitFor();
  assert.equal(incidents.length, 1, "closing/reopening does not erase or duplicate the incident");
  await page.getByLabel("Descreva o que encontrou").fill("Encontrei a caixa ao lado da porta");
  await page.getByRole("button", { name: "Salvar relato e continuar", exact: true }).click();
  await page.getByRole("heading", { name: "O que fazer com esta caixa", exact: true }).waitFor();
  assert.equal(await page.locator(".safe-box-moving").count(), 1, "animated safe-storage guidance after report");
  await page.reload();
  await page.getByRole("heading", { name: "O que fazer com esta caixa", exact: true }).waitFor();
  await page.getByRole("button", { name: "Entendi. Vou guardar e avisar a Logística", exact: true }).click();
  await page.locator("[data-route]").click();
  await page.locator("[data-store]").click();
  await page.waitForFunction(() => !document.querySelector("#sheet").open);
  await scan("YC-000001");
  const mergedCatalog = await page.evaluate(() =>
    JSON.parse(
      localStorage.getItem("ym-supply-catalog:00000000-0000-4000-8000-000000000002:test-user"),
    ),
  );
  assert.ok(catalogCalls >= 2, "opening a store checks for updates every time");
  assert.ok(
    mergedCatalog.products.find((p) => p.id === 1).barcodes.includes("78910"),
    "changed barcodes merged",
  );
  assert.ok(
    mergedCatalog.products.some((p) => p.id === 4),
    "new products added",
  );
  assert.ok(!mergedCatalog.products.some((p) => p.id === 5), "removed products excluded");
  assert.ok(
    mergedCatalog.products.some((p) => p.id === 2),
    "unchanged products preserved",
  );
  assert.equal(
    await page.locator('[name="quantity"]').count(),
    0,
    "no quantity before barcode verification",
  );
  async function product(code, selected) {
    if (selected) {
      const product = page.locator('[data-product="' + selected + '"]');
      await product.waitFor({ state: "attached" });
      const starts=await page.evaluate(()=>window.cameraStarts||0);
      await product.click();
      assert.equal(await page.locator("#sheet video").count(),0,"product details never open camera");
      assert.equal(await page.evaluate(()=>window.cameraStarts||0),starts);
      await page.locator("#scan-selected").click();
    } else {
      await page.locator("#read-product").waitFor({ state: "attached" });
      await page.locator("#read-product").click();
    }
    await page.locator("#manual-product").click();
    await page.getByLabel("Código de barras", { exact: true }).fill(code);
    await page.getByRole("button", { name: "Validar produto", exact: true }).click();
  }

  if (process.env.SUPPLY_EXTRA_PARTIAL === "1") {
    let lookups = 0;
    page.on("request", (r) => {
      if (r.url().endsWith("/product")) lookups++;
    });
    await product("7893", "p");
    await page.getByRole("heading", { name: "Produto diferente", exact: true }).waitFor();
    await page.screenshot({ path: ".local/difference-comparison.png" });
    assert.ok(
      (await page.locator(".difference-comparison img").count()) >= 2,
      "comparison uses product photos or tutorial illustrations",
    );
    assert.equal(lookups, 0, "mismatch recognition requires no server lookup");
    await page.locator("#use-different").click();
    const extra = page.getByLabel("Quantidade de Wafer chocolate", { exact: true });
    await extra.click();
    await extra.fill("3");
    assert.equal(lookups, 0, "extra is identified locally before quantity");
    await page.locator(".save-quantity").click();
    await page.locator('[data-product="extra:3"]').waitFor();
    assert.equal(await page.locator("#accept").count(), 0, "extra needs no redundant quantity warning");
    assert.equal(counts.get("YC-000001:extra:3"), 3, "extra saves after inclusion consent");
    await product("7893");
    await page.context().setOffline(true);
    await page.locator(".save-quantity").click();
    assert.equal(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem("ym-supply-product-queue:test-user")).length,
      ),
      1,
    );
    assert.equal(
      counts.has("YC-000001:extra:3"),
      true,
      "previous server count remains while the offline update awaits synchronization",
    );
    await product("7892", "q");
    const rice = page.getByLabel("Quantidade de Arroz", { exact: true });
    await rice.click();
    await rice.fill("1");
    await page.locator(".save-quantity").click();
    await page.locator("#offline-save").click();
    await page.context().setOffline(false);
    await page.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem("ym-supply-product-queue:test-user") || "[]").length === 0,
    );
    assert.equal(counts.get("YC-000001:extra:3"), 3, "extra syncs exactly as counted");
    await page.locator("#review-box").click();
    await page
      .getByText("Estes produtos não foram conferidos e não serão abastecidos:", { exact: true })
      .waitFor();
    await page.locator("#ack-unchecked").check();
    await page.locator("#complete-box").click();
    await page.waitForFunction(()=>!document.querySelector("#sheet").open);
    assert.equal(
      checks.get("YC-000001").counts.p,
      0,
      "unverified expected product contributes no units",
    );
    assert.equal(counts.has("YC-000001:p"), false, "unverified never becomes a confirmed count");
    await page.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem("ym-supply-diagnostics:test-user") || "[]").length === 0,
    );
    assert.ok(diagnosticAttempts >= 2, "unacknowledged diagnostic batches retried");
    assert.ok([...diagnosticEvents.values()].some((e) => e.event === "count.queued-offline"));
    assert.ok([...diagnosticEvents.values()].some((e) => e.event === "barcode.different-product"));
    assert.ok([...diagnosticEvents.values()].some((e) => e.event === "box.closed-unchecked"));
    assert.deepEqual(errors, []);
    console.log(
      "PASS: local barcode identity, different product, extra quantity offline, reconnect sync and explicit incomplete box closure.",
    );
  } else {
    await page.locator("#read-product").click();
    await page.waitForFunction(() => document.querySelector("video")?.srcObject?.active);
    const starts = await page.evaluate(() => window.cameraStarts);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    assert.equal(
      await page.evaluate(() => window.cameraStreams.at(-1).getTracks()[0].readyState),
      "ended",
      "minimizing releases camera",
    );
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction(
      (n) => window.cameraStarts > n && document.querySelector("video")?.srcObject?.active,
      starts,
    );
    await page.locator("#sheet .close").click();
    await scan("YC-000001");
    await product("7892", "p");
    await page.getByRole("heading", { name: "Produto diferente", exact: true }).waitFor();
    await page.locator("#sheet .close").click();
    await scan("YC-000001");
    await product("7891", "p");
    const quantity = page.getByLabel("Quantidade de Palitos de dente", { exact: true });
    await quantity.waitFor();
    const workBounds = await page.locator("#sheet").boundingBox();
    assert.ok(
      workBounds.y < 2 && workBounds.width >= 388 && workBounds.height >= 842,
      "product count occupies the phone screen",
    );
    await mkdir(".local", { recursive: true });
    await page.screenshot({ path: ".local/supply-quantity-mobile.png" });
    assert.equal(
      await quantity.evaluate((el) => el.readOnly),
      true,
      "quantity does not open keyboard automatically",
    );
    assert.equal(await quantity.evaluate((el) => document.activeElement === el), false);
    assert.equal(await quantity.inputValue(), "", "no expected quantity leaked");
    await quantity.click();
    await quantity.fill("2");
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForFunction(() => !document.querySelector(".resume-sync"));
    assert.equal(await quantity.inputValue(), "2", "resume preserves an unsaved quantity");
    assert.equal(
      await quantity.evaluate((el) => document.activeElement === el),
      false,
      "resume does not open keyboard",
    );
    const bounds = await Promise.all(
      ["#quantity-minus", "#supply-quantity", "#quantity-plus"].map((selector) =>
        page.locator(selector).boundingBox(),
      ),
    );
    assert.ok(
      bounds.every((rect) => Math.abs(rect.y - bounds[0].y) < 2),
      "quantity controls share a row",
    );
    await page.locator("#sheet .close").click();
    await scan("YC-000001");
    await product("7891");
    assert.equal(await quantity.inputValue(), "2", "draft retained after interruption");
    await page.locator(".save-quantity").click();
    await page.locator('[data-product="p"]').waitFor({ state: "attached" });
    assert.equal(await page.locator('[data-inline-quantity="p"]').count(), 1, "scanned product allows inline adjustment");
    assert.equal(await page.locator('[data-inline-quantity="q"]').count(), 0, "unscanned product stays locked");
    await page.locator('[data-inline-plus="p"]').click();
    assert.equal(await page.locator('[data-inline-quantity="p"]').inputValue(), "3");
    assert.equal(await page.locator('#sheet video').count(), 0, "inline adjustment never opens camera");
    assert.equal(await page.locator('#review-box').isDisabled(), true, "save changes before reviewing");
    await page.locator('[data-inline-minus="p"]').click();
    await product("7891");
    assert.equal(await quantity.inputValue(), "2", "repeat barcode shows own previous count");
    await page.locator(".save-quantity").click();
    await page.locator('[data-product="q"]').waitFor();
    await product("7892", "q");
    await page.getByLabel("Quantidade de Arroz", { exact: true }).click();
    await page.getByLabel("Quantidade de Arroz", { exact: true }).fill("1");
    await page.locator(".save-quantity").click();
    await page.locator("#review-box").click();
    await page.locator("#complete-box").click();
    await page.waitForFunction(() => !document.querySelector("dialog").open);
    assert.equal(await page.locator("#finish").count(), 0, "one box does not release store");
    await scan("YC-000002");
    await product("7891");
    await quantity.click();
    await quantity.fill("1");
    await page.locator(".save-quantity").click();
    await page.getByRole("heading", { name: "Quantidade divergente", exact: true }).waitFor();
    assert.equal(
      await page
        .locator("#sheet")
        .innerText()
        .then((t) => /enviado|previsto|faltam \d/i.test(t)),
      false,
      "blind mismatch",
    );
    await page.locator("#recount").click();
    await quantity.waitFor();
    assert.equal(await page.locator("#sheet video").count(),0,"recount does not require another scan");
    assert.equal(await quantity.inputValue(), "1", "own draft preserved for recount");
    await quantity.click();
    await quantity.fill("3");
    await page.locator(".save-quantity").click();
    await page.locator("#accept").click();
    await page.locator('[data-product="q"]').waitFor();
    await product("7892");
    await page.getByLabel("Quantidade de Arroz", { exact: true }).click();
    await page.getByLabel("Quantidade de Arroz", { exact: true }).fill("1");
    await page.locator(".save-quantity").click();
    await page.locator("#review-box").click();
    await page.locator("#complete-box").click();
    await page.waitForFunction(() => !document.querySelector("dialog").open);
    assert.equal(await page.locator("#finish").isEnabled(), true);
    await mkdir(".local", { recursive: true });
    await page.screenshot({ path: ".local/supply-store-mobile.png" });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await page.locator("#finish").click();
    for(const title of ["Varrer o ch\u00e3o da loja","Retirar o lixo","Limpar as prateleiras"]) {
      await page.getByRole("heading",{name:title,exact:true}).waitFor();
      assert.equal(await page.locator("[data-clean-next]").isDisabled(),true);
      const data=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=c.height=32;c.getContext("2d").fillRect(0,0,32,32);return c.toDataURL("image/png").split(",")[1];});
      await page.locator('input[type="file"]').setInputFiles({name:"task.png",mimeType:"image/png",buffer:Buffer.from(data,"base64")});
      await page.waitForFunction(()=>!document.querySelector("[data-clean-next]").disabled);
      await page.locator("[data-clean-next]").click();
    }
    if (simulation) await page.getByText(/Nada será enviado ao VM/).waitFor();
    await page.locator("#confirm").click();
    await page.locator("#next").waitFor();
    if (simulation) await page.getByText(/Nenhum estoque alterado no VM/).waitFor();
    assert.equal(finishCalls, 1);
    await page.locator("#next").click();
    await page.locator("#app").getByText("Abastecimento concluído", { exact: true }).waitFor();
    await page.locator("[data-store]").click();
    await page.waitForFunction(() => !document.querySelector("#sheet").open);
    assert.equal(
      await page.locator("#scan").isVisible(),
      true,
      "camera remains available after all stores are completed",
    );
    await scan("YC-000001");
    await page
      .getByText("Abastecimento já registrado. Consulta sem nova aplicação de estoque.", {
        exact: true,
      })
      .waitFor();
    assert.equal(finishCalls, 1);
    assert.deepEqual(errors, []);
    console.log(
      "PASS: mobile login, route, wrong box, blind counts, saved drafts, differences/recount/acceptance, all-box gate and finalization.",
    );
  }
} finally {
  await browser.close();
  server.close();
}
