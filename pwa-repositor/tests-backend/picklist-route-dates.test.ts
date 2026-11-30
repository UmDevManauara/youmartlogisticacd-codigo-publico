import { describe, expect, it } from "vitest";
import { picklistRouteDates } from "../../src/lib/picklist-route-dates.server";
function database(plans: unknown[], sessions: unknown[], error = false) {
  const filters: unknown[][] = [];
  return {
    filters,
    from(name: string) {
      const q: any = {
        select: () => q,
        eq: () => q,
        contains: () => q,
        gt: () => q,
        order: () => q,
        gte: (key: string, value: string) => {
          filters.push([name, key, value]);
          return q;
        },
        range: async () => ({
          data: name === "cd_weekly_routes" ? plans : sessions,
          error: error ? { message: "Unavailable" } : null,
        }),
      };
      return q;
    },
  };
}
describe("next available picklist route dates", () => {
  it("sorts saved route dates, deduplicates and excludes past planning days", async () => {
    const db = database(
      [
        {
          semana_inicio: "2026-11-02",
          cd_route_stops: [{ dia_semana: 1 }, { dia_semana: 4 }, { dia_semana: 0 }],
        },
        { semana_inicio: "2026-11-09", cd_route_stops: [{ dia_semana: 1 }] },
        { semana_inicio: "2026-11-16", cd_route_stops: [] },
      ],
      [
        { rota: { date: "2026-11-06" } },
        { rota: { date: "2026-11-05" } },
        { rota: { date: "2026-11-01" } },
      ],
    );
    expect(await picklistRouteDates(db as any, "2026-11-05")).toEqual([
      "2026-11-05",
      "2026-11-06",
      "2026-11-08",
      "2026-11-09",
    ]);
    expect(db.filters).toContainEqual(["cd_weekly_routes", "semana_inicio", "2026-11-02"]);
    expect(db.filters).toContainEqual(["cd_motorista_testes", "rota->>date", "2026-11-05"]);
  });
  it("returns empty without inventing future planning", async () => {
    expect(await picklistRouteDates(database([], []) as any, "2026-11-05")).toEqual([]);
  });
  it("reports query failure instead of pretending no routes exist", async () => {
    await expect(picklistRouteDates(database([], [], true) as any, "2026-11-05")).rejects.toThrow(
      "próxima data",
    );
  });
});
