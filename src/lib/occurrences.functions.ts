import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
import {
  occurrenceInput,
  type Occurrence,
  type RouteExceptionSummary,
} from "./occurrences-contract";
async function db() {
  return (await import("./local-operation.server")).operationalDb();
}
export const revisarEncerramentoRota = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        sessionId: z.string().uuid(),
        action: z.enum(["encerrar", "reabrir"]),
        reason: z.string().trim().min(5).max(1000),
      })
      .parse(x),
  )
  .handler(async ({ context, data }) => {
    const result = await (
      await db()
    ).rpc(data.action === "reabrir" ? "cd_rota_reabrir" : "cd_rota_encerrar", {
      p_sessao: data.sessionId,
      p_ator: context.gestorId,
      p_motivo: data.reason,
    });
    if (result.error) throw Error(result.error.message);
    return { ok: true };
  });
export const listarOcorrencias = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .handler(async () => {
    const client = await db();
    const { data, error } = await client.rpc("cd_ocorrencias_listar");
    if (error) throw Error("Não foi possível consultar as ocorrências.");
    const routes = await client
      .from("cd_motorista_testes")
      .select("id,rota")
      .eq("ativo", true)
      .gt("expira_em", new Date().toISOString());
    if (routes.error) throw Error("Não foi possível consultar as rotas.");
    const summaries = await client.rpc("cd_rotas_resumos");
    if (summaries.error) throw Error("Não foi possível consultar o encerramento das rotas.");
    return {
      summaries: (summaries.data || []) as RouteExceptionSummary[],
      occurrences: (data || []) as Occurrence[],
      routes: (routes.data || []).map((r) => ({
        id: r.id as string,
        name: `${r.rota.title} · ${r.rota.driver.name} · ${r.rota.date}`,
      })),
    };
  });
export const detalharOcorrencia = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => z.object({ id: z.string().uuid() }).parse(x))
  .handler(async ({ data }) => {
    const client = await db();
    const [row, history] = await Promise.all([
      client.from("cd_ocorrencias").select("*").eq("id", data.id).single(),
      client
        .from("cd_ocorrencias_eventos")
        .select("*")
        .eq("ocorrencia_id", data.id)
        .order("criado_em"),
    ]);
    if (row.error || history.error) throw Error("Não foi possível carregar o histórico.");
    return {
      occurrence: row.data as Occurrence,
      history: history.data as {
        id: string;
        acao: string;
        ator: string;
        criado_em: string;
        detalhes: { motivo?: string };
      }[],
    };
  });
export const criarOcorrenciaGestor = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) => occurrenceInput.parse(x))
  .handler(async ({ context, data }) => {
    const client = await db();
    let session = null;
    if (data.operationId) {
      const result = await client
        .from("cd_operacoes")
        .select("rota_local_sessao")
        .eq("id", data.operationId)
        .eq("teste", false)
        .single();
      if (result.error) throw Error("Mercadoria não encontrada.");
      session = result.data.rota_local_sessao;
    }
    const { eventId, operationId, kind, code, reason, ...details } = data;
    const result = await client.rpc("cd_ocorrencia_criar", {
      p_id: eventId,
      p_sessao: session,
      p_op: operationId,
      p_ator: context.gestorId,
      p_tipo: kind,
      p_caixa: code,
      p_motivo: reason,
      p_dados: details,
    });
    if (result.error) throw Error(result.error.message);
    return { ok: true };
  });
export const decidirOcorrencia = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        id: z.string().uuid(),
        eventId: z.string().uuid(),
        action: z.enum([
          "assumir",
          "recusar",
          "resolver",
          "autorizar-retorno",
          "autorizar-parcial",
          "receber-retorno",
          "corrigir",
          "autorizar-transferencia",
        ]),
        reason: z.string().trim().min(5).max(1000),
        destination: z.string().uuid().nullable().default(null),
        code: z.string().trim().toUpperCase().max(100).default(""),
      })
      .parse(x),
  )
  .handler(async ({ context, data }) => {
    const result = await (
      await db()
    ).rpc("cd_ocorrencia_decidir", {
      p_id: data.id,
      p_evento: data.eventId,
      p_ator: context.gestorId,
      p_acao: data.action,
      p_motivo: data.reason,
      p_destino: data.destination,
      p_caixa: data.code,
    });
    if (result.error) throw Error(result.error.message);
    return { ok: true };
  });
