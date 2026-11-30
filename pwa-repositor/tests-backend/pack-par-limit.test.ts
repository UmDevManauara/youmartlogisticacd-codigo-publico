import { it, expect } from "vitest";
import { packsBelowPar } from "../../shared/picklist-pack-limit";
import { simulationPreview } from "../../src/lib/cd/simulation.server";
import {
  draftTotals,
  updateDraftWithinStock,
  type DemandDraft,
} from "../../src/features/picklist-cd/demand-batch";
import {
  allocationProducts,
  adjustAllocation,
} from "../../src/features/picklist-cd/demand-redistribution";
import type { DemandPreview } from "../../src/lib/cd/vm-demand.server";
import type { SupabaseClient } from "@supabase/supabase-js";

it.each([
  [18, 0, 4, 16],
  [12, 9, 4, 0],
  [18, 14, 4, 4],
  [18, 18, 4, 0],
  [18, 20, 4, 0],
  [18, -2, 4, 16],
])("caps PAR %s, balance %s, pack %s to %s", (par, balance, pack, want) => {
  expect(packsBelowPar(par, balance, pack)).toBe(want);
});
const preview: DemandPreview = {
  machineId: 1,
  installationId: 2,
  categoryId: 3,
  planogramId: 4,
  fingerprint: "a".repeat(64),
  excluded: [],
  lines: [
    {
      id: 1,
      productId: 5,
      name: "Bebida",
      par: 18,
      balance: 0,
      quantity: 20,
      available: 100,
      distributionCenterId: 1,
      packing: { id: 1, name: "Pack", quantity: 4 },
    },
  ],
};
it.each(["par", "custom"] as const)(
  "uses simulated balance and never rounds above PAR in %s mode",
  async (mode) => {
    const q = {
      select: () => q,
      eq: async () => ({ data: [{ produto_id: 5, quantidade: 9 }], error: null }),
    };
    const p = await simulationPreview({ from: () => q } as unknown as SupabaseClient, 182548, {
      ...preview,
      mode,
    });
    expect(p.lines[0]).toMatchObject({ balance: 9, quantity: 8, targetQuantity: 8 });
    expect(preview.lines[0]!.quantity).toBe(20);
  },
);
it("caps old saved previews in manual adjustments and redistribution and prevents submitting over-PAR packs", () => {
  const d: DemandDraft = {
    key: "a",
    locationId: 182548,
    locationName: "CD",
    categoryId: 3,
    categoryName: "Bebidas",
    requestId: crypto.randomUUID(),
    mode: "custom",
    state: "ready",
    preview,
    quantities: { 1: 20 },
  };
  expect(draftTotals(d).valid).toBe(false);
  const updated = updateDraftWithinStock([d], "a", { quantities: { 1: 20 } });
  expect(updated[0]!.quantities[1]).toBe(16);
  expect(draftTotals(updated[0]!).valid).toBe(true);
  const product = allocationProducts(updated)[0]!;
  expect(product.rows[0]!.cap).toBe(16);
  expect(adjustAllocation(updated, product.key, "a", 1, 1)[0]!.quantities[1]).toBe(16);
});
it("uses simulated rather than real store balance to calculate the custom pack capacity", async () => {
  const q = {
    select: () => q,
    eq: async () => ({ data: [{ produto_id: 5, quantidade: 0 }], error: null }),
  };
  const p = await simulationPreview({ from: () => q } as unknown as SupabaseClient, 182548, {
    ...preview,
    mode: "custom",
    lines: [{ ...preview.lines[0]!, balance: 18, quantity: 0 }],
  });
  expect(p.lines[0]).toMatchObject({ balance: 0, quantity: 16 });
});
