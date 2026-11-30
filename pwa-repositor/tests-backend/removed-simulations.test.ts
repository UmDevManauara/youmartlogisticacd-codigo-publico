import { describe, it, expect } from "vitest";
import { removeDeletedSimulations } from "../src/removed-simulations";
describe("explicitly deleted simulations", () => {
  it("removes the selected test and its pending commands without deleting other drafts", () => {
    const cache = {
      state: {
        version: 1 as const,
        picks: [
          { id: "test", operationId: "removed" },
          { id: "real", operationId: "keep" },
        ] as any,
      },
      queue: [
        { operationId: "removed", id: "a" },
        { operationId: "keep", id: "b" },
      ],
      blocked: true,
      error: "not found",
      authRequired: false,
    };
    const result = removeDeletedSimulations(cache, ["removed"]);
    expect(result.state.picks.map((p) => p.id)).toEqual(["real"]);
    expect(result.queue.map((q) => q.id)).toEqual(["b"]);
    expect(result.blocked).toBe(false);
    expect(cache.queue).toHaveLength(2);
  });
  it("preserves unrelated conflicts and authentication state", () => {
    const cache = {
      state: { version: 1 as const, picks: [] },
      queue: [{ operationId: "keep", id: "b" }],
      blocked: true,
      error: "real conflict",
      authRequired: true,
    };
    expect(removeDeletedSimulations(cache, ["removed"])).toEqual(cache);
  });
});
