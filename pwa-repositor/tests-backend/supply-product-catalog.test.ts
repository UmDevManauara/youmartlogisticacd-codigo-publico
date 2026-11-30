import { describe, it, expect, vi } from "vitest";
import { resolveSupplyProduct } from "../../src/lib/supply-product-catalog.server";

function fixture(
  options: {
    missing?: boolean;
    inactive?: boolean;
    zeroPar?: boolean;
    fail?: boolean;
    duplicate?: boolean;
  } = {},
) {
  return vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(init?.method || "GET").toBe("GET");
    const path = url.pathname.replace("/api/v1", "");
    if (options.fail) return new Response("", { status: 503 });
    let body: unknown;
    if (path === "/products") {
      expect(url.searchParams.get("barcode")).toBe("789123");
      const p = { id: 9, name: "Produto", barcode: "789123", additional_barcodes: [] };
      body = options.missing ? [] : options.duplicate ? [p, { ...p, id: 10 }] : [p];
    } else if (path === "/installations")
      body = [{ id: 2, machine_id: 3, location_id: 4, removed_at: null }];
    else if (path === "/machines/3") body = { id: 3 };
    else if (path === "/machines/3/installations/2")
      body = { id: 2, machine_id: 3, location_id: 4, removed_at: null, virtual_equipment: true };
    else if (path.endsWith("/current_planogram"))
      body = {
        id: 1,
        items: [
          {
            id: 1,
            good_id: 9,
            type: "Coil",
            status: options.inactive ? "inactive" : "active",
            par_level: options.zeroPar ? 0 : 12,
            current_balance: 2,
          },
        ],
      };
    else throw Error("Unexpected catalog request " + path);
    return Response.json(body);
  }) as unknown as typeof fetch;
}
describe("blind supply product catalog validation", () => {
  it("accepts additional barcode objects with value as documented by VM", async () => {
    const fetcher = vi.fn(async () =>
      Response.json([
        {
          id: 1994114,
          name: "Brothers 530g",
          barcode: "other",
          additional_barcodes: [{ id: 123, value: "789123" }],
        },
      ]),
    ) as unknown as typeof fetch;
    expect(await resolveSupplyProduct("789123", 4, false, "test", fetcher)).toEqual({
      id: 1994114,
      name: "Brothers 530g",
      barcode: "789123",
    });
  });
  it("returns identity only and verifies the actual store planogram", async () => {
    expect(await resolveSupplyProduct("789123", 4, true, "test", fixture())).toEqual({
      id: 9,
      name: "Produto",
      barcode: "789123",
    });
  });
  it.each([{ missing: true }, { duplicate: true }, { inactive: true }, { zeroPar: true }])(
    "rejects unavailable or ambiguous products %j",
    async (options) => {
      expect(await resolveSupplyProduct("789123", 4, true, "test", fixture(options))).toBeNull();
    },
  );
  it("keeps network failure distinct from unavailable product", async () => {
    await expect(
      resolveSupplyProduct("789123", 4, true, "test", fixture({ fail: true })),
    ).rejects.toThrow(/validar/);
  });
});
