import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({
  rpc: vi.fn(),
  getUser: vi.fn(),
  loads: [] as Record<string, unknown>[],
  test: null as Record<string, unknown> | null,
  local: null as Record<string, unknown> | null,
  routes: null as Record<string, unknown>[] | null,
  operations: null as Record<string, unknown>[] | null,
  states: [] as Record<string, unknown>[],
  inactive: false,
  signIn: vi.fn(),
  authAdminGet: vi.fn(),
  events: [] as Record<string, unknown>[],
  filters: [] as unknown[][],
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser: mock.getUser, signInWithPassword: mock.signIn } }),
}));
vi.mock("../../src/lib/cd/api.server", () => ({
  database: async () => ({
    auth: { admin: { getUserById: mock.authAdminGet } },
    from: (name: string) => {
      let tokenLookup = false;
      const q = {
        select: () => q,
        eq: (key: string, value: unknown) => {
          mock.filters.push([name, key, value]);
          if (key === "token_hash") tokenLookup = true;
          return q;
        },
        in: () => q,
        is: () => q,
        gt: () => q,
        contains: (_key: string, value: unknown) => {
          mock.filters.push([name, "contains", value]);
          return q;
        },
        order: () => q,
        limit: () => q,
        range: () => q,
        update: () => q,
        single: async () => ({
          data: { destino_sessao: "00000000-0000-4000-8000-000000000099" },
          error: null,
        }),
        maybeSingle: async () => ({
          data:
            name === "cd_motorista_testes"
              ? tokenLookup
                ? mock.test
                : mock.local
              : name === "equipe_operacao_cd" && !mock.inactive
                ? {
                    user_id: "00000000-0000-4000-8000-000000000001",
                    nome: "Motorista local",
                    email: "motorista@teste.invalid",
                    perfil: "motorista",
                    ativo: true,
                    placa: "ABC1D23",
                    modelo: "Teste",
                    telefone: "",
                  }
                : null,
          error: null,
        }),
        then: (resolve: (v: unknown) => unknown) =>
          Promise.resolve(
            resolve({
              data:
                name === "cd_operacoes"
                  ? (
                      mock.operations ?? [
                        {
                          id: "00000000-0000-4000-8000-000000000003",
                          local_id: "182548",
                          local_nome: "Loja",
                          data_rota: "2026-10-28",
                          etapa: "estoque_pronto",
                          dados: { boxes: [{ status: "closed", code: "TEST-1" }] },
                        },
                      ]
                    ).map((op) => ({
                      rota_local_sessao: mock.local?.id,
                      teste_sessao: mock.test?.id,
                      ...op,
                    }))
                  : name === "cd_vm_estados"
                    ? mock.states
                    : name === "cd_vm_estados_eventos"
                      ? []
                      : name === "cd_motorista_testes"
                        ? (mock.routes ?? (mock.local ? [mock.local] : []))
                        : name === "cd_motorista_eventos"
                          ? mock.events
                          : mock.loads,
              error: null,
            }),
          ),
      };
      return q;
    },
    rpc: mock.rpc,
  }),
}));
import { handleDriver } from "../../src/lib/driver.server";
import { synchronize } from "../../src/lib/cd/sync.server";
const driver = "00000000-0000-4000-8000-000000000002",
  user = "00000000-0000-4000-8000-000000000001";
