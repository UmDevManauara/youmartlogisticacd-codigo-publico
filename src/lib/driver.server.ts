import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { GERAL_OPERATIONAL_ENABLED } from "./integration-mode";
import { localAuthClient, requireLocalDriver, emptyDriverRoute } from "./local-operation.server";
import { database, type Operation } from "./cd/api.server";
import { testSession, type DriverTestSession } from "./driver-test.server";
import { occurrenceInput } from "./occurrences-contract";
import { operationPosition } from "./operation-position";
import { reconcileVmOperations } from "./cd/vm-lifecycle.server";
import { externalVmLabel } from "./cd/vm-lifecycle";
import { realVmLocation } from "./cd/vm-write-policy";
import {
  deliveryLocationStatus,
  driverOperationInCargo,
  localDate,
  type DriverRoute,
  type DriverLoad,
  type DriverDelivery,
} from "./driver-contract";

export async function driverBridge<T>(token: string, payload: Record<string, unknown>): Promise<T> {
  throw new DriverError(503, "Integração operacional com o Geral pausada durante os testes.");
}
class DriverError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const authClient = localAuthClient;
const readCookie = (req: Request, name: string) =>
  req.headers
    .get("cookie")
    ?.split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith(name + "="))
    ?.slice(name.length + 1) || "";
function testCookies(req: Request, headers: Headers, token = "") {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  for (const [name, value] of [
    ["mode", token ? "test" : ""],
    ["test", token],
  ])
    headers.append(
      "Set-Cookie",
      `ym_driver_${name}=${value}; Path=/api/motorista; HttpOnly; SameSite=Strict; Max-Age=${token ? 2592000 : 0}${secure}`,
    );
}
function cookies(req: Request, headers: Headers, access = "", refresh = "") {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  for (const [key, value, maxAge] of [
    ["access", access, 3600],
    ["refresh", refresh, 2592000],
  ] as const)
    headers.append(
      "Set-Cookie",
      `ym_driver_${key}=${value}; Path=/api/motorista; HttpOnly; SameSite=Strict; Max-Age=${value ? maxAge : 0}${secure}`,
    );
}
const eventSchema = z.object({
  eventId: z.string().uuid(),
  operationId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  action: z.enum(["load", "depart", "arrival", "unload", "deliver"]),
  code: z.string().trim().max(100).default(""),
  occurredAt: z.string().datetime(),
  reason: z.string().trim().max(1000).default(""),
  minutesAgo: z.number().int().min(0).max(720).default(0),
  position: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracy: z.number().nonnegative().max(100000),
      capturedAt: z.string().datetime(),
    })
    .nullable()
    .default(null),
});

