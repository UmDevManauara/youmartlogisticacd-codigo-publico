import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
const auth = vi.hoisted(() => ({ getSession: vi.fn(), refreshSession: vi.fn() }));
vi.mock("../../src/lib/geral-auth", () => ({ geralAuth: () => ({ auth }) }));
import { cdCall } from "../../src/features/picklist-cd/cd-api";
beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ data: { session: { access_token: "expired" } } });
  auth.refreshSession.mockResolvedValue({
    data: { session: { access_token: "renewed" } },
    error: null,
  });
});
afterEach(() => vi.unstubAllGlobals());
const rejected = () =>
  Response.json({ error: "expired", code: "GESTOR_SESSION_EXPIRED" }, { status: 401 });
describe("manager session recovery", () => {
  it("renews once and resends the same body only after an explicit pre-handler rejection", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(rejected())
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    const command = { commandId: "same-command", quantity: 2 };
    expect(await cdCall("command", command)).toEqual({ ok: true });
    expect(auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]![1].body).toBe(fetcher.mock.calls[1]![1].body);
    expect(fetcher.mock.calls[1]![1].headers["x-youmart-geral-token"]).toBe("renewed");
  });
  it("coalesces simultaneous expired requests into one refresh", async () => {
    let renew!: (value: unknown) => void;
    auth.refreshSession.mockImplementation(
      () =>
        new Promise((resolve) => {
          renew = resolve;
        }),
    );
    const fetcher = vi.fn(async (_url, init) =>
      init.headers["x-youmart-geral-token"] === "expired"
        ? rejected()
        : Response.json({ ok: true }),
    );
    vi.stubGlobal("fetch", fetcher);
    const pending = Promise.all([cdCall("devices"), cdCall("operations")]);
    await vi.waitFor(() => expect(auth.refreshSession).toHaveBeenCalledTimes(1));
    renew({ data: { session: { access_token: "renewed" } }, error: null });
    await pending;
    expect(auth.refreshSession).toHaveBeenCalledTimes(1);
  });
  it.each([401, 403, 409, 503])("never replays an unmarked HTTP %s response", async (status) => {
    const fetcher = vi.fn(async () => Response.json({ error: "rejected" }, { status }));
    vi.stubGlobal("fetch", fetcher);
    await expect(cdCall("command", { commandId: "fixed" })).rejects.toThrow("rejected");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(auth.refreshSession).not.toHaveBeenCalled();
  });
  it("does not replay an uncertain network failure", async () => {
    const fetcher = vi.fn().mockRejectedValue(Error("lost response"));
    vi.stubGlobal("fetch", fetcher);
    await expect(cdCall("command", {})).rejects.toThrow("lost response");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(auth.refreshSession).not.toHaveBeenCalled();
  });
  it("stops after a second authentication rejection", async () => {
    const fetcher = vi.fn(async () => rejected());
    vi.stubGlobal("fetch", fetcher);
    await expect(cdCall("devices")).rejects.toThrow("expired");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(auth.refreshSession).toHaveBeenCalledTimes(1);
  });
});