const route = {
  date: "2026-10-28",
  driver: { id: driver, userId: user, name: "Teste", plate: "ABC1D23" },
  stops: [
    {
      id: "00000000-0000-4000-8000-000000000004",
      routeId: "00000000-0000-4000-8000-000000000005",
      vmLocationIds: [182548],
      latitude: -3.119,
      longitude: -60.0217,
    },
  ],
};
const event = {
  eventId: "00000000-0000-4000-8000-000000000006",
  operationId: "00000000-0000-4000-8000-000000000003",
  date: "2026-10-28",
  action: "deliver",
  occurredAt: "2026-10-28T15:00:00.000Z",
  position: {
    latitude: -3.119,
    longitude: -60.0217,
    accuracy: 10,
    capturedAt: "2026-10-28T15:00:00.000Z",
  },
};
function request(data: unknown, origin = "https://logistica.test") {
  return new Request("https://logistica.test/api/motorista/event", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-ym-driver": "1",
      Origin: origin,
      Cookie: "ym_driver_access=fixture-token",
    },
    body: JSON.stringify(data),
  });
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-28T15:00:00Z"));
  vi.clearAllMocks();
  mock.loads = [];
  mock.test = null;
  mock.inactive = false;
  mock.local = {
    id: "00000000-0000-4000-8000-000000000007",
    ator_id: user,
    rota: {
      ...route,
      routeOnly: true,
      testMode: true,
      testSessionId: "00000000-0000-4000-8000-000000000007",
      sourceDriverUserId: user,
    },
  };
  mock.routes = null;
  mock.operations = null;
  mock.states = [];
  vi.stubEnv("VMPAY_TOKEN", "");
  vi.stubEnv("SUPABASE_URL", "https://logistica.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "fixture-public-key");
  mock.authAdminGet.mockResolvedValue({
    data: { user: { id: user, email: "motorista+ym-motorista@teste.invalid" } },
    error: null,
  });
  mock.signIn.mockResolvedValue({
    data: {
      user: { id: user },
      session: { access_token: "fixture-local-access", refresh_token: "fixture-local-refresh" },
    },
    error: null,
  });
  mock.events = [];
  mock.filters = [];
  mock.getUser.mockResolvedValue({ data: { user: { id: user } }, error: null });
  mock.rpc.mockResolvedValue({ data: { entregue_em: "2026-10-28T15:00:00Z" }, error: null });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(JSON.stringify(route), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    ),
  );
});
afterEach(() => vi.useRealTimers());
describe("driver API authorization and GPS evidence", () => {
  it("confirms all displayed boxes through one atomic store RPC", async () => {
    const input = {
      date: route.date,
      stopId: route.stops[0]!.id,
      commandId: "00000000-0000-4000-8000-000000000090",
      occurredAt: "2026-10-28T15:00:00Z",
      manifest: [{ id: event.operationId, codes: ["TEST-1"] }],
    };
    const req = request(input);
    const response = await handleDriver(new Request(req.url.replace("/event", "/load-store"), req));
    expect(response.status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledWith(
      "cd_motorista_embarcar_loja",
      expect.objectContaining({
        p_stop: input.stopId,
        p_actor: user,
        p_manifesto: input.manifest,
        p_comando: input.commandId,
      }),
    );
    expect(mock.rpc).not.toHaveBeenCalledWith("cd_motorista_registrar", expect.anything());
  });
  it("rejects a store outside the driver's route before recording any boarding", async () => {
    const req = request({
      date: route.date,
      stopId: "00000000-0000-4000-8000-000000000099",
      commandId: "00000000-0000-4000-8000-000000000090",
      occurredAt: "2026-10-28T15:00:00Z",
      manifest: [{ id: event.operationId, codes: ["TEST-1"] }],
    });
    const response = await handleDriver(new Request(req.url.replace("/event", "/load-store"), req));
    expect(response.status).toBe(409);
    expect(mock.rpc).not.toHaveBeenCalledWith("cd_motorista_embarcar_loja", expect.anything());
  });
  it.each(["applied", "cancelled", "missing"])(
    "excludes an uncollected %s historical box from the driver cargo",
    async (status) => {
      const old = "00000000-0000-4000-8000-000000000008";
      mock.operations = [
        {
          id: event.operationId,
          vm_id: 101,
          local_id: "182548",
          local_nome: "Loja",
          etapa: "estoque_pronto",
          dados: { boxes: [{ status: "closed", code: "CURRENT" }] },
        },
        {
          id: old,
          vm_id: 102,
          local_id: "182548",
          local_nome: "Loja",
          etapa: "estoque_pronto",
          dados: { boxes: [{ status: "closed", code: "HISTORY" }] },
        },
      ];
      mock.states = [{ operacao_id: old, status, verificado_em: new Date().toISOString() }];
      const response = await handleDriver(
        new Request("https://logistica.test/api/motorista/route?date=" + route.date, {
          headers: { Cookie: "ym_driver_access=fixture-token" },
        }),
      );
      expect(response.status).toBe(200);
      expect((await response.json()).deliveries.map((d: any) => d.codes)).toEqual([["CURRENT"]]);
    },
  );
  it("preserves a physically collected box if the VM is applied afterwards", async () => {
    mock.operations = [
      {
        id: event.operationId,
        vm_id: 101,
        local_id: "182548",
        local_nome: "Loja",
        etapa: "coletado",
        dados: { boxes: [{ status: "closed", code: "PHYSICAL" }] },
      },
    ];
    mock.states = [
      {
        operacao_id: event.operationId,
        status: "applied",
        verificado_em: new Date().toISOString(),
      },
    ];
    mock.loads = [
      {
        operacao_id: event.operationId,
        motorista_id: driver,
        parada_id: route.stops[0]!.id,
        coletadas: ["PHYSICAL"],
        entregues: [],
      },
    ];
    const response = await handleDriver(
      new Request("https://logistica.test/api/motorista/route?date=" + route.date, {
        headers: { Cookie: "ym_driver_access=fixture-token" },
      }),
    );
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.deliveries).toHaveLength(1);
    expect(data.deliveries[0].codes).toEqual(["PHYSICAL"]);
    expect(data.deliveries[0].blocked).toMatch(/Aplicado diretamente/);
  });
  it("never uses another trip's order even with the same driver, store and date", async () => {
    mock.operations = [
      {
        id: event.operationId,
        vm_id: 8000000000010,
        simulacao: true,
        local_id: "182548",
        local_nome: "Atual",
        etapa: "estoque_pronto",
        dados: { boxes: [{ status: "closed", code: "CURRENT" }] },
      },
      {
        id: "00000000-0000-4000-8000-000000000008",
        vm_id: 8000000000011,
        simulacao: true,
        rota_local_sessao: "00000000-0000-4000-8000-000000000099",
        data_rota: route.date,
        local_id: "182548",
        local_nome: "Antiga",
        etapa: "estoque_pronto",
        dados: { boxes: [{ status: "closed", code: "OLD" }] },
      },
    ];
    const response = await handleDriver(
      new Request("https://logistica.test/api/motorista/route?date=" + route.date, {
        headers: { Cookie: "ym_driver_access=fixture-token" },
      }),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).deliveries.map((d: any) => d.codes)).toEqual([["CURRENT"]]);
  });
  it("omits planning-only stores but keeps an explicitly linked pending separation visible and blocked", async () => {
    mock.local!.rota.stops = [
      ...route.stops,
      {
        id: "00000000-0000-4000-8000-000000000090",
        vmLocationIds: [99],
        routeId: "00000000-0000-4000-8000-000000000007",
        name: "Nova loja",
      },
    ];
    mock.operations = [
      {
        id: event.operationId,
        vm_id: 8000000000010,
        simulacao: true,
        local_id: "99",
        local_nome: "Nova loja",
        etapa: "separacao",
        dados: { boxes: [] },
      },
    ];
    const response = await handleDriver(
      new Request("https://logistica.test/api/motorista/route?date=" + route.date, {
        headers: { Cookie: "ym_driver_access=fixture-token" },
      }),
    );
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.stops.map((s: any) => s.id)).toEqual(["00000000-0000-4000-8000-000000000090"]);
    expect(data.deliveries[0].blocked).toContain("Separação ainda não finalizada");
  });
  it("accepts an overdue order only after its explicit link points to the selected new trip, preserving its original date", async () => {
    mock.operations = [
      {
        id: event.operationId,
        vm_id: 8000000000010,
        simulacao: true,
        data_rota: "2026-10-25",
        local_id: "182548",
        local_nome: "Reprogramada",
        etapa: "estoque_pronto",
        dados: { boxes: [{ status: "closed", code: "REPROGRAMMED" }] },
      },
    ];
    const response = await handleDriver(
      new Request("https://logistica.test/api/motorista/route?date=" + route.date, {
        headers: { Cookie: "ym_driver_access=fixture-token" },
      }),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).deliveries[0].codes).toEqual(["REPROGRAMMED"]);
  });
  it("lists the driver's open route for today with its box count", async () => {
    mock.rpc.mockImplementation(async (name) => ({
      data:
        name === "cd_rota_resumo"
          ? { encerramento: null, trajeto_iniciado: false }
          : { expected: 1 },
      error: null,
    }));
    const res = await handleDriver(
      new Request("https://logistica.test/api/motorista/routes", {
        headers: { Cookie: "ym_driver_access=fixture-token" },
      }),
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.routes).toHaveLength(1);
    expect(data.routes[0]).toMatchObject({
      id: mock.local!.id,
      date: route.date,
      boxes: 1,
      stores: 1,
    });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("excludes past and future routes, including a past route already in transit", async () => {
    const base = mock.local!;
    mock.routes = [
      { ...base, id: "old", rota: { ...(base.rota as object), date: "2026-10-27" } },
      base,
      { ...base, id: "future", rota: { ...(base.rota as object), date: "2026-10-29" } },
    ];
    const response = await handleDriver(
      new Request("https://logistica.test/api/motorista/routes", {
        headers: { Cookie: "ym_driver_access=fixture-token" },
      }),
    );
    expect((await response.json()).routes.map((r: any) => r.id)).toEqual([base.id]);
    expect(mock.filters).toContainEqual([
      "cd_motorista_testes",
      "contains",
      { routeOnly: true, sourceDriverUserId: user, date: "2026-10-28" },
    ]);
  });
  it.each(["2026-10-27", "2026-10-29"])(
    "refuses opening a %s route even through an old client",
    async (date) => {
      const response = await handleDriver(
        new Request("https://logistica.test/api/motorista/route?date=" + date, {
          headers: { Cookie: "ym_driver_access=fixture-token" },
        }),
      );
      expect(response.status).toBe(409);
      expect((await response.json()).error).toMatch(/apenas rotas de hoje/);
    },
  );
  it("uses the Manaus day at the UTC date boundary", async () => {
    vi.setSystemTime(new Date("2026-10-29T03:59:59Z"));
    const response = await handleDriver(
      new Request("https://logistica.test/api/motorista/routes", {
        headers: { Cookie: "ym_driver_access=fixture-token" },
      }),
    );
    expect((await response.json()).routes).toHaveLength(1);
    vi.setSystemTime(new Date("2026-10-29T04:00:00Z"));
    const next = await handleDriver(
      new Request("https://logistica.test/api/motorista/routes", {
        headers: { Cookie: "ym_driver_access=fixture-token" },
      }),
    );
    expect((await next.json()).routes).toEqual([]);
  });
  it("still accepts synchronization of an event already saved on a previous day", async () => {
    vi.setSystemTime(new Date("2026-10-29T15:00:00Z"));
    expect((await handleDriver(request({ ...event, action: "arrival" }))).status).toBe(200);
  });
  it("keeps today's completed route available to view its confirmed checklist", async () => {
    mock.rpc.mockResolvedValue({ data: { encerramento: { status: "concluida" } }, error: null });
    const res = await handleDriver(
      new Request("https://logistica.test/api/motorista/routes", {
        headers: { Cookie: "ym_driver_access=fixture-token" },
      }),
    );
    expect((await res.json()).routes).toEqual([
      expect.objectContaining({ id: mock.local!.id, status: "concluida" }),
    ]);
  });
  it("never selects another driver's route from a forged route header", async () => {
    const req = request({ ...event, action: "arrival" });
    req.headers.set("x-ym-route", "00000000-0000-4000-8000-000000000099");
    const res = await handleDriver(req);
    expect(res.status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("scopes collection and its reads to the chosen route UUID", async () => {
    const req = request({ ...event, action: "arrival" });
    req.headers.set("x-ym-route", mock.local!.id as string);
    expect((await handleDriver(req)).status).toBe(200);
    expect(mock.filters).toContainEqual(["cd_motorista_testes", "id", mock.local!.id]);
    expect(mock.filters).toContainEqual(["cd_operacoes", "rota_local_sessao", mock.local!.id]);
  });
  const incident = {
    eventId: event.eventId,
    date: event.date,
    operationId: event.operationId,
    kind: "avaria",
    code: "TEST-1",
    reason: "Embalagem danificada no transporte",
    product: "Produto teste",
    quantity: 1,
    photo: "data:image/jpeg;base64,YQ==",
    occurredAt: event.occurredAt,
  };
  it("records an occurrence only in the resolved local route and ignores forged identity", async () => {
    const res = await handleDriver(
      new Request(
        "https://logistica.test/api/motorista/incidents",
        request({ ...incident, actor: "forged", sessionId: "forged" }),
      ),
    );
    expect(res.status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledWith(
      "cd_ocorrencia_criar",
      expect.objectContaining({
        p_sessao: mock.local!.id,
        p_ator: user,
        p_op: event.operationId,
        p_tipo: "avaria",
      }),
    );
    expect(fetch).not.toHaveBeenCalled();
  });
  it("refuses an occurrence for another operation", async () => {
    const res = await handleDriver(
      new Request(
        "https://logistica.test/api/motorista/incidents",
        request({ ...incident, operationId: "00000000-0000-4000-8000-000000000099" }),
      ),
    );
    expect(res.status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("records partial unloading in the authenticated route and ignores client-supplied missing codes", async () => {
    const res = await handleDriver(
      new Request(
        "https://logistica.test/api/motorista/partial-delivery",
        request({
          eventId: event.eventId,
          date: event.date,
          operationId: event.operationId,
          reason: "Faltou uma caixa na descarga",
          faltantes: ["FORGED"],
          actor: "forged",
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledWith("cd_motorista_relatar_descarga", {
      p_id: event.eventId,
      p_sessao: mock.local!.id,
      p_op: event.operationId,
      p_ator: user,
      p_motivo: "Faltou uma caixa na descarga",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("refuses a partial unloading report for another route's operation", async () => {
    const res = await handleDriver(
      new Request(
        "https://logistica.test/api/motorista/partial-delivery",
        request({
          eventId: event.eventId,
          date: event.date,
          operationId: "00000000-0000-4000-8000-000000000099",
          reason: "Faltou uma caixa na descarga",
        }),
      ),
    );
    expect(res.status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("records free text route problems without inventing a store or box", async () => {
    const res = await handleDriver(
      new Request(
        "https://logistica.test/api/motorista/route-problem",
        request({
          eventId: event.eventId,
          date: event.date,
          reason: "Encontrei uma caixa sem identificação",
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledWith(
      "cd_motorista_relatar_descarga",
      expect.objectContaining({ p_op: null, p_sessao: mock.local!.id, p_ator: user }),
    );
    expect(fetch).not.toHaveBeenCalled();
  });
  it("requires evidence for damage and rejects unsafe image types", async () => {
    for (const photo of [null, "data:image/svg+xml;base64,YQ=="]) {
      const res = await handleDriver(
        new Request(
          "https://logistica.test/api/motorista/incidents",
          request({ ...incident, photo }),
        ),
      );
      expect(res.status).toBe(400);
    }
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("does not accept receipts for another destination truck", async () => {
    const res = await handleDriver(
      new Request(
        "https://logistica.test/api/motorista/receive-transfer",
        request({ date: event.date, id: event.eventId, eventId: event.eventId, code: "TEST-1" }),
      ),
    );
    expect(res.status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("closes only the authenticated local route", async () => {
    const res = await handleDriver(
      new Request(
        "https://logistica.test/api/motorista/close-route",
        request({
          date: event.date,
          reason: "Retorno pendente de recebimento",
          sessionId: "forged",
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledWith("cd_rota_encerrar", {
      p_sessao: mock.local!.id,
      p_ator: user,
      p_motivo: "Retorno pendente de recebimento",
    });
  });
  it("requests departure only for the authenticated driver's resolved route", async () => {
    const req = request({
      date: event.date,
      reason: "Caixas ainda não prontas",
      sessionId: "forged",
      actor: "forged",
    });
    const res = await handleDriver(
      new Request("https://logistica.test/api/motorista/request-departure", req),
    );
    expect(res.status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledWith("cd_motorista_solicitar_saida", {
      p_sessao: mock.local!.id,
      p_ator: user,
      p_motivo: "Caixas ainda não prontas",
    });
  });
  it("starts the complete truck departure through one atomic RPC", async () => {
    const req = request({
      date: event.date,
      commandId: event.eventId,
      occurredAt: event.occurredAt,
    });
    const res = await handleDriver(new Request("https://logistica.test/api/motorista/depart", req));
    expect(res.status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledWith("cd_motorista_iniciar_trajeto", {
      p_sessao: mock.local!.id,
      p_ator: user,
      p_comando: event.eventId,
      p_em: event.occurredAt,
    });
  });
  it("does not report success when the departure gate refuses approval", async () => {
    mock.rpc.mockResolvedValue({ error: { message: "Aguarde aprovação em Gestão de Rotas" } });
    const res = await handleDriver(
      new Request("https://logistica.test/api/motorista/depart", request({ date: event.date })),
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Aguarde aprovação em Gestão de Rotas" });
  });
  it("does not start another route if the driver has no route in that date", async () => {
    mock.local = null;
    const res = await handleDriver(
      new Request("https://logistica.test/api/motorista/depart", request({ date: event.date })),
    );
    expect(res.status).toBe(409);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("uses only local Auth and local route with no Geral calls for a normal driver login", async () => {
    const sessionId = "00000000-0000-4000-8000-000000000007",
      workflowActor = "00000000-0000-4000-8000-000000000008";
    mock.local = {
      id: sessionId,
      ator_id: workflowActor,
      rota: {
        ...route,
        routeOnly: true,
        testMode: true,
        testSessionId: sessionId,
        sourceDriverUserId: user,
      },
    };
    mock.loads = [
      {
        operacao_id: event.operationId,
        motorista_id: driver,
        parada_id: route.stops[0].id,
        teste_sessao: sessionId,
        geral_pendente: true,
        chegou_em: event.occurredAt,
        entregue_em: null,
      },
    ];
    mock.events = [
      {
        id: event.eventId,
        acao: "arrival",
        ocorrido_em: event.occurredAt,
        payload: { details: { reason: "" } },
      },
    ];
    expect((await handleDriver(request({ ...event, action: "arrival" }))).status).toBe(200);
    expect(mock.filters).toContainEqual(["cd_operacoes", "teste", false]);
    expect(mock.filters).toContainEqual(["cd_operacoes", "rota_local_sessao", sessionId]);
    expect(mock.rpc.mock.calls.find((c) => c[0] === "cd_motorista_registrar")?.[1].p_actor).toBe(
      workflowActor,
    );
    expect(mock.rpc.mock.calls.some((c) => c[0] === "cd_motorista_simular_geral")).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("logs in using the Logistica account and rejects an inactive local driver", async () => {
    const req = new Request("https://logistica.test/api/motorista/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-ym-driver": "1",
        Origin: "https://logistica.test",
      },
      body: JSON.stringify({ email: "motorista@teste.invalid", password: "fixture-password" }),
    });
    expect((await handleDriver(req)).status).toBe(200);
    expect(mock.signIn).toHaveBeenCalledWith({
      email: "motorista+ym-motorista@teste.invalid",
      password: "fixture-password",
    });
    expect(fetch).not.toHaveBeenCalled();
    mock.inactive = true;
    expect((await handleDriver(request(event))).status).toBe(403);
  });
  it("blocks test fixtures before acquiring a VM lock or constructing the VM client", async () => {
    const rpc = vi.fn(),
      vm = vi.fn();
    await expect(
      synchronize(
        { rpc } as never,
        { teste: true, teste_sessao: "fixture", vm_id: -1 } as never,
        "unused",
        vm as never,
      ),
    ).rejects.toThrow("teste");
    expect(rpc).not.toHaveBeenCalled();
    expect(vm).not.toHaveBeenCalled();
  });
  it("never forwards a test arrival to Geral and preserves the same outbound payload", async () => {
    const sessionId = "00000000-0000-4000-8000-000000000007";
    mock.test = {
      id: sessionId,
      ator_id: user,
      ativo: true,
      expira_em: "2099-01-01T00:00:00Z",
      rota: { ...route, testMode: true, testSessionId: sessionId },
    };
    mock.loads = [
      {
        operacao_id: event.operationId,
        motorista_id: driver,
        parada_id: route.stops[0].id,
        teste_sessao: sessionId,
        geral_pendente: true,
        chegou_em: event.occurredAt,
        entregue_em: null,
      },
    ];
    mock.events = [
      {
        id: event.eventId,
        acao: "arrival",
        ocorrido_em: event.occurredAt,
        payload: { details: { reason: "" } },
      },
    ];
    const req = request({ ...event, action: "arrival" });
    req.headers.set("Cookie", "ym_driver_mode=test; ym_driver_test=" + "a".repeat(64));
    const res = await handleDriver(req);
    expect(res.status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
    expect(mock.getUser).not.toHaveBeenCalled();
    expect(mock.rpc).toHaveBeenCalledWith("cd_motorista_simular_geral", {
      p_sessao: sessionId,
      p_evento: event.eventId,
      p_payload: {
        action: "stop",
        stopId: route.stops[0].id,
        date: route.date,
        eventId: event.eventId,
        phase: "arrival",
        occurredAt: event.occurredAt,
        minutesAgo: 0,
        note: "",
      },
    });
  });
  it("does not fall through to production login when a test link is invalid", async () => {
    const req = request({ ...event, action: "arrival" });
    req.headers.set(
      "Cookie",
      "ym_driver_mode=test; ym_driver_test=" + "a".repeat(64) + "; ym_driver_access=fixture-token",
    );
    expect((await handleDriver(req)).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
    expect(mock.getUser).not.toHaveBeenCalled();
  });
  it("does not trust a test flag sent by the browser", async () => {
    expect(
      (await handleDriver(request({ ...event, testMode: true, testSessionId: "forged" }))).status,
    ).toBe(200);
    expect(mock.filters).toContainEqual(["cd_operacoes", "teste", false]);
    expect(mock.rpc.mock.calls.every((call) => call[0] !== "cd_motorista_simular_geral")).toBe(
      true,
    );
  });
  it("requires login before reading the route", async () => {
    const res = await handleDriver(new Request("https://logistica.test/api/motorista/route"));
    expect(res.status).toBe(401);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("refuses cross-origin mutations", async () => {
    expect((await handleDriver(request(event, "https://other.test"))).status).toBe(403);
    expect(mock.getUser).not.toHaveBeenCalled();
  });
  it("refuses an operation outside the live route", async () => {
    const res = await handleDriver(
      request({ ...event, operationId: "00000000-0000-4000-8000-000000000099" }),
    );
    expect(res.status).toBe(409);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("refuses a load already pinned to another driver", async () => {
    mock.loads = [
      { operacao_id: event.operationId, motorista_id: "other", parada_id: route.stops[0].id },
    ];
    expect((await handleDriver(request(event))).status).toBe(409);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("requires reason for remote or uncertain location on the server", async () => {
    const res = await handleDriver(
      request({ ...event, position: { ...event.position, latitude: -4 } }),
    );
    expect(res.status).toBe(409);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("rejects stale GPS even if client bypasses the UI", async () => {
    expect(
      (
        await handleDriver(
          request({
            ...event,
            position: { ...event.position, capturedAt: "2026-10-28T14:00:00.000Z" },
          }),
        )
      ).status,
    ).toBe(400);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("persists remote delivery as exception with reason and time", async () => {
    const res = await handleDriver(
      request({
        ...event,
        position: { ...event.position, latitude: -4 },
        reason: "Registro feito depois de sair",
        minutesAgo: 10,
      }),
    );
    expect(res.status).toBe(200);
    expect(mock.rpc.mock.calls[0][1].p_details.exception).toBe(true);
    expect(mock.rpc.mock.calls[0][1].p_at).toBe("2026-10-28T14:50:00.000Z");
  });
  it("computes close-range evidence server-side", async () => {
    expect((await handleDriver(request(event))).status).toBe(200);
    expect(mock.rpc.mock.calls[0][1].p_details.exception).toBe(false);
    expect(mock.rpc.mock.calls[0][1].p_details.distance).toBe(0);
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
