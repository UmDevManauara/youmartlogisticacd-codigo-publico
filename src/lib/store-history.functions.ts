import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
import { operationalDb } from "./local-operation.server";
import { cleaningTasks, type CleaningTask } from "./supply-cleaning";
import { RETURN_ACTION, storeDetail, storeHistory } from "./store-history.server";

const PAGE = 40;
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export const listarHistoricoLojas = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        start: z.string().date(),
        end: z.string().date(),
        mode: z.enum(["all", "real", "simulation"]).default("all"),
        onlyIssues: z.boolean().default(false),
        search: z.string().trim().max(120).default(""),
        page: z.number().int().min(0).max(2000).default(0),
      })
      .refine(
        (d) => d.start <= d.end && Date.parse(d.end) - Date.parse(d.start) <= 366 * 86400000,
        "Selecione um período de até um ano.",
      )
      .parse(x),
  )
  .handler(async ({ data }) => {
    const db = await operationalDb();
    const all = await storeHistory(db, {
      start: new Date(data.start + "T00:00:00-04:00").toISOString(),
      end: new Date(Date.parse(data.end + "T00:00:00-04:00") + 86400000).toISOString(),
    });
    const rows = all
      .filter(
        (r) =>
          (data.mode === "all" || r.simulation === (data.mode === "simulation")) &&
          (!data.onlyIssues || r.openIssues > 0) &&
          (!data.search ||
            norm(`${r.store} ${r.route} ${r.picklist ?? ""} ${r.searchText}`).includes(
              norm(data.search),
            )),
      )
      .sort((a, b) => b.lastDate.localeCompare(a.lastDate));
    return {
      total: rows.length,
      rows: rows
        .slice(data.page * PAGE, data.page * PAGE + PAGE)
        .map(({ searchText: _s, ...r }) => r),
    };
  });

export const detalharHistoricoLoja = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => z.object({ operationId: z.string().uuid() }).parse(x))
  .handler(async ({ data }) => {
    const db = await operationalDb();
    const detail = await storeDetail(db, data.operationId);
    const rows = await db
      .from("cd_abastecimento_limpeza_fotos")
      .select("id,tarefa,arquivo,criado_em")
      .contains("operacoes", [data.operationId])
      .order("criado_em");
    if (rows.error) throw Error("N?o foi poss?vel consultar as fotos da limpeza.");
    const cleaningPhotos = await Promise.all(
      (rows.data || []).map(async (row) => {
        const link = await db.storage.from("cd-supply-cleaning").createSignedUrl(row.arquivo, 900);
        if (link.error) throw Error("N?o foi poss?vel abrir as fotos da limpeza.");
        return {
          id: row.id,
          task: cleaningTasks[row.tarefa as CleaningTask],
          url: link.data.signedUrl,
          date: row.criado_em,
        };
      }),
    );
    return { ...detail, cleaningPhotos };
  });

/**
 * Registra, com responsável e horário, que o faltante desta linha deve voltar ao estoque.
 * Quantidade e produto são recalculados aqui; nada vindo do navegador é confiado.
 * Não escreve no VM: a baixa real segue bloqueada pela política de escrita.
 */
export const devolverFaltanteAoEstoque = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        operationId: z.string().uuid(),
        box: z.string().trim().min(1).max(100),
        lineId: z.string().trim().min(1).max(100),
      })
      .parse(x),
  )
  .handler(async ({ context, data }) => {
    const db = await operationalDb();
    const detail = await storeDetail(db, data.operationId);
    const item = detail.divergences.find(
      (d) => d.box === data.box && d.lineId === data.lineId && d.kind === "faltou",
    );
    if (!item) throw Error("Este faltante não existe mais. Atualize a tela.");
    if (item.returned) return { ok: true, already: true };
    const saved = await db.from("cd_eventos").insert({
      operacao_id: data.operationId,
      ator: context.gestorId,
      acao: RETURN_ACTION,
      detalhes: {
        caixa: item.box,
        linha: item.lineId,
        produto: item.product,
        quantidade: item.difference,
        motivo: `Devolver ${item.difference} un. de ${item.product} ao estoque (faltou na caixa ${item.box})`,
      },
    });
    if (saved.error) throw Error("Não foi possível registrar a devolução. Tente novamente.");
    return { ok: true, already: false };
  });
