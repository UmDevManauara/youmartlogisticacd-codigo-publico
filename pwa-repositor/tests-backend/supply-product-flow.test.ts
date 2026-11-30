import { beforeEach, describe, it, expect, vi } from "vitest";
const f = vi.hoisted(() => ({
  resolve: vi.fn(),
  catalog: vi.fn(),
  allowed: true,
  previous: null as number | null,
  extra: false,
}));
vi.mock("../../src/lib/supply-product-catalog.server", () => ({ resolveSupplyProduct: f.resolve }));
vi.mock("../../src/lib/supply-store-catalog.server", () => ({ catalogProduct: f.catalog }));
import { supplyProductAction } from "../../src/lib/supply-product-flow.server";
const id = "00000000-0000-4000-8000-000000000001";
function database() {
  return {
    rpc: vi.fn(async (name: string) => ({
      error: null,
      data:
        name === "cd_abastecimento_autorizado"
          ? f.allowed
          : { ticket: id, lineId: f.extra ? "extra:9" : "line", extra: f.extra },
    })),
    from: (table: string) => {
      const row =
        table === "cd_operacoes"
          ? {
              id,
              local_id: "4",
              dados: {
                products: [{ id: "line", vmProductId: 8 }],
                boxes: [{ code: "BOX-1", items: { line: 2 } }],
              },
            }
          : table === "cd_locais"
            ? { vm_location_id: 4 }
            : table === "cd_abastecimento_itens"
              ? f.previous === null
                ? null
                : { quantidade: f.previous }
              : null;
      const q = {
        select: () => q,
        eq: () => q,
        single: async () => ({ data: row, error: null }),
        maybeSingle: async () => ({ data: row, error: null }),
      };
      return q;
    },
  } as any;
}
const input = { storeId: id, operationId: id, code: "BOX-1", barcode: "789", eventId: id };
beforeEach(() => {
  f.allowed = true;
  f.extra = false;
  f.previous = null;
  f.resolve.mockReset();
  f.catalog.mockReset();
  f.catalog.mockResolvedValue({ id: 8, name: "Produto", barcode: "789" });
  f.resolve.mockResolvedValue({ id: 8, name: "Produto", barcode: "789" });
});
describe("supply barcode authorization and extras", () => {
  it("validates a downloaded store barcode without contacting VM", async () => {
    const db = database();
    const result = await supplyProductAction(db, id, {
      ...input,
      catalogId: id,
      expectedRevision: 0,
    });
    expect(result.product.id).toBe("line");
    expect(f.resolve).not.toHaveBeenCalled();
    expect(f.catalog).toHaveBeenCalledWith(db, id, id, "789");
    expect(db.rpc).toHaveBeenCalledWith(
      "cd_abastecimento_validar_produto_versao",
      expect.objectContaining({ p_revisao: 0 }),
    );
  });
  it("does not overwrite a changed count from an offline draft", async () => {
    const db = database();
    await expect(
      supplyProductAction(db, id, { ...input, catalogId: id, expectedRevision: 2 }),
    ).rejects.toThrow(/atualizada/);
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });
  it("returns a validation ticket without expected quantity", async () => {
    const result = await supplyProductAction(database(), id, input);
    expect(result).toEqual({
      ticket: id,
      lineId: "line",
      extra: false,
      alreadySaved: false,
      product: {
        id: "line",
        name: "Produto",
        extra: false,
        previousQuantity: null,
        imageUrl: null,
        lineRevision: 0,
      },
    });
  });
  it("rejects the wrong product selected by name without issuing a ticket", async () => {
    const db = database();
    expect(await supplyProductAction(db, id, { ...input, expectedLine: "different" })).toEqual({
      wrongProduct: true,
      product: { name: "Produto" },
    });
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });
  it("requires explicit consent and store eligibility for extras", async () => {
    f.resolve.mockResolvedValue({ id: 9, name: "Extra", barcode: "789" });
    f.extra = true;
    expect(await supplyProductAction(database(), id, input)).toEqual({
      needsAddition: true,
      product: { name: "Extra" },
    });
    const result = await supplyProductAction(database(), id, { ...input, add: true });
    expect(result.product.id).toBe("extra:9");
    expect(f.resolve).toHaveBeenCalledWith("789", 4, true);
  });
  it("does not allow an unavailable extra or a store outside the route", async () => {
    f.resolve
      .mockResolvedValueOnce({ id: 9, name: "Extra", barcode: "789" })
      .mockResolvedValueOnce(null);
    expect(await supplyProductAction(database(), id, { ...input, add: true })).toEqual({
      unavailable: true,
    });
    f.allowed = false;
    await expect(supplyProductAction(database(), id, input)).rejects.toThrow(/loja/);
  });
  it("returns only the previously entered actual count on a repeated scan", async () => {
    f.previous = 1;
    expect((await supplyProductAction(database(), id, input)).product.previousQuantity).toBe(1);
  });
});
