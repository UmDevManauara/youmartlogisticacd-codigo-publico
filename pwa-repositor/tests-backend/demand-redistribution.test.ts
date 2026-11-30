import { describe, it, expect } from "vitest";
import {
  redistributeLowStock,
  allocationProducts,
  adjustAllocation,
  applyAllocationChanges,
  allocationFree,
} from "../../src/features/picklist-cd/demand-redistribution";
import {
  allocateSuggestions,
  updateDraftWithinStock,
  type DemandDraft,
} from "../../src/features/picklist-cd/demand-batch";
const row = (key: string, balance: number, q: number, stock = 6, pack = 1): DemandDraft => ({
  key,
  requestId: key,
  locationId: Number(key) || 1,
  locationName: "Loja " + key,
  categoryId: 3,
  categoryName: "Mercearia",
  state: q ? "ready" : "empty",
  quantities: { 41: q },
  preview: {
    machineId: 30,
    installationId: 20,
    categoryId: 3,
    planogramId: 9,
    fingerprint: "a".repeat(64),
    excluded: [],
    lines: [
      {
        id: 41,
        productId: 501,
        distributionCenterId: 1,
        name: "Arroz",
        balance,
        par: pack > 1 ? 30 : 10,
        quantity: pack === 1 ? 6 : 12,
        available: stock,
        ...(pack > 1 ? { packing: { id: 9, name: "Pack", quantity: pack } } : {}),
      },
    ],
  },
});
const quantities = (d: DemandDraft[]) => d.map((d) => d.quantities[41]);
describe("Low CD stock redistribution", () => {
  it("moves scarce stock from a stocked store to zero-stock stores, sharing ties fairly", () => {
    const input = [row("1", 5, 6), row("2", 0, 0), row("3", 0, 0)];
    expect(quantities(redistributeLowStock(input))).toEqual([0, 3, 3]);
    expect(quantities(input)).toEqual([6, 0, 0]);
  });
  it("preserves products without scarcity and prioritizes lower nonzero balances", () => {
    expect(quantities(redistributeLowStock([row("1", 5, 6), row("2", 1, 0)]))).toEqual([0, 6]);
    const input = [row("1", 0, 2, 30), row("2", 1, 3, 30)];
    expect(redistributeLowStock(input)).toEqual(input);
  });
  it("uses whole packs and leaves unusable remainder in the free pool", () => {
    const next = redistributeLowStock([row("1", 2, 12, 14, 6), row("2", 0, 0, 14, 6)]);
    expect(quantities(next)).toEqual([0, 12]);
    expect(allocationFree(allocationProducts(next)[0]!)).toBe(2);
  });
  it.each(["uncertain", "review", "blocked"] as const)(
    "does not take stock protected by a %s order",
    (state) => {
      const input = [{ ...row("1", 5, 2), state }, row("2", 0, 0)];
      expect(quantities(redistributeLowStock(input))).toEqual([2, 4]);
    },
  );
  it("never includes completed or unsearched orders and keeps different CDs separate", () => {
    const other = row("3", 0, 0);
    other.preview!.lines[0]!.distributionCenterId = 2;
    const input = [row("1", 5, 6), other, { ...row("2", 0, 6), state: "created" as const }];
    expect(redistributeLowStock(input)).toEqual(input);
  });
  it("does not fabricate stock availability or erase invalid quantities", () => {
    const unknown = row("1", 0, 2);
    unknown.preview!.lines[0]!.available = null;
    expect(redistributeLowStock([unknown])).toEqual([unknown]);
    const invalid = row("2", 0, NaN);
    expect(redistributeLowStock([row("1", 5, 6), invalid])[1]!.quantities[41]).toBeNaN();
  });
  it("keeps custom choices, but preserves their desired quantities when sharing initially reduces them", () => {
    const custom = { ...row("2", 0, 4), mode: "custom" as const };
    const initial = allocateSuggestions([row("1", 5, 6), custom]);
    expect(initial[1]!.quantities[41]).toBe(0);
    expect(initial[1]!.allocationTargets?.[41]).toBe(4);
    expect(quantities(redistributeLowStock(initial))).toEqual([2, 4]);
    expect(
      quantities(redistributeLowStock([row("1", 5, 6), { ...row("2", 0, 0), mode: "custom" }])),
    ).toEqual([6, 0]);
  });
  it("records edited custom demand before the existing shared-stock cap reduces it", () => {
    const input = [row("1", 5, 6), { ...row("2", 0, 0), mode: "custom" as const }];
    const edited = updateDraftWithinStock(input, "2", { quantities: { 41: 4 } });
    expect(edited[1]!.quantities[41]).toBe(0);
    expect(edited[1]!.allocationTargets?.[41]).toBe(4);
  });
  it("moves units through the free pool, never stealing or exceeding a store cap", () => {
    const input = [row("1", 0, 6), row("2", 0, 0)];
    expect(adjustAllocation(input, "1:501", "2", 41, 1)).toEqual(input);
    const minus = adjustAllocation(input, "1:501", "1", 41, -1),
      plus = adjustAllocation(minus, "1:501", "2", 41, 1);
    expect(quantities(plus)).toEqual([5, 1]);
    expect(allocationFree(allocationProducts(plus)[0]!)).toBe(0);
    expect(quantities(input)).toEqual([6, 0]);
  });
  it("applies staged changes atomically and rejects stale or oversized distributions", () => {
    const input = [row("1", 0, 6), row("2", 0, 0)],
      next = adjustAllocation(adjustAllocation(input, "1:501", "1", 41, -1), "1:501", "2", 41, 1);
    expect(quantities(applyAllocationChanges(input, input, next))).toEqual([5, 1]);
    expect(() =>
      applyAllocationChanges([{ ...input[0]!, state: "sending" }, input[1]!], input, next),
    ).toThrow("mudou");
    expect(() =>
      applyAllocationChanges(input, input, [input[0]!, { ...input[1]!, quantities: { 41: 6 } }]),
    ).toThrow("ultrapassa");
  });
});
