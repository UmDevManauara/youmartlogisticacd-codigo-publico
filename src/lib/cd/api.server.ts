import { stockIssueKey } from "../stock-issue-types";
import { recordDiagnostic } from "./diagnostics.server";
import { renderBoxLabel } from "../../../shared/box-label";
import { createClient } from "@supabase/supabase-js";
import type { CDClient } from "./schema";
import { z } from "zod";
import { GERAL_URL, GERAL_ANON_KEY, PAPEIS_PERMITIDOS } from "../geral-auth";
import { activationToken, vmstock, VmError, type VmLine, type VmPick } from "./vmstock";
import { importDemand, operatorCommand, configurePacks } from "./operations";
import { synchronize } from "./sync.server";
import type { Pick, Command } from "../../../pwa-repositor/src/domain";
import { actionLabel } from "../../features/picklist-cd/management-model";
import { truckRoutes, routeForLocation } from "./truck-routes.server";
import { integrationReference } from "./integration-reference.server";
import { demandClient, DemandError } from "./vm-demand.server";
import { reconcileVmOperations, publicPicklistState } from "./vm-lifecycle.server";
import { externalVmLabel, openNativePicklists, type VmLifecycle } from "./vm-lifecycle";
import { cancelVmPicklist, VmCancellationError } from "./vm-cancel.server";
import { cancellationStageMessage } from "./cancellation-policy";
import { assertVmWrite, realVmLocation } from "./vm-write-policy";
import { simulatedOrder, createSimulation, simulationPreview } from "./simulation.server";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string | undefined = undefined,
  ) {
    super(message);
  }
}
export type SyncMeta = {
  status?: string;
  error?: string | null;
  at?: string;
  vmState?: string;
  lines?: Record<string, { quantity: number; processed: boolean }>;
  finishIntent?: boolean;
  startIntent?: boolean;
  intent?: unknown;
};
export type Actor = { id: string; name: string; role: string; manager: boolean };
export type Operation = {
  divergencias_estoque?: import("../stock-issue-summary.server").StockIssueSummary | undefined;
  recuperacao_caixa?: {
    codigo: string;
    origem_id: string;
    local_encontrado: string | null;
    local_encontrado_nome?: string | null;
  };
  designar_nova_rota?: boolean;
  simulacao?: boolean;
  vm_estado?: VmLifecycle | null;
  vm_verificacao_indisponivel?: boolean;
  teste?: boolean;
  teste_sessao?: string | null;
  rota_local_sessao?: string | null;
  rota_data?: string | null;
  id: string;
  criado_por: string;
  criado_em: string;
  vm_id: number;
  local_id: string;
  local_nome: string;
  data_rota: string;
  rota: string;
  liberada: boolean;
  responsavel: string | null;
  aparelho: string | null;
  posse_ate: string | null;
  etapa: string;
  revisao: number;
  dados: Pick;
  original: { detail: unknown; lines: VmLine[] };
  sync: SyncMeta;
  sync_lock: string | null;
  sync_ate: string | null;
  pronto_em: string | null;
  atualizado_em: string;
};
export async function database(): Promise<CDClient> {
  const { supabaseAdmin } = await import("../../integrations/supabase/client.server");
  return supabaseAdmin as unknown as CDClient;
}
const uuid = z.string().uuid(),
  positive = z.number().int().positive();
const commandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), id: z.string() }),
  z.object({ type: z.literal("open-box"), id: z.string(), boxId: uuid.optional() }),
  z.object({ type: z.literal("discard-box"), id: z.string() }),
  z.object({ type: z.literal("close-box"), id: z.string(), by: z.string().max(100) }),
  z.object({ type: z.literal("finish"), id: z.string() }),
  z.object({
    type: z.literal("save"),
    id: z.string(),
    productId: z.string(),
    quantity: z.number().int().min(0).max(1000000),
    by: z.string().max(100),
    finishProduct: z.boolean().optional(),
  }),
  z.object({ type: z.literal("remove"), id: z.string(), productId: z.string() }),
]);
const json = (body: unknown, status = 200, headers?: Headers) => {
  const h = new Headers(headers);
  h.set("Content-Type", "application/json");
  h.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers: h });
};
function cookie(req: Request, key: string) {
  return req.headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(key + "="))
    ?.slice(key.length + 1);
}
function setCookies(req: Request, headers: Headers, access = "", refresh = "") {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  headers.append(
    "Set-Cookie",
    `ym_cd_access=${access}; Path=/api/pwa; HttpOnly; SameSite=Lax; Max-Age=${access ? 3600 : 0}${secure}`,
  );
  headers.append(
    "Set-Cookie",
    `ym_cd_refresh=${refresh}; Path=/api/pwa; HttpOnly; SameSite=Lax; Max-Age=${refresh ? 2592000 : 0}${secure}`,
  );
}
function authClient() {
  const url = process.env["SUPABASE_URL"],
    key = process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key) throw new ApiError(503, "A conexão do backend não está configurada.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`)
          headers.delete("Authorization");
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}
async function operator(req: Request, headers: Headers): Promise<Actor> {
  if (!cookie(req, "ym_cd_access") && !cookie(req, "ym_cd_refresh"))
    throw new ApiError(401, "Entre novamente para continuar.");
  const db = await database();
  let token = cookie(req, "ym_cd_access");
  let result = token ? await db.auth.getUser(token) : null;
  if (!result?.data.user && cookie(req, "ym_cd_refresh")) {
    const refreshed = await authClient().auth.refreshSession({
      refresh_token: cookie(req, "ym_cd_refresh")!,
    });
    if (refreshed.data.session) {
      token = refreshed.data.session.access_token;
      setCookies(req, headers, token, refreshed.data.session.refresh_token);
      result = { data: { user: refreshed.data.user }, error: null } as typeof result;
    }
  }
  const user = result?.data.user;
  if (!user) throw new ApiError(401, "Entre novamente para continuar.");
  const { data: p, error } = await db
    .from("equipe_operacao_cd")
    .select("nome,perfil,ativo")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new ApiError(503, "Não foi possível verificar seu acesso.");
  if (!p?.ativo || p.perfil !== "separador")
    throw new ApiError(403, "Seu acesso à separação não está ativo. Consulte a gestão.");
  return { id: user.id, name: p.nome, role: p.perfil, manager: false };
}
async function manager(req: Request): Promise<Actor> {
  const token = req.headers.get("x-youmart-geral-token") || "";
  if (token.split(".").length !== 3) throw new ApiError(401, "Entre no painel de gestão.");
  const headers = { apikey: GERAL_ANON_KEY, Authorization: `Bearer ${token}` };
  const u = await fetch(`${GERAL_URL}/auth/v1/user`, {
    headers,
    signal: AbortSignal.timeout(10000),
  });
  let authCode = "";
  if (!u.ok) {
    const rejected = await u.json().catch(() => null);
    authCode = typeof rejected?.error_code === "string" ? rejected.error_code : "";
  }
  // GoTrue also uses 403/bad_jwt for invalid or expired access tokens.
  // Account bans and permission denials must remain forbidden.
  const invalidSession =
    u.status === 401 ||
    (u.status === 403 && ["bad_jwt", "session_not_found", "session_expired"].includes(authCode));
  if (invalidSession)
    throw new ApiError(
      401,
      "Sua sessão expirou. Entre novamente no painel.",
      "GESTOR_SESSION_EXPIRED",
    );
  if (u.status === 403) throw new ApiError(403, "Seu acesso ao painel não está autorizado.");
  if (!u.ok)
    throw new ApiError(
      503,
      "O serviço de login está temporariamente indisponível. Tente novamente.",
    );
  const user = await u.json();
  const r = await fetch(
    `${GERAL_URL}/rest/v1/user_roles?select=role&user_id=eq.${encodeURIComponent(user.id)}`,
    { headers, signal: AbortSignal.timeout(10000) },
  );
  if (!r.ok)
    throw new ApiError(503, "Não foi possível verificar suas permissões agora. Tente novamente.");
  const roles = await r.json();
  if (
    !roles.some((p: { role: string }) => (PAPEIS_PERMITIDOS as readonly string[]).includes(p.role))
  )
    throw new ApiError(403, "Acesso restrito à gestão.");
  return {
    id: user.id,
    name: user.user_metadata?.full_name || user.email || "Gestão",
    role: "gestor",
    manager: true,
  };
}
export async function tokenFor(db: CDClient, device: string) {
  uuid.parse(device);
  const { data, error } = await db.rpc("cd_token_aparelho", { p_id: device });
  if (error || typeof data !== "string" || !data)
    throw new ApiError(409, "Ative este aparelho com um QR do VMstock.");
  return data;
}
export function publicOperation(o: Operation, people: Record<string, string> = {}): Pick {
  return {
    ...o.dados,
    simulation: !!o.simulacao,
    operationId: o.id,
    revision: o.revisao,
    ownerId: o.responsavel,
    ownerName: o.responsavel ? people[o.responsavel] || "Responsável definido" : "",
    leaseUntil: o.posse_ate,
    stage: o.etapa,
    route: o.rota,
    routeSessionId: o.rota_local_sessao || null,
    routeDate: o.data_rota,
    vmSync: {
      status: String(o.sync.status || "pending"),
      error: o.sync.error || null,
      at: o.sync.at,
      vmState: o.sync.vmState,
    },
  };
}
async function getOperation(db: CDClient, id: string, actor: Actor) {
  uuid.parse(id);
  const { data, error } = await db
    .from("cd_operacoes")
    .select("*")
    .eq("id", id)
    .eq("teste", false)
    .maybeSingle();
  if (error) throw new ApiError(503, "Não foi possível consultar a operação.");
  if (
    !data ||
    (!actor.manager && (!data.liberada || (data.responsavel && data.responsavel !== actor.id)))
  )
    throw new ApiError(404, "Demanda indisponível.");
  return data as Operation;
}
function databaseError(code?: string, message?: string) {
  const known: Record<string, string> = {
    local_em_separacao: "Outro abastecedor ja esta separando uma demanda deste local.",
    revisao_alterada:
      "A gestão ou outro aparelho alterou esta demanda. Revise antes de enviar seu rascunho.",
    demanda_assumida: "Esta demanda já está em outro aparelho.",
    posse_expirada: "A posse desta demanda expirou. Reconecte para retomá-la.",
    sincronizacao_em_andamento: "Aguarde a sincronização do VM antes de enviar outra alteração.",
    coletado_bloqueado: "Volumes coletados: alterações bloqueadas.",
    serie_esgotada: "A sequência de etiquetas deste local foi esgotada.",
  };
  return new ApiError(
    message === "sincronizacao_em_andamento" ? 503 : 409,
    known[message || ""] || "A operação não pôde ser salva. Atualize e confira seu acesso.",
  );
}
async function fingerprint(data: unknown) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(data)),
  );
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
async function list(db: CDClient, actor: Actor, date?: string) {
  let q = db
    .from("cd_operacoes")
    .select("*")
    .eq("teste", false)
    .order("data_rota", { ascending: false })
    .order("id", { ascending: true });
  // A data selecionada controla o histórico concluído, mas nunca pode esconder
  // uma operação antiga que ainda tem etapas pendentes.
  if (date) q = q.or(`data_rota.eq.${date},etapa.neq.abastecido`);
  if (!actor.manager)
    q = q.eq("liberada", true).or(`responsavel.is.null,responsavel.eq.${actor.id}`);
  const operations = new Map<string, Operation>();
  for (let offset = 0; ; offset += 300) {
    const { data, error } = await q.range(offset, offset + 299);
    if (error) throw new ApiError(503, "Não foi possível carregar as demandas.");
    for (const row of (data || []) as Operation[]) operations.set(row.id, row);
    if (!data || data.length < 300) break;
  }
  const rows = [...operations.values()];
  if (actor.manager) {
    const routeDb = db as unknown as import("@supabase/supabase-js").SupabaseClient;
    const ids = [
      ...new Set(rows.flatMap((row) => (row.rota_local_sessao ? [row.rota_local_sessao] : []))),
    ];
    const dates = new Map<string, string>();
    for (let offset = 0; offset < ids.length; offset += 100) {
      const routes = await routeDb
        .from("cd_motorista_testes")
        .select("id,rota")
        .in("id", ids.slice(offset, offset + 100));
      if (routes.error)
        throw new ApiError(503, "Não foi possível conferir a programação das rotas.");
      for (const route of routes.data || []) dates.set(route.id, route.rota.date);
    }
    for (const row of rows) row.rota_data = dates.get(row.rota_local_sessao || "") || null;
    const reassign = new Set<string>();
    for (let offset = 0; offset < rows.length; offset += 100) {
      const pending = await routeDb.rpc("cd_motorista_rotas_reprogramar", {
        p_ops: rows.slice(offset, offset + 100).map((o) => o.id),
      });
      if (pending.error)
        throw new ApiError(503, "Não foi possível conferir as lojas que precisam de nova rota.");
      for (const id of pending.data || []) reassign.add(id);
    }
    for (let offset = 0; offset < rows.length; offset += 100) {
      const recovery = await routeDb
        .from("cd_caixas_recuperacoes")
        .select(
          "operacao_id,origem_id,codigo,local_encontrado,found:cd_locais!cd_caixas_recuperacoes_local_encontrado_fkey(nome)",
        )
        .eq("aguardando_rota", true)
        .in(
          "operacao_id",
          rows.slice(offset, offset + 100).map((o) => o.id),
        );
      if (recovery.error)
        throw new ApiError(503, "Não foi possível consultar as caixas aguardando nova rota.");
      for (const pending of recovery.data || []) {
        reassign.add(pending.operacao_id);
        const row = operations.get(pending.operacao_id);
        if (row)
          row.recuperacao_caixa = {
            codigo: pending.codigo,
            origem_id: pending.origem_id,
            local_encontrado: pending.local_encontrado,
            local_encontrado_nome:
              (pending.found as unknown as { nome: string } | null)?.nome || null,
          };
      }
    }
    for (const row of rows) row.designar_nova_rota = reassign.has(row.id);
  }
  const reconciled = await reconcileVmOperations(
    db as unknown as import("@supabase/supabase-js").SupabaseClient,
    rows,
  );
  if (!actor.manager) return reconciled;
  const { supplyMetadata } = await import("../abastecimento-management.server");
  const supply = await supplyMetadata(
    db as unknown as import("@supabase/supabase-js").SupabaseClient,
    rows.map((o) => o.id),
  );
  const { stockIssueSummaries } = await import("../stock-issue-summary.server");
  const divergences = await stockIssueSummaries(
    db as unknown as import("@supabase/supabase-js").SupabaseClient,
    rows.map((o) => o.local_id),
  );
  return reconciled.map((o) => ({
    ...o,
    abastecimento_app: supply.get(o.id) || null,
    divergencias_estoque: divergences.get(stockIssueKey(o.local_id, !!o.simulacao)),
  }));
}
async function assertActiveVm(db: CDClient, op: Operation) {
  if (!op.simulacao) assertVmWrite(op.local_id);
  const [checked] = await reconcileVmOperations(
    db as unknown as import("@supabase/supabase-js").SupabaseClient,
    [op],
    undefined,
    undefined,
    true,
  );
  if (checked && externalVmLabel(checked))
    throw new ApiError(
      409,
      externalVmLabel(checked)! +
        ". O histórico local foi preservado; revise a divergência antes de movimentar a mercadoria.",
    );
}
function checkMutation(req: Request) {
  if (req.method === "GET") return;
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    throw new ApiError(403, "Origem não autorizada.");
  if (req.headers.get("x-youmart-pwa") !== "1")
    throw new ApiError(403, "Requisição não autorizada.");
}
async function body(req: Request) {
  const text = await req.text();
  if (text.length > 400000) throw new ApiError(413, "Solicitação muito grande.");
  try {
    return JSON.parse(text || "{}");
  } catch {
    throw new ApiError(400, "Dados inválidos.");
  }
}

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function printBridge(req: Request, path: string, headers: Headers) {
  const id = uuid.parse(req.headers.get("x-printer-id"));
  const authorization = req.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) throw new ApiError(401, "Emissor não autorizado.");
  const tokenHash = await sha256(authorization.slice(7));
  const db = await database();
  if (path === "print-bridge/claim" && req.method === "POST") {
    const { data, error } = await db.rpc("cd_claim_print", {
      p_impressora: id,
      p_token_hash: tokenHash,
    });
    if (error) throw new ApiError(401, "Emissor não autorizado.");
    return json({ job: data }, 200, headers);
  }
  if (path === "print-bridge/finish" && req.method === "POST") {
    const x = z
      .object({ jobId: uuid, ok: z.boolean(), error: z.string().max(1000).optional() })
      .parse(await body(req));
    const result = await db.rpc("cd_finish_print", {
      p_impressora: id,
      p_token_hash: tokenHash,
      p_job: x.jobId,
      p_ok: x.ok,
      p_erro: x.error || null,
    });
    if (result.error) throw new ApiError(409, "Não foi possível confirmar a impressão.");
    return json({ ok: true }, 200, headers);
  }
  throw new ApiError(404, "Rota não encontrada.");
}

