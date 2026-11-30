import { beforeEach, describe, it, expect, vi } from "vitest";
const f = vi.hoisted(() => ({
  signed: false,
  active: true,
  allowed: false,
  filters: [] as unknown[][],
  signIn: vi.fn(),
}));
vi.mock("../../src/lib/local-operation.server", () => ({
  localAuthClient: () => ({
    auth: {
      getUser: async () => ({
        data: { user: f.signed ? { id: "00000000-0000-4000-8000-000000000001" } : null },
      }),
      signInWithPassword: f.signIn,
      refreshSession: async () => ({ data: { session: null } }),
    },
  }),
  operationalDb: async () => ({
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: { email: "internal-auth@invalid.test" } } }),
      },
    },
    rpc: async () => ({ data: f.allowed, error: null }),
    from: (name) => {
      const q = {
        select: () => q,
        eq: (key, value) => {
          f.filters.push([name, key, value]);
          return q;
        },
        in: () => q,
        order: () => q,
        maybeSingle: async () => ({
          data: f.active
            ? { user_id: "00000000-0000-4000-8000-000000000001", nome: "Repositor" }
            : null,
          error: null,
        }),
        then: (resolve) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return q;
    },
  }),
}));
import { handleSupply } from "../../src/lib/abastecimento.server";
function req(path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request("https://example.test/api/abastecimento/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      cookie: "ym_supply_access=test",
      "Content-Type": "application/json",
      "x-ym-supply": "1",
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
beforeEach(() => {
  f.signed = false;
  f.active = true;
  f.allowed = false;
  f.filters = [];
  f.signIn.mockReset();
});
describe("repositor authentication and route boundary", () => {
  it("requires authentication", async () => {
    expect((await handleSupply(req("today"))).status).toBe(401);
  });
  it("revalidates active role on every request", async () => {
    f.signed = true;
    f.active = false;
    expect((await handleSupply(req("today"))).status).toBe(403);
    expect(f.filters).toContainEqual(["equipe_operacao_cd", "perfil", "repositor"]);
  });
  it("does not expose an unassigned store", async () => {
    f.signed = true;
    expect((await handleSupply(req("store?id=00000000-0000-4000-8000-000000000002"))).status).toBe(
      403,
    );
  });
  it("blocks cross origin writes", async () => {
    expect(
      (
        await handleSupply(
          req("login", { email: "x@y.com", password: "123" }, { origin: "https://evil.test" }),
        )
      ).status,
    ).toBe(403);
  });
  it("blocks writes without application header", async () => {
    expect((await handleSupply(req("login", {}, { "x-ym-supply": "" }))).status).toBe(403);
  });
  it("uses local repositor account even if the email also belongs to another PWA role", async () => {
    f.signIn.mockResolvedValue({
      data: {
        user: { id: "00000000-0000-4000-8000-000000000001" },
        session: { access_token: "opaque-test", refresh_token: "opaque-refresh" },
      },
      error: null,
    });
    const response = await handleSupply(
      req("login", { email: "shared@invalid.test", password: "test12345" }),
    );
    expect(response.status).toBe(200);
    expect(f.filters).toContainEqual(["equipe_operacao_cd", "perfil", "repositor"]);
    expect(f.signIn).toHaveBeenCalledWith({
      email: "internal-auth@invalid.test",
      password: "test12345",
    });
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
