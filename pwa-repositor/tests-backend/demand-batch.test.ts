import { describe, expect, it, vi } from "vitest";
import { CDRequestError } from "../../src/features/picklist-cd/cd-request-error";
import {
  draftTotals,
  allocateSuggestions,
  batchStockExceeded,
  batchLineStock,
  updateDraftWithinStock,
  submitDraft,
  type DemandDraft,
} from "../../src/features/picklist-cd/demand-batch";

const draft = (): DemandDraft => ({
  key: "10-3",
  locationId: 10,
  locationName: "Loja",
  categoryName: "Mercearia",
  categoryId: 3,
  requestId: "00000000-0000-4000-8000-000000000001",
  state: "ready",
  quantities: { 41: 6 },
  preview: {
    machineId: 30,
    installationId: 20,
    categoryId: 3,
    planogramId: 9,
    fingerprint: "a".repeat(64),
    lines: [{ id: 41, productId: 501, name: "Produto", par: 12, balance: 5, quantity: 7 }],
    excluded: [],
  },
});
describe("batch demand submission", () => {
  function sharedDrafts() {
    const a = draft();
    a.quantities = { 41: 6 };
    a.preview!.lines[0] = {
      ...a.preview!.lines[0]!,
      quantity: 10,
      available: 10,
      distributionCenterId: 2313,
    };
    const b = {
      ...structuredClone(a),
      key: "store-b",
      locationId: 11,
      locationName: "Loja B",
      quantities: { 41: 4 },
    };
    return [a, b];
  }
  it("shows other stores allocations and the actual remaining limit", () => {
    const [a, b] = sharedDrafts();
    expect(batchLineStock([a!, b!], a!, a!.preview!.lines[0]!)).toMatchObject({
      others: 4,
      limit: 6,
      available: 10,
      peers: [{ store: "Loja B", quantity: 4 }],
    });
  });
  it("caps a manual increase instead of allowing the batch to exceed the CD", () => {
    const rows = sharedDrafts();
    const changed = updateDraftWithinStock(rows, rows[0]!.key, { quantities: { 41: 9 } });
    expect(changed.map((d) => d.quantities[41])).toEqual([6, 4]);
    expect(rows[0]!.quantities[41]).toBe(6);
    expect(batchStockExceeded(changed)).toBe(false);
    const freed = updateDraftWithinStock(changed, "store-b", { quantities: { 41: 2 } });
    const increased = updateDraftWithinStock(freed, rows[0]!.key, { quantities: { 41: 9 } });
    expect(increased.map((d) => d.quantities[41])).toEqual([8, 2]);
  });
  it("shares by product ID even when stores use different planogram line IDs", () => {
    const rows = sharedDrafts();
    rows[1]!.preview!.lines[0]!.id = 99;
    rows[1]!.quantities = { 99: 4 };
    expect(batchLineStock(rows, rows[0]!, rows[0]!.preview!.lines[0]!).others).toBe(4);
    rows[1]!.preview!.lines[0]!.distributionCenterId = 999;
    expect(batchLineStock(rows, rows[0]!, rows[0]!.preview!.lines[0]!).others).toBe(0);
  });
  it("keeps whole packs within the remaining balance", () => {
    const rows = sharedDrafts();
    rows[0]!.preview!.lines[0]!.packing = { id: 1, name: "Pack 4", quantity: 4 };
    expect(batchLineStock(rows, rows[0]!, rows[0]!.preview!.lines[0]!).limit).toBe(4);
    expect(
      updateDraftWithinStock(rows, rows[0]!.key, { quantities: { 41: 8 } })[0]!.quantities[41],
    ).toBe(4);
  });
  it("holds uncertain quantities and counts restored empty drafts when validating capacity", () => {
    const rows = sharedDrafts();
    rows[0]!.state = "uncertain";
    rows[0]!.quantities = { 41: 8 };
    expect(allocateSuggestions(rows)[1]!.quantities[41]).toBe(2);
    rows[1]!.state = "empty";
    expect(batchStockExceeded(rows)).toBe(true);
  });
  it("preserves confirmed VM creation when only route linking failed", async () => {
    const d = {
      ...draft(),
      routeSessionId: "route",
      transportDate: "2026-10-30",
      allowAdditional: true,
    };
    const create = vi.fn().mockResolvedValue({
      id: 99,
      recovered: false,
      routeLinked: false,
      routeError: "Rota mudou",
    });
    const result = await submitDraft(d, create);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        routeSessionId: "route",
        transportDate: "2026-10-30",
        allowAdditional: true,
      }),
    );
    expect(result).toMatchObject({
      state: "created",
      vmId: 99,
      routeLinked: false,
      routeError: "Rota mudou",
    });
    await submitDraft(result, create);
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("shares the same CD availability across stores and does not split a pack", () => {
    const a = draft();
    a.preview!.lines[0] = {
      ...a.preview!.lines[0]!,
      quantity: 40,
      par: 100,
      available: 60,
      distributionCenterId: 2313,
      packing: { id: 2080, name: "40", quantity: 40 },
    };
    a.quantities = { 41: 40 };
    const b = { ...a, key: "11-3", locationId: 11 };
    expect(batchStockExceeded([a, b])).toBe(true);
    const allocated = allocateSuggestions([a, b]);
    expect(allocated.map((d) => d.quantities[41])).toEqual([40, 0]);
    expect(allocated[1]?.state).toBe("empty");
    expect(batchStockExceeded(allocated)).toBe(false);
  });
  it("does not modify an uncertain request while allocating other suggestions", () => {
    const d = { ...draft(), state: "uncertain" as const };
    expect(allocateSuggestions([d])[0]).toBe(d);
  });
  it("uses the lowest availability when combining searches taken at different times", () => {
    const a = draft(),
      b = draft();
    a.quantities = { 41: 60 };
    b.quantities = { 41: 60 };
    a.preview!.lines[0] = {
      ...a.preview!.lines[0]!,
      quantity: 60,
      available: 100,
      distributionCenterId: 2313,
    };
    b.preview = {
      ...b.preview!,
      lines: [{ ...b.preview!.lines[0]!, quantity: 60, available: 80, distributionCenterId: 2313 }],
    };
    expect(allocateSuggestions([a, b]).map((d) => d.quantities[41])).toEqual([60, 20]);
  });
  it("never sends an invalid quantity or an empty picklist", async () => {
    for (const quantity of [NaN, -1, 0, 1.5, 8]) {
      const d = { ...draft(), quantities: { 41: quantity } };
      expect(draftTotals(d).valid).toBe(false);
      const create = vi.fn(async () => ({ id: 999, recovered: false }));
      await submitDraft(d, create);
      expect(create).not.toHaveBeenCalled();
    }
  });
  it("recovers an uncertain creation with the identical payload and request ID", async () => {
    const sent: object[] = [];
    const d = await submitDraft(draft(), async (body) => {
      sent.push(body);
      throw Error("connection lost");
    });
    expect(d.state).toBe("uncertain");
    const recovered = await submitDraft(d, async (body) => {
      sent.push(body);
      return { id: 125, recovered: true };
    });
    expect(sent[1]).toEqual(sent[0]);
    expect(recovered.state).toBe("created");
    expect(recovered.vmId).toBe(125);
    const createAgain = vi.fn(async () => ({ id: 999, recovered: false }));
    await submitDraft(recovered, createAgain);
    expect(createAgain).not.toHaveBeenCalled();
    expect(sent).toHaveLength(2);
  });
  it("requires a new review after live changes and preserves valid reductions", async () => {
    const d = draft();
    const updated = await submitDraft(d, async () => {
      throw new CDRequestError("Changed", 409, {
        ...d.preview,
        fingerprint: "b".repeat(64),
        lines: [
          { ...d.preview.lines[0], quantity: 9, par: 14 },
          { id: 42, productId: 502, name: "Novo", par: 3, balance: 0, quantity: 3 },
        ],
      });
    });
    expect(updated.state).toBe("review");
    expect(updated.quantities).toEqual({ 41: 6, 42: 3 });
    expect(updated.requestId).not.toBe(d.requestId);
    expect(
      await submitDraft(updated, async () => {
        throw Error("must review first");
      }),
    ).toBe(updated);
  });
  it("caps a prior reduction to the new maximum", async () => {
    const d = draft();
    const result = await submitDraft(d, async () => {
      throw new CDRequestError("Changed", 409, {
        ...d.preview,
        lines: [{ ...d.preview.lines[0], quantity: 2 }],
      });
    });
    expect(result.quantities[41]).toBe(2);
  });
  it("marks a known prewrite rejection as blocked without rotating its request ID", async () => {
    const d = draft();
    const result = await submitDraft(d, async () => {
      throw new CDRequestError("Already exists", 409);
    });
    expect(result.state).toBe("blocked");
    expect(result.requestId).toBe(d.requestId);
  });
});

it("keeps only the custom subset after live revalidation, including when new lines appear", async () => {
  const d = { ...draft(), mode: "custom" as const };
  const refreshed = {
    ...d.preview!,
    lines: [...d.preview!.lines, { ...d.preview!.lines[0]!, id: 42, productId: 502 }],
  };
  const result = await submitDraft(d, async () => {
    throw new CDRequestError("Review", 409, refreshed);
  });
  expect(result.quantities).toEqual({ 41: 6, 42: 0 });
});
