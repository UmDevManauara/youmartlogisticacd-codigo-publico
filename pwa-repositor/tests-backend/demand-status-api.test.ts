import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
const f = vi.hoisted(() => ({
  db: {} as any,
  simulation: null as any,
  found: false,
  denied: false,
  requests: [] as { path: string; method: string }[],
}));
vi.mock("../../src/integrations/supabase/client.server", () => ({ supabaseAdmin: f.db }));
import { handlePwa } from "../../src/lib/cd/api.server";
const actor = "00000000-0000-4000-8000-000000000001",
  requestId = "00000000-0000-4000-8000-000000000002";
beforeEach(() => {
  f.simulation = null;
  f.found = false;
  f.denied = false;
  f.requests = [];
  Object.assign(f.db, {
    from: (table: string) => {
      let lookup = "";
      const q = {
        select: () => q,
        eq: (k: string) => {
          lookup = k;
          return q;
        },
        maybeSingle: async () => ({
          data: lookup === "simulacao_request" ? f.simulation : null,
          error: null,
        }),
        insert: async () => ({ error: null }),
      };
      return q;
    },
  });
  vi.stubEnv("VMPAY_TOKEN", "fixture-token");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, init) => {
      const path = new URL(String(url)).pathname;
      f.requests.push({ path, method: init?.method || "GET" });
      if (path === "/auth/v1/user")
        return f.denied
          ? Response.json({}, { status: 401 })
          : Response.json({ id: actor, user_metadata: { full_name: "Gestor" } });
      if (path === "/rest/v1/user_roles") return Response.json([{ role: "master" }]);
      if (path === "/api/v1/machines/30/installations/20/pick_lists")
        return Response.json(
          f.found ? [{ id: 88, supply_category_id: 3, notes: `Youmart demanda ${requestId}` }] : [],
        );
      throw Error("Unexpected HTTP request " + path);
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const req = () =>
  new Request("https://fixture.invalid/api/pwa/gestao/demand-status", {
    method: "POST",
    headers: {
      "x-youmart-pwa": "1",
      "x-youmart-geral-token": "fixture.jwt.token",
      "content-type": "application/json",
    },
    body: JSON.stringify({ machineId: 30, installationId: 20, categoryId: 3, requestId }),
  });
describe("Interrupted demand read-only recovery API", () => {
  it("returns the existing simulated order without any VM access", async () => {
    f.simulation = { id: "op", vm_id: 8000000000000, criado_por: actor, rota_local_sessao: null };
    expect(await (await handlePwa(req())).json()).toMatchObject({
      found: true,
      id: 8000000000000,
      simulation: true,
    });
    expect(f.requests.every((r) => !r.path.startsWith("/api/v1/"))).toBe(true);
  });
  it.each([true, false])("only GETs the VM when the creation result is found=%s", async (found) => {
    f.found = found;
    const response = await handlePwa(req());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ found });
    expect(f.requests.filter((r) => r.path.startsWith("/api/v1/"))).toEqual([
      { path: "/api/v1/machines/30/installations/20/pick_lists", method: "GET" },
    ]);
  });
  it("rejects expired authentication before reading business data", async () => {
    f.denied = true;
    expect((await handlePwa(req())).status).toBe(401);
    expect(f.requests.some((r) => r.path.startsWith("/api/v1/"))).toBe(false);
  });
  it("does not recover another managers simulated request", async () => {
    f.simulation = { id: "op", vm_id: 8000000000000, criado_por: "other" };
    expect((await handlePwa(req())).status).toBe(403);
    expect(f.requests.some((r) => r.path.startsWith("/api/v1/"))).toBe(false);
  });
});
