import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
import { operationalDb } from "./local-operation.server";
import { historySearch, type HistorySource } from "./logistics-history";
import { readLogisticsHistory, historyRaw, historyDetails } from "./logistics-history.server";
const source = z.enum(["created", "operation", "driver", "supply", "occurrence", "quantity"]);
const input = z
  .object({
    start: z.string().date(),
    end: z.string().date(),
    tab: z.enum(["picklist", "separacao", "caminhao", "abastecimento"]),
    mode: z.enum(["all", "real", "simulation"]).default("all"),
    incidentsOnly: z.boolean().default(false),
    search: z.string().trim().max(120).default(""),
    page: z.number().int().min(0).max(2000).default(0),
  })
  .refine(
    (d) => d.start <= d.end && Date.parse(d.end) - Date.parse(d.start) <= 366 * 86400000,
    "Selecione um período de até um ano.",
  );
export const listarHistoricoLogistica = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => input.parse(x))
  .handler(async ({ data }) => {
    const db = await operationalDb();
    const all = await readLogisticsHistory(db, {
      start: new Date(data.start + "T00:00:00-04:00").toISOString(),
      end: new Date(Date.parse(data.end + "T00:00:00-04:00") + 86400000).toISOString(),
    });
    const filtered = all.filter(
      (r) =>
        (data.mode === "all" || r.simulation === (data.mode === "simulation")) &&
        (!data.incidentsOnly || r.occurrence) &&
        (!data.search || historySearch(r, data.search)),
    );
    const rows = filtered.filter((r) => r.tab === data.tab);
    return {
      rows: rows.slice(data.page * 50, data.page * 50 + 50),
      total: rows.length,
      counts: {
        picklist: filtered.filter((r) => r.tab === "picklist").length,
        separacao: filtered.filter((r) => r.tab === "separacao").length,
        caminhao: filtered.filter((r) => r.tab === "caminhao").length,
        abastecimento: filtered.filter((r) => r.tab === "abastecimento").length,
      },
    };
  });
const factNames: Record<string, string> = {
  motivo: "Motivo",
  reason: "Motivo",
  codigo: "Caixa",
  code: "Caixa",
  caixa: "Caixa",
  product: "Produto",
  quantity: "Quantidade",
  distance: "Distância da loja (m)",
  minutesAgo: "Minutos antes do registro",
  registeredAt: "Horário do registro no aparelho",
  exception: "Registro fora do local / localização indisponível",
  faltantes: "Caixas faltantes",
  coletadas: "Caixas embarcadas",
  entregues: "Caixas descarregadas",
  contagens: "Quantidades conferidas",
  contagens_antes: "Contagem anterior",
  diferencas: "Diferenças",
  contagens_depois: "Contagem final",
  origem: "Origem",
  antes: "Situação anterior",
  depois: "Situação corrigida",
  tratamento: "Encaminhamento",
  simulation: "Simulação",
  diferencas_aceitas: "Diferenças aceitas",
  gpsStatus: "Situação do GPS",
  ocorrido_em: "Horário informado para a ação",
  enviado: "Enviado",
  conferido_inicial: "Conferido inicialmente",
  conferido_atual: "Última contagem",
  produto_nome: "Produto",
};
function readable(value: unknown, names: Map<string, string>, depth = 0): string {
  if (value === null || value === undefined) return "Não informado";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value !== "object") return String(value);
  if (depth > 3) return "Ver detalhes da operação";
  if (Array.isArray(value))
    return value.map((v) => readable(v, names, depth + 1)).join(", ") || "Nenhuma";
  return Object.entries(value)
    .filter(([key]) => !/(token|secret|photo|password|gps)/i.test(key))
    .map(([k, v]) => `${names.get(k) || factNames[k] || k}: ${readable(v, names, depth + 1)}`)
    .join("; ");
}
export const detalharHistoricoLogistica = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => z.object({ source, id: z.string().min(1).max(100) }).parse(x))
  .handler(async ({ data }) => {
    const db = await operationalDb();
    const raw = (await historyRaw(db, data.source as HistorySource, { id: data.id }))[0];
    if (!raw) throw Error("Registro não encontrado.");
    const operationId = data.source === "created" ? raw["id"] : raw["operacao_id"];
    const timeline = operationId ? await readLogisticsHistory(db, { operationId }) : [];
    const selected = timeline.find((r) => r.source === data.source && r.id === data.id);
    const op = operationId
      ? await db
          .from("cd_operacoes")
          .select("id,vm_id,local_nome,rota,simulacao,dados")
          .eq("id", operationId)
          .single()
      : { data: null, error: null };
    if (op.error) throw Error("Não foi possível consultar os itens desta operação.");
    const products = (op.data?.dados?.products || []) as {
      id: string;
      name: string;
      requested: number;
    }[];
    const names = new Map(products.map((p) => [p.id, p.name]));
    const d = {
      ...historyDetails(raw, data.source as HistorySource),
      ...(data.source === "quantity" ? raw : {}),
      ...(raw["ocorrido_em"] ? { ocorrido_em: raw["ocorrido_em"] } : {}),
    };
    const facts = Object.entries(d)
      .filter(([key]) => factNames[key])
      .map(([key, value]) => ({ label: factNames[key], value: readable(value, names) }));
    if (raw["motivo"] && !facts.some((f) => f.label === "Motivo"))
      facts.unshift({ label: "Motivo", value: raw["motivo"] });
    return {
      selected: selected || null,
      completionPosition: ["vm-aplicado", "simulacao-aplicada", "concluir-abastecimento"].includes(
        raw["acao"],
      )
        ? timeline.find(
            (r) =>
              r.action === "finalizacao-solicitada" &&
              r.date <= raw["criado_em"] &&
              r.actor === selected?.actor &&
              r.position,
          )?.position || null
        : null,
      facts,
      products: products.map((p) => ({
        name: p.name,
        requested: p.requested,
        separated: op.data?.dados?.entries?.[p.id]?.quantity || 0,
      })),
      boxes: (op.data?.dados?.boxes || []).map(
        (b: { code: string; status: string; items: Record<string, number> }) => ({
          code: b.code,
          status: b.status,
          units: Object.values(b.items || {}).reduce((s, n) => s + n, 0),
        }),
      ),
      timeline: timeline.slice(0, 200),
      timelineTotal: timeline.length,
    };
  });