async function deliveries(db: SupabaseClient, route: DriverRoute): Promise<DriverDelivery[]> {
  let operationsQuery = db
    .from("cd_operacoes")
    .select(
      "id,vm_id,teste,teste_sessao,rota_local_sessao,simulacao,local_id,local_nome,data_rota,etapa,dados,sync",
    )
    .eq("teste", !!route.testSessionId && !route.routeOnly)
    .in("etapa", [
      "separacao",
      "estoque_pronto",
      "coletado",
      "transito",
      "entregue",
      "conferindo",
      "abastecido",
    ]);
  if (route.routeOnly)
    operationsQuery = operationsQuery.eq("rota_local_sessao", route.testSessionId!);
  else if (route.testSessionId)
    operationsQuery = operationsQuery.eq("teste_sessao", route.testSessionId);
  if (!route.routeOnly) operationsQuery = operationsQuery.eq("data_rota", route.date);
  if (!route.testSessionId) operationsQuery = operationsQuery.is("rota_local_sessao", null);
  const { data: rows, error } = await operationsQuery;
  if (error) throw new DriverError(503, "Não foi possível carregar as caixas.");
  let loadsQuery = db.from("cd_motorista_cargas").select("*").eq("data_rota", route.date);
  loadsQuery = route.testSessionId
    ? loadsQuery.eq("teste_sessao", route.testSessionId)
    : loadsQuery.is("teste_sessao", null);
  const { data: loads, error: loadError } = await loadsQuery;
  if (loadError) throw new DriverError(503, "Não foi possível carregar o histórico de coleta.");
  // Route identity is authoritative. Same store/driver/date never implies a link.
  const scopedRows = (rows || []).filter((op) =>
    route.routeOnly
      ? op.rota_local_sessao === route.testSessionId
      : route.testSessionId
        ? op.teste_sessao === route.testSessionId
        : !op.rota_local_sessao && op.data_rota === route.date,
  );
  const reconciled = await reconcileVmOperations(db, scopedRows as Operation[]);
  const suppliedIds = reconciled.filter((o) => o.etapa === "abastecido").map((o) => o.id);
  const supplied = suppliedIds.length
    ? await db
        .from("cd_abastecimento_vm")
        .select("operacao_id,estado")
        .in("operacao_id", suppliedIds)
    : { data: [], error: null };
  if (supplied.error)
    throw new DriverError(503, "Não foi possível conciliar os abastecimentos desta rota.");
  return reconciled.flatMap((op) => {
    const candidates = route.stops.filter((s) => s.vmLocationIds.includes(Number(op.local_id)));
    if (candidates.length !== 1) return [];
    const stop = candidates[0]!;
    const load = (loads as DriverLoad[]).find((l) => l.operacao_id === op.id) || null;
    if (!driverOperationInCargo(op.vm_estado?.status, load?.coletadas)) return [];
    const boxes = (op.dados.boxes || []).filter((b) => b.status === "closed");
    const blocked =
      (!op.simulacao && !realVmLocation(op.local_id)
        ? "Pedido real bloqueado durante os testes. Use uma simulação."
        : null) ||
      (supplied.data?.some((j) => j.operacao_id === op.id && j.estado === "confirmado")
        ? null
        : externalVmLabel(op)) ||
      (op.etapa === "separacao"
        ? "Separação ainda não finalizada. Aguarde as caixas ficarem prontas."
        : null) ||
      (load && (load.motorista_id !== route.driver.id || load.parada_id !== stop.id)
        ? "Carga já vinculada a outro caminhão/parada. Solicite revisão à gestão."
        : op.dados.packs?.some((p) => p.quantity > 0)
          ? "Há packs sem etiqueta de caixa. A gestão precisa revisar os volumes."
          : !boxes.length
            ? "Sem caixas etiquetadas. Aguarde a gestão."
            : null);
    return [
      {
        id: op.id,
        stopId: stop.id,
        name: op.local_nome,
        simulation: !!op.simulacao,
        codes: boxes.map((b) => b.code),
        beverages: boxes
          .filter((b) => b.kind === "beverage")
          .map((b) => ({
            code: b.code,
            name: b.productName || "Bebida",
            units: Object.values(b.items).reduce((s, n) => s + n, 0),
            unitsPerPack: b.unitsPerPack || 1,
            productId: op.dados.products.find((p) => p.id === Object.keys(b.items)[0])?.vmProductId,
          })),
        stage: op.etapa,
        load,
        blocked,
      },
    ];
  });
}

async function syncGeral(db: SupabaseClient, token: string, route: DriverRoute) {
  let query = db
    .from("cd_motorista_cargas")
    .select("*")
    .eq("motorista_id", route.driver.id)
    .eq("data_rota", route.date);
  query = route.testSessionId
    ? query.eq("teste_sessao", route.testSessionId)
    : query.is("teste_sessao", null);
  const { data, error } = await query;
  if (error) throw new DriverError(503, "Não foi possível consultar a sincronização.");
  const loads = (data as DriverLoad[]).sort((a, b) =>
    (a.chegou_em || "9999").localeCompare(b.chegou_em || "9999"),
  );
  let pending = false;
  for (const load of loads.filter((l) => l.geral_pendente)) {
    // Fail closed even if a future caller accidentally supplies mixed rows.
    if ((load.teste_sessao || null) !== (route.testSessionId || null)) {
      pending = true;
      continue;
    }
    if (!route.stops.some((s) => s.id === load.parada_id)) {
      pending = true;
      continue;
    }
    try {
      const { data: events, error: eventError } = await db
        .from("cd_motorista_eventos")
        .select("id,acao,ocorrido_em,payload")
        .eq("operacao_id", load.operacao_id)
        .eq("ator", load.usuario_id)
        .in("acao", ["arrival", "deliver"])
        .order("criado_em");
      if (eventError) throw eventError;
      let sent = false;
      let unresolved = false;
      for (const event of events || []) {
        if (event.acao === "deliver" && !load.entregue_em) continue;
        if (event.acao === "deliver") {
          const siblings = await deliveries(db, route);
          const sameStop = siblings.filter(
            (x) => x.stopId === load.parada_id && x.load?.saiu_em && x.load.coletadas.length,
          );
          if (sameStop.some((x) => !x.load?.entregue_em)) {
            pending = true;
            unresolved = true;
            continue;
          }
          const lastDelivery = sameStop
            .map((x) => x.load!.entregue_em!)
            .sort()
            .at(-1);
          if (load.entregue_em !== lastDelivery) continue;
        }
        const details = event.payload?.details || {};
        const payload = {
          action: "stop",
          stopId: load.parada_id,
          date: route.date,
          eventId: event.id,
          phase: event.acao === "arrival" ? "arrival" : "delivery",
          occurredAt: event.ocorrido_em,
          minutesAgo: 0,
          note: details.reason || "",
        };
        if (load.teste_sessao) {
          const result = await db.rpc("cd_motorista_simular_geral", {
            p_sessao: load.teste_sessao,
            p_evento: event.id,
            p_payload: payload,
          });
          if (result.error) throw Error(result.error.message);
        } else {
          if (route.testMode) throw Error("Sessão de teste não pode enviar dados ao Geral.");
          if (!GERAL_OPERATIONAL_ENABLED) throw Error("Envio ao Geral pausado.");
          await driverBridge(token, payload);
        }
        sent = true;
      }
      if (sent && !unresolved)
        await db
          .from("cd_motorista_cargas")
          .update({ geral_pendente: false })
          .eq("operacao_id", load.operacao_id)
          .eq("atualizado_em", (load as DriverLoad & { atualizado_em: string }).atualizado_em);
    } catch {
      pending = true;
    }
  }
  return pending;
}

