import { describe, it, expect } from "vitest";
import { buildRouteChecklist, type ChecklistOperation } from "../../src/lib/route-checklist";
import type { DriverRoute } from "../../src/lib/driver-contract";
import { createRouteChecklistPdf } from "../../src/features/routes/route-checklist-pdf";
import { mkdir, writeFile } from "node:fs/promises";
const route = {
  title: "Rota Matheus",
  date: "2026-11-10",
  driver: { name: "Matheus", plate: "ABC1D23" },
  stops: [
    { vmLocationIds: [42], name: "Acácias" },
    { vmLocationIds: [41], name: "Youmart CD" },
  ],
} as DriverRoute;
const op = (id = "1", store = "41", session = "today"): ChecklistOperation => ({
  id,
  vm_id: Number(id),
  local_id: store,
  local_nome: store === "41" ? "Youmart CD" : "Acácias",
  rota_local_sessao: session,
  etapa: "estoque_pronto",
  dados: {
    id,
    store: "Loja",
    storeId: Number(store),
    machine: "Loja",
    route: "Rota",
    category: "Geral",
    createdAt: "2026-11-09",
    status: "separated",
    products: [],
    entries: {},
    boxes: [
      {
        id: "box-" + id,
        code: "CX-" + id,
        number: 1,
        status: "closed",
        items: { p: 2 },
        openedAt: "2026-11-09",
      },
    ],
    packs: [],
  },
});
describe("truck route checklist", () => {
  it("uses the exact route session rather than driver or order creation day", () => {
    const waiting = op("2");
    waiting.etapa = "separacao";
    waiting.dados.status = "in_separation";
    const report = buildRouteChecklist("today", route, [op(), op("3", "41", "old-route"), waiting]);
    expect(report.total).toBe(2);
    expect(report.completed).toBe(1);
    expect(report.ready).toBe(false);
  });
  it("blocks open boxes, provisional labels, missing orders and unfinished packs", () => {
    const o = op();
    o.dados.boxes![0]!.status = "open";
    expect(buildRouteChecklist("today", route, [o]).ready).toBe(false);
    o.dados.boxes![0]!.status = "closed";
    o.dados.boxes![0]!.provisional = true;
    expect(buildRouteChecklist("today", route, [o]).ready).toBe(false);
    o.dados.boxes![0]!.provisional = false;
    o.vm_estado = { status: "missing", checkedAt: "2026-11-09" };
    expect(buildRouteChecklist("today", route, [o]).ready).toBe(false);
    delete o.vm_estado;
    o.dados.packs = [
      {
        lineId: "pack",
        productId: 5,
        name: "Produto",
        requested: 12,
        unitsPerPack: 6,
        count: 2,
        quantity: 12,
        ready: false,
        responsible: "Separador",
      },
    ];
    expect(buildRouteChecklist("today", route, [o]).ready).toBe(false);
    o.dados.packs[0]!.ready = true;
    expect(buildRouteChecklist("today", route, [o]).ready).toBe(true);
  });
  it("consolidates boxes and packs in planned store order and rejects duplicate labels", () => {
    const a = op(),
      b = op("2", "42"),
      c = op("3");
    a.dados.packs = [
      {
        lineId: "pack",
        productId: 5,
        name: "Água mineral",
        requested: 18,
        unitsPerPack: 6,
        count: 3,
        quantity: 18,
        ready: true,
        responsible: "Separador",
      },
    ];
    const report = buildRouteChecklist("today", route, [a, b, c]);
    expect(report.ready).toBe(true);
    expect(report.boxes).toBe(3);
    expect(report.packs).toBe(3);
    expect(report.stores.map((s) => s.id)).toEqual(["42", "41"]);
    expect(report.stores[1]!.picklists).toEqual([1, 3]);
    c.dados.boxes![0]!.code = "CX-1";
    expect(buildRouteChecklist("today", route, [a, c]).ready).toBe(false);
  });
  it("does not issue an empty manifest or include externally applied/cancelled orders", () => {
    const a = op();
    a.vm_estado = { status: "cancelled", checkedAt: "2026-11-09" };
    expect(buildRouteChecklist("today", route, [a]).ready).toBe(false);
    a.vm_estado.status = "applied";
    expect(buildRouteChecklist("today", route, [a]).total).toBe(0);
    expect(buildRouteChecklist("today", route, []).ready).toBe(false);
  });
  it("creates a paginated PDF with many volumes and Portuguese names", async () => {
    const a = op();
    a.local_nome = "Morada dos Pássaros";
    a.dados.boxes = Array.from({ length: 95 }, (_, i) => ({
      id: "b" + i,
      code: "TEST-" + String(i).padStart(3, "0"),
      number: i + 1,
      status: "closed" as const,
      items: { p: 2 },
      openedAt: "2026-11-09",
    }));
    const report = buildRouteChecklist("today", route, [a], new Date("2026-11-09T18:00:00Z"));
    const bytes = await createRouteChecklistPdf(report);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    await mkdir("../.local", { recursive: true });
    await writeFile("../.local/test-truck-checklist.pdf", bytes);
    await expect(createRouteChecklistPdf({ ...report, ready: false })).rejects.toThrow("Finalize");
  });
});
