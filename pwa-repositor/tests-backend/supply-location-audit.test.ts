import { it, expect } from "vitest";
import { supplyLocationAudit } from "../../src/lib/supply-location-audit.server";
it("keeps the first position per finalization request and separates operations", async () => {
  const saved = new Map<string, any>();
  const db: any = {
    from: () => ({
      upsert: async (row: any, options: any) => {
        expect(options.ignoreDuplicates).toBe(true);
        if (!saved.has(row.id)) saved.set(row.id, row);
        return { error: null };
      },
    }),
  };
  const request = {
    eventId: "request",
    storeId: "store",
    position: { latitude: -3, longitude: -60 },
  };
  await supplyLocationAudit(db, request, "user", ["op1", "op2"]);
  await supplyLocationAudit(db, { ...request, position: null }, "user", ["op1", "op2"]);
  expect(saved.size).toBe(2);
  expect([...saved.values()].every((r) => r.dados.position.latitude === -3)).toBe(true);
});
