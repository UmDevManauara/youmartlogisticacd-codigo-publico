import { describe, expect, it, vi } from "vitest";
import {
  demandClient,
  suggestDemand,
  type DemandReference,
} from "../../src/lib/cd/vm-demand.server";
const plan = {
  id: 1231957,
  items: [
    {
      id: 213385321,
      good_id: 12166413,
      type: "Coil",
      status: "active",
      par_level: 45,
      current_balance: -10,
    },
  ],
};
const product = {
  id: 12166413,
  name: "Pastilha GAROTO",
  supply_category_id: 10095,
  packing: { id: 2080, name: "Embalagem com 40", quantity: 40 },
  inventories: [{ distribution_center_id: 2313, total_quantity: 720, committed_quantity: 40 }],
};
function fixture() {
  let stock = 720;
  const calls: { path: string; body: any }[] = [];
  const fetcher = (async (url, init) => {
    const path = new URL(String(url)).pathname,
      body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ path, body });
    if (body) return Response.json({ id: 99 });
    if (path.endsWith("/pick_lists")) return Response.json([]);
    if (path.endsWith("/current_planogram")) return Response.json(plan);
    if (path.endsWith("/products"))
      return Response.json([
        { ...product, inventories: [{ ...product.inventories[0], total_quantity: stock }] },
      ]);
    if (path.endsWith("/fractionable_products")) return Response.json([]);
    if (path.endsWith("/machines/30")) return Response.json({ distribution_center_id: 2313 });
    return Response.json({ id: path.endsWith("/21") ? 21 : 20, machine_id: 30, location_id: 182548, removed_at: null });
  }) as typeof fetch;
  return {
    client: demandClient("isolated-test", fetcher),
    calls,
    setStock: (n: number) => {
      stock = n;
    },
    fetcher,
  };
}
describe("VM PAR, packing and CD availability", () => {
  it("matches the reported pastilha case: 1 pack of 40, not 55 units", () => {
    expect(suggestDemand(plan, [product], 10095, 2313).lines[0]).toMatchObject({
      balance: 0,
      rawBalance: -10,
      quantity: 40,
      available: 680,
      targetQuantity: 40,
      packing: { quantity: 40 },
    });
  });
  it("caps to whole packs and never borrows stock from a different CD", () => {
    const p = {
      ...product,
      inventories: [
        { distribution_center_id: 2313, total_quantity: 79, committed_quantity: 40 },
        { distribution_center_id: 99, total_quantity: 9999, committed_quantity: 0 },
      ],
    };
    expect(suggestDemand(plan, [p], 10095, 2313).lines[0]).toMatchObject({
      available: 39,
      quantity: 0,
    });
    expect(
      suggestDemand(plan, [{ ...product, inventories: [] }], 10095, 2313).lines[0]?.quantity,
    ).toBe(0);
  });
  it("caps products without packing to the actual available units", () => {
    const p = {
      ...product,
      packing: null,
      inventories: [{ distribution_center_id: 2313, total_quantity: 12, committed_quantity: 3 }],
    };
    expect(suggestDemand(plan, [p], 10095, 2313).lines[0]).toMatchObject({
      quantity: 9,
      available: 9,
    });
  });
  it("blocks unknown stock instead of treating it as unlimited", () => {
    expect(() => suggestDemand(plan, [{ ...product, inventories: null }], 10095, 2313)).toThrow(
      "estoque disponível",
    );
    expect(
      suggestDemand(
        plan,
        [{ ...product, inventories: null, ignore_distribution_center: true }],
        10095,
        2313,
      ).lines[0],
    ).toMatchObject({ quantity: 40, available: null });
  });
  it("sends the documented packing quantity and keeps the VM rules enabled", async () => {
    const f = fixture(),
      preview = await f.client.preview(30, 20, 10095);
    await f.client.create({
      ...preview,
      requestId: "00000000-0000-4000-8000-000000000001",
      lines: [{ id: 213385321, quantity: 40 }],
    });
    const posts = f.calls.filter((c) => c.body);
    expect(posts).toHaveLength(1);
    expect(posts[0]?.body.pick_list.items_attributes).toEqual([
      { planogram_item_id: 213385321, quantity: 40, packing_quantity: 1 },
    ]);
    expect(posts[0]?.body.pick_list.skip_rules).toBeUndefined();
  });
  it("does not create if CD stock falls after the preview", async () => {
    const f = fixture(),
      preview = await f.client.preview(30, 20, 10095);
    f.setStock(79);
    try {
      await f.client.create({
        ...preview,
        requestId: "00000000-0000-4000-8000-000000000001",
        lines: [{ id: 213385321, quantity: 40 }],
      });
      throw Error("must reject");
    } catch (error: any) {
      expect(error.status).toBe(409);
      expect(error.preview.lines[0].quantity).toBe(0);
    }
    expect(f.calls.filter((c) => c.body)).toHaveLength(0);
  });
  it("searches multiple pairs with one live catalog and one read per machine", async () => {
    const f = fixture();
    const reference: DemandReference = {
      options: async () => ({
        asOf: new Date().toISOString(),
        installations: [20, 21].map((id) => ({
          id,
          machineId: 30,
          locationId: id + 100,
          name: "Loja",
          place: "",
        })),
        categories: [{ id: 10095, name: "Mercearia" }],
      }),
      resolveLocation: async () => null,
      plan: async (_m, id) => ({
        asOf: new Date().toISOString(),
        plan,
        products: [],
        installation: { id, machine_id: 30, location_id: id + 100, removed_at: null },
      }),
    };
    const results = await demandClient("isolated-test", f.fetcher, reference).searchBatch([
      { locationId: 120, categoryId: 10095 },
      { locationId: 121, categoryId: 10095 },
    ]);
    expect(results.results.map((r) => r.preview?.lines[0]?.quantity)).toEqual([40, 40]);
    expect(f.calls.filter((c) => c.path.endsWith("/products"))).toHaveLength(1);
    expect(f.calls.filter((c) => c.path.endsWith("/machines/30"))).toHaveLength(1);
    expect(f.calls.filter((c) => c.body)).toHaveLength(0);
  });
});

