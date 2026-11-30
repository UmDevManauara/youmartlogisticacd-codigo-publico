import { describe, it, expect, vi } from "vitest";
import {
  barcodeProducts,
  catalogProduct,
  storeCatalog,
} from "../../src/lib/supply-store-catalog.server";
describe("private store barcode cache", () => {
  it("exports only eligible product identity and exact barcode variants, never balances or PAR", () => {
    const rows = barcodeProducts(
      [
        {
          id: 1,
          name: "Wafer chocolate",
          barcode: "001",
          additional_barcodes: [{ value: "002" }, { barcode: "003" }, "004"],
          inventories: [{ total_quantity: 100 }],
          par_level: 20,
        },
        { id: 2, name: "Other store", barcode: "005" },
        { id: 3, name: "Deleted", barcode: "006", deleted_at: "yesterday" },
        { id: 4, name: "Fractionable", barcode: "007", unit: { fractionable: true } },
      ],
      new Set([1, 3, 4]),
    );
    expect(rows).toEqual([
      { id: 1, name: "Wafer chocolate", barcodes: ["001", "002", "003", "004"] },
    ]);
  });
  it("uses the server-owned snapshot rather than trusting a client product ID", async () => {
    const eq = vi.fn();
    const q: any = {
      select: () => q,
      eq: (...args: any[]) => {
        eq(...args);
        return q;
      },
      gt: () => q,
      single: async () => ({
        data: { produtos: [{ id: 1, name: "Chocolate", barcodes: ["789"] }] },
        error: null,
      }),
    };
    const db: any = { from: () => q };
    expect(await catalogProduct(db, "snapshot", "store", "789")).toMatchObject({ id: 1 });
    expect(await catalogProduct(db, "snapshot", "store", "unknown")).toBeNull();
    expect(eq).toHaveBeenCalledWith("local_id", "store");
  });
  it("does not guess when a barcode belongs to two products", async () => {
    const q: any = {
      select: () => q,
      eq: () => q,
      gt: () => q,
      single: async () => ({
        data: {
          produtos: [
            { id: 1, barcodes: ["789"] },
            { id: 2, barcodes: ["789"] },
          ],
        },
        error: null,
      }),
    };
    expect(await catalogProduct({ from: () => q } as any, "snapshot", "store", "789")).toBeNull();
  });
  it("rejects expired snapshots and checks route authorization before reading store metadata", async () => {
    const q: any = {
      select: () => q,
      eq: () => q,
      gt: () => q,
      single: async () => ({ data: null, error: Error("expired") }),
    };
    await expect(
      catalogProduct({ from: () => q } as any, "snapshot", "store", "789"),
    ).rejects.toThrow(/Atualize/);
    const from = vi.fn();
    await expect(
      storeCatalog({ from, rpc: async () => ({ data: false }) } as any, "user", "store"),
    ).rejects.toThrow(/rota/);
    expect(from).not.toHaveBeenCalled();
  });
});
