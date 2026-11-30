import { occurrenceFeedRow, quantityFeedRow, type OperationalFeedRow } from "./operational-feed";
import type { Occurrence } from "./occurrences-contract";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
import { operationalDb } from "./local-operation.server";
import { errorSummary, errorRanking, type OperationalError } from "./operational-errors-contract";
const filters = z
  .object({
    start: z.string().date(),
    end: z.string().date(),
    search: z.string().max(120).default(""),
    state: z.enum(["all", "pendente", "em_analise", "resolvido"]).default("all"),
    kind: z.enum(["all", "falta", "sobra", "corrigido"]).default("all"),
    origin: z.enum(["all", "separacao", "abastecimento_visita"]).default("all"),
    mode: z.enum(["real", "simulation", "all"]).default("real"),
    page: z.number().int().min(0).max(2000).default(0),
  })
  .refine(
    (x) => x.start <= x.end && Date.parse(x.end) - Date.parse(x.start) <= 366 * 86400000,
    "Escolha um período de até um ano.",
  );
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
async function readQuantityErrors(data: z.infer<typeof filters>, all = false) {
  const db = await operationalDb(),
    start = new Date(data.start + "T00:00:00-04:00").toISOString(),
    end = new Date(Date.parse(data.end + "T00:00:00-04:00") + 86400000).toISOString();
  let query = db
    .from("cd_erros_operacionais")
    .select("*,cd_operacoes!inner(simulacao)")
    .gte("criado_em", start)
    .lt("criado_em", end)
    .order("criado_em", { ascending: false })
    .order("id");
  if (data.state !== "all") query = query.eq("estado", data.state);
  if (data.origin !== "all") query = query.eq("origem", data.origin);
  if (data.mode !== "all") query = query.eq("cd_operacoes.simulacao", data.mode === "simulation");
  let rows: OperationalError[] = [];
  for (let offset = 0; ; offset += 300) {
    const r = await query.range(offset, offset + 299);
    if (r.error) throw Error("Não foi possível carregar os erros operacionais.");
    rows.push(...((r.data || []) as OperationalError[]));
    if (rows.length > 50000)
      throw Error("Muitos registros: reduza o período para analisar todos os dados.");
    if (!r.data || r.data.length < 300) break;
  }
  const peopleIds = [
      ...new Set(
        rows.flatMap((r) =>
          [r.detectado_por, r.separador_id, r.responsavel_id].filter((id): id is string => !!id),
        ),
      ),
    ],
    names = new Map<string, string>();
  for (let i = 0; i < peopleIds.length; i += 100) {
    const r = await db
      .from("equipe_operacao_cd")
      .select("user_id,nome")
      .in("user_id", peopleIds.slice(i, i + 100));
    if (r.error) throw Error("Não foi possível consultar os responsáveis.");
    for (const m of r.data || []) names.set(m.user_id, m.nome);
  }
  rows = rows
    .map((r) => ({
      ...r,
      conferente: names.get(r.detectado_por || "") || "Não identificado",
      separador: names.get(r.separador_id || "") || "Não identificado",
      responsavel: names.get(r.responsavel_id || "") || "Não atribuído",
    }))
    .filter(
      (r) =>
        (!data.search ||
          norm(
            `${r.local_nome} ${r.produto_nome} ${r.codigo} ${r.vm_id} ${r.conferente} ${r.responsavel}`,
          ).includes(norm(data.search))) &&
        (data.kind === "all" ||
          (data.kind === "falta"
            ? r.conferido_inicial < r.enviado
            : data.kind === "sobra"
              ? r.conferido_inicial > r.enviado
              : r.conferido_atual === r.enviado)),
    );
  const page = all ? rows : rows.slice(data.page * 50, data.page * 50 + 50),
    ids = [...new Set(page.map((r) => r.operacao_id))];
  const jobs =
    !all && ids.length
      ? await db.from("cd_abastecimento_vm").select("operacao_id,estado").in("operacao_id", ids)
      : { data: [], error: null };
  if (jobs.error) throw Error("Não foi possível consultar a aplicação no VM.");
  return {
    summary: errorSummary(rows),
    ranking: {
      stores: errorRanking(rows, "local_nome"),
      products: errorRanking(rows, "produto_nome"),
      people: errorRanking(rows, "conferente"),
    },
    rows: page.map((r) => ({
      ...r,
      vm_estado: jobs.data?.find((j) => j.operacao_id === r.operacao_id)?.estado || null,
    })),
    total: rows.length,
    page: data.page,
  };
}
export const listarErrosOperacionais = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => filters.parse(x))
  .handler(({ data }) => readQuantityErrors(data));

export const detalharErroOperacional = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => z.object({ id: z.string().uuid() }).parse(x))
  .handler(async ({ data }) => {
    const db = await operationalDb();
    const row = await db.from("cd_erros_operacionais").select("*").eq("id", data.id).single();
    if (row.error) throw Error("Registro não encontrado.");
    const [events, job, members] = await Promise.all([
      db
        .from("cd_erros_operacionais_eventos")
        .select("id,nome_ator,acao,dados,criado_em")
        .eq("erro_id", data.id)
        .order("criado_em"),
      db
        .from("cd_abastecimento_vm")
        .select("estado,fase,contagens,vm_antes,ajuste_confirmado_em,atualizado_em,erro")
        .eq("operacao_id", row.data.operacao_id)
        .maybeSingle(),
      db.from("equipe_operacao_cd").select("user_id,nome,perfil").order("nome"),
    ]);
    if (events.error || job.error || members.error)
      throw Error("Não foi possível consultar o histórico completo.");
    return {
      error: row.data as OperationalError,
      events: events.data || [],
      application: job.data,
      members: members.data || [],
    };
  });
