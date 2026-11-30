import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseDemand, previewSeparation, createVmPickingClient } from "../src/lib/vm-picking.ts";
const evidence = JSON.parse(
  readFileSync(new URL("../docs/vm-picking-live-2026-10-19.json", import.meta.url), "utf8"),
);
test("processa resposta real capturada de demanda pendente sem enviar resultado ao VM", () => {
  const row = evidence.reads.find((r: { id: number }) => r.id === 1457);
  assert.equal(row.status_code, 200);
  const demand = parseDemand(row.snapshot, evidence.pendingReference);
  assert.equal(demand.items.length, 9);
  const items = demand.items
    .filter((i) => !i.ignored && i.requested > 0)
    .map((i, index) => ({ lineId: i.lineId, separated: index === 0 ? 0 : i.requested }));
  const result = previewSeparation(demand, { expectedFingerprint: demand.fingerprint, items });
  assert.equal(result.items.length, 4);
  assert.equal(result.totals.requested, 9);
  assert.equal(result.totals.separated, 8);
  assert.equal(result.totals.shortage, 1);
  assert.equal(result.vmWritePerformed, false);
});
test("resposta real já encerrada não é reutilizada; listagem real é aceita", async () => {
  const done = evidence.reads.find((r: { id: number }) => r.id === 1452);
  const d = parseDemand(done.snapshot, { id: 5990530, machineId: 51634, installationId: 147025 });
  assert.throws(
    () => previewSeparation(d, { expectedFingerprint: d.fingerprint, items: [] }),
    /disponível/,
  );
  const listing = evidence.reads.find((r: { id: number }) => r.id === 1456);
  const result = await createVmPickingClient("fake", async () =>
    Response.json(listing.snapshot),
  ).list();
  assert.equal(result.items[0]?.id, 6001150);
});
