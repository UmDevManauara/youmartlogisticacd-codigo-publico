import { beforeEach, describe, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  token: vi.fn(),
  driver: vi.fn(),
  detail: vi.fn(),
  lines: vi.fn(),
}));
vi.mock("../../src/lib/cd/api.server", () => ({
  ApiError: class extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
  tokenFor: mocks.token,
}));
vi.mock("../../src/lib/cd/vmstock", () => ({
  vmstock: () => ({ detail: mocks.detail, lines: mocks.lines }),
}));
vi.mock("../../src/lib/local-operation.server", () => ({ requireLocalDriver: mocks.driver }));
import { linkDemandRoute, validateDemandRoute } from "../../src/lib/cd/demand-route.server";
function fixture() {
  let existing: any = null;
  let writes = 0;
  let started = false;
  const session = {
    ativo: true,
    expira_em: "2099-01-01T00:00:00Z",
    rota: {
      routeOnly: true,
      date: "2026-10-30",
      title: "Rota local",
      sourceDriverUserId: "local-driver",
      stops: [{ vmLocationIds: [10] }],
    },
  };
  const rpc = vi.fn(async (name: string) => {
    if (name === "cd_rota_resumo")
      return { data: { trajeto_iniciado: started, encerramento: null }, error: null };
    if (name === "cd_motorista_vincular_rota_local") {
      existing.rota_local_sessao = "route";
      return { data: null, error: null };
    }
    throw Error(name);
  });
  const db: any = {
    rpc,
    from: (name: string) => {
      let inserted = false;
      const q: any = {
        select: () => q,
        eq: () => q,
        insert: () => {
          inserted = true;
          writes++;
          return q;
        },
        maybeSingle: async () => ({
          data: name === "cd_operacoes" ? existing : session,
          error: null,
        }),
        single: async () => {
          if (inserted)
            existing = { id: "operation", revisao: 0, rota_local_sessao: null, local_id: "10" };
          return { data: name === "cd_operacoes" ? existing : session, error: null };
        },
      };
      return q;
    },
  };
  return {
    db,
    rpc,
    session,
    get writes() {
      return writes;
    },
    setExisting: (v: any) => {
      existing = v;
    },
    start: () => {
      started = true;
    },
  };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.token.mockResolvedValue("fixture");
  mocks.driver.mockResolvedValue({});
  mocks.detail.mockResolvedValue({
    id: 99,
    status: "confirmed",
    separate_status: "pending",
    created_at: "2026-10-30T12:00:00Z",
    updated_at: "2026-10-30T12:00:00Z",
    location: { id: 10, name: "Loja" },
  });
  mocks.lines.mockResolvedValue([
    {
      id: 1,
      pick_list_id: 99,
      quantity: 2,
      separated: false,
      separated_quantity: null,
      category: { id: 3, name: "Categoria" },
      good: { id: 501, name: "Produto", barcodes: [] },
    },
  ]);
});
describe("picklist route creation boundaries", () => {
  it("validates route by VM location ID and date", async () => {
    const f = fixture();
    await expect(validateDemandRoute(f.db, "route", "2026-10-30", 11)).rejects.toThrow(
      "não pertence",
    );
    await expect(validateDemandRoute(f.db, "route", "2026-10-31", 10)).rejects.toThrow(
      "indisponível",
    );
    expect(f.writes).toBe(0);
  });
  it("refuses routes whose truck already left", async () => {
    const f = fixture();
    f.start();
    await expect(validateDemandRoute(f.db, "route", "2026-10-30", 10)).rejects.toThrow("já saiu");
  });
  it("imports and binds once; retry never creates another operation", async () => {
    const f = fixture();
    expect(await linkDemandRoute(f.db, 99, "route", "2026-10-30", "device", "manager")).toBe(
      "operation",
    );
    expect(f.writes).toBe(1);
    expect(await linkDemandRoute(f.db, 99, "route", "2026-10-30", "device", "manager")).toBe(
      "operation",
    );
    expect(f.writes).toBe(1);
    expect(mocks.detail).toHaveBeenCalledTimes(1);
  });
  it("does not silently move a picklist already assigned to another truck", async () => {
    const f = fixture();
    f.setExisting({ id: "operation", rota_local_sessao: "other" });
    await expect(
      linkDemandRoute(f.db, 99, "route", "2026-10-30", "device", "manager"),
    ).rejects.toThrow("outro caminhão");
    expect(f.writes).toBe(0);
    expect(mocks.detail).not.toHaveBeenCalled();
  });
});
