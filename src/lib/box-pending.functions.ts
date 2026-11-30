import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
import { operationalDb } from "./local-operation.server";
export const listarCaixasPendentes = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        search: z.string().max(120).default(""),
        state: z.enum(["pending", "all", "resolvida"]).default("pending"),
        page: z.number().int().min(0).max(2000).default(0),
      })
      .parse(x),
  )
  .handler(async ({ data }) => {
    const db = await operationalDb();
    const rows: any[] = [];
    for (let offset = 0; ; offset += 300) {
      const r = await db
        .from("cd_caixas_pendencias")
        .select(
          "id,ocorrencia_id,codigo,estado,motivo,criado_em,atualizado_em,rota_id,found:cd_locais!cd_caixas_pendencias_local_encontrado_fkey(nome),destination:cd_locais!cd_caixas_pendencias_local_destino_fkey(nome),route:cd_motorista_testes(rota),occurrence:cd_ocorrencias(motivo,status,position:dados->position,relato:dados->>relato)",
        )
        .order("criado_em", { ascending: false })
        .order("id")
        .range(offset, offset + 299);
      if (r.error) throw Error("Não foi possível consultar as caixas com pendências.");
      rows.push(...(r.data || []));
      if (rows.length > 50000) throw Error("Muitas pendências. Reduza o período de consulta.");
      if ((r.data?.length || 0) < 300) break;
    }
    const norm = (s: string) =>
      s
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
    const filtered = rows.filter(
      (r) =>
        (data.state === "all" ||
          (data.state === "pending" ? r.estado !== "resolvida" : r.estado === "resolvida")) &&
        (!data.search ||
          norm(
            `${r.codigo} ${r.found?.nome} ${r.destination?.nome} ${r.occurrence?.motivo}`,
          ).includes(norm(data.search))),
    );
    return { rows: filtered.slice(data.page * 50, data.page * 50 + 50), total: filtered.length };
  });
export const encaminharCaixaPendente = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        id: z.string().uuid(),
        action: z.enum(["recoleta", "nova_rota", "resolvida"]),
        reason: z.string().trim().min(5).max(1000),
        routeId: z.string().uuid().nullable(),
      })
      .parse(x),
  )
  .handler(async ({ data, context }) => {
    const r = await (
      await operationalDb()
    ).rpc("cd_caixa_pendencia_decidir", {
      p_id: data.id,
      p_ator: context.gestorId,
      p_acao: data.action,
      p_motivo: data.reason,
      p_rota: data.routeId,
    });
    if (r.error) throw Error(r.error.message);
    return { ok: true };
  });
