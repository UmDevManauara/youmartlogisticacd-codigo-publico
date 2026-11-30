import { describe, expect, it, vi } from "vitest";
import { integrationReference } from "../../src/lib/cd/integration-reference.server";
import { demandClient, DemandError } from "../../src/lib/cd/vm-demand.server";

const asOf = "2026-10-20T15:00:00Z",
  now = () => Date.parse(asOf);
const plan = {
  id: 10,
  items: [
    { id: 41, good_id: 501, type: "Coil", status: "active", par_level: 12, current_balance: 5 },
  ],
};
const products = [
  {
    id: 501,
    name: "Produto A",
    supply_category_id: 3,
    inventories: [{ distribution_center_id: 2313, total_quantity: 100, committed_quantity: 0 }],
  },
];
const installation = { id: 20, machine_id: 30, location_id: 182548, removed_at: null };
const snapshot = () => ({ catalogVersion: 2, asOf, plan, products, installation });
function provider(data: unknown = snapshot()) {
  const reads: unknown[] = [];
  const fetcher = (async (url, init) => {
    expect(String(url)).toContain(
      "nmkundzzxpwnceoohwlf.supabase.co/functions/v1/cd-demand-reference",
    );
    expect(init?.headers).toMatchObject({ "x-youmart-geral-token": "fake-manager-token" });
    expect(JSON.stringify(init?.headers)).not.toContain("service_role");
    reads.push(JSON.parse(String(init?.body)));
    return Response.json(data);
  }) as typeof fetch;
  return { reference: integrationReference("fake-manager-token", fetcher, now), reads };
}
function vm(changed = false) {
  const calls: string[] = [];
  const fetcher = (async (url, init) => {
    const path = new URL(String(url)).pathname;
    calls.push(`${init?.method} ${path}`);
    if (init?.method === "POST") return Response.json({ id: 99 });
    if (path.endsWith("/pick_lists")) return Response.json([]);
    if (path.endsWith("/current_planogram"))
      return Response.json(
        changed ? { ...plan, items: [{ ...plan.items[0], current_balance: 6 }] } : plan,
      );
    if (path === "/api/v1/machines/30") return Response.json({ distribution_center_id: 2313 });
    if (path.endsWith("/storables"))
      return Response.json([{ id: 501, inventories: products[0].inventories }]);
    if (path.endsWith("/products")) return Response.json(products);
    if (path.endsWith("/fractionable_products")) return Response.json([]);
    return Response.json(installation);
  }) as typeof fetch;
  return {
    fetcher,
    calls,
    change: () => {
      changed = true;
    },
  };
}

