import { beforeEach, describe, it, expect, vi } from "vitest";
const fixture = vi.hoisted(() => ({
  from: vi.fn(),
  calls: [] as { table: string; method: string; args: unknown[] }[],
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let parse = (x: unknown) => x;
    const chain = {
      middleware: () => chain,
      inputValidator: (fn: typeof parse) => {
        parse = fn;
        return chain;
      },
      handler: (fn: (x: unknown) => unknown) => (args: { data: unknown }) =>
        fn({ data: parse(args.data), context: {} }),
    };
    return chain;
  },
}));
vi.mock("../../src/lib/geral-auth-middleware", () => ({ exigirGestor: {} }));
vi.mock("../../src/lib/local-operation.server", () => ({
  operationalDb: async () => ({ from: fixture.from }),
}));
import { listarHistoricoOperacional } from "../../src/lib/operational-errors.functions";
beforeEach(() => {
  fixture.calls = [];
  const quantities = Array.from({ length: 55 }, (_, i) => ({
    id: `q-${i}`,
    origem: "abastecimento_visita",
    operacao_id: "op",
    codigo: `BOX-${i}`,
    vm_id: 8,
    local_nome: "Loja",
    produto_nome: "Arroz",
    enviado: 2,
    conferido_inicial: 1,
    conferido_atual: 1,
    detectado_por: "repo",
    estado: "pendente",
    criado_em: "2026-11-05T12:00:00Z",
    cd_operacoes: { simulacao: true },
  }));
  const incidents = Array.from({ length: 301 }, (_, i) => ({
    id: `i-${String(i).padStart(3, "0")}`,
    tipo: "outro",
    status: i % 2 ? "resolvida" : "aberta",
    caixa: `YC-${i}`,
    motivo: "Caixa faltando na descarga",
    registrado_por: "driver",
    criado_em: "2026-11-05T13:00:00Z",
    product: null,
    quantity: null,
    differences: null,
    cd_operacoes: { local_nome: "Loja Caminhão", vm_id: 9, simulacao: false },
  }));
  fixture.from.mockImplementation((table: string) => {
    const result = {
      data:
        table === "equipe_operacao_cd"
          ? [
              { user_id: "repo", nome: "Ana", perfil: "repositor" },
              { user_id: "driver", nome: "João", perfil: "motorista" },
            ]
          : [],
      error: null,
    };
    const q: Record<string, unknown> = {
      then: (resolve: (x: unknown) => unknown) => Promise.resolve(result).then(resolve),
    };
    for (const method of ["select", "gte", "lt", "order", "eq", "in"])
      q[method] = (...args: unknown[]) => {
        fixture.calls.push({ table, method, args });
        return q;
      };
    q.range = (a: number, b: number) => {
      fixture.calls.push({ table, method: "range", args: [a, b] });
      return Promise.resolve({
        data: (table === "cd_erros_operacionais" ? quantities : incidents).slice(a, b + 1),
        error: null,
      });
    };
    return q;
  });
});
describe("Unified operational history server", () => {
  const base = { start: "2026-11-05", end: "2026-11-05" };
  it("reads the complete period beyond the recent-history limit, then paginates the combined sources", async () => {
    const result = await listarHistoricoOperacional({ data: { ...base, page: 1 } });
    expect(result.total).toBe(356);
    expect(result.rows).toHaveLength(50);
    expect(fixture.calls).toContainEqual({
      table: "cd_ocorrencias",
      method: "range",
      args: [300, 599],
    });
    const selection = fixture.calls.find(
      (c) => c.table === "cd_ocorrencias" && c.method === "select",
    )!;
    expect(selection.args[0]).not.toContain("photo");
    expect(fixture.calls).toContainEqual({
      table: "cd_ocorrencias",
      method: "gte",
      args: ["criado_em", "2026-11-05T04:00:00.000Z"],
    });
  });
  it("filters simulated replenishment differences without hiding them by default", async () => {
    const result = await listarHistoricoOperacional({
      data: {
        ...base,
        stage: "abastecimento_visita",
        mode: "simulation",
        search: "Arroz",
        page: 1,
      },
    });
    expect(result.total).toBe(55);
    expect(result.rows).toHaveLength(5);
    expect(
      result.rows.every((r) => r.source === "quantity" && r.simulation && r.actor === "Ana"),
    ).toBe(true);
  });
  it("keeps closed driver incidents searchable with real mode and names", async () => {
    const result = await listarHistoricoOperacional({
      data: { ...base, stage: "motorista", mode: "real", status: "closed", search: "Joao" },
    });
    expect(result.total).toBe(150);
    expect(result.rows[0]).toMatchObject({
      source: "occurrence",
      stage: "motorista",
      actor: "João",
      closed: true,
    });
  });
});