describe("custom picklists", () => {
  it("omits unchecked lines from the VM payload", async () => {
    const f = fixture();
    const fetcher = (async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (!init?.body && path.endsWith("/current_planogram"))
        return Response.json({
          ...plan,
          items: [...plan.items, { ...plan.items[0], id: 42, good_id: 502 }],
        });
      if (!init?.body && path.endsWith("/products"))
        return Response.json([product, { ...product, id: 502 }]);
      return f.fetcher(url, init);
    }) as typeof fetch;
    const client = demandClient("isolated-test", fetcher);
    const custom = await client.preview(30, 20, 10095, false, "custom");
    await client.create({
      machineId: 30,
      installationId: 20,
      categoryId: 10095,
      mode: "custom",
      fingerprint: custom.fingerprint,
      requestId: crypto.randomUUID(),
      lines: [
        { id: plan.items[0]!.id, quantity: 40 },
        { id: 42, quantity: 0 },
      ],
    });
    expect(f.calls.find((c) => c.body)?.body.pick_list.items_attributes).toEqual([
      { planogram_item_id: plan.items[0]!.id, quantity: 40, packing_quantity: 1 },
    ]);
  });
  it("requires review when live stock no longer covers the selected custom quantity", async () => {
    const f = fixture();
    const custom = await f.client.preview(30, 20, 10095, false, "custom");
    f.setStock(80);
    await expect(
      f.client.create({
        machineId: 30,
        installationId: 20,
        categoryId: 10095,
        mode: "custom",
        fingerprint: custom.fingerprint,
        requestId: crypto.randomUUID(),
        lines: [{ id: plan.items[0]!.id, quantity: 80 }],
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.calls.some((c) => c.body)).toBe(false);
  });

  it("includes stocked products even at PAR and allows manual-only products", () => {
    const full = { ...plan, items: plan.items.map((i) => ({ ...i, current_balance: 45 })) };
    const manual = { ...product, ignore_automatic_picklist: true };
    expect(suggestDemand(full, [manual], 10095, 2313).lines).toHaveLength(0);
    expect(suggestDemand(full, [manual], 10095, 2313, "custom").lines[0]).toMatchObject({
      quantity: 0,
      balance: 45,
    });
  });
  it("retains live stock and whole pack limits", () => {
    const limited = {
      ...product,
      inventories: [{ distribution_center_id: 2313, total_quantity: 95, committed_quantity: 40 }],
    };
    expect(suggestDemand(plan, [limited], 10095, 2313, "custom").lines[0]).toMatchObject({
      quantity: 40,
      available: 55,
    });
    expect(suggestDemand(plan, [limited], 99, 2313, "custom").lines).toHaveLength(0);
  });
  it("creates only explicitly chosen quantities, using a mode-specific fingerprint", async () => {
    const { client, calls } = fixture();
    const normal = await client.preview(30, 20, 10095);
    const custom = await client.preview(30, 20, 10095, false, "custom");
    expect(custom.fingerprint).not.toBe(normal.fingerprint);
    await client.create({
      machineId: 30,
      installationId: 20,
      categoryId: 10095,
      mode: "custom",
      fingerprint: custom.fingerprint,
      requestId: crypto.randomUUID(),
      lines: [{ id: plan.items[0]!.id, quantity: 40 }],
    });
    expect(calls.find((c) => c.body)?.body.pick_list.items_attributes).toEqual([
      { planogram_item_id: plan.items[0]!.id, quantity: 40, packing_quantity: 1 },
    ]);
  });
});

// Exercise the preserved real VM protocol under the earlier CD-only policy.
// The production all-simulation policy is verified in store-simulation.test.ts.
vi.mock("../../src/lib/cd/vm-write-policy", () => ({
  realVmLocation: (id: number | string) => String(id) === "182548",
  assertVmWrite: (id: number | string, simulation = false) => {
    if (simulation || String(id) !== "182548") throw Error("VM write blocked in protocol fixture");
  },
}));
