import { describe, it, expect } from "vitest";
import {
  operationStatus,
  progress,
  needsAttention,
  type Operation,
  activeMerchandiseOperation,
  inMerchandiseHistory,
  merchandiseCounts,
} from "../../src/features/picklist-cd/management-model";
function operation(): Operation {
  return {
    id: "operation",
    vm_id: 12,
    data_rota: "2026-10-19",
    rota: "Rota A",
    liberada: true,
    etapa: "separacao",
    revisao: 3,
    pronto_em: null,
    dados: {
      id: "12",
      store: "Forest Hill",
      machine: "App",
      route: "Rota A",
      category: "Mercadoria",
      createdAt: "2026-10-19T12:00:00Z",
      status: "in_separation",
      products: [{ id: "line", name: "Arroz", category: "Mercearia", requested: 5, barcodes: [] }],
      entries: { line: { quantity: 3, confirmed: false, by: "Ana", at: "2026-10-19T12:00:00Z" } },
    },
  };
}
describe("Gestão da separação", () => {
  it("keeps overdue unfinished orders but excludes direct VM application and cancellation from cards and counts", () => {
    const o = operation();
    const day = "2026-11-09";
    expect(activeMerchandiseOperation(o, day)).toBe(true);
    expect(merchandiseCounts([o], day).separacao).toBe(1);
    for (const status of ["applied", "cancelled"] as const) {
      o.vm_estado = { status, checkedAt: day };
      expect(activeMerchandiseOperation(o, day)).toBe(false);
      expect(inMerchandiseHistory(o)).toBe(true);
      expect(merchandiseCounts([o], day)).toEqual({
        separacao: 0,
        transporte: 0,
        abastecimento: 0,
      });
      o.etapa = "estoque_pronto";
      expect(merchandiseCounts([o], day).separacao).toBe(0);
    }
  });
  it("retains today's completed supply in the daily board but sends older completed supplies to history", () => {
    const o = operation();
    o.etapa = "abastecido";
    o.vm_estado = { status: "applied", checkedAt: o.data_rota };
    expect(inMerchandiseHistory(o)).toBe(true);
    expect(activeMerchandiseOperation(o, "2026-11-09")).toBe(false);
    expect(merchandiseCounts([o], "2026-11-09").abastecimento).toBe(0);
    expect(activeMerchandiseOperation(o, o.data_rota)).toBe(true);
    expect(merchandiseCounts([o], o.data_rota).abastecimento).toBe(1);
    o.vm_estado.status = "cancelled";
    expect(activeMerchandiseOperation(o, o.data_rota)).toBe(false);
  });
  it("does not report an unfinished count as a finalized shortage", () => {
    const o = operation();
    expect(progress(o)).toMatchObject({ total: 5, counted: 3, shortages: [] });
    o.dados.entries["line"]!.confirmed = true;
    expect(progress(o).shortages.map((p) => p.id)).toEqual(["line"]);
  });
  it("distinguishes a normal pending sync from a result that requires attention", () => {
    const o = operation();
    o.dados.vmSync = { status: "pending" };
    expect(needsAttention(o)).toBe(false);
    o.dados.vmSync.status = "uncertain";
    expect(needsAttention(o)).toBe(true);
    o.dados.vmSync.status = "confirmed";
    expect(needsAttention(o)).toBe(false);
  });
  it("shows the three transport states with distinct visual tones", () => {
    const o = operation();
    o.etapa = "coletado";
    expect(operationStatus(o)).toMatchObject({ label: "Coletando", tone: "collecting" });
    o.etapa = "transito";
    expect(operationStatus(o)).toMatchObject({ label: "Em trânsito", tone: "transit" });
    o.etapa = "entregue";
    expect(operationStatus(o)).toMatchObject({ label: "Entregue à loja", tone: "delivered" });
  });
  it("shows store checking and completed replenishment states", () => {
    const o = operation();
    o.etapa = "conferindo";
    expect(operationStatus(o)).toMatchObject({ label: "Em conferência", tone: "checking" });
    o.etapa = "abastecido";
    expect(operationStatus(o)).toMatchObject({
      label: "Abastecimento concluído",
      tone: "delivered",
    });
  });
});
