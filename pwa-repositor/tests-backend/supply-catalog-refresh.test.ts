import { it, expect, vi, afterEach } from "vitest";
vi.mock("../../src/lib/cd/vm-demand.server", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  demandClient: () => ({
    resolveLocation: async () => ({ selectedId: 12, candidates: [{ id: 12, machineId: 11 }] }),
  }),
}));
import { storeCatalog, catalogProduct } from "../../src/lib/supply-store-catalog.server";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function fixture() {
  vi.stubEnv("VMPAY_TOKEN", "test-only");
  const snapshots: any[] = [],
    requests: URL[] = [],
    logs: any[] = [];
  let changed = false,
    deleted = false,
    fail = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL) => {
      requests.push(url);
      if (url.pathname.endsWith("/current_planogram"))
        return new Response(
          JSON.stringify({
            id: 1,
            items: [
              {
                id: 1,
                good_id: 8,
                type: "Coil",
                status: "active",
                par_level: 5,
                current_balance: 0,
              },
            ],
          }),
        );
      if (fail) throw Error("network");
      const product = {
        id: 8,
        name: changed ? "Atualizado" : "Antes",
        barcode: "789",
        ...(deleted ? { deleted_at: "2026-11-06T15:00:00Z" } : {}),
      };
      if (url.pathname.endsWith("/products/8")) return new Response(JSON.stringify(product));
      expect(url.pathname.endsWith("/products")).toBe(true);
      expect(url.searchParams.get("start_updated")).toBeTruthy();
      expect(url.searchParams.get("include_deleted")).toBe("true");
      expect(url.searchParams.get("per_page")).toBe("100");
      return new Response(JSON.stringify([product]));
    }),
  );
  const db: any = {
    rpc: async () => ({ data: true }),
    from: (name: string) => {
      const filters: any[] = [];
      let payload: any;
      const find = () =>
        snapshots.filter((r) => filters.every(([k, v]) => r[k] === v)).at(-1) || null;
      const q: any = {
        select: () => q,
        eq: (k: string, v: any) => {
          filters.push([k, v]);
          return q;
        },
        gt: () => q,
        order: () => q,
        limit: () => q,
        insert: (p: any) => {
          payload = p;
          if (name === "cd_diagnosticos") {
            logs.push(p);
            return Promise.resolve({ error: null });
          }
          return q;
        },
        maybeSingle: async () => ({ data: JSON.parse(JSON.stringify(find())), error: null }),
        single: async () => {
          if (name === "cd_locais") return { data: { vm_location_id: 4 }, error: null };
          if (payload) {
            const r = {
              ...JSON.parse(JSON.stringify(payload)),
              id: crypto.randomUUID(),
              criado_em: new Date().toISOString(),
            };
            snapshots.push(r);
            return { data: r, error: null };
          }
          return { data: find(), error: find() ? null : Error("missing") };
        },
      };
      return q;
    },
  };
  return {
    db,
    snapshots,
    requests,
    logs,
    change: () => (changed = true),
    remove: () => (deleted = true),
    fail: (v: boolean) => (fail = v),
  };
}
it("loads only store product IDs initially, then only timestamp-filtered updates on each entry", async () => {
  const f = fixture();
  const first: any = await storeCatalog(f.db, "user", "store", undefined, { staged: true });
  expect(first.pending).toBe(true);
  expect(f.requests.filter((r) => r.pathname.includes("/products")).length).toBe(0);
  const complete: any = await storeCatalog(f.db, "user", "store", undefined, {
    staged: true,
    cursor: first.cursor,
  });
  expect(complete.products).toEqual([{ id: 8, name: "Antes", barcodes: ["789"] }]);
  f.change();
  const next: any = await storeCatalog(f.db, "user", "store", complete.id, { staged: true });
  const update: any = await storeCatalog(f.db, "user", "store", complete.id, {
    staged: true,
    cursor: next.cursor,
  });
  expect(update).toMatchObject({
    baseId: complete.id,
    upsert: [{ id: 8, name: "Atualizado", barcodes: ["789"] }],
    removed: [],
  });
  expect(update).not.toHaveProperty("products");
  expect(f.requests.filter((r) => r.pathname.endsWith("/current_planogram"))).toHaveLength(2);
  expect(f.requests.filter((r) => r.pathname.endsWith("/products/8"))).toHaveLength(1);
  expect(f.requests.filter((r) => r.pathname.endsWith("/products"))).toHaveLength(1);
});
it("preserves a private checkpoint on failure, records the exact failing resource and resumes without resolving the plan again", async () => {
  const f = fixture();
  const start: any = await storeCatalog(f.db, "user", "store", undefined, { staged: true });
  f.fail(true);
  await expect(
    storeCatalog(f.db, "user", "store", undefined, { staged: true, cursor: start.cursor }),
  ).rejects.toThrow("/products/8");
  expect(
    f.logs.some(
      (l) =>
        l.evento === "supply.vm.catalog-read" &&
        l.detalhes.resource === "/products/8" &&
        l.nivel === "warn",
    ),
  ).toBe(true);
  expect(f.snapshots).toHaveLength(1);
  f.fail(false);
  const complete: any = await storeCatalog(f.db, "user", "store", undefined, {
    staged: true,
    cursor: start.cursor,
  });
  expect(complete.products).toHaveLength(1);
  expect(f.requests.filter((r) => r.pathname.endsWith("/current_planogram"))).toHaveLength(1);
  await expect(catalogProduct(f.db, start.cursor, "store", "789")).rejects.toThrow(/Atualize/);
});
it("removes deleted metadata without rereading the entire catalog", async () => {
  const f = fixture();
  const first: any = await storeCatalog(f.db, "user", "store");
  f.remove();
  const next: any = await storeCatalog(f.db, "user", "store", first.id);
  expect(next).toMatchObject({ removed: [8], upsert: [] });
  expect(f.requests.filter((r) => r.pathname.endsWith("/products/8"))).toHaveLength(1);
});
