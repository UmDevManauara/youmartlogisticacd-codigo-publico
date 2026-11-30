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
    res.setHeader(
      "Content-Type",
      {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
      }[extname(path)] || "application/octet-stream",
    );
    res.end(await readFile(path));
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/motorista/index.html`;
const browser = await chromium.launch();
const routes = [
  { id: "old-route", date: "2026-11-02", name: "Rota antiga", stores: 1, boxes: 1 },
  { id: "today-route", date: "2026-11-03", name: "Rota atual", stores: 1, boxes: 1 },
  { id: "future-route", date: "2026-11-04", name: "Rota futura", stores: 1, boxes: 1 },
];
const snapshot = {
  userId: "driver",
  date: "2026-11-02",
  testSessionId: "old-route",
  title: "Rota antiga",
  testMode: true,
  routeOnly: true,
  driver: { id: "truck", userId: "driver", name: "Matheus", plate: "TESTE" },
  stops: [
    {
      id: "store",
      name: "Youmart CD",
      status: "pendente",
      address: "Rua teste",
      latitude: null,
      longitude: null,
    },
  ],
  deliveries: [
    {
      id: "operation",
      stopId: "store",
      name: "Youmart CD",
      stage: "estoque_pronto",
      codes: ["YC-000001"],
      load: null,
      blocked: null,
    },
  ],
};
async function save(page, state) {
  await page.evaluate(async (state) => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("youmart-motorista", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("state");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("state", "readwrite");
      tx.objectStore("state").put(state, "session");
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, state);
}
async function saved(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("youmart-motorista", 1);
      r.onsuccess = () => resolve(r.result);
    });
    const state = await new Promise((resolve) => {
      const r = db.transaction("state").objectStore("state").get("session");
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    return state;
  });
}
try {
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 390, height: 844 },
  });
  await context.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", { get: () => false }),
  );
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.install({ time: new Date("2026-11-03T16:00:00Z") });
  let allowReplay = false;
  const replay = [];
  await page.route("**/api/motorista/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/routes")) return route.fulfill({ json: { userId: "driver", routes } });
    if (path.endsWith("/event")) {
      const e = route.request().postDataJSON();
      replay.push({ event: e, route: route.request().headers()["x-ym-route"] });
      return route.fulfill({
        status: allowReplay ? 200 : 503,
        json: allowReplay
          ? { load: { coletadas: ["YC-000001"] } }
          : { error: "Conexão ainda indisponível" },
      });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto(url);
  await page.locator("#login").waitFor();
  await save(page, {
    userId: "driver",
    snapshot,
    selectedRouteId: "old-route",
    availableRoutes: routes,
    queue: [
      {
        eventId: "saved-before-update",
        operationId: "operation",
        date: "2026-11-02",
        routeSessionId: "old-route",
        action: "load",
        code: "YC-000001",
        occurredAt: "2026-11-02T16:00:00Z",
      },
    ],
  });
  await page.reload();
  await page.getByRole("heading", { name: "Escolher rota", exact: true }).waitFor();
  assert.equal(await page.locator("[data-choose-route]").count(), 1);
  assert.equal(await page.locator('[data-choose-route="today-route"]').isDisabled(), true);
  assert.equal((await saved(page)).queue.length, 1);
  assert.equal(
    (await saved(page)).snapshot.date,
    "2026-11-02",
    "old snapshot is preserved, not exposed as an operational route",
  );
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await page.waitForFunction(
    () => document.querySelector("[data-refresh-routes]")?.disabled === false,
  );
  assert.equal((await saved(page)).queue.length, 1, "failed replay preserves the original event");
  allowReplay = true;
  await page.getByRole("button", { name: "Sincronizar registros", exact: true }).click();
  await page.getByRole("button", { name: "Atualizar rotas", exact: true }).waitFor();
  assert.equal((await saved(page)).queue.length, 0);
  assert.ok(replay.length >= 2);
  assert.ok(
    replay.every(
      (r) =>
        r.event.date === "2026-11-02" &&
        r.event.eventId === "saved-before-update" &&
        r.route === "old-route",
    ),
    "old event is synchronized against its original route/date",
  );
  assert.equal(await page.locator('[data-choose-route="today-route"]').isEnabled(), true);
  assert.deepEqual(errors, []);
  await context.close();

  const clockContext = await browser.newContext({ serviceWorkers: "block" }),
    clockPage = await clockContext.newPage();
  clockPage.on("pageerror", (e) => errors.push(e.message));
  await clockPage.clock.install({ time: new Date("2026-11-04T03:59:50Z") });
  const current = {
    ...snapshot,
    date: "2026-11-03",
    testSessionId: "today-route",
    title: "Rota atual",
  };
  await clockPage.route("**/api/motorista/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: path.endsWith("/routes")
        ? { userId: "driver", routes }
        : path.endsWith("/route")
          ? current
          : { summary: { lojas_pendentes: 1 } },
    });
  });
  await clockPage.goto(url);
  await clockPage.locator("#login").waitFor();
  await save(clockPage, {
    userId: "driver",
    snapshot: current,
    selectedRouteId: "today-route",
    availableRoutes: routes,
    queue: [],
  });
  await clockPage.reload();
  await clockPage.locator('[data-choose-route="today-route"]').click();
  await clockPage.getByRole("heading", { name: "Coleta de caixas", exact: true }).waitFor();
  await clockPage.clock.fastForward(21000);
  await clockPage.getByRole("heading", { name: "Escolher rota", exact: true }).waitFor();
  await clockPage.locator('[data-choose-route="future-route"]').waitFor();
  assert.equal(await clockPage.locator("[data-choose-route]").count(), 1);
  assert.equal(await clockPage.locator('[data-choose-route="today-route"]').count(), 0);
  assert.equal((await saved(clockPage)).snapshot.date, "2026-11-03");
  assert.deepEqual(errors, []);
  await clockContext.close();
  console.log(
    "PASS: today-only cached routes, old/future hidden, offline queue preserved and replayed with original identity, and Manaus midnight switches to the new day.",
  );
} finally {
  await browser.close();
  server.close();
}
