import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "../pwa-repositor/node_modules/playwright/index.mjs";

const root = resolve("public");
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, "." + new URL(req.url, "http://localhost").pathname);
    if (!path.startsWith(root + "\\") && !path.startsWith(root + "/")) throw Error();
    const body = await readFile(path);
    res.setHeader(
      "Content-Type",
      {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".webmanifest": "application/manifest+json",
      }[extname(path)] || "application/octet-stream",
    );
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
    geolocation: { latitude: -3.119, longitude: -60.0217 },
    permissions: ["geolocation"],
  });
  await context.addInitScript(() => {
    window.__qr = "";
    window.__cameraStops = 0;
    window.BarcodeDetector = class {
      static async getSupportedFormats() {
        return ["qr_code"];
      }
      async detect() {
        return window.__qr ? [{ rawValue: window.__qr }] : [];
      }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 200;
      const ctx = canvas.getContext("2d");
      ctx.fillRect(0, 0, 200, 200);
      const stream = canvas.captureStream(5);
      for (const track of stream.getTracks()) {
        const stop = track.stop.bind(track);
        track.stop = () => {
          window.__cameraStops++;
          stop();
        };
      }
      return stream;
    };
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Manaus",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const fixture = {
    testSessionId: "00000000-0000-4000-8000-000000000007",
    title: "Rota de teste",
    userId: "00000000-0000-4000-8000-000000000001",
    date,
    driver: {
      id: "00000000-0000-4000-8000-000000000002",
      userId: "00000000-0000-4000-8000-000000000001",
      name: "Motorista Teste",
      plate: "ABC1D23",
    },
    stops: [
      {
        id: "stop",
        routeId: "route",
        name: "Loja de teste",
        address: "Rua de teste, 123, Manaus",
        latitude: -3.119,
        longitude: -60.0217,
        status: "pendente",
      },
    ],
    deliveries: [
      {
        id: "00000000-0000-4000-8000-000000000003",
        stopId: "stop",
        name: "Loja de teste",
        stage: "estoque_pronto",
        codes: ["TEST-000001", "TEST-000002"],
        blocked: null,
        load: null,
      },
    ],
    syncPending: false,
  };
  const previousDay = new Date(date + "T12:00:00Z");
  previousDay.setUTCDate(previousDay.getUTCDate() - 1);
  const nextDay = new Date(date + "T12:00:00Z");
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  let offline = false,
    eventCalls = 0;
  let holdEvent = "",
    releaseEvent;
  const ids = new Set();
  const incidents = [];
  const wrongRouteAlerts = [];
  let closure = null;
  let pendingStoresOverride = null;
  fixture.stops.push({ ...fixture.stops[0], id: "other-stop", name: "Outra loja da rota" });
  fixture.deliveries.push({
    ...fixture.deliveries[0],
    id: "00000000-0000-4000-8000-000000000004",
    stopId: "other-stop",
    name: "Outra loja da rota",
    codes: ["OTHER-STORE-BOX"],
  });
  await page.route("**/api/motorista/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (offline) return route.abort("internetdisconnected");
    let body;
    if (path.endsWith("/routes")) {
      body = {
        userId: fixture.userId,
        routes: [
          {
            id: "past",
            name: "Rota antiga",
            date: previousDay.toISOString().slice(0, 10),
            stores: 1,
            boxes: 1,
          },
          {
            id: "future",
            name: "Rota futura",
            date: nextDay.toISOString().slice(0, 10),
            stores: 1,
            boxes: 1,
          },
          {
            id: fixture.testSessionId,
            name: fixture.title,
            date: fixture.date,
            stores: fixture.stops.length,
            boxes: fixture.deliveries.reduce((n, d) => n + d.codes.length, 0),
            departed: fixture.deliveries.some((d) => d.load?.saiu_em),
          },
        ],
      };
    } else if (path.endsWith("/partial-delivery") || path.endsWith("/route-problem")) {
      const i = req.postDataJSON(),
        d = fixture.deliveries.find((d) => d.id === i.operationId);
      if (!incidents.some((r) => r.id === i.eventId))
        incidents.push({
          id: i.eventId,
          tipo: d ? "entrega_frustrada" : "outro",
          operacao_id: d?.id || null,
          motivo: i.reason,
          status: "aberta",
          dados: {
            faltantes: d?.load.coletadas.filter((code) => !d.load.entregues.includes(code)),
          },
        });
      body = { ok: true };
    } else if (path.endsWith("/incidents")) {
      const i = req.postDataJSON();
      if (!incidents.some((x) => x.id === i.eventId))
        incidents.push({
          id: i.eventId,
          tipo: i.kind,
          caixa: i.code,
          motivo: i.reason,
          status: "aberta",
          operacao_id: i.operationId,
          dados: { photo: i.photo },
        });
      body = { ok: true };
    } else if (path.endsWith("/close-route")) {
      closure = {
        status: incidents.some((r) => !["resolvida", "recusada"].includes(r.status))
          ? "pendencias"
          : "concluida",
        motivo: req.postDataJSON().reason,
      };
      body = { ok: true };
    } else if (path.endsWith("/exceptions"))
      body = {
        occurrences: incidents,
        incoming: [],
        summary: {
          lojas_pendentes: pendingStoresOverride ?? fixture.deliveries.filter(
            (d) =>
              !d.load?.entregue_em &&
              !d.load?.descarga_finalizada_em &&
              !incidents.some(
                (r) =>
                  r.operacao_id === d.id &&
                  r.tipo === "entrega_frustrada" &&
                  r.status !== "recusada",
              ),
          ).length,
          caixas_pendentes: 0,
          entregas_pendentes: 0,
          ocorrencias_abertas: incidents.filter(
            (r) => !["resolvida", "recusada"].includes(r.status),
          ).length,
          coleta_pendente: false,
          encerramento: closure,
        },
      };
    else if (path.endsWith("/wrong-route-box")) {
      const input = req.postDataJSON();
      if (input.code === "OTHER-STORE-BOX")
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            classification: "same-route",
            destination: { store: "Outra loja da rota" },
          }),
        });
      if (!wrongRouteAlerts.some((item) => item.code === input.code)) wrongRouteAlerts.push(input);
      body = {
        classification: "wrong-route",
        occurrenceId: input.eventId,
        destination: { store: "Loja de outra rota", route: "Outro motorista · Hoje" },
      };
    } else if (path.endsWith("/finish-unloading")) {
      const input = req.postDataJSON(),
        d = fixture.deliveries.find((d) => d.id === input.operationId);
      d.load.descarga_finalizada_em = new Date().toISOString();
      d.load.descarga_faltantes = d.load.coletadas.filter(
        (code) => !d.load.entregues.includes(code),
      );
      body = { load: d.load };
    } else if (path.endsWith("/login")) body = { userId: fixture.userId };
    else if (path.endsWith("/request-departure")) {
      fixture.departure = {
        complete: false,
        missing: 1,
        expected: 2,
        request: { id: "request-fixture", status: "pendente", motivo: req.postDataJSON().reason },
        manifest: [
          {
            id: "fixture",
            loja: "Loja de teste",
            pronta: true,
            previstas: fixture.deliveries[0].codes,
            coletadas: ["TEST-000001"],
          },
        ],
      };
      body = { ok: true };
    } else if (path.endsWith("/depart")) {
      fixture.deliveries[0].load.saiu_em = new Date().toISOString();
      body = { ok: true };
    } else if (path.endsWith("/load-store")) {
      const input = req.postDataJSON();
      assert.equal(input.stopId, fixture.stops[0].id);
      assert.deepEqual(
        input.manifest,
        fixture.deliveries
          .filter((d) => d.stopId === input.stopId)
          .map((d) => ({ id: d.id, codes: d.codes })),
      );
      for (const d of fixture.deliveries.filter((d) => d.stopId === input.stopId)) {
        d.load = {
          operacao_id: d.id,
          previstas: d.codes,
          coletadas: [...d.codes],
          entregues: [],
          saiu_em: null,
          chegou_em: null,
          entregue_em: null,
        };
      }
      body = { ok: true };
    } else if (path.endsWith("/event")) {
      const e = req.postDataJSON();
      assert.equal(e.date, fixture.date, "use the selected route's original date");
      assert.equal(req.headers()["x-ym-route"], fixture.testSessionId);
      eventCalls++;
      if (e.action === holdEvent) {
        holdEvent = "";
        await new Promise((resolve) => {
          releaseEvent = resolve;
        });
      }
      if (!ids.has(e.eventId)) {
        ids.add(e.eventId);
        const d = fixture.deliveries[0];
        d.load ||= {
          operacao_id: d.id,
          previstas: d.codes,
          coletadas: [],
          entregues: [],
          saiu_em: null,
          chegou_em: null,
          entregue_em: null,
        };
        if (e.action === "load" && !d.load.coletadas.includes(e.code))
          d.load.coletadas.push(e.code);
        if (e.action === "depart") d.load.saiu_em = e.occurredAt;
        if (e.action === "arrival") d.load.chegou_em = e.occurredAt;
        if (e.action === "unload") d.load.entregues.push(e.code);
        if (e.action === "deliver") d.load.entregue_em = e.occurredAt;
      }
      body = { load: fixture.deliveries[0].load, syncPending: false };
    } else {
      if (path.endsWith("/route")) {
        assert.equal(new URL(req.url()).searchParams.get("date"), fixture.date);
        assert.equal(req.headers()["x-ym-route"], fixture.testSessionId);
      }
      body = fixture;
    }
    return route.fulfill({ json: body });
  });
  await page.goto(origin + "/motorista/instalar.html");
  assert.equal(await page.locator("a").count(), 0, "installation page must not navigate into app");
  await page.goto(origin + "/motorista/index.html");
  await page.locator("[name=email]").fill("test@example.invalid");
  await page.locator("[name=password]").fill("password-fixture");
  await page.locator("#login button").click();
  await page.getByRole("heading", { name: "Escolher rota", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Sair", exact: true }).count(), 1);
  assert.equal(
    await page.locator("[data-store-load]").count(),
    0,
    "route choice is a separate step",
  );
  assert.equal(
    await page.locator("[data-choose-route]").count(),
    1,
    "only today's route is visible, even from a stale API",
  );
  await page.locator("[data-choose-route]").click();
  await page.getByRole("heading", { name: "Coleta de caixas", exact: true }).waitFor();
  assert.match(await page.locator(".route-progress").innerText(), /Restam 2 lojas/);
  await page.locator("[data-store-load]").first().waitFor();
  assert.equal(await page.locator("#date").count(), 0, "no date chooser");
  assert.equal(
    await page.getByText("Conferência da coleta", { exact: true }).count(),
    0,
    "no duplicated collection conference",
  );
  assert.equal(await page.locator(".collection-line").count(), 0);
  assert.equal(
    await page.locator(".action-dock").count(),
    1,
    "collection completion stays in a single fixed footer",
  );
  assert.equal(
    await page.getByRole("link", { name: /Abrir navega/ }).isVisible(),
    false,
    "navigation hidden before collection ends",
  );
  assert.equal(await page.locator("[data-act=depart]").isDisabled(), true);
  page.on("dialog", () => {
    throw new Error("Native browser dialog must not be used");
  });
  async function dismissFeedback() {
    if (await page.locator("#notice[open]").count()) await page.locator("#close-notice").click();
    if (await page.locator("#scanner[open]").count()) await page.locator("#close-scan").click();
  }
  if (process.env.DRIVER_SCREENSHOT)
    await page.screenshot({ path: process.env.DRIVER_SCREENSHOT, fullPage: true });
  async function scan(code, unload = false) {
    await page
      .locator(unload ? "[data-read-store]" : "[data-store-load]")
      .first()
      .click();
    assert.equal(await page.locator("#manual").isVisible(), false);
    assert.equal(
      await page.locator("#close-scan").evaluate((el) => el === document.activeElement),
      true,
    );
    await page.locator("#manual-mode").click();
    assert.equal(await page.locator("#camera-reader").isVisible(), false);
    assert.equal(await page.locator("#scanner video").evaluate((el) => el.srcObject), null);
    assert.equal(
      await page.locator("[name=code]").evaluate((el) => el === document.activeElement),
      true,
    );
    await page.locator("[name=code]").fill(code);
    await page.locator("#manual button").click();
    if (code === "OTHER-BOX" || code === "OTHER-STORE-BOX")
      await page.waitForFunction(() =>
        document.querySelector("#scan-hint").textContent.includes("não pertence a esta loja"),
      );
    else
      await page.waitForFunction(() =>
        /coletada|descarregada/.test(document.querySelector("#scan-hint").textContent),
      );
  }
  assert.equal(await page.locator(".collection-store").count(), 2, "compact boarding store rows");
  assert.equal(await page.locator("#scanner[open]").count(), 0, "boarding does not open camera");
  fixture.stops.pop();
  fixture.deliveries.pop();
  await page.getByLabel("Mais opções da rota").click();
  await page.locator("[data-act=refresh]").click();
  await page.getByLabel("Mais opções da rota").click();
  assert.deepEqual(await page.locator("header .driver-options-list > button").allTextContents(), [
    "Escolher rota",
    "Pedir liberação de rota",
    "Atualizar",
  ]);
  assert.equal(await page.locator("[data-route-report],[data-route-issues]").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Sair", exact: true }).count(), 0);
  await page.keyboard.press("Escape");
  await page.locator("[data-store-load]").click();
  await page.getByRole("heading", { name: "Conferir embarque", exact: true }).waitFor();
  assert.equal(
    await page.locator(".boarding-review li").count(),
    2,
    "review contains the exact expected boxes",
  );
  const boardingSubmit = page.locator('#workflow [type="submit"]');
  assert.equal(await boardingSubmit.isDisabled(), true, "no box is preselected");
  await page.getByLabel("Confirmar embarque da caixa TEST-000001", { exact: true }).check();
  assert.equal(
    await boardingSubmit.isDisabled(),
    true,
    "each remaining box must be explicitly confirmed",
  );
  assert.equal(
    fixture.deliveries[0].load?.coletadas.length || 0,
    0,
    "checking a box does not silently submit the whole store",
  );
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForFunction(() => !document.querySelector(".resume-sync"));
  assert.equal(
    await page.getByLabel("Confirmar embarque da caixa TEST-000001", { exact: true }).isChecked(),
    true,
    "minimizing preserves checked boxes in the open modal",
  );
  await page.getByLabel("Confirmar embarque da caixa TEST-000002", { exact: true }).check();
  await page.getByText("2 de 2 caixas confirmadas", { exact: true }).waitFor();
  assert.equal(await boardingSubmit.isEnabled(), true);
  await page.screenshot({ path: ".local/motorista-boarding-checkboxes.png", fullPage: true });
  await boardingSubmit.click();
  await page.locator(".store-boarded").waitFor();
  assert.equal(await page.locator("#scanner[open]").count(), 0);
  assert.equal(await page.locator("[data-store-load]").count(), 0);
  assert.equal(fixture.deliveries[0].load.coletadas.length, 2, "one confirmation boards all boxes");
  assert.equal(eventCalls, 0, "no per-box scan request during boarding");
  assert.equal(await page.locator("[data-act=depart]").isDisabled(), false);
  await page.locator("[data-act=depart]").click();
  await page.locator('#workflow button[type="submit"]').click();
  await page.locator("[data-open-store]").waitFor();
  assert.equal(
    await page.locator("[data-finalize-route]").isDisabled(),
    true,
    "route completion is always visible but blocked until every store is finalized",
  );
  assert.equal(await page.locator(".attended-stores").count(), 0);
  assert.equal(await page.locator(".delivery-store-line").count(), 1);
  assert.equal(
    await page.locator(".delivery-store-line .navigation-picker").count(),
    1,
    "map beside store name",
  );
  offline = true;
  await page.evaluate(() => dispatchEvent(new Event("offline")));
  await page.getByLabel("Mais opções da rota").click();
  await page.locator("[data-route-report]").click();
  assert.equal(
    await page.locator("#workflow select").count(),
    0,
    "occurrence only asks for free text",
  );
  await page
    .locator('#workflow [name="reason"]')
    .fill("Uma caixa de outro caminhão foi encontrada");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForFunction(() => !document.querySelector(".resume-sync"));
  assert.equal(
    await page.locator('#workflow [name="reason"]').inputValue(),
    "Uma caixa de outro caminhão foi encontrada",
  );
  await page.locator('#workflow [type="submit"]').click();
  await page.getByText("Ocorrência salva", { exact: true }).waitFor();
  await dismissFeedback();
  await page.reload();
  await page.locator("[data-choose-route]").click();
  assert.equal(incidents.length, 0);
  offline = false;
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await page.waitForFunction(() => !document.querySelector("[data-act=pending]"));
  assert.equal(incidents.length, 1);
  assert.equal(incidents[0].tipo, "outro");
  assert.equal(await page.locator(".route-context").count(), 0);
  await page.screenshot({ path: ".local/motorista-compact-delivery.png", fullPage: true });
  await page.locator("[data-open-store]").click();
  assert.equal(
    await page.locator("[data-finalize-route]").count(),
    0,
    "route action belongs only to store list",
  );
  assert.equal(await page.locator(".delivery-box-line").count(), 2);
  await page.locator("[data-finish-store]").click();
  await page.locator("[data-read-store]").waitFor();
  await page.locator("[data-read-store]").click();
  await page.locator("#manual-mode").click();
  await page.locator("[name=code]").fill("OTHER-STORE-BOX");
  await page.locator("#manual button").click();
  await page.getByRole("heading", { name: "Esta caixa não desce nesta loja" }).waitFor();
  assert.equal(await page.getByText(/NÃO É DESTE CAMINHÃO/).count(), 0);
  assert.equal(
    await page.locator("#scanner[open]").count(),
    1,
    "wrong-store QR keeps reader ready to retry",
  );
  assert.equal(fixture.deliveries[0].load.entregues.length, 0);
  await page.getByRole("button", { name: "Entendi", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("#scanner video").srcObject !== null);
  assert.equal(
    await page.locator("#manual").isVisible(),
    false,
    "acknowledging wrong-store warning returns to camera without keyboard",
  );
  assert.equal(
    wrongRouteAlerts.length,
    0,
    "another store in the same route never creates a wrong-route alert",
  );
  await dismissFeedback();
  await page.locator("[data-read-store]").click();
  await page.locator("#manual-mode").click();
  await page.locator("[name=code]").fill("OTHER-ROUTE-BOX");
  await page.locator("#manual button").click();
  await page.getByRole("heading", { name: "Caixa em rota errada", exact: true }).waitFor();
  assert.equal(wrongRouteAlerts.length, 1);
  await page.getByText("Mantenha a caixa no caminhão.", { exact: true }).waitFor();
  await page.getByText(/peça instruções sobre o que fazer com a caixa/).waitFor();
  assert.equal(await page.locator("#notice .route-guidance-picture").count(), 1);
  assert.equal(await page.locator("body").evaluate((el) => el.scrollWidth > innerWidth), false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await page
      .locator(".route-guidance-phone")
      .evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.screenshot({ path: ".local/motorista-wrong-route-guidance.png", fullPage: true });
  assert.equal(
    fixture.deliveries[0].load.entregues.length,
    0,
    "foreign route box is never unloaded into the selected store",
  );
  await page.getByRole("button", { name: "Entendi", exact: true }).click();
  await page.waitForFunction(() => document.querySelector("#scanner video").srcObject !== null);
  await dismissFeedback();
  await page.locator("[data-read-store]").click();
  await page.waitForFunction(() => document.querySelector("#scanner video").srcObject !== null);
  holdEvent = "unload";
  await page.evaluate(() => {
    window.__qr = "TEST-000001";
  });
  await page.getByRole("heading", { name: "Aguarde, sincronizando…", exact: true }).waitFor();
  assert.equal(await page.locator("#close-scan").isVisible(), false);
  await page.keyboard.press("Escape");
  assert.equal(
    await page.locator("#scanner[open]").count(),
    1,
    "pending unloading cannot dismiss its modal",
  );
  assert.equal(
    await page.locator("#scan-success:visible").count(),
    0,
    "success waits for server confirmation",
  );
  await page.waitForFunction(() => document.querySelector(".confirmation-gate") !== null);
  while (!releaseEvent) await new Promise((resolve) => setTimeout(resolve, 10));
  releaseEvent();
  releaseEvent = null;
  await page.locator("#scan-success:visible").waitFor();
  await page.screenshot({ path: ".local/motorista-scan-success-animation.png" });
  await page.evaluate(() => {
    window.__qr = "";
  });
  assert.match(await page.locator("#scan-hint").innerText(), /Caixa descarregada/);
  await page.getByText("Caixas: 1 de 2", { exact: true }).waitFor();
  await page.waitForFunction(() =>
    document.querySelector("#scan-hint").textContent.includes("confirmada no servidor"),
  );
  await page.waitForTimeout(600); // Let the detector observe the removed label after the confirmation animation.
  await page.evaluate(() => {
    window.__qr = "TEST-000001";
  });
  await page.getByText(/não foi contada novamente/).waitFor();
  await page.evaluate(() => {
    window.__qr = "";
  });
  assert.equal(
    await page.locator("#scan-success:visible").count(),
    0,
    "duplicate scan does not replay a successful new-box animation",
  );
  await dismissFeedback();
  assert.equal(
    await page.locator("[data-finish-store]").isDisabled(),
    false,
    "missing box does not block store completion",
  );
  await page.locator("[data-finish-store]").click();
  await page.getByRole("heading", { name: "Finalizar loja", exact: true }).waitFor();
  assert.equal(
    await page.locator("#workflow textarea").count(),
    0,
    "missing boxes are automatic, not a free-text occurrence",
  );
  await page.locator('#workflow button[type="submit"]').click();
  await page.getByRole("heading", { name: "Loja finalizada", exact: true }).waitFor();
  await dismissFeedback();
  assert.equal(
    fixture.deliveries[0].load.entregue_em,
    null,
    "partial completion never invents a delivered box",
  );
  assert.deepEqual(fixture.deliveries[0].load.descarga_faltantes, ["TEST-000002"]);
  assert.equal(incidents.length, 1, "automatic missing-box completion creates no occurrence");
  assert.equal(await page.locator(".delivery-store-line.completed").count(), 1);
  assert.equal(await page.locator(".attended-stores").count(), 0);
  assert.equal(await page.locator("[data-finalize-route]").isDisabled(), false);
  await page.locator("[data-finalize-route]").click();
  await page.locator('#workflow button[type="submit"]').click();
  await page.getByRole("heading", { name: "✓ Rota finalizada", exact: true }).waitFor();
  assert.equal(
    await page.locator(".delivery-store-line.completed").count(),
    1,
    "completed rows remain visible after closing route",
  );
  // Restore only the fixture to also exercise complete unloading and GPS delivery.
  closure = null;
  fixture.deliveries[0].load.descarga_finalizada_em = null;
  fixture.deliveries[0].load.descarga_faltantes = [];
  await page.getByLabel("Mais opções da rota").click();
  await page.locator("[data-act=refresh]").click();
  await page.locator("[data-open-store]").click();
  await page.locator("[data-read-store]").click();
  await page.waitForFunction(() => document.querySelector("#scanner video").srcObject !== null);
  offline = true;
  await page.evaluate(() => dispatchEvent(new Event("offline")));
  await page.evaluate(() => {
    window.__qr = "TEST-000002";
  });
  await page
    .getByRole("heading", { name: "Desembarque ainda não confirmado", exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#scanner[open]").count(), 1);
  assert.equal(
    fixture.deliveries[0].load.entregues.length,
    1,
    "offline unloading has not been confirmed",
  );
  offline = false;
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await page.locator("#scan-success:visible").waitFor();
  await page.evaluate(() => {
    window.__qr = "";
  });
  await page.getByText("Caixas: 2 de 2", { exact: true }).waitFor();
  await dismissFeedback();
  await context.setGeolocation({ latitude: -3.13, longitude: -60.0217, accuracy: 10 });
  await page.locator("[data-finish-store]").click();
  await page
    .locator('#workflow [name="reason"]')
    .fill("Entrega realizada antes de retornar ao caminhão");
  await context.setGeolocation({ latitude: -3.119, longitude: -60.0217, accuracy: 10 });
  await page.locator("#retry-gps").click();
  await page.getByText(/Dentro do local/).waitFor();
  assert.equal(
    await page.locator('#workflow [name="reason"]').inputValue(),
    "Entrega realizada antes de retornar ao caminhão",
  );
  await page.locator('#workflow button[type="submit"]').click();
  holdEvent = "deliver";
  await page.locator('#workflow button[type="submit"]').click();
  await page.getByRole("heading", { name: "Aguarde, sincronizando…", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#workflow[open]").count(), 1);
  assert.equal(fixture.deliveries[0].load.entregue_em, null);
  pendingStoresOverride = 1; // Snapshot still has an obsolete unboarded store.
  while (!releaseEvent) await new Promise((resolve) => setTimeout(resolve, 10));
  releaseEvent();
  releaseEvent = null;
  await page.locator("#notice[open]").waitFor();
  assert.ok(fixture.deliveries[0].load.entregue_em, await page.locator("#notice").innerText());
  assert.equal(
    await page.locator("body").evaluate((el) => el.scrollWidth > innerWidth),
    false,
    "mobile layout overflows",
  );
  assert.deepEqual(errors, []);
  await page.locator("#close-notice").click();
  assert.match(await page.locator(".route-progress").innerText(), /Restam 0 lojas/);
  assert.equal(
    await page.locator("header.route-finished").count(),
    0,
    "deliveries alone do not invent confirmed route closure",
  );
  assert.equal(await page.getByLabel("Entrega confirmada", { exact: true }).count(), 1);
  await page.screenshot({ path: ".local/motorista-preview.png", fullPage: true });
  assert.equal(await page.locator("[data-route-issues]").count(), 0);
  pendingStoresOverride = null; // Server now reflects only the transported stores.
  await page.locator("[data-finalize-route]").click();
  await page.locator('#workflow [type="submit"]').click();
  await page.getByRole("heading", { name: "✓ Rota finalizada", exact: true }).waitFor();
  assert.equal(await page.locator("header.route-finished").count(), 1);
  assert.equal(await page.locator(".delivery-store-line.completed .store-check").count(), 1);
  assert.equal(await page.locator(".attended-stores").count(), 0);
  await page.screenshot({ path: ".local/motorista-route-finished.png", fullPage: true });
  const completedStops = fixture.stops,
    completedDeliveries = fixture.deliveries;
  fixture.stops = [];
  fixture.deliveries = [];
  await page.getByLabel("Mais opções da rota").click();
  await page.locator("[data-act=refresh]").click();
  await page.getByText("Nenhum pedido ativo vinculado a esta rota.", { exact: true }).waitFor();
  assert.equal(await page.getByText(/Nenhuma loja planejada/).count(), 0);
  assert.equal(await page.locator('[data-act="depart"]').isVisible(), false);
  assert.equal(await page.locator("[data-store-load]").count(), 0);
  fixture.stops = completedStops;
  fixture.deliveries = completedDeliveries;
  console.log(
    "PASS: installation, login, wrong QR, duplicate QR, offline persistence/replay, loading, unloading, GPS delivery and mobile layout.",
  );
  await context.close();
  const testContext = await browser.newContext({ serviceWorkers: "block" });
  const testPage = await testContext.newPage();
  const testFixture = structuredClone(fixture);
  testFixture.testMode = true;
  testFixture.testSessionId = "00000000-0000-4000-8000-000000000008";
  testFixture.userId = "00000000-0000-4000-8000-000000000009";
  testFixture.driver.userId = testFixture.userId;
  testFixture.stops[0].name = "Youmart CD";
  const testCalls = [];
  await testPage.route("**/api/motorista/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    testCalls.push(path);
    return route.fulfill({
      json: path.endsWith("test-enter")
        ? { userId: testFixture.userId, date: fixture.date, testMode: true }
        : path.endsWith("/routes")
          ? {
              userId: testFixture.userId,
              routes: [
                {
                  id: testFixture.testSessionId,
                  name: "Rota de teste isolada",
                  date: testFixture.date,
                  stores: 1,
                  boxes: 2,
                  departed: false,
                },
              ],
            }
          : testFixture,
    });
  });
  await testPage.goto(origin + "/motorista/index.html#teste=" + "a".repeat(64));
  await testPage.locator("[data-choose-route]").click();
  await testPage.getByText("TESTE ISOLADO · YOUMART CD", { exact: true }).waitFor();
  assert.equal(
    new URL(testPage.url()).hash,
    "",
    "pairing token must be removed from browser history",
  );
  assert.equal(await testPage.locator("#login").count(), 0);
  assert.ok(testCalls.some((x) => x.endsWith("/test-enter")));
  assert.ok(!testCalls.some((x) => x.endsWith("/login")));
  console.log(
    "PASS: isolated test entry, visible test banner, no Geral account login and pairing token removed from URL.",
  );
  await testPage.evaluate(async (snapshot) => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("youmart-motorista", 1);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("state", "readwrite");
      tx.objectStore("state").put(
        {
          userId: snapshot.userId,
          snapshot,
          queue: [
            {
              eventId: "saved-event",
              operationId: snapshot.deliveries[0].id,
              date: snapshot.date,
              action: "load",
              code: snapshot.deliveries[0].codes[0],
              occurredAt: new Date().toISOString(),
            },
          ],
        },
        "session",
      );
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, testFixture);
  await testPage.route("**/api/motorista/test-enter", (r) =>
    r.fulfill({ status: 401, json: { error: "Link de teste inválido" } }),
  );
  const beforeInvalid = testCalls.length;
  await testPage.goto(origin + "/motorista/index.html#teste=" + "b".repeat(64));
  await testPage.getByRole("heading", { name: "Teste não iniciado" }).waitFor();
  assert.equal(
    testCalls.slice(beforeInvalid).length,
    0,
    "failed test entry must not resume route or queued events",
  );
  const preserved = await testPage.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("youmart-motorista", 1);
      r.onsuccess = () => resolve(r.result);
    });
    return await new Promise((resolve) => {
      const r = db.transaction("state").objectStore("state").get("session");
      r.onsuccess = () => resolve(r.result.queue.length);
    });
  });
  assert.equal(preserved, 1);
  console.log(
    "PASS: rejected test entry preserves the existing queue and does not resume production requests.",
  );
  await testContext.close();
  const offlineContext = await browser.newContext({ serviceWorkers: "allow" });
  const offlinePage = await offlineContext.newPage();
  await offlinePage.goto(origin + "/motorista/index.html");
  await offlinePage.evaluate(() => navigator.serviceWorker.ready);
  await offlinePage.reload();
  await offlineContext.setOffline(true);
  await offlinePage.reload();
  await offlinePage.locator("#login").waitFor();
  assert.match(await offlinePage.title(), /Youmart Motorista/);
  console.log("PASS: real service worker serves application shell with network fully offline.");
  await offlineContext.close();
} finally {
  await browser.close();
  server.close();
}
