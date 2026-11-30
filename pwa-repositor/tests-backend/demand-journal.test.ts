import { describe, it, expect, vi } from "vitest";
import {
  demandJournalKey,
  restoreDemandDrafts,
  saveDemandDrafts,
} from "../../src/features/picklist-cd/demand-journal";
import { checkDraft, type DemandDraft } from "../../src/features/picklist-cd/demand-batch";
import { CDRequestError } from "../../src/features/picklist-cd/cd-request-error";
const draft = (key: string, state: DemandDraft["state"]): DemandDraft => ({
  key,
  state,
  requestId: `00000000-0000-4000-8000-${key.padStart(12, "0")}`,
  locationId: 10,
  locationName: "Loja",
  categoryId: 3,
  categoryName: "Mercearia",
  quantities: { 41: 2 },
  preview: {
    machineId: 30,
    installationId: 20,
    categoryId: 3,
    planogramId: 9,
    fingerprint: "a".repeat(64),
    lines: [{ id: 41, productId: 501, name: "Produto", par: 10, balance: 0, quantity: 10 }],
    excluded: [],
  },
});
describe("Durable demand creation journal", () => {
  it("restores completed, interrupted and unsent requests without resetting their identities", () => {
    let value = "";
    const storage = {
      setItem: (_k: string, v: string) => {
        value = v;
      },
      getItem: () => value,
    };
    const batch = [
      { ...draft("1", "created"), vmId: 88 },
      draft("2", "sending"),
      draft("3", "ready"),
    ];
    saveDemandDrafts(storage, "key", batch);
    const restored = restoreDemandDrafts(value);
    expect(restored.map((d) => d.state)).toEqual(["created", "uncertain", "ready"]);
    expect(restored.map((d) => d.requestId)).toEqual(batch.map((d) => d.requestId));
    expect(restored[1]!.quantities).toEqual({ 41: 2 });
    expect(restored[0]!.vmId).toBe(88);
  });
  it("never interprets interrupted searches as writes", () => {
    expect(
      restoreDemandDrafts(JSON.stringify({ version: 1, drafts: [draft("1", "searching")] }))[0]!
        .state,
    ).toBe("queued");
  });
  it("fails closed for corrupt snapshots and unavailable durable storage", () => {
    expect(() => restoreDemandDrafts("{broken")).toThrow();
    expect(() =>
      restoreDemandDrafts(JSON.stringify({ version: 1, drafts: [{ key: "x" }] })),
    ).toThrow();
    expect(() =>
      saveDemandDrafts(
        {
          setItem: () => {
            throw Error("quota");
          },
          getItem: () => null,
        },
        "key",
        [],
      ),
    ).toThrow("quota");
    expect(() => saveDemandDrafts({ setItem: () => {}, getItem: () => null }, "key", [])).toThrow();
  });
  it("isolates manager journals and preserves invalid numeric input as invalid after JSON", () => {
    expect(demandJournalKey("a")).not.toBe(demandJournalKey("b"));
    const d = draft("1", "ready");
    d.quantities[41] = NaN;
    const restored = restoreDemandDrafts(JSON.stringify({ version: 1, drafts: [d] }));
    expect(restored[0]!.quantities[41]).toBeNull();
  });
  it("reconciles a lost response through the read callback using the original stable identity", async () => {
    const d = draft("1", "uncertain");
    const read = vi.fn(async () => ({ found: true, id: 88, simulation: true }));
    expect(await checkDraft(d, read)).toMatchObject({
      state: "created",
      vmId: 88,
      requestId: d.requestId,
    });
    expect(read).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: d.requestId, lines: [{ id: 41, quantity: 2 }] }),
    );
  });
  it("does not authorize resending an absent or failed result, even on an auth/rejection response", async () => {
    const d = draft("1", "uncertain");
    expect(await checkDraft(d, async () => ({ found: false }))).toMatchObject({
      state: "uncertain",
      requestId: d.requestId,
      quantities: d.quantities,
    });
    expect(
      await checkDraft(d, async () => {
      throw new CDRequestError("Sessão expirada",401);
      }),
    ).toMatchObject({ state: "uncertain", requestId: d.requestId });
  });
});
