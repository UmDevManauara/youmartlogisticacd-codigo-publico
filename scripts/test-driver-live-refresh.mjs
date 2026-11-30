import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";

const source = await readFile("public/motorista/app.js", "utf8");
const code = source.slice(
  source.indexOf("function canRefreshQuietly()"),
  source.indexOf("async function refresh()"),
);
let resolveRequest,
  calls = 0,
  renders = 0,
  saved = 0;
const snapshot = { userId: "driver", deliveries: [] };
const details = { open: true, querySelector: () => ({ textContent: "BOX-1 coletada" }) };
const c = vm.createContext({
  bootReady: true,
  routeChosen: true,
  choosingRoute: false,
  online: true,
  busy: false,
  acting: false,
  scanBusy: false,
  refreshing: false,
  interactionVersion: 0,
  scanner: { open: false },
  notice: { open: false },
  workflow: { open: false },
  state: { userId: "driver", snapshot, queue: [] },
  date: "2026-10-29",
  today: () => "2026-10-29",
  document: { hidden: false, activeElement: { matches: () => false } },
  window: { scrollX: 0, scrollY: 420, scrollTo: (x, y) => assert.equal(y, 420) },
  app: { querySelectorAll: () => [details], querySelector: () => null },
  routeSnapshot: () => {
    calls++;
    return new Promise((r) => {
      resolveRequest = r;
    });
  },
  persist: async () => {
    saved++;
  },
  render: () => {
    renders++;
    details.open = false;
  },
});
vm.runInContext(code, c);
const response = () => ({ userId: "driver", deliveries: [{ id: "new-box" }] });
let pending = c.refreshQuietly();
await c.refreshQuietly();
assert.equal(calls, 1, "only one request in flight");
resolveRequest(response());
await pending;
assert.equal(renders, 1);
assert.equal(saved, 1);
assert.equal(details.open, true);
for (const key of ["busy", "acting", "scanBusy"]) {
  c[key] = true;
  await c.refreshQuietly();
  c[key] = false;
}
c.scanner.open = true;
await c.refreshQuietly();
c.scanner.open = false;
c.notice.open = true;
await c.refreshQuietly();
c.notice.open = false;
c.state.queue.push({ eventId: "offline" });
await c.refreshQuietly();
c.state.queue.pop();
c.document.activeElement.matches = () => true;
await c.refreshQuietly();
c.document.activeElement.matches = () => false;
assert.equal(calls, 1, "no request during interaction or pending work");
pending = c.refreshQuietly();
c.acting = true;
resolveRequest(response());
await pending;
assert.equal(saved, 1, "late response discarded after action starts");
c.acting = false;
pending = c.refreshQuietly();
c.interactionVersion++;
resolveRequest(response());
await pending;
assert.equal(saved, 1, "late response discarded even after an action has finished");
pending = c.refreshQuietly();
c.date = "2026-10-28";
resolveRequest(response());
await pending;
assert.equal(saved, 1, "late response discarded after date changes");
c.date = "2026-10-29";
pending = c.refreshQuietly();
resolveRequest(snapshot);
await pending;
assert.equal(renders, 2);
pending = c.refreshQuietly();
resolveRequest(snapshot);
await pending;
assert.equal(renders, 2, "unchanged data does not redraw");
console.log(
  "PASS: live refresh, concurrency, stale responses, queue, forms, scanner, scroll and expanded details.",
);
