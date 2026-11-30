import { describe, it, expect } from "vitest";
import { catalogDelta } from "../../src/lib/supply-catalog-delta";
describe("store catalog incremental refresh", () => {
  it("sends only added, changed and removed product identities", () => {
    const original = [
      { id: 1, name: "Wafer", barcodes: ["001"] },
      { id: 2, name: "Pão", barcodes: ["002"] },
      { id: 3, name: "Retirado", barcodes: ["003"] },
    ];
    const current = [
      original[0],
      { id: 2, name: "Pão novo", barcodes: ["002", "004"] },
      { id: 4, name: "Chocolate", barcodes: ["005"] },
    ];
    expect(catalogDelta(current, original)).toEqual({
      upsert: [current[1], current[2]],
      removed: [3],
    });
    expect(original[1].name).toBe("Pão");
  });
  it("does not retransmit unchanged metadata even when barcode order changes", () => {
    expect(
      catalogDelta(
        [{ id: 1, name: "Pão", barcodes: ["002", "001"] }],
        [{ id: 1, name: "Pão", barcodes: ["001", "002"] }],
      ),
    ).toEqual({ upsert: [], removed: [] });
  });
});