export const analisarErroOperacional = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        id: z.string().uuid(),
        state: z.enum(["pendente", "em_analise", "resolvido"]),
        cause: z.enum([
          "nao_apurada",
          "separacao",
          "transporte",
          "conferencia",
          "cadastro",
          "falta_estoque",
          "outro",
        ]),
        responsible: z.string().uuid().nullable(),
        reason: z.string().trim().min(5).max(2000),
      })
      .parse(x),
  )
  .handler(async ({ data, context }) => {
    const result = await (
      await operationalDb()
    ).rpc("cd_erro_operacional_decidir", {
      p_id: data.id,
      p_gestor: context.gestorId,
      p_email: context.gestorEmail,
      p_estado: data.state,
      p_causa: data.cause,
      p_responsavel: data.responsible,
      p_motivo: data.reason,
    });
    if (result.error) throw Error(result.error.message);
    return { ok: true };
  });

const feedFilters = z
  .object({
    start: z.string().date(),
    end: z.string().date(),
    search: z.string().max(120).default(""),
    mode: z.enum(["real", "simulation", "all"]).default("all"),
    stage: z
      .enum(["all", "separacao", "motorista", "abastecimento_visita", "gestao"])
      .default("all"),
    status: z.enum(["all", "pending", "closed"]).default("all"),
    page: z.number().int().min(0).max(2000).default(0),
  })
  .refine(
    (x) => x.start <= x.end && Date.parse(x.end) - Date.parse(x.start) <= 366 * 86400000,
    "Escolha um período de até um ano.",
  );
export const listarHistoricoOperacional = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => feedFilters.parse(x))
  .handler(async ({ data }) => {
    const db = await operationalDb();
    const start = new Date(data.start + "T00:00:00-04:00").toISOString();
    const end = new Date(Date.parse(data.end + "T00:00:00-04:00") + 86400000).toISOString();
    const quantities = await readQuantityErrors(
      filters.parse({ ...data, search: "", state: "all", kind: "all", origin: "all", page: 0 }),
      true,
    );
    // Do not use the limited recent-occurrences RPC: history must include every record in the period.
    const incidents: Occurrence[] = [];
    for (let offset = 0; ; offset += 300) {
      const r = await db
        .from("cd_ocorrencias")
        .select(
          "id,sessao_id,operacao_id,tipo,caixa,motivo,status,registrado_por,criado_em,product:dados->>product,quantity:dados->quantity,differences:dados->differences,faltantes:dados->faltantes,entregues:dados->entregues,origem:dados->>origem,cd_operacoes(local_nome,rota,etapa,vm_id,simulacao)",
        )
        .gte("criado_em", start)
        .lt("criado_em", end)
        .order("criado_em", { ascending: false })
        .order("id")
        .range(offset, offset + 299);
      if (r.error) throw Error("Não foi possível consultar as ocorrências dos PWAs.");
      for (const row of r.data || [])
        incidents.push({
          ...row,
          dados: {
            product: row.product,
            quantity: row.quantity,
            differences: row.differences,
            faltantes: row.faltantes,
            entregues: row.entregues,
            origem: row.origem,
          },
        } as unknown as Occurrence);
      if (incidents.length > 50000) throw Error("Muitos registros: reduza o período.");
      if (!r.data || r.data.length < 300) break;
    }
    const people = new Map<string, { nome: string; perfil: string }>();
    const ids = [...new Set(incidents.map((r) => r.registrado_por))];
    for (let i = 0; i < ids.length; i += 100) {
      const r = await db
        .from("equipe_operacao_cd")
        .select("user_id,nome,perfil")
        .in("user_id", ids.slice(i, i + 100));
      if (r.error) throw Error("Não foi possível identificar quem registrou as ocorrências.");
      for (const person of r.data || []) people.set(person.user_id, person);
    }
    const rows: OperationalFeedRow[] = [
      ...quantities.rows.map(quantityFeedRow),
      ...incidents.map((r) =>
        occurrenceFeedRow(
          r,
          people.get(r.registrado_por)?.nome || "Não identificado",
          people.get(r.registrado_por)?.perfil,
        ),
      ),
    ]
      .filter(
        (r) =>
          (data.mode === "all" || r.simulation === (data.mode === "simulation")) &&
          (data.stage === "all" || r.stage === data.stage) &&
          (data.status === "all" || r.closed === (data.status === "closed")) &&
          (!data.search ||
            norm(
              `${r.store} ${r.box} ${r.picklist ?? ""} ${r.product} ${r.description} ${r.actor}`,
            ).includes(norm(data.search))),
      )
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    return { rows: rows.slice(data.page * 50, data.page * 50 + 50), total: rows.length };
  });
