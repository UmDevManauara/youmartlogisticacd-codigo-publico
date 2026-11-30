import { describe, it, expect, vi } from "vitest";
import {
  boxProducts,
  normalizedBoxCode,
  countsEqualVm,
} from "../../src/lib/abastecimento-contract";
import { applySupply } from "../../src/lib/abastecimento-vm.server";
import type { SupabaseClient } from "@supabase/supabase-js";
const op = { id: "operation", vm_id: 42, teste: false },
  user = { id: "user", name: "Repositor" };
function fixture(quantity = 2, mode = "normal") {
  let job = {
      estado: "preparado",
      fase: "aplicacao",
      contagens: { "1": quantity },
      manifesto: [{ items: { "1": 2 } }],
      referencia_vm: null as null | { machine: number; installation: number; category: number },
      vm_antes: null as unknown,
      ajuste_confirmado_em: null as string | null,
      erro: null as string | null,
    },
    applied = false,
    posts = 0,
    patches = 0,
    vmQuantity = mode === "external-change" ? 4 : 2,
    ignored = false;
  const rpc = vi.fn(async (name, args) => {
    if (name === "cd_abastecimento_preparar") return { data: { job: { ...job } }, error: null };
    if (name === "cd_abastecimento_enviar") {
      if (job.estado !== "preparado") return { data: false, error: null };
      job.estado = "enviando";
      job.referencia_vm ||= { machine: 10, installation: 20, category: 30 };
      return { data: true, error: null };
    }
    if (name === "cd_abastecimento_ajuste_iniciar") {
      job.estado = "enviando";
      job.fase = "ajuste";
      job.referencia_vm = args.p_referencia;
      job.vm_antes = args.p_antes;
      return { data: true, error: null };
    }
    if (name === "cd_abastecimento_ajuste_confirmar") {
      job.estado = "preparado";
      job.fase = "aplicacao";
      job.ajuste_confirmado_em = new Date().toISOString();
      return { data: null, error: null };
    }
    if (name === "cd_abastecimento_confirmar") {
      job.estado = "confirmado";
      return { data: null, error: null };
    }
    return { data: null, error: null };
  });
  const q = {
    select: () => q,
    single: async () => ({ data:{local_id: "182548",simulacao:mode==="simulation"},error:null }),
    update: (data) => {
      Object.assign(job, { ...(data.estado ? { estado: data.estado } : {}), erro: data.erro });
      return q;
    },
    eq: () => q,
    neq: async () => ({ error: null }),
    insert: async () => ({ error: null }),
  };
  const db = { rpc, from: () => q } as unknown as SupabaseClient;
  const fetcher = vi.fn(async (url, init) => {
    // Match the edge runtime: unsupported modes fail before any VM request.
    if (init?.redirect !== "manual") throw new TypeError("Invalid redirect value");
    if (mode === "redirect")
      return new Response(null, { status: 302, headers: { Location: "https://example.com" } });
    const path = new URL(String(url)).pathname;
    if (init?.method === "PATCH") {
      patches++;
      if (mode === "patch-rejected") return Response.json({ error: "invalid" }, { status: 422 });
      const payload = JSON.parse(String(init.body));
      vmQuantity = payload.pick_list.items_attributes[0].quantity;
      if (mode === "patch-ignored") ignored = true;
      if (mode === "patch-timeout") throw Error("lost patch response");
      return Response.json({ id: 42 });
    }
    if (init?.method === "POST") {
      posts++;
      if (mode !== "pending") applied = true;
      if (mode === "timeout" || mode === "pending") throw Error("network lost");
      return Response.json({});
    }
    if (path === "/api/v1/pick_lists")
      return Response.json([
        {
          id: 42,
          status: "confirmed",
          pending: true,
          machine_id: 10,
          installation_id: 20,
          supply_category_id: 30,
        },
      ]);
    return Response.json({
      id: 42,
      status: applied ? "applied" : "confirmed",
      pending: !applied,
      separate_status: "separated",
      items: [{ id: 1, quantity: vmQuantity, ignored }],
    });
  }) as typeof fetch;
  return {
    db,
    fetcher,
    rpc,
    job,
    posts: () => posts,
    patches: () => patches,
    quantity: () => vmQuantity,
  };
}
describe("App Abastecimento", () => {
  it("rejects redirects without sending stock changes or following credentials", async () => {
    const f = fixture(2, "redirect");
    await expect(applySupply(f.db, op, user, "test", f.fetcher)).rejects.toThrow("HTTP 302");
    expect(f.posts()).toBe(0);
    expect(f.patches()).toBe(0);
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
  it("only returns product identities before blind count", () => {
    expect(
      boxProducts(
        { id: "a", code: "YC-1", status: "closed", items: { "1": 2 } },
        { products: [{ id: "1", name: "Palitos" }] },
      ),
    ).toEqual([{ id: "1", name: "Palitos" }]);
  });
  it("accepts the printed QR payload and rejects URLs", () => {
    expect(normalizedBoxCode(" yc-000001 ")).toBe("YC-000001");
    expect(() => normalizedBoxCode("https://example.com")).toThrow();
  });
  it("does not apply differing or ignored VM lines", () => {
    expect(countsEqualVm([{ id: 1, quantity: 2 }], { "1": 1 })).toBe(false);
    expect(countsEqualVm([{ id: 1, quantity: 2, ignored: true }], { "1": 2 })).toBe(false);
  });
  it("applies exactly once then confirms before completing local stock", async () => {
    const f = fixture();
    expect(await applySupply(f.db, op, user, "test", f.fetcher)).toMatchObject({ status: "done" });
    expect(f.posts()).toBe(1);
    expect(f.rpc).toHaveBeenCalledWith("cd_abastecimento_confirmar", {
      p_op: "operation",
      p_nome: "Repositor",
    });
    await applySupply(f.db, op, user, "test", f.fetcher);
    expect(f.posts()).toBe(1);
  });
  it("adjusts shortage to counted quantity before applying", async () => {
    const f = fixture(1);
    expect(await applySupply(f.db, op, user, "test", f.fetcher)).toMatchObject({
      status: "done",
    });
    expect(f.patches()).toBe(1);
    expect(f.quantity()).toBe(1);
    expect(f.posts()).toBe(1);
  });
  it.each([0, 3])("applies actual count %i, including zero and surplus", async (quantity) => {
    const f = fixture(quantity);
    expect(await applySupply(f.db, op, user, "test", f.fetcher)).toMatchObject({ status: "done" });
    expect(f.quantity()).toBe(quantity);
    expect(f.patches()).toBe(1);
    expect(f.posts()).toBe(1);
  });
  it("does not overwrite quantities changed outside the manifest", async () => {
    const f = fixture(1, "external-change");
    expect(await applySupply(f.db, op, user, "test", f.fetcher)).toMatchObject({
      status: "review",
    });
    expect(f.patches()).toBe(0);
    expect(f.posts()).toBe(0);
  });
  it("reconciles an adjusted quantity after lost PATCH response before any restock", async () => {
    const f = fixture(1, "patch-timeout");
    expect(await applySupply(f.db, op, user, "test", f.fetcher)).toMatchObject({
      status: "pending",
    });
    expect(f.posts()).toBe(0);
    expect(f.job.fase).toBe("ajuste");
    expect(await applySupply(f.db, op, user, "test", f.fetcher)).toMatchObject({ status: "done" });
    expect(f.patches()).toBe(1);
    expect(f.posts()).toBe(1);
  });
  it.each(["patch-rejected", "patch-ignored"])("does not restock after %s", async (mode) => {
    const f = fixture(1, mode);
    expect(await applySupply(f.db, op, user, "test", f.fetcher)).toMatchObject({
      status: "pending",
    });
    expect(f.posts()).toBe(0);
  });
  it("reconciles a lost response without resending restock", async () => {
    const f = fixture(2, "timeout");
    expect(await applySupply(f.db, op, user, "test", f.fetcher)).toMatchObject({
      status: "pending",
    });
    expect(f.job.estado).toBe("incerto");
    expect(await applySupply(f.db, op, user, "test", f.fetcher)).toMatchObject({ status: "done" });
    expect(f.posts()).toBe(1);
  });
  it("does not resend while the VM still says pending", async () => {
    const f = fixture(2, "pending");
    await applySupply(f.db, op, user, "test", f.fetcher);
    await applySupply(f.db, op, user, "test", f.fetcher);
    expect(f.posts()).toBe(1);
    expect(f.job.estado).toBe("incerto");
  });
  it("keeps isolated fake operations away from VM", async () => {
    const f = fixture();
    await expect(
      applySupply(f.db, { ...op, teste: true }, user, "test", f.fetcher),
    ).rejects.toThrow();
    expect(f.posts()).toBe(0);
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
