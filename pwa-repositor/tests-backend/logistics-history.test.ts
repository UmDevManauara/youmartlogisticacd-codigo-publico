import { describe, it, expect } from "vitest";
import { historyPosition, historySearch, historyTab } from "../../src/lib/logistics-history";
import {
  readLogisticsHistory,
  historyRaw,
  historyDetails,
} from "../../src/lib/logistics-history.server";
const at = "2026-11-05T16:00:00Z";
function fixture(fail = false, partial = false) {
  const tables: Record<string, any[]> = {
    cd_operacoes: [
      {
        id: "op",
        vm_id: 8000000000010,
        local_nome: "Acácias Dois 2",
        data_rota: "2026-11-04",
        rota: "Rota atual",
        simulacao: true,
        criado_por: "manager",
        criado_em: at,
        rota_local_sessao: "new",
      },
    ],
    cd_eventos: [
      ...(partial
        ? [
            {
              id: 99,
              operacao_id: "op",
              ator: "driver",
              acao: "motorista-descarga-finalizada-com-falta",
              detalhes: { faltantes: ["AD-2"], position: { latitude: -3, longitude: -60 } },
              criado_em: at,
            },
          ]
        : []),
      {
        id: 1,
        operacao_id: "op",
        ator: "driver",
        acao: "motorista-unload",
        detalhes: { comando: "scan" },
        criado_em: at,
      },
      {
        id: 2,
        operacao_id: "op",
        ator: "separator",
        acao: "close-box",
        detalhes: {},
        criado_em: at,
      },
      {
        id: 3,
        operacao_id: "op",
        ator: "driver",
        acao: "motorista-load",
        detalhes: { comando: "legacy" },
        criado_em: at,
      },
    ],
    cd_motorista_eventos: [
      {
        id: "scan",
        operacao_id: "op",
        ator: "driver",
        acao: "unload",
        payload: {
          route: "old",
          code: "AD-1",
          details: {
            position: { latitude: -3, longitude: -60, accuracy: 10 },
            secret: "do-not-show",
          },
        },
        criado_em: at,
      },
    ],
    cd_abastecimento_eventos: [
      {
        id: "supply",
        operacao_id: "op",
        usuario_id: "repositor",
        acao: "vm-aplicado",
        dados: { codigo: "AD-1", contagens: { p: 1 } },
        criado_em: at,
      },
    ],
    cd_ocorrencias: [
      {
        id: "incident",
        operacao_id: "op",
        sessao_id: "old",
        registrado_por: "driver",
        tipo: "entrega_frustrada",
        motivo: "Faltou uma caixa",
        status: "aberta",
        dados: {
          faltantes: ["AD-2"],
          position: { latitude: -3.1, longitude: -60 },
          photo: "private-photo",
        },
        criado_em: at,
      },
    ],
    cd_erros_operacionais: [
      {
        id: "difference",
        operacao_id: "op",
        origem: "abastecimento_visita",
        detectado_por: "repositor",
        codigo: "AD-1",
        produto_nome: "Produto",
        enviado: 2,
        conferido_inicial: 1,
        conferido_atual: 1,
        estado: "pendente",
        criado_em: at,
      },
    ],
    equipe_operacao_cd: [
      { user_id: "driver", nome: "Motorista", perfil: "motorista" },
      { user_id: "separator", nome: "Separador", perfil: "separador" },
      { user_id: "repositor", nome: "Repositor", perfil: "repositor" },
    ],
    cd_picklist_criadores: [{ vm_id: 8000000000010, ator: "manager", nome: "Gestor" }],
    cd_motorista_testes: [
      {
        id: "old",
        ator_id: "legacy-driver",
        rota: { title: "Rota original", driver: { userId: "driver", name: "Motorista" } },
      },
      {
        id: "new",
        ator_id: "current",
        rota: { title: "Rota atual", driver: { userId: "other", name: "Outro" } },
      },
    ],
  };
  const db: any = {
    from(name: string) {
      let rows = [...(tables[name] || [])];
      const q: any = {
        select: () => q,
        order: () => q,
        gte: () => q,
        lt: () => q,
        in: (k: string, values: unknown[]) => {
          rows = rows.filter((r) => values.includes(r[k]));
          return q;
        },
        eq: (k: string, v: unknown) => {
          rows = rows.filter((r) => r[k] === v);
          return q;
        },
        range: async (a: number, b: number) => ({
          data: rows.slice(a, b + 1),
          error: fail ? {} : null,
        }),
        then: (resolve: any) => resolve({ data: rows, error: fail ? {} : null }),
      };
      return q;
    },
  };
  return db;
}
describe("logistics history", () => {
  it("keeps automatic missing-box completion in truck history without turning it into an occurrence", async () => {
    const row = (await readLogisticsHistory(fixture(false, true), {})).find(
      (row) => row.action === "motorista-descarga-finalizada-com-falta",
    )!;
    expect(row.tab).toBe("caminhao");
    expect(row.occurrence).toBe(false);
    expect(row.summary).toContain("AD-2");
    expect(row.position?.latitude).toBe(-3);
  });
  it("highlights stock completion after the planned date without marking ordinary events late", async () => {
    const rows = await readLogisticsHistory(fixture(), {});
    expect(rows.find((r) => r.source === "supply")?.late).toBe(true);
    expect(rows.find((r) => r.source === "created")?.late).toBe(false);
  });
  it("reads the slim occurrence projection without fetching photographs", () => {
    const details = historyDetails(
      { position: { latitude: -3, longitude: -60 }, faltantes: ["AD-2"], product: "Produto" },
      "occurrence",
    );
    expect(details["faltantes"]).toEqual(["AD-2"]);
    expect(historyPosition(details["position"])?.longitude).toBe(-60);
    expect(details["photo"]).toBeUndefined();
  });
  it("includes normal events from all four stages and highlights real incidents", async () => {
    const rows = await readLogisticsHistory(fixture(), {});
    expect(new Set(rows.map((r) => r.tab))).toEqual(
      new Set(["picklist", "separacao", "caminhao", "abastecimento"]),
    );
    expect(rows.find((r) => r.source === "created")?.actor).toBe("Gestor");
    expect(rows.find((r) => r.source === "quantity")?.occurrence).toBe(true);
    expect(rows.find((r) => r.source === "occurrence")?.summary).toContain("AD-2");
    expect(rows.find((r) => r.action === "close-box")?.occurrence).toBe(false);
  });
  it("deduplicates mirrored driver audits but preserves legacy boarding evidence", async () => {
    const rows = await readLogisticsHistory(fixture(), {});
    expect(rows.filter((r) => r.action === "unload")).toHaveLength(1);
    expect(rows.some((r) => r.action === "motorista-unload")).toBe(false);
    expect(rows.some((r) => r.action === "motorista-load")).toBe(true);
  });
  it("uses the recorded trip and GPS instead of today's operation route", async () => {
    const row = (await readLogisticsHistory(fixture(), {})).find((r) => r.source === "driver")!;
    expect(row.route).toBe("Rota original");
    expect(row.position).toEqual({ latitude: -3, longitude: -60, accuracy: 10, capturedAt: null });
    expect(historySearch(row, "acacias")).toBe(true);
  });
  it("does not leak raw payloads, photos or secrets in the list", async () => {
    const text = JSON.stringify(await readLogisticsHistory(fixture(), {}));
    expect(text).not.toContain("do-not-show");
    expect(text).not.toContain("private-photo");
  });
  it("does not pretend unavailable GPS or a failed history query succeeded", async () => {
    expect(historyPosition({ latitude: "-3", longitude: -60 })).toBeNull();
    expect(historyPosition({ latitude: Infinity, longitude: 0 })).toBeNull();
    expect(historyPosition({ latitude: 91, longitude: 0 })).toBeNull();
    await expect(historyRaw(fixture(true), "driver", {})).rejects.toThrow("histórico");
  });
  it("classifies management corrections and stock application", () => {
    expect(historyTab("gestao-abastecer-simulacao")).toBe("abastecimento");
    expect(historyTab("cancelamento-confirmado")).toBe("picklist");
    expect(historyTab("motorista-load")).toBe("caminhao");
  });
});
