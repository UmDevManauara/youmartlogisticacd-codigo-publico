import { describe, expect, it, vi } from "vitest";
import { recordDiagnostic, safeDiagnosticText } from "../../src/lib/cd/diagnostics.server";

describe("operational diagnostics", () => {
  it("removes credentials and contact information before persisting details", async () => {
    const insert = vi.fn(async () => ({ error: null }));
    const db = { from: vi.fn(() => ({ insert })) };
    const saved = await recordDiagnostic(db as any, {
      origin: "pwa", event: "sync.error",
      details: { message: "senha=secret access_token=token user@example.com https://example.com/?token=secret", status: 409 },
    });
    expect(saved).toBe(true);
    expect(db.from).toHaveBeenCalledWith("cd_diagnosticos");
    const row = insert.mock.calls[0][0] as any;
    expect(row.detalhes.message).not.toMatch(/secret|token|example/);
    expect(row.detalhes.status).toBe(409);
    expect(safeDiagnosticText("a".repeat(2000)).length).toBeLessThanOrEqual(1000);
  });

  it("reports unavailable persistence so the client keeps its queue", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      for (const insert of [
        async () => ({ error: { message: "unavailable" } }),
        async () => { throw Error("offline"); },
      ]) {
        expect(await recordDiagnostic({ from: () => ({ insert }) } as any, {
          origin: "api", event: "api.response", details: { status: 409 },
        })).toBe(false);
      }
    } finally { warn.mockRestore(); }
  });
});
