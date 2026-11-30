import { test } from "node:test";
import assert from "node:assert/strict";
import { createVmPickingClient, parseDemand, previewSeparation } from "../src/lib/vm-picking.ts";
const reference = { id: 100, machineId: 20, installationId: 30 };
function fixture() {
  return {
    id: 100,
    updated_at: "2026-10-19T10:00:00Z",
    distribution_center_id: 2313,
    supply_category_id: 10095,
    separate_status: "pending",
    pending: true,
    items: [
      { id: 1, planogram_item_id: 11, good_id: 50, quantity: 3, ignored: false, barcodes: ["123"] },
      { id: 2, planogram_item_id: 12, good_id: 50, quantity: 2, ignored: false, barcodes: ["123"] },
      {
        id: 3,
        planogram_item_id: 13,
        good_id: 51,
        quantity: 4,
        ignored: true,
        ignore_reason: "Sem saldo",
        barcodes: [],
      },
    ],
  };
}
test("mantém linhas diferentes do mesmo produto e a demanda original na simulação", () => {
  const original = fixture();
  const d = parseDemand(original, reference);
  const result = previewSeparation(d, {
    expectedFingerprint: d.fingerprint,
    items: [
      { lineId: 1, separated: 3 },
      { lineId: 2, separated: 1 },
    ],
  });
  assert.equal(result.items.length, 2);
  assert.equal(result.totals.shortage, 1);
  assert.equal(original.items[1]!.quantity, 2);
  assert.equal(result.canFinalizeVm, false);
  assert.equal(result.vmWritePerformed, false);
});
test("rejeita resultado obsoleto, linhas desconhecidas/duplicadas/ignoradas e pendências", () => {
  const d = parseDemand(fixture(), reference),
    f = d.fingerprint;
  assert.throws(() => previewSeparation(d, { expectedFingerprint: "outra", items: [] }), /mudou/);
  for (const items of [
    [{ lineId: 1, separated: 1 }],
    [
      { lineId: 1, separated: 1 },
      { lineId: 1, separated: 1 },
    ],
    [
      { lineId: 1, separated: 1 },
      { lineId: 3, separated: 1 },
    ],
    [
      { lineId: 1, separated: 1 },
      { lineId: 999, separated: 1 },
    ],
  ])
    assert.throws(() => previewSeparation(d, { expectedFingerprint: f, items }));
});
test("zero é válido, excedente é bloqueado, separação finalizada não é reutilizada", () => {
  const raw = fixture(),
    d = parseDemand(raw, reference);
  assert.equal(
    previewSeparation(d, {
      expectedFingerprint: d.fingerprint,
      items: [
        { lineId: 1, separated: 0 },
        { lineId: 2, separated: 0 },
      ],
    }).totals.shortage,
    5,
  );
  assert.throws(
    () =>
      previewSeparation(d, {
        expectedFingerprint: d.fingerprint,
        items: [
          { lineId: 1, separated: 4 },
          { lineId: 2, separated: 0 },
        ],
      }),
    /Excedente/,
  );
  raw.separate_status = "separated";
  const done = parseDemand(raw, reference);
  assert.throws(
    () => previewSeparation(done, { expectedFingerprint: done.fingerprint, items: [] }),
    /disponível/,
  );
});
test("cliente usa somente GET documentado, sem estoque, restock ou escrita", async () => {
  const requests: { url: URL; method: string }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: new URL(String(input)), method: init?.method || "GET" });
    return Response.json(fixture());
  }) as typeof fetch;
  const client = createVmPickingClient("token-ficticio", fetcher);
  await client.detail(reference);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.method, "GET");
  assert.equal(requests[0]!.url.pathname, "/api/v1/machines/20/installations/30/pick_lists/100");
  assert.equal(requests[0]!.url.searchParams.get("show_all_items"), "true");
  assert.equal(Object.keys(client).sort().join(","), "detail,list");
});
test("filtra defensivamente respostas de listagem e não devolve campos crus", async () => {
  const base = {
    id: 100,
    machine_id: 20,
    installation_id: 30,
    status: "confirmed",
    separate_status: "pending",
    distribution_center_id: 2313,
    supply_category_id: 10095,
    created_at: "2026-10-19T10:00:00Z",
    routes: [],
    url: "não deve sair no DTO",
  };
  const fetcher = (async () =>
    Response.json([
      base,
      { ...base, id: 101, status: "applied" },
      { ...base, id: 102, separate_status: "separated" },
    ])) as typeof fetch;
  const result = await createVmPickingClient("fake", fetcher).list();
  assert.equal(result.items.length, 1);
  assert.equal("url" in result.items[0]!, false);
});
test("erros de rede não expõem URL nem token; credencial ausente não vira demo", async () => {
  assert.throws(() => createVmPickingClient(""), /configurado/);
  const client = createVmPickingClient("nao-expor", async () => {
    throw Error("URL com access_token=nao-expor");
  });
  await assert.rejects(
    () => client.detail(reference),
    (e) =>
      e instanceof Error && !e.message.includes("nao-expor") && !e.message.includes("access_token"),
  );
});
test("parser recusa identidade trocada e resposta incompleta; fingerprint não muda com hora da leitura", () => {
  assert.throws(() => parseDemand({ ...fixture(), id: 999 }, reference), /corresponde/);
  assert.throws(() => parseDemand({ ...fixture(), items: null }, reference));
  assert.equal(
    parseDemand(fixture(), reference, "primeira").fingerprint,
    parseDemand(fixture(), reference, "segunda").fingerprint,
  );
});