type DiagnosticContext = { requestId: string; actor?: string };
export async function handlePwa(req: Request): Promise<Response> {
  const started = Date.now();
  const context: DiagnosticContext = { requestId: crypto.randomUUID() };
  const path = new URL(req.url).pathname.replace(/^\/api\/pwa\/?/, "");
  const info: Record<string, string | number | boolean | null | undefined> = {};
  let operationId: string | undefined;
  if (req.method === "POST" && !["login", "device", "diagnostics"].includes(path)) {
    const text = await req.clone().text();
    const input =
      text.length <= 400000
        ? (() => {
            try {
              return JSON.parse(text);
            } catch {
              return null;
            }
          })()
        : null;
    if (input && uuid.safeParse(input.operationId).success) operationId = input.operationId;
    if (input && uuid.safeParse(input.commandId).success) info["commandId"] = input.commandId;
    if (typeof input?.action === "string") info["action"] = input.action.slice(0, 80);
    if (typeof input?.revision === "number") info["revision"] = input.revision;
  }
  const response = await routePwa(req, context);
  response.headers.set("x-cd-request-id", context.requestId);
  if (
    path !== "diagnostics" &&
    path !== "gestao/diagnostics" &&
    (response.status >= 400 ||
      (req.method === "POST" && !["heartbeat", "sync", "gestao/sync"].includes(path)))
  ) {
    const result =
      response.status >= 400
        ? await response
            .clone()
            .json()
            .catch(() => null)
        : null;
    try {
      await recordDiagnostic(await database(), {
        requestId: context.requestId,
        ...(context.actor ? { actor: context.actor } : {}),
        ...(operationId ? { operationId } : {}),
        origin: "api",
        event: "api.response",
        level: response.status >= 500 ? "error" : response.status >= 400 ? "warn" : "info",
        details: {
          path,
          method: req.method,
          status: response.status,
          elapsedMs: Date.now() - started,
          error: typeof result?.error === "string" ? result.error : undefined,
          ...info,
        },
      });
    } catch {
      console.warn("cd_diagnostic_unavailable");
    }
  }
  return response;
}
async function routePwa(req: Request, context: DiagnosticContext): Promise<Response> {
  const headers = new Headers();
  try {
    checkMutation(req);
    const path = new URL(req.url).pathname.replace(/^\/api\/pwa\/?/, "");
    if (path === "print-bridge/pair" && req.method === "POST") {
      const x = z
        .object({
          id: uuid,
          name: z.string().trim().min(2).max(100),
          code: z.string().regex(/^[0-9]{6}$/),
          tokenHash: z.string().regex(/^[a-f0-9]{64}$/),
        })
        .parse(await body(req));
      const db = await database();
      const existing = await db
        .from("cd_impressoras")
        .select("id,nome,token_hash,ativa")
        .eq("id", x.id)
        .maybeSingle();
      if (existing.error) throw new ApiError(503, "Não foi possível iniciar o cadastro.");
      if (existing.data && existing.data.token_hash !== x.tokenHash)
        throw new ApiError(409, "Este emissor já possui outra identidade.");
      const saved = existing.data?.ativa
        ? await db
            .from("cd_impressoras")
            .update({ ultimo_contato: new Date().toISOString() })
            .eq("id", x.id)
        : await db.from("cd_impressoras").upsert(
            {
              id: x.id,
              nome: x.name,
              token_hash: x.tokenHash,
              codigo_pareamento: x.code,
              ativa: false,
              ultimo_contato: new Date().toISOString(),
            },
            { onConflict: "id" },
          );
      if (saved.error)
        throw new ApiError(409, "Gere um novo código de cadastro e tente novamente.");
      return json({ active: existing.data?.ativa || false }, 200, headers);
    }
    if (path.startsWith("print-bridge/")) return await printBridge(req, path, headers);
    if (path === "login" && req.method === "POST") {
      const x = z
        .object({ email: z.string().trim().email().max(255), password: z.string().min(1).max(200) })
        .parse(await body(req));
      const db = await database();
      const cadastro = await db
        .from("equipe_operacao_cd")
        .select("user_id,ativo,perfil")
        .eq("email", x.email.toLowerCase())
        .eq("perfil", "separador")
        .maybeSingle();
      if (cadastro.error || !cadastro.data?.ativo)
        throw new ApiError(401, "Confira e-mail, senha e se seu acesso está ativo.");
      const conta = await db.auth.admin.getUserById(cadastro.data.user_id);
      const emailAuth = conta.data.user?.email;
      if (!emailAuth) throw new ApiError(401, "Confira e-mail, senha e se seu acesso está ativo.");
      const { data, error } = await authClient().auth.signInWithPassword({
        email: emailAuth,
        password: x.password,
      });
      if (error || !data.session)
        throw new ApiError(401, "Confira e-mail, senha e se seu acesso está ativo.");
      // Check membership before issuing cookies; service client is never mutated.
      const { data: p } = await db
        .from("equipe_operacao_cd")
        .select("ativo,perfil")
        .eq("user_id", data.user.id)
        .maybeSingle();
      if (!p?.ativo || p.perfil !== "separador")
        throw new ApiError(403, "Seu perfil não está habilitado para separação.");
      setCookies(req, headers, data.session.access_token, data.session.refresh_token);
      return json({ ok: true }, 200, headers);
    }
    if (path === "logout" && req.method === "POST") {
      const token = cookie(req, "ym_cd_access");
      if (token) await (await database()).auth.admin.signOut(token, "local").catch(() => null);
      setCookies(req, headers);
      return json({ ok: true }, 200, headers);
    }
    const isManager = path.startsWith("gestao/");
    const actor = isManager ? await manager(req) : await operator(req, headers);
    context.actor = actor.id;
    const db = await database();
    if (path === "diagnostics" && req.method === "POST") {
      const input = z
        .object({
          events: z
            .array(
              z.object({
                event: z.string().regex(/^[a-z_.]{1,60}$/),
                at: z.string().datetime(),
                message: z.string().max(1000).optional(),
                operationId: uuid.optional(),
                commandId: uuid.optional(),
                action: z.string().max(80).optional(),
                revision: z.number().int().min(0).optional(),
                status: z.number().int().min(0).max(599).optional(),
                requestId: uuid.optional(),
                pending: z.number().int().min(0).max(10000).optional(),
              }),
            )
            .max(20),
        })
        .parse(await body(req));
      const allowed = new Set<string>();
      for (const e of input.events) {
        if (e.operationId && !allowed.has(e.operationId)) {
          await getOperation(db, e.operationId, actor);
          allowed.add(e.operationId);
        }
        const { event, operationId, requestId, ...details } = e;
        const saved = await recordDiagnostic(db, {
          actor: actor.id,
          ...(operationId ? { operationId } : {}),
          ...(requestId ? { requestId } : {}),
          origin: "pwa",
          event,
          level: event.includes("error") || event.includes("blocked") ? "warn" : "info",
          details,
        });
        if (!saved)
          throw new ApiError(503, "Diagnósticos indisponíveis. Os registros serão reenviados.");
      }
      return json({ ok: true }, 200, headers);
    }
    if (path === "gestao/diagnostics" && req.method === "GET") {
      const params = new URL(req.url).searchParams;
      let q = db
        .from("cd_diagnosticos")
        .select("*")
        .order("criado_em", { ascending: false })
        .limit(200);
      if (params.has("operationId")) q = q.eq("operacao_id", uuid.parse(params.get("operationId")));
      const { data, error } = await q;
      if (error) throw new ApiError(503, "Não foi possível consultar os diagnósticos.");
      return json({ events: data }, 200, headers);
    }
    if (path === "me") return json({ user: actor }, 200, headers);
    if (path === "gestao/printers" && req.method === "GET") {
      const result = await db
        .from("cd_impressoras")
        .select("id,nome,codigo_pareamento,ativa,ultimo_contato,criado_em")
        .order("criado_em", { ascending: false });
      if (result.error) throw new ApiError(503, "Não foi possível consultar os emissores.");
      return json({ printers: result.data || [] }, 200, headers);
    }
    if (path === "gestao/printers/activate" && req.method === "POST") {
      const x = z
        .object({ code: z.string().regex(/^[0-9]{6}$/), name: z.string().trim().min(2).max(100) })
        .parse(await body(req));
      const result = await db
        .from("cd_impressoras")
        .update({ nome: x.name, ativa: true, codigo_pareamento: null })
        .eq("codigo_pareamento", x.code)
        .eq("ativa", false)
        .select("id")
        .maybeSingle();
      if (result.error || !result.data)
        throw new ApiError(404, "Código de cadastro inválido ou já utilizado.");
      return json({ ok: true }, 200, headers);
    }
    if (path === "gestao/printers/revoke" && req.method === "POST") {
      const x = z.object({ id: uuid }).parse(await body(req));
      const result = await db
        .from("cd_impressoras")
        .update({ ativa: false, codigo_pareamento: null })
        .eq("id", x.id);
      if (result.error) throw new ApiError(503, "Não foi possível revogar o emissor.");
      return json({ ok: true }, 200, headers);
    }
    if (path === "print" && req.method === "POST") {
      const x = z.object({ operationId: uuid, boxId: uuid }).parse(await body(req));
      const op = await getOperation(db, x.operationId, actor);
      const box = op.dados.boxes?.find((item) => item.id === x.boxId);
      if (!box || box.kind === "beverage" || box.status !== "closed" || box.provisional)
        throw new ApiError(409, "Feche e sincronize a caixa antes de imprimir.");
      const units = Object.values(box.items).reduce((sum, quantity) => sum + quantity, 0);
      const inserted = await db
        .from("cd_impressoes")
        .insert({
          operacao_id: op.id,
          caixa_id: box.id,
          codigo: box.code,
          local_nome: op.local_nome,
          unidades: units,
          zpl: renderBoxLabel(op.local_nome, box.code).zpl,
          solicitado_por: actor.id,
        })
        .select("id")
        .single();
      if (inserted.error || !inserted.data)
        throw new ApiError(503, "Não foi possível colocar a etiqueta na fila.");
      return json({ jobId: inserted.data.id }, 202, headers);
    }
    if (path === "print/status" && req.method === "GET") {
      const id = uuid.parse(new URL(req.url).searchParams.get("id"));
      const result = await db
        .from("cd_impressoes")
        .select("estado,erro,operacao_id")
        .eq("id", id)
        .maybeSingle();
      if (result.error || !result.data) throw new ApiError(404, "Impressão não encontrada.");
      await getOperation(db, result.data.operacao_id, actor);
      return json(
        { status: result.data.estado, error: result.data.erro || undefined },
        200,
        headers,
      );
    }
    if (path === "gestao/label" && req.method === "GET") {
      const params = new URL(req.url).searchParams;
      const op = await getOperation(db, uuid.parse(params.get("operationId")), actor);
      const box = op.dados.boxes?.find((b) => b.id === uuid.parse(params.get("boxId")));
      if (!box) throw new ApiError(404, "Caixa não encontrada.");
      if (box.kind === "beverage" || box.status !== "closed" || box.provisional)
        throw new ApiError(409, "Feche a caixa e confirme o código antes de emitir a etiqueta.");
      return json({ store: op.local_nome, operationId: op.id, box }, 200, headers);
    }
    if (path === "gestao/history-details" && req.method === "GET") {
      const op = await getOperation(
        db,
        uuid.parse(new URL(req.url).searchParams.get("operationId")),
        actor,
      );
      const originDb = db as unknown as import("@supabase/supabase-js").SupabaseClient;
      const [origin, cancellation] = await Promise.all([
        originDb
          .from("cd_picklist_criadores")
          .select("nome,criado_em")
          .eq("vm_id", op.vm_id)
          .maybeSingle(),
        originDb
          .from("cd_picklist_cancelamentos")
          .select("gestor_nome,motivo,confirmado_em")
          .eq("vm_id", op.vm_id)
          .eq("estado", "confirmado")
          .maybeSingle(),
      ]);
      if (origin.error) throw new ApiError(503, "Não foi possível consultar a criação do pedido.");
      if (cancellation.error) throw new ApiError(503, "Não foi possível consultar o cancelamento.");
      return json(
        {
          creator: origin.data?.nome || null,
          createdAt: origin.data?.criado_em || null,
          cancellation: cancellation.data,
        },
        200,
        headers,
      );
    }
    if (path === "gestao/history" && req.method === "GET") {
      const params = new URL(req.url).searchParams;
      const op = await getOperation(db, uuid.parse(params.get("operationId")), actor);
      const after = z.coerce
        .number()
        .int()
        .min(0)
        .parse(params.get("after") || 0);
      const { data: events, error } = await db
        .from("cd_eventos")
        .select("*")
        .eq("operacao_id", op.id)
        .gt("id", after)
        .order("id", { ascending: true })
        .limit(200);
      if (error) throw new ApiError(503, "Não foi possível carregar o histórico.");
      const ids = [
        ...new Set((events || []).map((e) => e.ator).filter((id): id is string => !!id)),
      ];
      const people = ids.length
        ? await db.from("equipe_operacao_cd").select("user_id,nome").in("user_id", ids)
        : { data: [], error: null };
      if (people.error) throw new ApiError(503, "Não foi possível consultar os responsáveis.");
      const names = new Map((people.data || []).map((p) => [p.user_id, p.nome]));
      const history = (events || []).map((e) => {
        const details =
          e.detalhes && typeof e.detalhes === "object" && !Array.isArray(e.detalhes)
            ? e.detalhes
            : {};
        return {
          id: String(e.id),
          at: e.criado_em,
          action: e.acao,
          label: actionLabel[e.acao] || "Operação atualizada",
          actor:
            e.ator === actor.id
              ? actor.name
              : names.get(e.ator || "") ||
                (e.acao.startsWith("motorista-") ? "Motorista" : "Gestão"),
          ...(typeof details["motivo"] === "string" ? { reason: details["motivo"] } : {}),
          ...(typeof details["revisao"] === "number" ? { revision: details["revisao"] } : {}),
        };
      });
      if (!after) {
        history.push({
          id: "import",
          at: op.criado_em,
          action: "import",
          label: op.simulacao ? "Pedido simulado criado no Logística" : "Demanda importada do VM",
          actor: "Gestão",
        });
        if (op.pronto_em)
          history.push({
            id: "vm-ready",
            at: op.pronto_em,
            action: "vm-ready",
            label: op.simulacao
              ? "Separação simulada concluída · estoque pronto"
              : "Separação confirmada no VM · estoque pronto",
            actor: op.simulacao ? "Logística" : "VMstock",
          });
      }
      return json(
        {
          events: history,
          nextCursor: events?.length === 200 ? events[events.length - 1]!.id : null,
        },
        200,
        headers,
      );
    }
    if (path === "device" && req.method === "GET") {
      const id = new URL(req.url).searchParams.get("id");
      if (!id) return json({ device: null }, 200, headers);
      uuid.parse(id);
      const { data } = await db
        .from("cd_dispositivos")
        .select("id,nome,ativo")
        .eq("id", id)
        .eq("ativo", true)
        .maybeSingle();
      return json({ device: data }, 200, headers);
    }
    if (path === "device" && req.method === "POST") {
      const x = z
        .object({ id: uuid, name: z.string().trim().min(2).max(100), code: z.string().max(8192) })
        .parse(await body(req));
      let token: string;
      try {
        token = activationToken(x.code);
      } catch (e) {
        throw new ApiError(400, (e as Error).message);
      }
      let result: Awaited<ReturnType<ReturnType<typeof vmstock>["login"]>>;
      try {
        result = await vmstock(token).login(x.name);
      } catch (e) {
        if (!(e instanceof VmError)) throw e;
        const detail =
          e.failure === "network"
            ? "O servidor não conseguiu conectar ao VMstock."
            : e.failure === "invalid-response"
              ? `O VMstock respondeu sem uma confirmação válida (HTTP ${e.status}).`
              : e.status === 401
                ? "O VMstock recusou este código de ativação (HTTP 401)."
                : e.status === 403
                  ? "O VMstock bloqueou o acesso do servidor (HTTP 403)."
                  : `O VMstock recusou a ativação (HTTP ${e.status}).`;
        throw new ApiError(
          502,
          detail + " A ativação não foi confirmada. Não reenviamos o cadastro automaticamente.",
        );
      }
      if (!result.operator?.id) throw new ApiError(409, "O VM não reconheceu a ativação.");
      const { error } = await db.rpc("cd_ativar_aparelho", {
        p_id: x.id,
        p_nome: x.name,
        p_token: token,
        p_ator: actor.id,
      });
      if (error)
        throw new ApiError(
          503,
          "O VM aceitou a ativação, mas o vínculo não foi salvo. Tente reconectar o aparelho.",
        );
      return json({ device: { id: x.id, nome: x.name, ativo: true } }, 200, headers);
    }
    if (path === "beverages" && req.method === "GET") {
      if (actor.role !== "separador") throw new ApiError(403, "Acesso exclusivo de separador.");
      const routeId = uuid.parse(new URL(req.url).searchParams.get("routeId"));
      const { routeBeverageSources } = await import("./route-beverages.server");
      try {
        const data = await routeBeverageSources(
          db as unknown as import("@supabase/supabase-js").SupabaseClient,
          routeId,
          actor.id,
        );
        const { beverageGroups } = await import("../../../shared/route-beverages");
        return json(
          {
            route: { id: routeId, title: data.route.title, date: data.route.date },
            groups: beverageGroups(data.sources),
            revisions: Object.fromEntries(data.sources.map((o) => [o.id, o.revision])),
          },
          200,
          headers,
        );
      } catch (e) {
        throw new ApiError(409, (e as Error).message);
      }
    }
    if (path === "beverages" && req.method === "POST") {
      if (actor.role !== "separador") throw new ApiError(403, "Acesso exclusivo de separador.");
      const input = z
        .object({
          routeId: uuid,
          device: uuid,
          commandId: uuid,
          revisions: z.record(uuid, z.number().int().nonnegative()),
          allocations: z
            .array(
              z.object({
                operationId: uuid,
                lineId: z.string().max(100),
                quantity: z.number().int().min(0).max(1000000),
              }),
            )
            .max(4000),
        })
        .parse(await body(req));
      await tokenFor(db, input.device);
      const { saveRouteBeverages } = await import("./route-beverages.server");
      try {
        await saveRouteBeverages(
          db as unknown as import("@supabase/supabase-js").SupabaseClient,
          input.routeId,
          actor,
          input.device,
          input.commandId,
          await fingerprint(input),
          input.revisions,
          input.allocations,
        );
      } catch (e) {
        throw new ApiError(409, (e as Error).message);
      }
      return json({ ok: true }, 200, headers);
    }
    if ((path === "operations" || path === "gestao/operations") && req.method === "GET") {
      const selectedDate = new URL(req.url).searchParams.get("date");
      if (selectedDate) z.string().date().parse(selectedDate);
      const ops = await list(db, actor, selectedDate || undefined);
      const beverageFeature =
        actor.role === "separador"
          ? await (db as unknown as import("@supabase/supabase-js").SupabaseClient)
              .from("cd_bebidas_lotes")
              .select("id")
              .limit(1)
          : { error: true };
      const { data: people } = await db.from("equipe_operacao_cd").select("user_id,nome");
      const names = Object.fromEntries((people || []).map((p) => [p.user_id, p.nome]));
      const removed = actor.manager
        ? { data: [], error: null }
        : await db.from("cd_simulacoes_removidas").select("operacao_id");
      if (removed.error)
        throw new ApiError(503, "Não foi possível conferir as simulações removidas.");
      return json(
        actor.manager
          ? {
              operations: ops.map((o) => ({
                ...o,
                original: undefined,
                dados: publicOperation(o, names),
              })),
              people,
            }
          : {
              removedSimulationIds: (removed.data || []).map((row) => row.operacao_id),
              state: {
                routeBeveragesAvailable: !beverageFeature.error,
                version: 1,
                picks: ops.filter((o) => !externalVmLabel(o)).map((o) => publicOperation(o, names)),
              },
            },
        200,
        headers,
      );
    }
    if (path === "gestao/truck-routes" && req.method === "GET") {
      const date = z.string().date().parse(new URL(req.url).searchParams.get("date"));
      return json({ routes: await truckRoutes(date) }, 200, headers);
    }
    if (path === "gestao/devices") {
      const { data, error } = await db
        .from("cd_dispositivos")
        .select("id,nome,ativo,criado_em")
        .order("criado_em", { ascending: false });
      if (error) throw new ApiError(503, "Falha ao carregar aparelhos.");
      return json({ devices: data, managerId: actor.id }, 200, headers);
    }
    if (path === "gestao/vm") {
      const id = uuid.parse(new URL(req.url).searchParams.get("device"));
      const vm = vmstock(await tokenFor(db, id));
      let demands;
      try {
        demands = await vm.list();
      } catch (e) {
        if (e instanceof VmError && e.status === 401)
          await db.from("cd_dispositivos").update({ ativo: false }).eq("id", id);
        throw e;
      }
      if (!Array.isArray(demands)) throw new ApiError(502, "Resposta VM inválida.");
      let open: typeof demands;
      try {
        open = openNativePicklists(demands);
      } catch (e) {
        throw new ApiError(
          502,
          e instanceof Error ? e.message : "Lista de picklists do VM inválida.",
        );
      }
      const simulationRows = await (db as unknown as import("@supabase/supabase-js").SupabaseClient)
        .from("cd_operacoes")
        .select("*")
        .eq("simulacao", true);
      if (simulationRows.error)
        throw new ApiError(503, "Não foi possível consultar as simulações.");
      const simulations = (simulationRows.data || []).filter(
        (o) =>
          !o.dados.recoveryOrigin &&
          o.etapa !== "abastecido" &&
          o.original.detail.status !== "cancelled",
      );
      const registered = open.length
        ? await db
            .from("cd_operacoes")
            .select("id,vm_id,liberada,revisao,etapa,data_rota,rota,rota_local_sessao")
            .in(
              "vm_id",
              open.map((p) => p.id),
            )
        : { data: [], error: null };
      if (registered.error)
        throw new ApiError(503, "Não foi possível consultar as liberações do Logística.");
      const imported = new Map((registered.data || []).map((o) => [o.vm_id, o]));
      const cancellations = open.length
        ? await db
            .from("cd_picklist_cancelamentos")
            .select("vm_id")
            .eq("estado", "confirmado")
            .in(
              "vm_id",
              open.map((p) => p.id),
            )
        : { data: [], error: null };
      if (cancellations.error)
        throw new ApiError(503, "Não foi possível conferir os cancelamentos.");
      const cancelled = new Set((cancellations.data || []).map((c) => c.vm_id));
      return json(
        {
          demands: [
            ...simulations.map((o) => ({
              ...o.original.detail,
              simulation: true,
              writeBlocked: false,
              separate_status: o.dados.status,
              operation: o,
            })),
            ...open
              .filter((p) => !cancelled.has(p.id))
              .map((p) => ({
                id: p.id,
                simulation: false,
                writeBlocked: !realVmLocation(p.location.id),
                location: p.location,
                supply_category: p.supply_category,
                routes: p.routes,
                created_at: p.created_at,
                separate_status: p.separate_status,
                operation: imported.get(p.id) || null,
              })),
          ],
        },
        200,
        headers,
      );
    }
    if (path === "gestao/vm-cancel" && req.method === "POST") {
      const x = z
        .object({ device: uuid, vmId: positive, reason: z.string().trim().min(5).max(1000) })
        .parse(await body(req));
      const simulated = await simulatedOrder(db as never, x.vmId);
      if (simulated) {
        const blocked = cancellationStageMessage(simulated.etapa);
        if (blocked) throw new ApiError(409, blocked);
        const r = await (db as unknown as import("@supabase/supabase-js").SupabaseClient).rpc(
          "cd_simulacao_cancelar",
          { p_op: simulated.id, p_actor: actor.id, p_motivo: x.reason },
        );
        if (r.error) throw new ApiError(409, r.error.message);
        return json({ status: "done", simulation: true, operationId: simulated.id }, 200, headers);
      }
      const vm = vmstock(await tokenFor(db, x.device));
      const outcome = await cancelVmPicklist(
        db as never,
        { vmId: x.vmId, reason: x.reason, actor },
        async () => {
          const [detail, lines] = await Promise.all([vm.detail(x.vmId), vm.lines(x.vmId)]);
          return { detail, lines };
        },
      );
      return json(outcome, 200, headers);
    }
    if (path === "gestao/vm-detail" && req.method === "GET") {
      const params = new URL(req.url).searchParams;
      const id = z.coerce.number().int().positive().parse(params.get("id"));
      const simulated = await simulatedOrder(db as never, id);
      if (simulated) return json({ ...simulated.original, simulation: true }, 200, headers);
      const vm = vmstock(await tokenFor(db, uuid.parse(params.get("device"))));
      const [detail, lines] = await Promise.all([vm.detail(id), vm.lines(id)]);
      if (detail.id !== id || !Array.isArray(lines))
        throw new ApiError(502, "Resposta da demanda VM inválida.");
      return json({ detail, lines }, 200, headers);
    }
    if (path === "gestao/demand-options" && req.method === "GET") {
      return json(
        await demandClient(
          process.env["VMPAY_TOKEN"] || "",
          fetch,
          integrationReference(req.headers.get("x-youmart-geral-token") || ""),
        ).options(),
        200,
        headers,
      );
    }
    if (path === "gestao/demand-location" && req.method === "GET") {
      const locationId = positive.parse(Number(new URL(req.url).searchParams.get("id")));
      return json(
        await demandClient(
          process.env["VMPAY_TOKEN"] || "",
          fetch,
          integrationReference(req.headers.get("x-youmart-geral-token") || ""),
        ).resolveLocation(locationId),
        200,
        headers,
      );
    }
    if (path === "gestao/demand-search" && req.method === "POST") {
      const x = z
        .object({
          items: z
            .array(
              z.object({
                locationId: positive,
                key: z.string().min(1).max(100).optional(),
                categoryId: positive,
                mode: z.enum(["par", "custom"]).optional(),
                installationId: positive.optional(),
              }),
            )
            .min(1)
            .max(50),
        })
        .parse(await body(req));
      const client = demandClient(
        process.env["VMPAY_TOKEN"] || "",
        fetch,
        integrationReference(req.headers.get("x-youmart-geral-token") || ""),
        (details) =>
          recordDiagnostic(db, {
            requestId: context.requestId,
            origin: "vm",
            event: "demand.search-failed",
            level: "error",
            details,
          }),
      );
      const result = await client.searchBatch(x.items);
      for (const resultItem of result.results) {
        const input = x.items.find(
          (i) => (i.key || `${i.locationId}-${i.categoryId}`) === resultItem.key,
        );
        if (input && resultItem.preview)
          resultItem.preview = await simulationPreview(
            db as never,
            input.locationId,
            resultItem.preview,
          );
      }
      return json(result, 200, headers);
    }
    if (path === "gestao/demand-preview" && req.method === "POST") {
      const x = z
        .object({
          machineId: positive,
          installationId: positive,
          categoryId: positive,
          mode: z.enum(["par", "custom"]).optional(),
          fresh: z.boolean().optional(),
        })
        .parse(await body(req));
      const client = demandClient(
        process.env["VMPAY_TOKEN"] || "",
        fetch,
        integrationReference(req.headers.get("x-youmart-geral-token") || ""),
      );
      const opts = await client.options();
      const installation = opts.installations.find(
        (i) => i.id === x.installationId && i.machineId === x.machineId,
      );
      if (!installation) throw new ApiError(409, "Instalação não encontrada.");
      return json(
        await simulationPreview(
          db as never,
          installation.locationId,
          await client.preview(
            x.machineId,
            x.installationId,
            x.categoryId,
            x.fresh || false,
            x.mode,
          ),
        ),
        200,
        headers,
      );
    }
    if (path === "gestao/demand-status" && req.method === "POST") {
      const x = z
        .object({
          machineId: positive,
          installationId: positive,
          categoryId: positive,
          requestId: uuid,
          routeSessionId: uuid.optional(),
        })
        .parse(await body(req));
      const previous = await (db as unknown as import("@supabase/supabase-js").SupabaseClient)
        .from("cd_operacoes")
        .select("id,vm_id,criado_por,rota_local_sessao")
        .eq("simulacao_request", x.requestId)
        .maybeSingle();
      if (previous.error) throw new ApiError(503, "Não foi possível consultar o resultado salvo.");
      if (previous.data) {
        if (previous.data.criado_por !== actor.id)
          throw new ApiError(403, "Pedido de outro gestor.");
        return json(
          {
            found: true,
            id: previous.data.vm_id,
            recovered: true,
            simulation: true,
            operationId: previous.data.id,
            routeLinked: !!x.routeSessionId && previous.data.rota_local_sessao === x.routeSessionId,
          },
          200,
          headers,
        );
      }
      // Read only: absence is not proof that an interrupted VM POST did not run.
      // Never call create/cancel from this recovery endpoint.
      const client = demandClient(
        process.env["VMPAY_TOKEN"] || "",
        fetch,
        integrationReference(req.headers.get("x-youmart-geral-token") || ""),
      );
      const found = await client.findRequest(x);
      if (!found) return json({ found: false }, 200, headers);
      const op = await db
        .from("cd_operacoes")
        .select("id,rota_local_sessao")
        .eq("vm_id", found.id)
        .maybeSingle();
      if (op.error)
        throw new ApiError(503, "Pedido encontrado, mas o vínculo local não pôde ser consultado.");
      return json(
        {
          ...found,
          found: true,
          operationId: op.data?.id,
          routeLinked: !!x.routeSessionId && op.data?.rota_local_sessao === x.routeSessionId,
        },
        200,
        headers,
      );
    }
    if (path === "gestao/demand-create" && req.method === "POST") {
      const x = z
        .object({
          machineId: positive,
          installationId: positive,
          categoryId: positive,
          mode: z.enum(["par", "custom"]).optional(),
          fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
          requestId: uuid,
          allowAdditional: z.boolean().optional(),
          routeSessionId: uuid.optional(),
          transportDate: z.string().date().optional(),
          device: uuid.optional(),
          lines: z
            .array(z.object({ id: positive, quantity: z.number().int().min(0).max(1000000) }))
            .min(1)
            .max(2000),
        })
        .parse(await body(req));
      const client = demandClient(
        process.env["VMPAY_TOKEN"] || "",
        fetch,
        integrationReference(req.headers.get("x-youmart-geral-token") || ""),
      );
      const options = await client.options();
      const installation = options.installations.find(
        (i) => i.id === x.installationId && i.machineId === x.machineId,
      );
      if (!installation) throw new ApiError(409, "Instalação não encontrada.");
      const previousSimulation = await (
        db as unknown as import("@supabase/supabase-js").SupabaseClient
      )
        .from("cd_operacoes")
        .select("id,vm_id,criado_por,local_id")
        .eq("simulacao_request", x.requestId)
        .maybeSingle();
      if (previousSimulation.error)
        throw new ApiError(503, "Não foi possível conferir o pedido anterior.");
      if (
        previousSimulation.data &&
        (previousSimulation.data.criado_por !== actor.id ||
          previousSimulation.data.local_id !== String(installation.locationId))
      )
        throw new ApiError(409, "Este identificador já pertence a outro pedido.");
      const simulation = !!previousSimulation.data || !realVmLocation(installation.locationId);
      if (x.routeSessionId) {
        try {
          if (!x.device || !x.transportDate)
            throw new ApiError(400, "Selecione o aparelho e a data de transporte.");
          const { validateDemandRoute } = await import("./demand-route.server");
          const options = await client.options();
          const installation = options.installations.find(
            (i) => i.id === x.installationId && i.machineId === x.machineId,
          );
          if (!installation) throw new ApiError(409, "Instalação não encontrada no VM.");
          if (!simulation) await tokenFor(db, x.device);
          await validateDemandRoute(db, x.routeSessionId, x.transportDate, installation.locationId);
        } catch (e) {
          // A prior VM write may have succeeded before a lost response. Recover
          // its stable request tag even if the route became unavailable meanwhile.
          const recovered = simulation ? null : await client.findRequest(x);
          if (recovered)
            return json(
              {
                ...recovered,
                routeLinked: false,
                routeError: e instanceof Error ? e.message : "Revise o vínculo com a rota.",
              },
              201,
              headers,
            );
          throw e;
        }
      }
      const created = previousSimulation.data
        ? {
            id: previousSimulation.data.vm_id,
            operationId: previousSimulation.data.id,
            recovered: true,
            simulation: true,
          }
        : simulation
          ? await createSimulation(
              db as never,
              x,
              await simulationPreview(
                db as never,
                installation.locationId,
                // Simulations can reuse validated catalog metadata. Preview
                // still reads the current planogram and live CD availability.
                await client.preview(x.machineId, x.installationId, x.categoryId, false, x.mode),
              ),
              installation,
              options.categories.find((c) => c.id === x.categoryId)?.name || "Mercadoria",
              actor,
            )
          : await client.create(x);
      // A recovered request may have been made by a different person. Do not
      // attribute old orders to whoever retries them, or to their separator.
      if (!created.recovered && !simulation) {
        const originDb = db as unknown as import("@supabase/supabase-js").SupabaseClient;
        const saved = await originDb.from("cd_picklist_criadores").upsert(
          {
            vm_id: created.id,
            request_id: x.requestId,
            ator: actor.id,
            nome: actor.name,
          },
          { onConflict: "vm_id", ignoreDuplicates: true },
        );
        if (saved.error)
          throw new ApiError(
            503,
            "Picklist criada no VM, mas não foi possível registrar o criador. Atualize para recuperar o pedido; não crie outro.",
          );
      }
      // Return the confirmed local row with the write acknowledgement so the UI
      // does not wait for another full VM report to display a newly created order.
      const createdResponse = async (payload: Record<string, unknown>) => {
        const read = await db
          .from("cd_operacoes")
          .select("*")
          .eq("vm_id", created.id)
          .maybeSingle();
        const op = read.error ? null : read.data;
        const detail = op?.original.detail as VmPick | undefined;
        const demand = op
          ? {
              id: op.vm_id,
              simulation: !!op.simulacao,
              writeBlocked: !op.simulacao && !realVmLocation(op.local_id),
              location: { id: Number(op.local_id), name: op.local_nome },
              supply_category: detail?.supply_category,
              created_at: op.criado_em,
              separate_status: op.dados.status,
              operation: {
                id: op.id,
                liberada: op.liberada,
                revisao: op.revisao,
                etapa: op.etapa,
                data_rota: op.data_rota,
                rota: op.rota,
                rota_local_sessao: op.rota_local_sessao,
              },
            }
          : !simulation && !created.recovered
            ? {
                id: created.id,
                simulation: false,
                writeBlocked: !realVmLocation(installation.locationId),
                location: { id: installation.locationId, name: installation.name },
                supply_category: {
                  id: x.categoryId,
                  name: options.categories.find((c) => c.id === x.categoryId)?.name || "Mercadoria",
                },
                created_at: new Date().toISOString(),
                separate_status: "pending",
                operation: null,
              }
            : null;
        return json({ ...payload, ...(demand ? { demand } : {}) }, 201, headers);
      };
      if (x.routeSessionId && x.device && x.transportDate) {
        try {
          const { linkDemandRoute } = await import("./demand-route.server");
          const operationId = await linkDemandRoute(
            db,
            created.id,
            x.routeSessionId,
            x.transportDate,
            x.device,
            actor.id,
          );
          return createdResponse({ ...created, operationId, routeLinked: true });
        } catch (e) {
          return createdResponse({
            ...created,
            routeLinked: false,
            routeError:
              e instanceof Error ? e.message : "Picklist criada; vínculo com a rota pendente.",
          });
        }
      }
      return createdResponse(created);
    }
    if (path === "gestao/demand-route" && req.method === "POST") {
      const x = z
        .object({
          vmId: positive,
          routeSessionId: uuid,
          transportDate: z.string().date(),
          device: uuid,
        })
        .parse(await body(req));
      const { linkDemandRoute } = await import("./demand-route.server");
      const operationId = await linkDemandRoute(
        db,
        x.vmId,
        x.routeSessionId,
        x.transportDate,
        x.device,
        actor.id,
      );
      return json({ operationId, routeLinked: true }, 200, headers);
    }
    if (path === "gestao/import" && req.method === "POST") {
      const x = z
        .object({
          device: uuid,
          vmId: positive,
          date: z.string().date(),
          route: z.string().trim().max(100),
        })
        .parse(await body(req));
      const simulated = await simulatedOrder(db as never, x.vmId);
      if (simulated) return json({ id: simulated.id, simulation: true }, 200, headers);
      const vm = vmstock(await tokenFor(db, x.device));
      if ((await publicPicklistState(x.vmId, process.env["VMPAY_TOKEN"] || "")) !== "open")
        throw new ApiError(
          409,
          "Esta picklist não está aberta no VM. Atualize a lista de pedidos.",
        );
      const [detail, lines] = await Promise.all([vm.detail(x.vmId), vm.lines(x.vmId)]);
      assertVmWrite(detail.location.id);
      let pick: Pick;
      if (detail.id !== x.vmId)
        throw new ApiError(502, "O VM retornou uma demanda diferente da solicitada.");
      try {
        pick = importDemand(detail, lines);
      } catch (e) {
        throw new ApiError(409, (e as Error).message);
      }
      const { data: preferences, error: preferenceError } = await db
        .from("cd_produto_envio")
        .select("produto_id,via,unidades")
        .in(
          "produto_id",
          lines.map((l) => l.good.id),
        );
      if (preferenceError)
        throw new ApiError(503, "Nao foi possivel consultar as preferencias de envio.");
      if (preferences?.length) {
        const preferenceMap = new Map(preferences.map((p) => [p.produto_id, p]));
        pick = configurePacks(
          pick,
          lines,
          lines
            .filter((l) => l.quantity > 0)
            .map((l) => {
              const saved = preferenceMap.get(l.good.id);
              const units = saved?.unidades || 1;
              return {
                lineId: String(l.id),
                via: saved?.via || "box",
                unitsPerPack: units,
                count: Math.ceil(l.quantity / units),
                ready: false,
                responsible: "",
              };
            }),
        );
      }
      const resolvedRoute = routeForLocation(await truckRoutes(x.date), detail.location.id);
      pick = { ...pick, route: resolvedRoute };
      const { data, error } = await db
        .from("cd_operacoes")
        .insert({
          vm_id: x.vmId,
          local_id: String(pick.storeId),
          local_nome: pick.store,
          data_rota: x.date,
          rota: resolvedRoute,
          dados: pick,
          original: { detail, lines },
          criado_por: actor.id,
        })
        .select("id")
        .single();
      if (error)
        throw new ApiError(
          409,
          error.code === "23505"
            ? "Esta demanda já foi importada."
            : "Não foi possível importar a demanda.",
        );
      return json({ id: data.id }, 200, headers);
    }
    if (path === "gestao/adjust-stage" && req.method === "POST") {
      if (!actor.manager) throw new ApiError(403, "Apenas a gestão pode corrigir etapas.");
      const raw = await body(req);
      const input = z
        .object({
          operationId: uuid,
          commandId: uuid,
          revision: z.number().int().min(0),
          target: z.enum([
            "estoque_pronto",
            "coletado",
            "transito",
            "entregue",
            "conferindo",
            "supply",
          ]),
          reason: z.string().trim().min(5).max(500),
          routeId: uuid.nullable().optional(),
        })
        .parse(raw);
      const op = await getOperation(db, input.operationId, actor);
      const hash = await fingerprint(raw);
      const receipt = await db
        .from("cd_comandos")
        .select("operacao_id,ator,hash")
        .eq("id", input.commandId)
        .maybeSingle();
      if (receipt.error) throw new ApiError(503, "Não foi possível conferir o comando anterior.");
      if (receipt.data) {
        if (
          receipt.data.operacao_id !== op.id ||
          receipt.data.ator !== actor.id ||
          receipt.data.hash !== hash
        )
          throw new ApiError(409, "Identificador já utilizado.");
        return json({ pick: publicOperation(op) }, 200, headers);
      }
      await assertActiveVm(db, op);
      if (input.target === "supply" && !op.simulacao) assertVmWrite(op.local_id);
      const result =
        input.target === "supply"
          ? await db.rpc("cd_gestao_abastecer_simulacao", {
              p_op: op.id,
              p_cmd: input.commandId,
              p_hash: hash,
              p_revisao: input.revision,
              p_ator: actor.id,
              p_nome: actor.name,
              p_motivo: input.reason,
            })
          : await db.rpc("cd_gestao_etapa", {
              p_op: op.id,
              p_cmd: input.commandId,
              p_hash: hash,
              p_revisao: input.revision,
              p_ator: actor.id,
              p_etapa: input.target,
              p_motivo: input.reason,
              // A função SQL aceita null (sem rota); o tipo gerado não reflete isso.
              p_rota: (input.routeId || null) as unknown as string,
            });
      if (result.error) throw databaseError(result.error.code, result.error.message);
      return json({ pick: publicOperation(result.data as Operation) }, 200, headers);
    }
    if ((path === "command" || path === "gestao/command") && req.method === "POST") {
      const raw = await body(req);
      const base = z
        .object({
          operationId: uuid,
          commandId: uuid,
          revision: z.number().int().min(0),
          device: uuid.optional(),
          action: z.string(),
          command: z.unknown().optional(),
          reason: z.string().trim().max(500).optional(),
        })
        .parse(raw);
      const op = await getOperation(db, base.operationId, actor);
      let next = structuredClone(op.dados);
      let released: boolean | undefined;
      let owner: string | null = op.responsavel;
      const hash = await fingerprint(raw);
      const { data: receipt, error: receiptError } = await db
        .from("cd_comandos")
        .select("operacao_id,ator,hash")
        .eq("id", base.commandId)
        .maybeSingle();
      if (receiptError) throw new ApiError(503, "Não foi possível conferir o comando anterior.");
      if (receipt) {
        if (receipt.operacao_id !== op.id || receipt.ator !== actor.id || receipt.hash !== hash)
          throw new ApiError(409, "Identificador de comando já utilizado.");
        return json({ pick: publicOperation(op) }, 200, headers);
      }
      await assertActiveVm(db, op);
      const transportAction = ["iniciar-transito", "entregar"].includes(base.action);
      const replenishmentAction = ["iniciar-conferencia", "concluir-abastecimento"].includes(
        base.action,
      );
      if (
        ["coletado", "transito", "entregue", "conferindo", "abastecido"].includes(op.etapa) &&
        !transportAction &&
        !replenishmentAction
      )
        throw new ApiError(409, "A mercadoria já saiu do fluxo de separação.");
      if (!actor.manager) {
        if (!base.device) throw new ApiError(409, "Ative o aparelho.");
        await tokenFor(db, base.device);
        if (op.sync.status === "conflict")
          throw new ApiError(409, "A gestão precisa revisar o conflito com o VM.");
        const cmd = commandSchema.parse(base.command) as Command;
        if (cmd.type !== base.action) throw new ApiError(400, "Comando inválido.");
        if (op.sync.vmState === "separated" && cmd.type !== "finish")
          throw new ApiError(409, "A separação já foi concluída no VM.");
        try {
          next = operatorCommand(next, cmd, actor);
        } catch (e) {
          throw new ApiError(409, (e as Error).message);
        }
      } else {
        if (
          op.sync.finishIntent &&
          ["packs", "pack-ready", "reabrir", "transferir"].includes(base.action)
        )
          throw new ApiError(
            409,
            "Consulte a sincronização do VM antes de revisar uma finalização pendente.",
          );
        if (base.action === "liberar") {
          if (next.status !== "pending") throw new ApiError(409, "Demanda já iniciada.");
          released = z.boolean().parse(raw.released);
        } else if (base.action === "packs") {
          const plan = z
            .array(
              z.object({
                lineId: z.string(),
                via: z.enum(["box", "pack"]),
                unitsPerPack: z.number().int(),
                count: z.number().int(),
                ready: z.boolean(),
                responsible: z.string().max(100),
                remember: z.boolean().optional(),
              }),
            )
            .max(2000)
            .parse(raw.plan);
          if (op.liberada) throw new ApiError(409, "Defina o plano antes de liberar a demanda.");
          try {
            next = configurePacks(next, op.original.lines, plan);
            Object.assign(next, {
              _preferences: plan
                .filter((p) => p.remember)
                .map((p) => ({
                  productId: op.original.lines.find((l) => String(l.id) === p.lineId)!.good.id,
                  via: p.via,
                  units: Math.max(1, p.unitsPerPack),
                })),
            });
          } catch (e) {
            throw new ApiError(409, (e as Error).message);
          }
        } else if (base.action === "pack-ready") {
          const x = z
            .object({
              lineId: z.string(),
              count: z.number().int().min(0).max(10000),
              unitsPerPack: z.number().int().min(1).max(10000),
              responsible: z.string().trim().min(2).max(100),
              ready: z.boolean(),
            })
            .parse(raw);
          const p = next.packs?.find((p) => p.lineId === x.lineId);
          if (!p) throw new ApiError(404, "Pack não encontrado.");
          Object.assign(p, {
            count: x.count,
            unitsPerPack: x.unitsPerPack,
            responsible: x.responsible,
            ready: x.ready,
            quantity: x.count * x.unitsPerPack,
          });
          if (op.sync.vmState === "separated")
            throw new ApiError(409, "Separação concluída no VM; revisão requer conciliação.");
        } else if (base.action === "concluir-packs") {
          if (next.products.length || !next.packs?.length || !next.packs.every((p) => p.ready))
            throw new ApiError(409, "Conclua todos os packs primeiro.");
          next.status = "separated";
          next.finishedAt = new Date().toISOString();
        } else if (base.action === "transferir") {
          if (!base.reason || base.reason.length < 5)
            throw new ApiError(400, "Informe o motivo da transferência.");
          owner = null;
          next.reviewReason = base.reason;
        } else if (base.action === "coletar") {
          if (op.etapa !== "estoque_pronto" || op.sync.vmState !== "separated")
            throw new ApiError(409, "Aguarde a confirmação da separação no VM.");
        } else if (base.action === "iniciar-transito") {
          if (op.etapa !== "coletado")
            throw new ApiError(409, "Registre a coleta antes de iniciar o trânsito.");
        } else if (base.action === "entregar") {
          if (op.etapa !== "transito")
            throw new ApiError(409, "A mercadoria precisa estar em trânsito antes da entrega.");
        } else if (base.action === "iniciar-conferencia") {
          if (op.etapa !== "entregue")
            throw new ApiError(409, "Aguarde a entrega da mercadoria à loja.");
          next.storeCheck = {
            entries: next.storeCheck?.entries || {},
            startedAt: next.storeCheck?.startedAt || new Date().toISOString(),
            checkedBy: actor.name,
          };
        } else if (base.action === "concluir-abastecimento") {
          if (op.etapa !== "conferindo")
            throw new ApiError(409, "Inicie a conferência antes de concluir o abastecimento.");
          const entries = z
            .record(z.string(), z.number().int().min(0).max(100000))
            .parse(raw.entries);
          const lineIds = [
            ...next.products.map((p) => p.id),
            ...(next.packs || []).map((p) => p.lineId),
          ];
          if (lineIds.some((id) => entries[id] === undefined))
            throw new ApiError(400, "Confira todos os produtos antes de concluir.");
          next.storeCheck = {
            entries,
            startedAt: next.storeCheck?.startedAt || new Date().toISOString(),
            finishedAt: new Date().toISOString(),
            checkedBy: actor.name,
          };
        } else if (base.action === "reabrir") {
          if (op.sync.vmState === "separated")
            throw new ApiError(
              409,
              "Esta separação já foi finalizada no VM. A revisão precisa ser conciliada no VM antes de reabrir.",
            );
          if (!base.reason || base.reason.length < 5)
            throw new ApiError(400, "Informe o motivo da revisão.");
          const box = next.boxes?.find((b) => b.id === raw.boxId);
          if (!box || next.boxes?.some((b) => b.status === "open"))
            throw new ApiError(409, "Escolha uma caixa fechada e conclua a caixa aberta.");
          box.status = "open";
          delete box.closedAt;
          delete box.closedBy;
          delete box.closedById;
          next.status = "in_separation";
          next.reviewReason = base.reason;
        } else throw new ApiError(400, "Ação não reconhecida.");
      }
      if (transportAction) {
        if (!actor.manager) throw new ApiError(403, "Apenas a gestão pode avançar o transporte.");
        const { data, error } = await db.rpc("cd_avancar_transporte", {
          p_op: op.id,
          p_cmd: base.commandId,
          p_hash: hash,
          p_revisao: base.revision,
          p_ator: actor.id,
          p_acao: base.action,
        });
        if (error) throw databaseError(error.code, error.message);
        return json({ pick: publicOperation(data as Operation) }, 200, headers);
      }
      if (replenishmentAction) {
        if (!actor.manager)
          throw new ApiError(403, "Apenas a gestão pode avançar o abastecimento.");
        const { data, error } = await db.rpc("cd_avancar_abastecimento", {
          p_op: op.id,
          p_cmd: base.commandId,
          p_hash: hash,
          p_revisao: base.revision,
          p_ator: actor.id,
          p_acao: base.action,
          p_dados: next,
        });
        if (error) throw databaseError(error.code, error.message);
        return json({ pick: publicOperation(data as Operation) }, 200, headers);
      }
      const { data, error } = await db.rpc("cd_gravar", {
        p_op: op.id,
        p_cmd: base.commandId,
        p_hash: hash,
        p_revisao: base.revision,
        p_ator: actor.id,
        p_aparelho: base.device || null,
        p_gestor: actor.manager,
        p_acao: base.action,
        p_dados: next,
        p_liberada: released ?? null,
        p_responsavel: owner,
        p_motivo: base.reason || null,
      });
      if (error) throw databaseError(error.code, error.message);
      return json({ pick: publicOperation(data as Operation) }, 200, headers);
    }
    if (path === "heartbeat" && req.method === "POST") {
      const x = z.object({ operationId: uuid, device: uuid }).parse(await body(req));
      const op = await getOperation(db, x.operationId, actor);
      if (op.responsavel !== actor.id || op.aparelho !== x.device)
        throw new ApiError(409, "A demanda está em outro aparelho.");
      const until = new Date(Date.now() + 180000).toISOString();
      const renewed = await db
        .from("cd_operacoes")
        .update({ posse_ate: until })
        .eq("id", op.id)
        .eq("responsavel", actor.id)
        .eq("aparelho", x.device);
      if (renewed.error) throw new ApiError(503, "Nao foi possivel renovar a posse.");
      return json({ until }, 200, headers);
    }
    if ((path === "sync" || path === "gestao/sync") && req.method === "POST") {
      const x = z.object({ operationId: uuid, device: uuid }).parse(await body(req));
      const op = await getOperation(db, x.operationId, actor);
      await assertActiveVm(db, op);
      if (!actor.manager && (op.responsavel !== actor.id || op.aparelho !== x.device))
        throw new ApiError(409, "Sincronização permitida apenas no aparelho responsável.");
      return json(
        {
          pick: publicOperation(
            await synchronize(
              db,
              op,
              op.simulacao ? "" : await tokenFor(db, x.device),
              vmstock,
              context.requestId,
            ),
          ),
        },
        200,
        headers,
      );
    }
    if (path === "events" || path === "gestao/events") {
      let stopped = false;
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          let previous = "";
          const start = Date.now();
          try {
            while (!stopped && !req.signal.aborted && Date.now() - start < 20000) {
              if (!actor.manager) {
                const { data: p } = await db
                  .from("equipe_operacao_cd")
                  .select("ativo")
                  .eq("user_id", actor.id)
                  .maybeSingle();
                if (!p?.ativo) break;
              }
              const ops = await list(db, actor);
              const key = JSON.stringify(
                ops.map((o) => [o.id, o.revisao, o.atualizado_em, o.sync.status]),
              );
              if (key !== previous) {
                controller.enqueue(encoder.encode("event: changed\ndata: {}\n\n"));
                previous = key;
              } else controller.enqueue(encoder.encode(": heartbeat\n\n"));
              await new Promise((r) => setTimeout(r, 2000));
            }
          } catch {
            // The browser reconnects the stream; no state is written by this watcher.
          } finally {
            if (!stopped) controller.close();
          }
        },
        cancel() {
          stopped = true;
        },
      });
      headers.set("Content-Type", "text/event-stream");
      headers.set("Cache-Control", "no-store");
      headers.set("X-Accel-Buffering", "no");
      return new Response(stream, { headers });
    }
    throw new ApiError(404, "Rota não encontrada.");
  } catch (e) {
    if (e instanceof z.ZodError)
      return json({ error: e.issues[0]?.message || "Dados inválidos." }, 400, headers);
    if (e instanceof ApiError)
      return json({ error: e.message, ...(e.code ? { code: e.code } : {}) }, e.status, headers);
    if (e instanceof VmCancellationError) return json({ error: e.message }, 409, headers);
    if (e instanceof DemandError)
      return json(
        { error: e.message, ...(e.preview ? { preview: e.preview } : {}) },
        e.status,
        headers,
      );
    if (e instanceof VmError)
      return json({ error: e.message }, e.status === 401 ? 409 : 502, headers);
    return json(
      { error: "Não foi possível processar a solicitação. Seu rascunho foi preservado." },
      503,
      headers,
    );
  }
}
