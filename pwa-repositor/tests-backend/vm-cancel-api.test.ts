import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
const f = vi.hoisted(() => ({
  mode: "timeout",
  requests: [] as string[],
  diagnostics: [] as unknown[],
  rpc: vi.fn(),
  db: {} as any,
}));
vi.mock("../../src/integrations/supabase/client.server", () => ({ supabaseAdmin: f.db }));
import { handlePwa } from "../../src/lib/cd/api.server";
beforeEach(() => {
  f.mode = "timeout";
  f.requests = [];
  f.diagnostics = [];
  f.rpc.mockReset();
  Object.assign(f.db, {
    rpc: f.rpc.mockImplementation(async (name) => {
      if (name === "cd_token_aparelho") return { data: "fixture-native-token", error: null };
      if (name === "cd_registrar_estado_vm") return { data: { status: "cancelled" }, error: null };
      throw Error("Unexpected mutation " + name);
    }),
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({
          data:
            table === "cd_operacoes"
              ? {
                  id: "00000000-0000-4000-8000-000000000002",
                  local_id: "12",
                  original: { detail: { machine: { id: 10 } } },
                }
              : null,
          error: null,
        }),
        insert: async (row: unknown) => {
          f.diagnostics.push(row);
          return { error: null };
        },
      };
      return q;
    },
  });
  vi.stubEnv("VMPAY_TOKEN", "fixture-public-token");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const path = new URL(String(url)).pathname;
      f.requests.push(path);
      if (path === "/auth/v1/user")
        if (f.mode === "auth-expired-403")
          return Response.json({ error_code: "bad_jwt", msg: "JWT expired" }, { status: 403 });
        else if (f.mode === "auth-forbidden")
          return Response.json({ error_code: "user_banned" }, { status: 403 });
        else if (f.mode === "auth-expired")
          return Response.json({ error: "expired" }, { status: 401 });
        else if (f.mode === "auth-unavailable")
          return Response.json({ error: "unavailable" }, { status: 503 });
        else
          return Response.json({
            id: "00000000-0000-4000-8000-000000000001",
            user_metadata: { full_name: "Fixture gestor" },
          });
      if (path === "/rest/v1/user_roles") return Response.json([{ role: "master" }]);
      if (path === "/api/v1/machines/10/installations") {
        if (f.mode === "timeout")
          throw new DOMException("sensitive fetch URL must not reach the client", "TimeoutError");
        return Response.json([{ id: 20, machine_id: 10, location_id: 12, removed_at: null }]);
      }
      if (path === "/api/v1/machines/10/installations/20/pick_lists/42")
        return Response.json({
          id: 42,
          status: f.mode === "external" ? "cancelled" : "confirmed",
          pending: f.mode !== "external",
        });
      if (path.startsWith("/api/v1/vmstock_app/")) return new Response(null, { status: 401 });
      throw Error("Unexpected VM request " + path);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const request = () =>
  new Request("https://fixture.invalid/api/pwa/gestao/vm-cancel", {
    method: "POST",
    headers: {
      "x-youmart-pwa": "1",
      "x-youmart-geral-token": "fixture.jwt.token",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      device: "00000000-0000-4000-8000-000000000003",
      vmId: 42,
      reason: "Pedido de teste",
    }),
  });
describe("cancellation API regression: operational failures are not generic 503s", () => {
  it.each(["auth-expired", "auth-expired-403"])(
    "marks %s before reaching any business operation",
    async (mode) => {
      f.mode = mode;
      const response = await handlePwa(request());
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: "GESTOR_SESSION_EXPIRED" });
      expect(f.rpc).not.toHaveBeenCalled();
      expect(f.requests).toEqual(["/auth/v1/user"]);
    },
  );
  it("does not request a new login during an authentication service outage", async () => {
    f.mode = "auth-unavailable";
    const response = await handlePwa(request());
    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty("code");
    expect(f.rpc).not.toHaveBeenCalled();
  });
  it("keeps a banned account forbidden instead of requesting token refresh", async () => {
    f.mode = "auth-forbidden";
    const response = await handlePwa(request());
    expect(response.status).toBe(403);
    expect(await response.json()).not.toHaveProperty("code");
    expect(f.rpc).not.toHaveBeenCalled();
  });
  it("authenticates and returns a clear timeout response without DELETE or intent", async () => {
    const response = await handlePwa(request());
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error).toMatch(/VM demorou/);
    expect(body.error).not.toContain("sensitive");
    expect(f.requests).not.toContain("/api/v1/pick_lists");
    expect(f.rpc.mock.calls.map(([name]) => name)).toEqual(["cd_token_aparelho"]);
    expect(f.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          evento: "picklist.cancel.request",
          detalhes: expect.objectContaining({ failure: "timeout" }),
        }),
      ]),
    );
  });
  it("reconciles an already cancelled order without claiming that this app cancelled it", async () => {
    f.mode = "external";
    const response = await handlePwa(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "done", external: true });
    expect(f.rpc.mock.calls.map(([name]) => name)).toEqual([
      "cd_token_aparelho",
      "cd_registrar_estado_vm",
    ]);
  });
  it("reports a revoked native connection without a generic server failure", async () => {
    f.mode = "native-revoked";
    const response = await handlePwa(request());
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/revogada/);
    expect(f.rpc.mock.calls.map(([name]) => name)).toEqual(["cd_token_aparelho"]);
  });
});
