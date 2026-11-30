import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  lifecycleStatus,
  externalVmLabel,
  openNativePicklists,
} from "../../src/lib/cd/vm-lifecycle";
import {
  publicOpenPicklists,
  publicPicklistState,
  reconcileVmOperations,
} from "../../src/lib/cd/vm-lifecycle.server";
import type { SupabaseClient } from "@supabase/supabase-js";
const op = { id: "op", vm_id: 42, etapa: "estoque_pronto" };
function database(known: unknown[] = [], observations: unknown[] = []) {
  const rpc = vi.fn(async (_name, args) => ({
    data: { status: args.p_status, verificado_em: args.p_em },
    error: null,
  }));
  const query = { select: () => query, in: async () => ({ data: known, error: null }) };
  const events = {
    select: () => events,
    in: () => events,
    order: () => events,
    range: async () => ({ data: observations, error: null }),
  };
  return {
    rpc,
    db: {
      from: (table: string) => (table === "cd_vm_estados_eventos" ? events : query),
      rpc,
    } as unknown as SupabaseClient,
  };
}
beforeEach(() => vi.restoreAllMocks());
describe("authoritative VM lifecycle", () => {
  it.each([true,undefined])('never polls a simulated ID even if a projection omits the simulation flag (%s)',async(simulacao)=>{
    const {db,rpc}=database();const fetcher=vi.fn();
    await reconcileVmOperations(db,[{...op,vm_id:8000000000003,...(simulacao ? {simulacao} : {})}],'fixture',fetcher,true);
    expect(fetcher).not.toHaveBeenCalled();expect(rpc).not.toHaveBeenCalled();
  });
  it("lists every open native order regardless of separation, without a public credential", () => {
    const rows = ["pending", "in_separation", "separated"].map((separate_status, i) => ({
      id: i + 1,
      status: "confirmed",
      separate_status,
      location: { id: 182548 },
    }));
    expect(
      openNativePicklists([
        ...rows,
        { ...rows[0]!, id: 4, status: "applied" },
        { ...rows[0]!, id: 5, status: "cancelled" },
      ]).map((o) => o.id),
    ).toEqual([1, 2, 3]);
    expect(openNativePicklists([])).toEqual([]);
  });
  it("refuses unrecognized native states and unidentified open stores", () => {
    expect(() =>
      openNativePicklists([{ id: 1, status: "unknown", location: { id: 1 } }]),
    ).toThrow();
    expect(() => openNativePicklists([{ id: 1, status: "confirmed" }])).toThrow();
  });
  it("preserves the detected date independently of repeated VM checks", async () => {
    const identified = "2026-11-01T12:00:00Z";
    const { db } = database(
      [{ operacao_id: "op", status: "applied", verificado_em: new Date().toISOString() }],
      [{ operacao_id: "op", status: "applied", verificado_em: identified }],
    );
    const result = await reconcileVmOperations(db, [op], "fixture", vi.fn());
    expect(result[0]?.vm_estado?.identifiedAt).toBe(identified);
    expect(result[0]?.vm_estado?.checkedAt).not.toBe(identified);
  });
  it("accepts documented open reports without a status field", () => {
    expect(lifecycleStatus({ id: 42, pending: true, separate_status: "separated" }, 42)).toBe(
      "open",
    );
  });
  it("resolves a closed report to the exact installation before calling it applied", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ id: 42, pending: false, updated_at: "2026-10-27T18:37:44.000Z" }),
      )
      .mockResolvedValueOnce(Response.json([{ id: 42, machine_id: 5, installation_id: 6 }]))
      .mockResolvedValueOnce(Response.json({ id: 42, status: "applied", pending: false }));
    expect(await publicPicklistState(42, "fixture", fetcher)).toBe("applied");
    expect(new URL(fetcher.mock.calls[2]![0]).pathname).toBe(
      "/api/v1/machines/5/installations/6/pick_lists/42",
    );
  });
  it("does not infer application from pending=false when richer detail cannot be found", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ id: 42, pending: false, updated_at: "2026-10-27T18:37:44.000Z" }),
      )
      .mockResolvedValueOnce(Response.json([]));
    await expect(publicPicklistState(42, "fixture", fetcher)).rejects.toThrow();
  });
  it("keeps separated-but-pending orders open and identifies applied independently of separation", () => {
    expect(
      lifecycleStatus(
        { id: 42, status: "confirmed", pending: true, separate_status: "separated" },
        42,
      ),
    ).toBe("open");
    expect(
      lifecycleStatus(
        { id: 42, status: "applied", pending: false, separate_status: "separated" },
        42,
      ),
    ).toBe("applied");
    expect(lifecycleStatus({ id: 99, status: "applied" }, 42)).toBeNull();
    expect(lifecycleStatus({ id: 42, pending: false }, 42)).toBeNull();
  });
  it("paginates open orders, excludes applied/cancelled even when returned by VM", async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({
      id: i + 1,
      status: "confirmed",
      pending: true,
      separate_status: "separated",
    }));
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json(page1))
      .mockResolvedValueOnce(
        Response.json([
          { id: 101, status: "applied", pending: false },
          { id: 102, status: "cancelled", pending: false },
        ]),
      );
    expect(await publicOpenPicklists("fixture", fetcher)).toHaveLength(100);
    expect(new URL(fetcher.mock.calls[0]![0]).searchParams.get("pending_only")).toBe("true");
    expect(new URL(fetcher.mock.calls[1]![0]).searchParams.get("page")).toBe("2");
  });
  it("does not return a partial list on page failure", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          Array.from({ length: 100 }, (_, i) => ({
            id: i + 1,
            status: "confirmed",
            pending: true,
          })),
        ),
      )
      .mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(publicOpenPicklists("fixture", fetcher)).rejects.toThrow();
  });
  it("records actual application without modifying local quantities or journey", async () => {
    const { db, rpc } = database();
    const fetcher = vi.fn(async () => Response.json({ id: 42, status: "applied", pending: false }));
    const result = await reconcileVmOperations(db, [op], "fixture", fetcher, true);
    expect(result[0]?.etapa).toBe("estoque_pronto");
    expect(result[0]?.vm_estado?.status).toBe("applied");
    expect(externalVmLabel(result[0]!)).toBe("Aplicado diretamente pelo VM");
    expect(rpc).toHaveBeenCalledWith(
      "cd_registrar_estado_vm",
      expect.objectContaining({ p_op: "op", p_vm: 42, p_status: "applied" }),
    );
    expect(fetcher.mock.calls).toHaveLength(1);
  });
  it.each([401, 403, 429, 500, 503])(
    "never converts HTTP %i into application or deletion",
    async (status) => {
      const { db, rpc } = database();
      const result = await reconcileVmOperations(
        db,
        [op],
        "fixture",
        async () => new Response("", { status }),
        true,
      );
      expect(result[0]?.vm_estado).toBeNull();
      expect(rpc).not.toHaveBeenCalled();
    },
  );
  it("marks a confirmed 404 unavailable, without calling it applied", async () => {
    const { db } = database();
    const result = await reconcileVmOperations(
      db,
      [op],
      "fixture",
      async () => new Response("", { status: 404 }),
      true,
    );
    expect(externalVmLabel(result[0]!)).toBe("Não disponível no VM");
  });
  it("preserves last confirmed state on network failure", async () => {
    const { db, rpc } = database([
      { operacao_id: "op", status: "applied", verificado_em: new Date().toISOString() },
    ]);
    const result = await reconcileVmOperations(
      db,
      [op],
      "fixture",
      async () => {
        throw Error("offline");
      },
      true,
    );
    expect(result[0]?.vm_estado?.status).toBe("applied");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("does not flag completed replenishment or contact VM for isolated test operations", async () => {
    expect(
      externalVmLabel({
        ...op,
        etapa: "abastecido",
        vm_estado: { status: "applied", checkedAt: "" },
      }),
    ).toBeNull();
    const { db, rpc } = database();
    const fetcher = vi.fn();
    await reconcileVmOperations(db, [{ ...op, teste: true }], "fixture", fetcher, true);
    expect(fetcher).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});
