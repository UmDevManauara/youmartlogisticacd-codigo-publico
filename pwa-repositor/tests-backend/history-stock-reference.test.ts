import { it, expect, vi, afterEach } from "vitest";
import { historyStockReferences } from "../../src/lib/history-stock-reference.server";
afterEach(() => vi.unstubAllGlobals());
function database() {
  const writes: any[] = [];
  const db: any = {
    from: (table: string) => {
      const q: any = {
        select: () => q,
        eq: () => q,
        in: () => q,
        single: async () => ({ data: { id: "store" }, error: null }),
        then: (r: any) =>
          Promise.resolve({
            data: table === "cd_catalog_installations" ? [{ id: 2, machine_id: 1 }] : [],
            error: null,
          }).then(r),
        upsert: async (row: any) => {
          writes.push({ table, row });
          return { error: null };
        },
      };
      return q;
    },
  };
  return { db, writes };
}
it("reads real CD and PAR in simulation using GET only, preserves zero and caches only local references", async () => {
  const { db, writes } = database();
  const fetcher = vi.fn(async (url: any, options: any) => {
    expect(options.method).toBe("GET");
    const path = new URL(url).pathname;
    const result = path.endsWith("/current_planogram")
      ? {
          id: 4,
          items: [
            {
              id: 10,
              good_id: 8,
              type: "Coil",
              status: "active",
              par_level: 12,
              current_balance: 2,
            },
          ],
        }
      : path.endsWith("/machines/1")
        ? { distribution_center_id: 3 }
        : {
            id: 8,
            inventories: [{ distribution_center_id: 3, total_quantity: 5, committed_quantity: 5 }],
          };
    return new Response(JSON.stringify(result));
  });
  const result = await historyStockReferences(db, "op", 182548, [8], "test-only", fetcher as any);
  expect(result.rows[0]).toMatchObject({ produto_id: 8, cd_disponivel: 0, par: 12 });
  expect(result.note).toContain("consulta atual");
  expect(writes.map((w) => w.table)).toEqual(["cd_history_stock_references"]);
});
it("does not fabricate zero or historical values when VM is unavailable", async () => {
  const { db, writes } = database();
  const result = await historyStockReferences(
    db,
    "op",
    182548,
    [8],
    "test-only",
    vi.fn(async () => {
      throw Error("offline");
    }) as any,
  );
  expect(result.rows).toEqual([]);
  expect(result.note).toContain("não foram substituídos por zero");
  expect(writes).toEqual([]);
});