export async function handleDriver(req: Request) {
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  const respond = (value: unknown, status = 200) =>
    new Response(JSON.stringify(value), { status, headers });
  try {
    const url = new URL(req.url),
      path = url.pathname.replace("/api/motorista/", "");
    if (
      req.method === "POST" &&
      (req.headers.get("x-ym-driver") !== "1" ||
        (req.headers.get("origin") && req.headers.get("origin") !== url.origin))
    )
      throw new DriverError(403, "Origem da operação inválida.");
    if (path === "logout" && req.method === "POST") {
      cookies(req, headers);
      testCookies(req, headers);
      return respond({ ok: true });
    }
    if (path === "test-enter" && req.method === "POST") {
      const input = z
        .object({
          token: z.string().regex(/^[0-9a-f]{64}$/),
          currentUserId: z.string().uuid().nullable().default(null),
          hasPending: z.boolean().default(false),
        })
        .parse(await req.json());
      const db = (await database()) as unknown as SupabaseClient;
      const session = await testSession(db, input.token);
      if (!session) throw new DriverError(401, "Link de teste inválido, encerrado ou expirado.");
      if (input.hasPending && input.currentUserId !== session.ator_id)
        throw new DriverError(
          409,
          "Sincronize os registros da conta atual antes de abrir outro teste.",
        );
      cookies(req, headers);
      testCookies(req, headers, input.token);
      return respond({ userId: session.ator_id, date: session.rota.date, testMode: true });
    }
    if (path === "login" && req.method === "POST") {
      const input = z
        .object({ email: z.string().email().max(255), password: z.string().min(1).max(200) })
        .parse(await req.json());
      const loginDb = (await database()) as unknown as SupabaseClient;
      const { data: member, error: memberError } = await loginDb
        .from("equipe_operacao_cd")
        .select("user_id")
        .eq("email", input.email.trim().toLowerCase())
        .eq("perfil", "motorista")
        .eq("ativo", true)
        .maybeSingle();
      if (memberError || !member)
        throw new DriverError(401, "Email ou senha inválidos no Logística.");
      const account = await loginDb.auth.admin.getUserById(member.user_id);
      if (!account.data.user?.email)
        throw new DriverError(401, "Email ou senha inválidos no Logística.");
      const { data, error } = await authClient().auth.signInWithPassword({
        email: account.data.user.email,
        password: input.password,
      });
      if (error || !data.session) throw new DriverError(401, "Email ou senha inválidos.");
      if (data.user.id !== member.user_id) throw new DriverError(401, "Acesso inválido.");
      await requireLocalDriver(loginDb, data.user.id);
      testCookies(req, headers);
      cookies(req, headers, data.session.access_token, data.session.refresh_token);
      return respond({ userId: data.user.id });
    }
    const db = (await database()) as unknown as SupabaseClient;
    let test: DriverTestSession | null = null;
    if (readCookie(req, "ym_driver_mode") === "test") {
      test = await testSession(db, readCookie(req, "ym_driver_test"));
      if (!test)
        throw new DriverError(
          401,
          "Este teste expirou ou foi encerrado. Abra um novo link de teste.",
        );
    }
    let token = readCookie(req, "ym_driver_access");
    const refresh = readCookie(req, "ym_driver_refresh");
    if (!test && !token && !refresh)
      throw new DriverError(401, "Entre com seu acesso de motorista.");
    let user = !test && token ? await authClient().auth.getUser(token) : null;
    if (!test && !user?.data.user && refresh) {
      const { data, error } = await authClient().auth.refreshSession({ refresh_token: refresh });
      if (error || !data.session)
        throw new DriverError(401, "Sua sessão expirou. Entre novamente.");
      token = data.session.access_token;
      cookies(req, headers, token, data.session.refresh_token);
      user = await authClient().auth.getUser(token);
    }
    if (!test && !user?.data.user)
      throw new DriverError(401, "Sua sessão expirou. Entre novamente.");
    const actorId = test?.ator_id || user!.data.user!.id;
    let localDriver: Awaited<ReturnType<typeof requireLocalDriver>> | null = null;
    if (!test) {
      try {
        localDriver = await requireLocalDriver(db, actorId);
      } catch (e) {
        throw new DriverError(403, e instanceof Error ? e.message : "Motorista inativo");
      }
    }
    let workflowActorId = actorId;
    const selectedRouteId = z
      .string()
      .uuid()
      .optional()
      .parse(req.headers.get("x-ym-route") || undefined);
    const resolveRoute = async (date: string) => {
      if (test) {
        if (selectedRouteId && selectedRouteId !== test.id)
          throw new DriverError(403, "Rota de outro acesso.");
        if (date !== test.rota.date)
          throw new DriverError(400, `Este teste foi preparado para ${test.rota.date}.`);
        return test.rota;
      }
      let routeQuery = db
        .from("cd_motorista_testes")
        .select("id,ator_id,rota")
        .eq("ativo", true)
        .gt("expira_em", new Date().toISOString())
        .contains("rota", { routeOnly: true, sourceDriverUserId: user!.data.user!.id, date });
      if (selectedRouteId) routeQuery = routeQuery.eq("id", selectedRouteId);
      const { data: local, error: localError } = await routeQuery
        .order("criado_em", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (localError)
        throw new DriverError(503, "Não foi possível conferir a rota local deste motorista.");
      if (local) {
        if (selectedRouteId && local.id !== selectedRouteId)
          throw new DriverError(403, "Rota de outro motorista.");
        workflowActorId = local.ator_id;
        return local.rota as DriverRoute;
      }
      if (selectedRouteId)
        throw new DriverError(
          403,
          "Esta rota não está disponível para seu acesso e dia. Escolha uma rota novamente.",
        );
      return emptyDriverRoute(localDriver!, date);
    };
    if (path === "routes" && req.method === "GET") {
      const day = localDate();
      const result = test
        ? { data: [test], error: null }
        : await db
            .from("cd_motorista_testes")
            .select("id,ator_id,rota")
            .eq("ativo", true)
            .gt("expira_em", new Date().toISOString())
            .contains("rota", { routeOnly: true, sourceDriverUserId: actorId, date: day })
            .order("criado_em", { ascending: false });
      if (result.error) throw new DriverError(503, "Não foi possível consultar suas rotas.");
      const routes = [];
      for (const item of result.data || []) {
        const route = item.rota as DriverRoute;
        if (!test && (item.rota.sourceDriverUserId !== actorId || !route.routeOnly)) continue;
        if (route.date !== day) continue;
        const [summary, departure] = await Promise.all([
          db.rpc("cd_rota_resumo", { p_sessao: item.id }),
          db.rpc("cd_motorista_saida_estado", { p_sessao: item.id }),
        ]);
        if (summary.error || departure.error)
          throw new DriverError(503, "Não foi possível conferir a situação das rotas.");
        const items = await deliveries(db, route);
        routes.push({
          id: item.id,
          date: route.date,
          name: route.title || "Rota de entrega",
          stores: route.stops.filter((st) => items.some((d) => d.stopId === st.id)).length,
          boxes: items.reduce(
            (n, d) => n + d.codes.filter((c) => !d.beverages?.some((b) => b.code === c)).length,
            0,
          ),
          beveragePacks: items
            .flatMap((d) => d.beverages || [])
            .reduce((n, b) => n + Math.floor(b.units / Math.max(1, b.unitsPerPack)), 0),
          departed: !!summary.data?.trajeto_iniciado,
          status: summary.data?.encerramento?.status || "aberta",
        });
      }
      return respond({ userId: actorId, routes });
    }
    if (path === "route" && req.method === "GET") {
      const date = z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .parse(url.searchParams.get("date") || localDate());
      if (date !== localDate())
        throw new DriverError(
          409,
          "O app mostra apenas rotas de hoje. Reprograme as pendências na gestão.",
        );
      const route = await resolveRoute(date);
      const syncPending = await syncGeral(db, token, route);
      const list = await deliveries(db, route);
      let departure = null;
      if (route.testSessionId) {
        const { data, error } = await db.rpc("cd_motorista_saida_estado", {
          p_sessao: route.testSessionId,
        });
        if (error) throw new DriverError(503, "Não foi possível conferir a liberação da coleta.");
        departure = data;
      }
      const { data: pinned, error: pinnedError } = await db
        .from("cd_motorista_cargas")
        .select("operacao_id,coletadas")
        .eq("motorista_id", route.driver.id)
        .eq("data_rota", date)
        .is("entregue_em", null);
      if (pinnedError)
        throw new DriverError(503, "Não foi possível conferir as cargas vinculadas.");
      const routeConflicts = (pinned || []).filter(
        (x) => x.coletadas?.length && !list.some((d) => d.id === x.operacao_id),
      ).length;
      return respond({
        ...route,
        stops: route.stops.filter((st) => list.some((d) => d.stopId === st.id)),
        deliveries: list,
        routeConflicts,
        syncPending,
        departure,
        userId: actorId,
      });
    }
    if (path === "exceptions" && req.method === "GET") {
      const date = z
        .string()
        .date()
        .parse(url.searchParams.get("date") || localDate());
      const route = await resolveRoute(date);
      if (!route.testSessionId) return respond({ occurrences: [], incoming: [], summary: null });
      const result = await db
        .from("cd_ocorrencias")
        .select(
          "id,sessao_id,destino_sessao,operacao_id,tipo,caixa,motivo,status,decisao,criado_em,dados",
        )
        .or(`sessao_id.eq.${route.testSessionId},destino_sessao.eq.${route.testSessionId}`)
        .order("criado_em", { ascending: false });
      if (result.error) throw new DriverError(503, "Não foi possível consultar ocorrências.");
      const rows = (result.data || []).map(({ dados, ...r }) => ({
        ...r,
        dados: { ...dados, photo: undefined },
      }));
      const summary = await db.rpc("cd_rota_resumo", { p_sessao: route.testSessionId });
      if (summary.error)
        throw new DriverError(503, "Não foi possível conferir pendências da rota.");
      return respond({
        occurrences: rows.filter((r) => r.sessao_id === route.testSessionId),
        incoming: rows.filter(
          (r) => r.destino_sessao === route.testSessionId && r.status === "autorizada",
        ),
        summary: summary.data,
      });
    }
    if (path === "finish-unloading" && req.method === "POST") {
      const input = z
        .object({
          eventId: z.string().uuid(),
          date: z.string().date(),
          operationId: z.string().uuid(),
          position: operationPosition.nullable().optional(),
        })
        .parse(await req.json());
      const route = await resolveRoute(input.date);
      if (!route.testSessionId) throw new DriverError(409, "Selecione uma rota ativa.");
      const allowed = await deliveries(db, route);
      if (!allowed.some((d) => d.id === input.operationId))
        throw new DriverError(403, "Mercadoria de outra rota.");
      const result = await db.rpc("cd_motorista_finalizar_descarga", {
        p_id: input.eventId,
        p_sessao: route.testSessionId,
        p_op: input.operationId,
        p_ator: workflowActorId,
        p_position: input.position || null,
      });
      if (result.error) throw new DriverError(409, result.error.message);
      return respond(result.data);
    }
    if (["partial-delivery", "route-problem"].includes(path) && req.method === "POST") {
      const input = z
        .object({
          eventId: z.string().uuid(),
          date: z.string().date(),
          operationId: z.string().uuid().optional(),
          reason: z.string().trim().min(5).max(1000),
          position: operationPosition.nullable().optional(),
        })
        .parse(await req.json());
      const route = await resolveRoute(input.date);
      if (!route.testSessionId) throw new DriverError(409, "Selecione uma rota ativa.");
      if (path === "partial-delivery") {
        const allowed = await deliveries(db, route);
        if (!allowed.some((d) => d.id === input.operationId))
          throw new DriverError(403, "Mercadoria de outra rota.");
      }
      const result = await db.rpc("cd_motorista_relatar_descarga", {
        p_id: input.eventId,
        p_sessao: route.testSessionId,
        p_op: path === "partial-delivery" ? input.operationId : null,
        p_ator: workflowActorId,
        p_motivo: input.reason,
      });
      if (result.error) throw new DriverError(409, result.error.message);
      if (input.position) {
        const location = await db.rpc("cd_ocorrencia_localizacao", {
          p_id: input.eventId,
          p_ator: workflowActorId,
          p_position: input.position,
        });
        if (location.error)
          throw new DriverError(
            503,
            "Ocorrência salva; envio da localização pendente. Tente sincronizar novamente.",
          );
      }
      return respond({ ok: true, id: input.eventId });
    }
    if (path === "incidents" && req.method === "POST") {
      const input = occurrenceInput.parse(await req.json());
      const route = await resolveRoute(input.date);
      if (!route.testSessionId) throw new DriverError(409, "Selecione uma rota ativa.");
      const allowed = await deliveries(db, route);
      if (input.operationId && !allowed.some((d) => d.id === input.operationId))
        throw new DriverError(403, "Mercadoria de outra rota.");
      const { eventId, operationId, kind, code, reason, ...details } = input;
      const result = await db.rpc("cd_ocorrencia_criar", {
        p_id: eventId,
        p_sessao: route.testSessionId,
        p_op: operationId,
        p_ator: workflowActorId,
        p_tipo: kind,
        p_caixa: code,
        p_motivo: reason,
        p_dados: details,
      });
      if (result.error) throw new DriverError(409, result.error.message);
      if (
        kind === "correcao" &&
        input.correction === "load" &&
        ["aberta", "em_tratamento"].includes(result.data.status) &&
        !allowed.find((d) => d.id === operationId)?.load?.saiu_em
      ) {
        const correction = await db.rpc("cd_ocorrencia_decidir", {
          p_id: eventId,
          p_evento: eventId,
          p_ator: workflowActorId,
          p_acao: "corrigir",
          p_motivo: "Motorista corrigiu leitura de coleta antes da saída",
          p_destino: null,
          p_caixa: code,
        });
        // The report is already durable. If departure won the race, leave it for
        // manager review instead of trapping the saved incident in the offline queue.
        if (correction.error) return respond({ ok: true, id: eventId, requiresManager: true });
      }
      return respond({ ok: true, id: eventId });
    }
    if (path === "receive-transfer" && req.method === "POST") {
      const input = z
        .object({
          date: z.string().date(),
          id: z.string().uuid(),
          eventId: z.string().uuid(),
          code: z.string().trim().toUpperCase().min(1).max(100),
        })
        .parse(await req.json());
      const route = await resolveRoute(input.date);
      const r = await db
        .from("cd_ocorrencias")
        .select("destino_sessao")
        .eq("id", input.id)
        .single();
      if (r.error || !route.testSessionId || r.data.destino_sessao !== route.testSessionId)
        throw new DriverError(403, "Transferência de outro caminhão.");
      const result = await db.rpc("cd_ocorrencia_decidir", {
        p_id: input.id,
        p_evento: input.eventId,
        p_ator: workflowActorId,
        p_acao: "receber-transferencia",
        p_motivo: "Recebimento conferido pelo motorista por etiqueta",
        p_destino: route.testSessionId,
        p_caixa: input.code,
      });
      if (result.error) throw new DriverError(409, result.error.message);
      return respond({ ok: true });
    }
    if (path === "close-route" && req.method === "POST") {
      const input = z
        .object({ date: z.string().date(), reason: z.string().trim().max(1000).default("") })
        .parse(await req.json());
      const route = await resolveRoute(input.date);
      if (!route.testSessionId) throw new DriverError(409, "Rota indisponível.");
      const result = await db.rpc("cd_rota_encerrar", {
        p_sessao: route.testSessionId,
        p_ator: workflowActorId,
        p_motivo: input.reason,
      });
      if (result.error) throw new DriverError(409, result.error.message);
      return respond({ summary: result.data });
    }
    if (path === "wrong-route-box" && req.method === "POST") {
      const input = z
        .object({
          eventId: z.string().uuid(),
          date: z.string().date(),
          stopId: z.string().uuid(),
          code: z.string().trim().min(1).max(100),
          position: operationPosition.nullable().optional(),
        })
        .parse(await req.json());
      if (input.date !== localDate()) throw new DriverError(409, "Selecione a rota de hoje.");
      const route = await resolveRoute(input.date);
      if (!route.testSessionId || !route.stops.some((st) => st.id === input.stopId))
        throw new DriverError(403, "Loja fora da rota selecionada.");
      const result = await db.rpc("cd_motorista_alertar_rota_errada", {
        p_id: input.eventId,
        p_sessao: route.testSessionId,
        p_stop: input.stopId,
        p_ator: workflowActorId,
        p_codigo: input.code.toUpperCase(),
        p_position: input.position || null,
        p_teste: !!route.testSessionId && !route.routeOnly,
      });
      if (result.error) throw new DriverError(409, result.error.message);
      return respond(result.data);
    }
    if (path === "box-location" && req.method === "GET") {
      const code = z
        .string()
        .trim()
        .toUpperCase()
        .min(1)
        .max(100)
        .parse(url.searchParams.get("code"));
      const date = z
        .string()
        .date()
        .parse(url.searchParams.get("date") || localDate());
      const route = await resolveRoute(date);
      if (!route.testSessionId) throw new DriverError(403, "Rota indisponível.");
      const found = await db
        .from("cd_operacoes")
        .select("local_nome,rota")
        .eq("teste", false)
        .contains("dados", { boxes: [{ code }] })
        .limit(2);
      if (found.error) throw new DriverError(503, "Não foi possível localizar a caixa.");
      return respond({
        destination:
          found.data?.length === 1
            ? { store: found.data[0]!.local_nome, route: found.data[0]!.rota }
            : null,
      });
    }
    if (path === "load-beverages" && req.method === "POST") {
      const input = z
        .object({
          date: z.string().date(),
          commandId: z.string().uuid(),
          occurredAt: z.string().datetime(),
          manifest: z.array(z.object({ id: z.string().uuid(), codes: z.array(z.string()) })).min(1),
        })
        .parse(await req.json());
      const route = await resolveRoute(input.date);
      if (!route.testSessionId || !route.routeOnly)
        throw new DriverError(409, "Selecione a rota local de hoje.");
      const items = (await deliveries(db, route)).filter((d) => d.beverages?.length);
      const expected = items
        .map((d) => ({ id: d.id, codes: d.beverages!.map((b) => b.code).sort() }))
        .sort((a, b) => a.id.localeCompare(b.id));
      const provided = input.manifest
        .map((d) => ({ ...d, codes: [...d.codes].sort() }))
        .sort((a, b) => a.id.localeCompare(b.id));
      if (items.some((d) => d.blocked) || JSON.stringify(expected) !== JSON.stringify(provided))
        throw new DriverError(
          409,
          "As bebidas da rota mudaram ou ainda não estão prontas. Atualize a lista.",
        );
      const result = await db.rpc("cd_bebidas_embarcar", {
        p_sessao: route.testSessionId,
        p_actor: workflowActorId,
        p_driver: route.driver.id,
        p_date: input.date,
        p_comando: input.commandId,
        p_em: input.occurredAt,
        p_manifesto: input.manifest,
      });
      if (result.error) throw new DriverError(409, result.error.message);
      return respond({ ok: true });
    }
    if (path === "load-store" && req.method === "POST") {
      const input = z
        .object({
          date: z.string().date(),
          stopId: z.string().uuid(),
          commandId: z.string().uuid(),
          occurredAt: z.string().datetime(),
          manifest: z
            .array(z.object({ id: z.string().uuid(), codes: z.array(z.string().min(1)).min(1) }))
            .min(1),
        })
        .parse(await req.json());
      const route = await resolveRoute(input.date);
      const stop = route.stops.find((s) => s.id === input.stopId);
      if (!route.testSessionId || !stop || input.date !== localDate())
        throw new DriverError(
          409,
          "Selecione uma loja da rota de hoje antes de confirmar o embarque.",
        );
      const items = (await deliveries(db, route)).filter((d) => d.stopId === stop.id);
      if (!items.length || items.some((d) => d.blocked || !d.codes.length))
        throw new DriverError(
          409,
          "Aguarde todas as caixas da loja ficarem prontas e disponíveis.",
        );
      const { error } = await db.rpc("cd_motorista_embarcar_loja", {
        p_sessao: route.testSessionId,
        p_actor: workflowActorId,
        p_driver: route.driver.id,
        p_stop: stop.id,
        p_route: stop.routeId,
        p_date: input.date,
        p_comando: input.commandId,
        p_em: input.occurredAt,
        p_manifesto: input.manifest,
      });
      if (error) throw new DriverError(409, error.message);
      return respond({ ok: true });
    }
    if (["request-departure", "depart"].includes(path) && req.method === "POST") {
      const input = z
        .object({
          date: z.string().date(),
          reason: z.string().trim().max(1000).default(""),
          commandId: z.string().uuid().optional(),
          occurredAt: z.string().datetime().optional(),
        })
        .parse(await req.json());
      const route = await resolveRoute(input.date);
      if (!route.testSessionId || input.date > localDate())
        throw new DriverError(409, "Rota indisponível para saída.");
      const { data, error } =
        path === "request-departure"
          ? await db.rpc("cd_motorista_solicitar_saida", {
              p_sessao: route.testSessionId,
              p_ator: workflowActorId,
              p_motivo: input.reason,
            })
          : await db.rpc("cd_motorista_iniciar_trajeto", {
              p_sessao: route.testSessionId,
              p_ator: workflowActorId,
              p_comando: input.commandId || crypto.randomUUID(),
              p_em: input.occurredAt || new Date().toISOString(),
            });
      if (error) throw new DriverError(409, error.message);
      return respond({ ok: true, departure: data });
    }
    if (path === "event" && req.method === "POST") {
      const input = eventSchema.parse(await req.json());
      const route = await resolveRoute(input.date);
      if (route.routeOnly && input.date > localDate())
        throw new DriverError(
          409,
          "A coleta só pode ser registrada no dia da rota ou depois dele.",
        );
      const allowed = await deliveries(db, route);
      const delivery = allowed.find((x) => x.id === input.operationId);
      if (!delivery || delivery.blocked)
        throw new DriverError(
          409,
          delivery?.blocked || "CAIXA NÃO É DESTE CAMINHÃO ou rota foi alterada. Procure a gestão.",
        );
      const stop = route.stops.find((s) => s.id === delivery.stopId)!;
      let distance: number | null = null;
      let exception = false;
      if (input.action === "deliver") {
        if (
          input.position &&
          Math.abs(
            new Date(input.position.capturedAt).getTime() - new Date(input.occurredAt).getTime(),
          ) > 120000
        )
          throw new DriverError(400, "Capture uma localização atual antes de finalizar.");
        ({ distance, exception } = deliveryLocationStatus(input.position, stop));
        if (exception && input.reason.length < 5)
          throw new DriverError(
            409,
            "Entrega fora do local ou GPS impreciso. Informe há quantos minutos entregou e o motivo.",
          );
      }
      // Evidence remains stable on retry; the event's captured time is immutable.
      const at =
        input.action === "deliver"
          ? new Date(new Date(input.occurredAt).getTime() - input.minutesAgo * 60000).toISOString()
          : input.occurredAt;
      const details = {
        reason: input.reason,
        position: input.position,
        distance,
        exception,
        minutesAgo: input.minutesAgo,
        registeredAt: input.occurredAt,
      };
      const { data, error } = await db.rpc("cd_motorista_registrar", {
        p_op: delivery.id,
        p_event: input.eventId,
        p_actor: workflowActorId,
        p_driver: route.driver.id,
        p_stop: stop.id,
        p_route: stop.routeId,
        p_date: input.date,
        p_action: input.action,
        p_code: input.code,
        p_at: at,
        p_details: details,
      });
      if (error) throw new DriverError(409, error.message);
      const syncPending = await syncGeral(db, token, route);
      return respond({ load: data, syncPending });
    }
    return respond({ error: "Rota não encontrada" }, 404);
  } catch (error) {
    return respond(
      {
        error:
          error instanceof z.ZodError
            ? error.issues[0]?.message
            : error instanceof Error
              ? error.message
              : "Falha no registro",
      },
      error instanceof DriverError ? error.status : error instanceof z.ZodError ? 400 : 503,
    );
  }
}
