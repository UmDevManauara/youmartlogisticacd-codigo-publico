import { describe, it, expect, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cancelVmPicklist, cancellationSnapshot } from "../../src/lib/cd/vm-cancel.server";
const input = {
  vmId: 42,
  reason: "Pedido criado para teste",
  actor: { id: "manager", name: "Gestor" },
};
const native = () =>
  Promise.resolve({
    detail: {
      id: 42,
      status: "confirmed",
      separate_status: "pending",
      location: { id: 182548, name: "Youmart CD" },
      machine: { id: 10 },
      created_at: "2026-11-03T12:00:00Z",
      updated_at: "2026-11-03T12:00:00Z",
    },
    lines: [
      {
        id: 1,
        pick_list_id: 42,
        quantity: 2,
        separated: false,
        separated_quantity: null,
        good: { id: 99, name: "Palitos" },
      },
    ],
  });
function fixture(mode = "normal") {
  let job: any = null,
    deleted = false,
    deletes = 0;
  const diagnostics: unknown[] = [];
  const rpc = vi.fn(async (name, args) => {
    if (name === "cd_cancelamento_iniciar") {
      if (mode === "collected") return { error: { message: "Mercadoria já coletada" } };
      const fresh = job?.estado !== "enviando";
      if (fresh)
        job = {
          operacao_id: "op",
          estado: "enviando",
          tentativas: (job?.tentativas || 0) + 1,
          referencia: args.p_referencia,
        };
      return { data: { fresh, job: { ...job } }, error: null };
    }
    if (name === "cd_cancelamento_resultado") {
      job.estado = args.p_estado;
      return { error: null };
    }
    return { error: null };
  });
  const q = {
    select: () => q,
    eq: () => q,
    maybeSingle: async () => ({ data: job ? { ...job } : null, error: null }),
    insert: async (row: unknown) => {
      diagnostics.push(row);
      return { error: null };
    },
  };
  const operationQuery = {
    ...q,
    select: () => operationQuery,
    eq: () => operationQuery,
    maybeSingle: async () => ({
      data:
        mode === "already-cancelled"
          ? {
              id: "existing-operation",
              local_id: "182548",
              original: { detail: { machine: { id: 10 } } },
            }
          : null,
      error: null,
    }),
  };
  const db = {
    from: (table: string) => (table === "cd_operacoes" ? operationQuery : q),
    rpc,
  } as unknown as SupabaseClient;
  const fetcher = vi.fn(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (init?.method === "DELETE") {
      deletes++;
      if (mode === "refused") return new Response(null, { status: 422 });
      if (mode !== "timeout-before") deleted = true;
      if (mode.startsWith("timeout")) throw Error("lost response");
      return new Response(null, { status: 204 });
    }
    if (path === "/api/v1/pick_lists")
      throw new DOMException("Global report timeout", "TimeoutError");
    if (path === "/api/v1/machines/10/installations") {
      if (mode === "read-timeout")
        throw new DOMException(
          "Timed out https://private.invalid/?access_token=never-log-me",
          "TimeoutError",
        );
      if (mode === "read-network")
        throw Error("https://private.invalid/?access_token=never-log-me");
      if (mode === "read-invalid") return new Response("not-json");
      return Response.json([
        { id: 19, machine_id: 10, location_id: 182548, removed_at: "2026-01-01T12:00:00Z" },
        { id: 20, machine_id: 10, location_id: mode === "wrong-store" ? 13 : 182548, removed_at: null },
        ...(["multiple", "ambiguous"].includes(mode)
          ? [{ id: 21, machine_id: 10, location_id: 182548, removed_at: null }]
          : []),
      ]);
    }
    if (mode === "multiple" && path.includes("/installations/21/"))
      return new Response(null, { status: 404 });
    if (deleted) return new Response(null, { status: 404 });
    return Response.json({
      id: mode === "wrong-id" ? 43 : 42,
      status:
        mode === "already-cancelled" ? "cancelled" : mode === "applied" ? "applied" : "confirmed",
      pending: !["applied", "already-cancelled"].includes(mode),
    });
  }) as typeof fetch;
  return {
    db,
    rpc,
    fetcher,
    diagnostics,
    deletes: () => deletes,
    job: () => job,
    setJob: (j: any) => {
      job = j;
    },
  };
}
describe("manager picklist cancellation", () => {
  it("recognizes an external cancellation without inventing an app cancellation or another DELETE", async () => {
    const f = fixture("already-cancelled");
    const unavailableNative = vi.fn(async () => {
      throw Error("Native endpoint need not read an already cancelled order");
    });
    expect(await cancelVmPicklist(f.db, input, unavailableNative, "test", f.fetcher)).toMatchObject(
      { status: "done", external: true },
    );
    expect(f.deletes()).toBe(0);
    expect(f.job()).toBeNull();
    expect(unavailableNative).not.toHaveBeenCalled();
    expect(f.rpc).toHaveBeenCalledWith(
      "cd_registrar_estado_vm",
      expect.objectContaining({ p_op: "existing-operation", p_vm: 42, p_status: "cancelled" }),
    );
  });
  it("uses this machine/store without consulting the slow global report", async () => {
    const f = fixture();
    expect(await cancelVmPicklist(f.db, input, native, "test", f.fetcher)).toMatchObject({
      status: "done",
    });
    const paths = f.fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname);
    expect(paths).not.toContain("/api/v1/pick_lists");
    expect(paths).toContain("/api/v1/machines/10/installations/20/pick_lists/42");
  });
  it.each(["read-timeout", "read-network", "read-invalid"])(
    "reports %s safely without claiming cancellation",
    async (mode) => {
      const f = fixture(mode);
      await expect(
        cancelVmPicklist(f.db, input, native, "private-test-token", f.fetcher),
      ).rejects.toThrow(/VM/);
      expect(f.deletes()).toBe(0);
      expect(f.job()).toBeNull();
      expect(f.diagnostics.length).toBeGreaterThan(0);
      expect(JSON.stringify(f.diagnostics)).not.toMatch(
        /access_token|never-log-me|private-test-token/,
      );
    },
  );
  it("resolves multiple active installations by the exact picklist ID", async () => {
    const f = fixture("multiple");
    expect(await cancelVmPicklist(f.db, input, native, "test", f.fetcher)).toMatchObject({
      status: "done",
    });
    expect(f.job().referencia).toEqual({ machine_id: 10, installation_id: 20 });
  });
  it.each(["wrong-store", "ambiguous"])(
    "refuses %s instead of choosing a guessed installation",
    async (mode) => {
      const f = fixture(mode);
      await expect(cancelVmPicklist(f.db, input, native, "test", f.fetcher)).rejects.toThrow();
      expect(f.deletes()).toBe(0);
    },
  );
  it("persists intent and snapshot before one DELETE, retaining history", async () => {
    const f = fixture();
    expect(await cancelVmPicklist(f.db, input, native, "test", f.fetcher)).toMatchObject({
      status: "done",
    });
    expect(f.deletes()).toBe(1);
    expect(f.job().estado).toBe("confirmado");
    expect(f.rpc).toHaveBeenCalledWith(
      "cd_cancelamento_iniciar",
      expect.objectContaining({
        p_motivo: input.reason,
        p_dados: expect.objectContaining({ store: "Youmart CD" }),
      }),
    );
    await cancelVmPicklist(f.db, input, native, "test", f.fetcher);
    expect(f.deletes()).toBe(1);
  });
  it.each(["applied", "wrong-id", "collected"])("does not DELETE when %s", async (mode) => {
    const f = fixture(mode);
    await expect(cancelVmPicklist(f.db, input, native, "test", f.fetcher)).rejects.toThrow();
    expect(f.deletes()).toBe(0);
  });
  it("does not report a refused DELETE as cancellation", async () => {
    const f = fixture("refused");
    expect(await cancelVmPicklist(f.db, input, native, "test", f.fetcher)).toMatchObject({
      status: "refused",
    });
    expect(f.job().estado).toBe("recusado");
  });
  it("reconciles disappearance after lost response without another DELETE", async () => {
    const f = fixture("timeout-after");
    expect(await cancelVmPicklist(f.db, input, native, "test", f.fetcher)).toMatchObject({
      status: "pending",
    });
    expect(await cancelVmPicklist(f.db, input, native, "test", f.fetcher)).toMatchObject({
      status: "done",
    });
    expect(f.deletes()).toBe(1);
  });
  it("revalidates a still-open record on a new explicit confirmation", async () => {
    const f = fixture("timeout-before");
    await cancelVmPicklist(f.db, input, native, "test", f.fetcher);
    expect(f.deletes()).toBe(1);
    expect(f.job().estado).toBe("incerto");
    await cancelVmPicklist(f.db, input, native, "test", f.fetcher);
    expect(f.deletes()).toBe(2);
    expect(f.job().tentativas).toBe(2);
  });
  it("does not send a second DELETE while another request owns the intent", async () => {
    const f = fixture();
    f.setJob({
      estado: "enviando",
      tentativas: 1,
      operacao_id: "op",
      referencia: { machine_id: 10, installation_id: 20 },
    });
    expect(await cancelVmPicklist(f.db, input, native, "test", f.fetcher)).toMatchObject({
      status: "pending",
    });
    expect(f.deletes()).toBe(0);
  });
  it("preserves a previous separated count and rejects a different picklist line", async () => {
    const s = await native();
    s.detail.separate_status = "separated";
    s.lines[0] = { ...s.lines[0]!, separated: true, separated_quantity: 1 as never };
    expect(cancellationSnapshot(s.detail, s.lines).entries["1"].quantity).toBe(1);
    s.lines[0].pick_list_id = 43;
    expect(() => cancellationSnapshot(s.detail, s.lines)).toThrow();
  });
});

// Exercise the preserved real VM protocol under the earlier CD-only policy.
// The production all-simulation policy is verified in store-simulation.test.ts.
vi.mock("../../src/lib/cd/vm-write-policy", () => ({
  realVmLocation: (id: number | string) => String(id) === "182548",
  assertVmWrite: (id: number | string, simulation = false) => {
    if (simulation || String(id) !== "182548") throw Error("VM write blocked in protocol fixture");
  },
}));
