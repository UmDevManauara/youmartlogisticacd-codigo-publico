import { describe, expect, it } from "vitest";
import { stockIssueSummaries } from "../../src/lib/stock-issue-summary.server";
function db(rows: any[]) {
  return {
    from: () => {
      const q: any = {
        select: () => q,
        in: () => q,
        order: () => q,
        range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1), error: null }),
      };
      return q;
    },
  } as any;
}
describe("store-level stock issue resolution", () => {
  it("keeps real issues separate from simulations of the same store", async () => {
    const rows = [
      { local_id: "a", simulacao: true, tipo: "extra", ajustado_em: "2026-11-09" },
      { local_id: "a", simulacao: false, tipo: "faltou", ajustado_em: null },
    ];
    const summary = await stockIssueSummaries(db(rows), ["a"]);
    expect(summary.get("a:simulation")?.pendentes).toBe(0);
    expect(summary.get("a:real")?.pendentes).toBe(1);
  });
  it("keeps a store pending across orders until every line is adjusted", async () => {
    const rows = [
      { local_id: "a", simulacao: true, tipo: "extra", ajustado_em: null },
      { local_id: "a", simulacao: true, tipo: "faltou", ajustado_em: "2026-11-09" },
      { local_id: "a", simulacao: true, tipo: "mais", ajustado_em: null },
    ];
    expect((await stockIssueSummaries(db(rows), ["a"])).get("a:simulation")).toEqual({
      extras: 1,
      contagem: 1,
      pendentes: 2,
      resolvidas: 1,
      total: 3,
    });
    rows[0]!.ajustado_em = "2026-11-09";
    expect((await stockIssueSummaries(db(rows), ["a"])).get("a:simulation")?.pendentes).toBe(1);
    rows[2]!.ajustado_em = "2026-11-09";
    expect((await stockIssueSummaries(db(rows), ["a"])).get("a:simulation")?.pendentes).toBe(0);
  });
  it("does not lose late pages or merge different stores", async () => {
    const rows = Array.from({ length: 501 }, (_, i) => ({
      local_id: i === 500 ? "b" : "a",
      simulacao: true,
      tipo: i === 500 ? "extra" : "faltou",
      ajustado_em: null,
    }));
    const summary = await stockIssueSummaries(db(rows), ["a", "b"]);
    expect(summary.get("a:simulation")?.contagem).toBe(500);
    expect(summary.get("b:simulation")?.extras).toBe(1);
  });
});
