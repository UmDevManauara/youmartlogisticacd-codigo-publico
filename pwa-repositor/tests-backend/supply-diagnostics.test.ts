import { describe, it, expect, vi } from "vitest";
import {
  supplyDiagnosticRows,
  saveSupplyDiagnostics,
} from "../../src/lib/supply-diagnostics.server";
const id = "00000000-0000-4000-8000-000000000001";
const entry = {
  id,
  event: "barcode.read",
  at: "2026-11-06T15:00:00.000Z",
  details: { barcode: "7891234567890" },
};
describe("remote supply diagnostics", () => {
  it("binds the authenticated actor and strips credentials, URLs and arbitrary payload fields", () => {
    const rows = supplyDiagnosticRows("authenticated-user", {
      events: [
        {
          ...entry,
          actor: "forged",
          password: "never-store",
          details: {
            ...entry.details,
            token: "never-store",
            message: "password=secret123 https://private.invalid admin@example.com",
          },
        },
      ],
    });
    expect(rows[0].ator).toBe("authenticated-user");
    expect(rows[0].detalhes).toMatchObject({ module: "abastecimento", barcode: "7891234567890" });
    expect(JSON.stringify(rows)).not.toMatch(
      /secret123|private.invalid|admin@example|never-store|forged/,
    );
  });
  it("rejects unbounded batches and non-product values in barcode logs", () => {
    expect(() => supplyDiagnosticRows(id, { events: Array(31).fill(entry) })).toThrow();
    expect(() =>
      supplyDiagnosticRows(id, {
        events: [{ ...entry, details: { barcode: "https://secret.invalid" } }],
      }),
    ).toThrow();
  });
  it("deduplicates retried offline batches instead of overwriting historical logs", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    expect(
      await saveSupplyDiagnostics({ from: () => ({ upsert }) } as any, id, { events: [entry] }),
    ).toEqual({ saved: [id] });
    expect(upsert).toHaveBeenCalledWith(expect.any(Array), {
      onConflict: "id",
      ignoreDuplicates: true,
    });
  });
  it("does not acknowledge failed writes so the phone can retry", async () => {
    await expect(
      saveSupplyDiagnostics(
        { from: () => ({ upsert: async () => ({ error: Error("network") }) }) } as any,
        id,
        { events: [entry] },
      ),
    ).rejects.toThrow(/continuam no aparelho/);
  });
});
