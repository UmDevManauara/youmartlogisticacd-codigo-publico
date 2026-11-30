import { stockIssueKey } from "./stock-issue-types";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
import { operationalDb } from "./local-operation.server";
import { storeDetail } from "./store-history.server";
import { stockIssueSummaries, type StockIssueSummary } from "./stock-issue-summary.server";

export type StockDivergenceRow = {
  resumo_loja?: StockIssueSummary | undefined;
  operacao_id: string;
  local_id: string;
  local_nome: string;
  vm_id: number;
  rota: string;
  simulacao: boolean;
  atualizado_em: string;
  caixa: string;
  linha: string;
  produto: string;
  produto_id: number;
  enviado: number;
  conferido: number;
  diferenca: number;
  tipo: string;
  antes: number | null;
  depois: number | null;
  motivo: string | null;
  ator: string | null;
  ator_nome: string | null;
  ajustado_em: string | null;
};

const filters = z
  .object({
    start: z.string().date(),
    end: z.string().date(),
    status: z.enum(["pending", "resolved", "all"]).default("pending"),
    storeId: z.string().min(1).max(80).optional(),
    simulation: z.boolean().optional(),
  })
  .refine(
    (d) => d.start <= d.end && Date.parse(d.end) - Date.parse(d.start) <= 366 * 86400000,
    "Selecione um período de até um ano.",
  );

export const listarDivergenciasEstoque = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => filters.parse(x))
  .handler(async ({ data }) => {
    const db = await operationalDb();
    let q = db
      .from("cd_divergencias_estoque")
      .select("*")
      .order("atualizado_em", { ascending: false })
      .order("operacao_id")
      .order("caixa")
      .order("linha");
    if (data.storeId) q = q.eq("local_id", data.storeId);
    else
      q = q
        .gte("atualizado_em", data.start + "T00:00:00-04:00")
        .lt(
          "atualizado_em",
          new Date(Date.parse(data.end + "T00:00:00-04:00") + 86400000).toISOString(),
        );
    if (data.simulation !== undefined) q = q.eq("simulacao", data.simulation);
    if (data.status === "pending") q = q.is("ajustado_em", null);
    if (data.status === "resolved") q = q.not("ajustado_em", "is", null);
    // Pagina o banco para não ocultar lojas após o limite padrão do PostgREST.
    const rows: StockDivergenceRow[] = [];
    for (let offset = 0; ; offset += 500) {
      const r = await q.range(offset, offset + 499);
      if (r.error) throw Error("Não foi possível consultar as divergências de estoque.");
      rows.push(...(r.data as StockDivergenceRow[]));
      if (r.data.length < 500) break;
    }
    const summary = await stockIssueSummaries(
      db,
      rows.map((r) => r.local_id),
    );
    return rows.map((r) => ({
      ...r,
      resumo_loja: summary.get(stockIssueKey(r.local_id, r.simulacao)),
    }));
  });

export const ajustarEstoqueSimulado = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        operationId: z.string().uuid(),
        box: z.string().min(1).max(100),
        lineId: z.string().min(1).max(100),
        reason: z.string().trim().min(3).max(500),
        physicalReturn: z.boolean().default(false),
      })
      .parse(x),
  )
  .handler(async ({ context, data }) => {
    const db = await operationalDb();
    const op = await db
      .from("cd_operacoes")
      .select("simulacao,etapa,original,dados,local_id")
      .eq("id", data.operationId)
      .single();
    if (op.error || !op.data?.simulacao) throw Error("Ajuste permitido somente em simulação.");
    if (op.data.etapa !== "abastecido") throw Error("Finalize o abastecimento antes de ajustar.");
    const existing = await db
      .from("cd_simulacao_ajustes_cd")
      .select("antes,depois")
      .eq("operacao_id", data.operationId)
      .eq("caixa", data.box)
      .eq("linha", data.lineId)
      .maybeSingle();
    if (existing.error) throw Error("Não foi possível verificar os ajustes anteriores.");
    if (existing.data) return { ok: true };
    const detail = await storeDetail(db, data.operationId);
    const line = detail.divergences.find((d) => d.box === data.box && d.lineId === data.lineId);
    if (!line || line.cdStock == null)
      throw Error("Saldo de referência do CD indisponível. Atualize e tente novamente.");
    const machine = Number(op.data.original?.detail?.machine?.id);
    if (!Number.isSafeInteger(machine) || machine <= 0)
      throw Error("CD de origem não identificado.");
    const token = process.env["VMPAY_TOKEN"];
    if (!token) throw Error("Não foi possível identificar o CD de origem.");
    const url = new URL(`https://vmpay.vertitecnologia.com.br/api/v1/machines/${machine}`);
    url.searchParams.set("access_token", token);
    const r = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
    if (!r.ok) throw Error("Não foi possível identificar o CD de origem. Tente novamente.");
    const cd = z
      .object({ distribution_center_id: z.number().int().positive() })
      .safeParse(await r.json());
    if (!cd.success) throw Error("CD de origem não identificado.");
    const saved = await db.rpc("cd_simulacao_ajustar_cd", {
      p_operacao: data.operationId,
      p_caixa: data.box,
      p_linha: data.lineId,
      p_ator: context.gestorId,
      p_motivo: data.reason,
      p_cd: cd.data.distribution_center_id,
      p_referencia: line.cdStock,
      p_devolucao_confirmada: data.physicalReturn,
      p_nome: context.gestorEmail || context.gestorId,
    });
    if (saved.error) throw Error(saved.error.message);
    return { ok: true };
  });