describe("Integration VM reference contract", () => {
  it("never uses inventory embedded in a saved catalog", async () => {
    const p = provider({
      ...snapshot(),
      products: [
        {
          ...products[0],
          inventories: [{ distribution_center_id: 2313, total_quantity: 0, committed_quantity: 0 }],
        },
      ],
    });
    const metadata = await p.reference.catalog!();
    expect(metadata?.products[0]?.inventories).toBeUndefined();
    const v = vm();
    const result = await demandClient("fake", v.fetcher, p.reference).preview(30, 20, 3);
    expect(result.lines[0]).toMatchObject({ available: 100, quantity: 7 });
    expect(v.calls).toContain("GET /api/v1/storables");
  });
  it("accepts a daily catalog up to 48h old and rejects older or unversioned data", async () => {
    expect(
      await provider({ ...snapshot(), asOf: "2026-10-18T16:00:00Z" }).reference.catalog!(),
    ).not.toBeNull();
    expect(
      await provider({ ...snapshot(), asOf: "2026-10-18T14:00:00Z" }).reference.catalog!(),
    ).toBeNull();
    expect(await provider({ ...snapshot(), catalogVersion: 1 }).reference.catalog!()).toBeNull();
  });
  it("refuses unknown stock instead of replacing it with cached or zero balance", async () => {
    const p = provider(),
      v = vm();
    const fetcher = (async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/storables")) return Response.json([]);
      if (path.endsWith("/storables/501")) return new Response(null, { status: 404 });
      return v.fetcher(url, init);
    }) as typeof fetch;
    await expect(demandClient("fake", fetcher, p.reference).preview(30, 20, 3)).rejects.toThrow(
      "estoque do produto #501",
    );
  });
  it("accepts nullable catalog metadata while keeping store balances live", async () => {
    const p = provider({
      ...snapshot(),
      products: [{ ...products[0], ignore_automatic_picklist: null }],
    });
    const v = vm();
    const preview = await demandClient("fake", v.fetcher, p.reference).preview(30, 20, 3);
    expect(preview.source).toBe("integration");
    expect(preview.lines).toHaveLength(1);
    expect(v.calls).toContain("GET /api/v1/machines/30/installations/20/current_planogram");
  });
  it("rejects an empty catalog during a generation change", async () => {
    const p = provider({ asOf, installations: [], categories: [] });
    expect(await p.reference.options()).toBeNull();
  });
  it("uses the saved catalog but reads store and CD balances live", async () => {
    const p = provider(),
      v = vm();
    const preview = await demandClient("fake", v.fetcher, p.reference).preview(30, 20, 3);
    expect(preview.source).toBe("integration");
    expect(preview.asOf).toBe(asOf);
    expect(preview.lines).toMatchObject([
      { id: 41, productId: 501, name: "Produto A", par: 12, balance: 5, quantity: 7 },
    ]);
    expect(v.calls).toContain("GET /api/v1/machines/30/installations/20/current_planogram");
    expect(p.reads).toEqual([{ kind: "catalog" }]);
    expect(v.calls).not.toContain("GET /api/v1/products");
    expect(v.calls).toContain("GET /api/v1/storables");
  });
  it("always validates live before creating and accepts an unchanged cached review", async () => {
    const p = provider(),
      v = vm(),
      client = demandClient("fake", v.fetcher, p.reference);
    const preview = await client.preview(30, 20, 3);
    expect(
      await client.create({
        ...preview,
        requestId: "00000000-0000-4000-8000-000000000001",
        lines: [{ id: 41, quantity: 6 }],
      }),
    ).toEqual({ id: 99, recovered: false });
    expect(v.calls).toContain("GET /api/v1/machines/30/installations/20/current_planogram");
    expect(v.calls).toContain("GET /api/v1/products");
    expect(v.calls.filter((p) => p.startsWith("POST"))).toHaveLength(1);
    expect(p.reads).toHaveLength(1);
  });
  it("returns the live preview on a changed balance and never creates from the stale cache", async () => {
    const p = provider(),
      v = vm(),
      client = demandClient("fake", v.fetcher, p.reference);
    const preview = await client.preview(30, 20, 3);
    v.change();
    try {
      await client.create({
        ...preview,
        requestId: "00000000-0000-4000-8000-000000000001",
        lines: [{ id: 41, quantity: 6 }],
      });
      expect.fail("Must require a new review");
    } catch (e) {
      expect(e).toBeInstanceOf(DemandError);
      const error = e as DemandError;
      expect(error.status).toBe(409);
      expect(error.preview?.source).toBe("vm");
      expect(error.preview?.lines[0]?.quantity).toBe(6);
      expect(v.calls.some((p) => p.startsWith("POST"))).toBe(false);
    }
  });
  it.each([
    { ...snapshot(), asOf: "2026-10-18T15:00:00Z" },
    { ...snapshot(), asOf: "2026-10-21T15:00:00Z" },
    { ...snapshot(), installation: { ...installation, machine_id: 999 } },
    { ...snapshot(), installation: { ...installation, removed_at: asOf } },
  ])("rejects stale, future, mismatched or removed references", async (data) => {
    expect(await provider(data).reference.plan(30, 20)).toBeNull();
  });
  it("fills product metadata from the live catalog when the cache omits it", async () => {
    const p = provider({ ...snapshot(), products: [] }),
      v = vm();
    const r = await demandClient("fake", v.fetcher, p.reference).preview(30, 20, 3);
    expect(r.source).toBe("vm");
    expect(r.lines[0]?.id).toBe(41);
  });
  it("uses cached options and resolution without live API reads", async () => {
    const options = provider({
      asOf,
      installations: [{ id: 20, machineId: 30, locationId: 40, name: "Loja", place: "App" }],
      categories: [{ id: 3, name: "Categoria" }],
    });
    const resolution = provider({
      asOf,
      locationId: 40,
      selectedId: 20,
      reason: "single",
      candidates: [{ id: 20, machineId: 30, label: "App", virtual: true }],
    });
    const v = vm();
    expect(
      (await demandClient("fake", v.fetcher, options.reference).options()).installations[0]?.id,
    ).toBe(20);
    expect(
      (await demandClient("fake", v.fetcher, resolution.reference).resolveLocation(40)).selectedId,
    ).toBe(20);
    expect(v.calls).not.toContain("GET /api/v1/machines/30/installations/20/current_planogram");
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
