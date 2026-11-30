import { describe, it, expect } from "vitest";
import { mergeState, shouldSyncPick } from "./connection";
import type { Pick, State } from "./domain";

const pick = (id: string, revision: number): Pick =>
  ({ id, revision, products: [], entries: {}, boxes: [] }) as unknown as Pick;
const state = (picks: Pick[]): State => ({ version: 1, picks });

describe("mergeState: atualização automática nunca apaga conferência local", () => {
  it("mantém o pick local quando o snapshot do servidor está defasado", () => {
    const local = state([pick("a", 5)]);
    const server = state([pick("a", 3)]);
    expect(mergeState(server, local).picks[0].revision).toBe(5);
  });
  it("aceita o pick do servidor quando ele está igual ou mais novo", () => {
    const local = state([pick("a", 3)]);
    expect(mergeState(state([pick("a", 3)]), local).picks[0].revision).toBe(3);
    expect(mergeState(state([pick("a", 7)]), local).picks[0].revision).toBe(7);
  });
  it("adiciona picks novos vindos da gestão", () => {
    const merged = mergeState(state([pick("a", 1), pick("b", 1)]), state([pick("a", 1)]));
    expect(merged.picks.map((p) => p.id)).toEqual(["a", "b"]);
  });
  it("não descarta pick local com atividade que ainda não voltou do servidor", () => {
    const merged = mergeState(state([]), state([pick("a", 2)]));
    expect(merged.picks.map((p) => p.id)).toEqual(["a"]);
  });
  it("remove pick local sem atividade quando some do servidor", () => {
    const merged = mergeState(state([]), state([pick("a", 0)]));
    expect(merged.picks).toEqual([]);
  });
});

describe("automatic VM synchronization", () => {
  it("does not recheck an operation already confirmed by VM", () => {
    const p = {
      ...pick("a", 9),
      ownerId: "operator",
      status: "separated",
      stage: "estoque_pronto",
      vmSync: { status: "confirmed", vmState: "separated" },
    } as Pick;
    expect(shouldSyncPick(p, "operator")).toBe(false);
    expect(shouldSyncPick({ ...p, vmSync: { ...p.vmSync, status: "uncertain" } }, "operator")).toBe(
      true,
    );
  });
});
