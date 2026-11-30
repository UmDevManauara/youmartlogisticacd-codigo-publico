import { z } from "zod";
import { cleaningReady, cleaningManifest, missingCleaningTasks } from "./supply-cleaning";
import {
  cleaningPhotoInput,
  cleaningPhotos,
  saveCleaningPhoto,
  requireCleaning,
} from "./supply-cleaning.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { operationalDb, localAuthClient } from "./local-operation.server";
import { localDate } from "./driver-contract";
import { monday } from "./weekly-routes-contract";
import { boxProducts, normalizedBoxCode, type SupplyBox } from "./abastecimento-contract";
import { applySupply } from "./abastecimento-vm.server";
import { realVmLocation } from "./cd/vm-write-policy";
import { safeDiagnosticText, recordDiagnostic } from "./cd/diagnostics.server";
import type { CDClient } from "./cd/schema";

class SupplyError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const cookie = (req: Request, name: string) =>
  req.headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(name + "="))
    ?.slice(name.length + 1) || "";
function cookies(req: Request, headers: Headers, access = "", refresh = "") {
  for (const [name, value, age] of [
    ["access", access, 3600],
    ["refresh", refresh, 2592000],
  ] as const)
    headers.append(
      "Set-Cookie",
      `ym_supply_${name}=${value}; Path=/api/abastecimento; HttpOnly; SameSite=Strict; Max-Age=${value ? age : 0}${new URL(req.url).protocol === "https:" ? "; Secure" : ""}`,
    );
}
async function member(db: SupabaseClient, id: string) {
  const r = await db
    .from("equipe_operacao_cd")
    .select("user_id,nome")
    .eq("user_id", id)
    .eq("perfil", "repositor")
    .eq("ativo", true)
    .maybeSingle();
  if (r.error || !r.data)
    throw new SupplyError(403, "Acesso de repositor inativo. Solicite revisão à gestão.");
  return { id: r.data.user_id as string, name: r.data.nome as string };
}
async function allowed(db: SupabaseClient, id: string, storeId: string) {
  const r = await db.rpc("cd_abastecimento_autorizado", { p_user: id, p_local: storeId });
  if (r.error) throw new SupplyError(503, "Não foi possível conferir sua rota.");
  if (!r.data) throw new SupplyError(403, "Esta loja não pertence ao seu abastecimento de hoje.");
}
async function storeSnapshot(db: SupabaseClient, userId: string, storeId: string) {
  await allowed(db, userId, storeId);
  const local = await db
    .from("cd_locais")
    .select("id,nome,vm_location_id,endereco_completo")
    .eq("id", storeId)
    .single();
  if (local.error) throw new SupplyError(404, "Loja não encontrada.");
  const r = await db
    .from("cd_operacoes")
    .select("id,vm_id,teste,simulacao,etapa,dados,data_rota")
    .eq("teste", false)
    .eq("local_id", String(local.data.vm_location_id))
    .in("etapa", [
      "estoque_pronto",
      "coletado",
      "transito",
      "entregue",
      "conferindo",
      "abastecido",
    ]);
  if (r.error) throw new SupplyError(503, "Não foi possível consultar a mercadoria.");
  const ids = (r.data || []).map((o) => o.id);
  const [checks, items, loads, jobs, states, receipts, extrasMeta] = ids.length
    ? await Promise.all([
        db
          .from("cd_abastecimento_caixas")
          .select("operacao_id,codigo,revisao,manifesto,diferencas,confirmado_em")
          .in("operacao_id", ids),
        db
          .from("cd_abastecimento_itens")
          .select("operacao_id,codigo,confirmado_em")
          .in("operacao_id", ids),
        db.from("cd_motorista_cargas").select("operacao_id,entregues").in("operacao_id", ids),
        db.from("cd_abastecimento_vm").select("operacao_id,estado,erro").in("operacao_id", ids),
        db.from("cd_vm_estados").select("operacao_id,status").in("operacao_id", ids),
        db
          .from("cd_abastecimento_recebimentos")
          .select("operacao_id,codigo,manifesto")
          .in("operacao_id", ids),
        db
          .from("cd_abastecimento_extras")
          .select("operacao_id,codigo,aceito")
          .in("operacao_id", ids),
      ])
    : Array.from({ length: 7 }, () => ({ data: [], error: null }));
  if ([checks, loads, jobs, states, receipts, items, extrasMeta].some((q) => q!.error))
    throw new SupplyError(503, "Não foi possível conferir os registros de caixas.");
  const operations = (r.data || [])
    .filter(
      (o) => o.data_rota <= localDate() || receipts!.data?.some((r) => r.operacao_id === o.id),
    )
    .filter((o) => o.simulacao || realVmLocation(String(local.data.vm_location_id)))
    .filter(
      (o) =>
        !states!.data?.some(
          (s) => s.operacao_id === o.id && ["applied", "cancelled", "missing"].includes(s.status),
        ) ||
        jobs!.data?.some(
          (j) => j.operacao_id === o.id && ["enviando", "incerto", "confirmado"].includes(j.estado),
        ),
    )
    .map((o) => {
      const load = loads!.data?.find((l) => l.operacao_id === o.id);
      const ready = ["entregue", "conferindo", "abastecido"].includes(o.etapa);
      const boxes = ((o.dados.boxes || []) as SupplyBox[])
        .filter((b) => b.status === "closed" && !b.provisional)
        .map((b) => {
          const delivered = ready && (!load || load.entregues.includes(b.code));
          const check = checks!.data?.find(
            (c) =>
              c.operacao_id === o.id &&
              c.codigo === b.code &&
              JSON.stringify(c.manifesto) === JSON.stringify(b),
          );
          return {
            code: b.code,
            kind: b.kind || "box",
            name: b.productName || b.code,
            checkedAt: check?.confirmado_em || null,
            checkRevision: check?.revisao || 0,
            delivered,
            received: !!receipts!.data?.some(
              (r) =>
                r.operacao_id === o.id &&
                r.codigo === b.code &&
                JSON.stringify(r.manifesto) === JSON.stringify(b),
            ),
            checked:
              !!check &&
              !items!.data?.some(
                (i) =>
                  i.operacao_id === o.id &&
                  i.codigo === b.code &&
                  i.confirmado_em > check.confirmado_em,
              ) &&
              !extrasMeta!.data?.some(
                (e) => e.operacao_id === o.id && e.codigo === b.code && !e.aceito,
              ),
            differences: !!check && Object.keys(check.diferencas).length > 0,
          };
        });
      const job = jobs!.data?.find((j) => j.operacao_id === o.id);
      return {
        id: o.id,
        vmId: o.vm_id,
        simulation: !!o.simulacao,
        plannedDate: o.data_rota,
        stage: o.etapa,
        boxes,
        job: job ? { state: job.estado, error: job.erro } : null,
        unlabelled: (o.dados.packs || []).some((p: { quantity: number }) => p.quantity > 0),
      };
    });
  return { id: storeId, name: local.data.nome, address: local.data.endereco_completo, operations };
}
export async function handleSupply(req: Request) {
  const started = Date.now();
  const resource = new URL(req.url).pathname.replace("/api/abastecimento/", "");
  const requestId = z.string().uuid().safeParse(req.headers.get("x-ym-request-id"));
  const diagnosticId = requestId.success ? requestId.data : crypto.randomUUID();
  let diagnosticDb: SupabaseClient | null = null,
    actorId: string | undefined;
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  headers.set("x-ym-request-id", diagnosticId);
  const respond = async (body: unknown, status = 200) => {
    if (
      diagnosticDb &&
      actorId &&
      resource !== "diagnostics" &&
      (status >= 400 ||
        ["catalog", "product", "product-count", "check", "scan", "finish", "incident"].includes(
          resource,
        ))
    )
      await recordDiagnostic(diagnosticDb as unknown as CDClient, {
        requestId: diagnosticId,
        actor: actorId,
        origin: "api",
        event: "supply.api." + resource,
        level: status >= 400 ? "error" : "info",
        details: {
          status,
          elapsedMs: Date.now() - started,
          message:
            status >= 400 ? String((body as { error?: string })?.error || "Falha") : undefined,
        },
      });
    return new Response(JSON.stringify(body), { status, headers });
  };
  try {
    const url = new URL(req.url),
      path = url.pathname.replace("/api/abastecimento/", "");
    if (
      req.method === "POST" &&
      (req.headers.get("x-ym-supply") !== "1" ||
        (req.headers.get("origin") && req.headers.get("origin") !== url.origin))
    )
      throw new SupplyError(403, "Origem inválida.");
    const db = await operationalDb();
    diagnosticDb = db;
    if (path === "login" && req.method === "POST") {
      const input = z
        .object({
          email: z.string().trim().toLowerCase().email().max(255),
          password: z.string().min(1).max(200),
        })
        .parse(await req.json());
      const account = await db
        .from("equipe_operacao_cd")
        .select("user_id")
        .eq("email", input.email)
        .eq("perfil", "repositor")
        .eq("ativo", true)
        .maybeSingle();
      if (account.error || !account.data)
        throw new SupplyError(401, "Confira seu e-mail, senha e acesso de repositor.");
      const authUser = await db.auth.admin.getUserById(account.data.user_id);
      if (!authUser.data.user?.email) throw new SupplyError(401, "Acesso inválido.");
      const signed = await localAuthClient().auth.signInWithPassword({
        email: authUser.data.user.email,
        password: input.password,
      });
      if (signed.error || !signed.data.session || signed.data.user?.id !== account.data.user_id)
        throw new SupplyError(401, "E-mail ou senha inválidos.");
      const user = await member(db, account.data.user_id);
      cookies(req, headers, signed.data.session.access_token, signed.data.session.refresh_token);
      return respond({ user });
    }
    let token = cookie(req, "ym_supply_access");
    const refresh = cookie(req, "ym_supply_refresh");
    let auth = token ? await localAuthClient().auth.getUser(token) : null;
    if (!auth?.data.user && refresh) {
      const renewed = await localAuthClient().auth.refreshSession({ refresh_token: refresh });
      if (renewed.data.session) {
        token = renewed.data.session.access_token;
        cookies(req, headers, token, renewed.data.session.refresh_token);
        auth = await localAuthClient().auth.getUser(token);
      }
    }
    if (!auth?.data.user) throw new SupplyError(401, "Entre com seu acesso de repositor.");
    const user = await member(db, auth.data.user.id);
    actorId = user.id;
    if (path === "diagnostics" && req.method === "POST") {
      if (Number(req.headers.get("content-length") || 0) > 64000)
        throw new SupplyError(413, "Diagnóstico excedeu o tamanho permitido.");
      const raw = await req.text();
      if (raw.length > 64000)
        throw new SupplyError(413, "Diagnóstico excedeu o tamanho permitido.");
      const { saveSupplyDiagnostics } = await import("./supply-diagnostics.server");
      return respond(await saveSupplyDiagnostics(db, user.id, JSON.parse(raw)));
    }
    if (path === "logout" && req.method === "POST") {
      await db.auth.admin.signOut(token, "local").catch(() => null);
      cookies(req, headers);
      return respond({ ok: true });
    }
    if (path === "today" && req.method === "GET") {
      const date = localDate(),
        day = new Date(date + "T12:00:00Z").getUTCDay();
      const plans = await db
        .from("cd_weekly_routes")
        .select("id")
        .eq("tipo", "repositor")
        .eq("responsavel_id", user.id)
        .eq("semana_inicio", monday(date));
      if (plans.error) throw Error("Não foi possível consultar seu planejamento.");
      const ids = (plans.data || []).map((p) => p.id);
      const stops = ids.length
        ? await db
            .from("cd_route_stops")
            .select("route_id,store_id,tipo_servico,ordem")
            .in("route_id", ids)
            .eq("dia_semana", day)
            .order("ordem")
        : { data: [], error: null };
      if (stops.error) throw Error("Não foi possível consultar as lojas da rota.");
      const stores = [];
      const selected = (stops.data || []).filter((s) => s.tipo_servico === "abastecimento");
      for (let i = 0; i < selected.length; i += 4) {
        stores.push(
          ...(await Promise.all(
            selected.slice(i, i + 4).map((stop) => storeSnapshot(db, user.id, stop.store_id)),
          )),
        );
      }
      return respond({
        user,
        date,
        stores,
        routes: (plans.data || []).map((p) => ({
          id: p.id,
          name: `Rota ${user.name}`,
          date,
          storeIds: selected.filter((s) => s.route_id === p.id).map((s) => s.store_id),
        })),
      });
    }
    if (path === "store" && req.method === "GET")
      return respond(
        await storeSnapshot(db, user.id, z.string().uuid().parse(url.searchParams.get("id"))),
      );
    if (path === "incident" && req.method === "POST") {
      const { operationPosition } = await import("./operation-position");
      const input = z
        .object({
          eventId: z.string().uuid(),
          storeId: z.string().uuid(),
          reason: z.string().trim().min(5).max(1000),
          position: operationPosition.nullable().optional(),
        })
        .parse(await req.json());
      const r = await db.rpc("cd_abastecimento_ocorrencia", {
        p_id: input.eventId,
        p_user: user.id,
        p_local: input.storeId,
        p_motivo: input.reason,
        p_position: input.position || null,
      });
      if (r.error) throw new SupplyError(409, r.error.message);
      return respond({ ok: true, id: input.eventId });
    }
    if (path === "catalog" && req.method === "GET") {
      const { readSharedStoreCatalog } = await import("./shared-catalog-read.server");
      return respond(
        await readSharedStoreCatalog(
          db,
          user.id,
          z.string().uuid().parse(url.searchParams.get("storeId")),
          z
            .string()
            .uuid()
            .optional()
            .parse(url.searchParams.get("known") || undefined),
        ),
      );
    }
    if (path === "product" && req.method === "POST") {
      const { supplyProductAction } = await import("./supply-product-flow.server");
      return respond(await supplyProductAction(db, user.id, await req.json()));
    }
    if (path === "product-count" && req.method === "POST") {
      const input = z
        .object({
          ticket: z.string().uuid(),
          quantity: z.number().int().min(0).max(1000000),
          acceptDifference: z.boolean().default(false),
        })
        .parse(await req.json());
      const r = await db.rpc("cd_abastecimento_contar_produto", {
        p_user: user.id,
        p_ticket: input.ticket,
        p_quantidade: input.quantity,
        p_aceitar: input.acceptDifference,
      });
      if (r.error) throw new SupplyError(409, r.error.message);
      return respond(r.data);
    }
    if ((path === "scan" && req.method === "POST") || (path === "box" && req.method === "GET")) {
      const resuming = path === "box";
      const { operationPosition } = await import("./operation-position");
      const input = z
        .object({
          storeId: z.string().uuid(),
          code: z.string().min(1).max(100),
          eventId: z.string().uuid().optional(),
          position: operationPosition.nullable().optional(),
        })
        .parse(resuming ? Object.fromEntries(new URL(req.url).searchParams) : await req.json());
      let code: string;
      try {
        code = normalizedBoxCode(input.code);
      } catch (e) {
        throw new SupplyError(400, (e as Error).message);
      }
      let receipt;
      let resumeManifest: unknown;
      if (resuming) {
        await allowed(db, user.id, input.storeId);
        const stored = await db
          .from("cd_abastecimento_recebimentos")
          .select("operacao_id,manifesto")
          .eq("operacao_id", new URL(req.url).searchParams.get("operationId"))
          .eq("codigo", code)
          .maybeSingle();
        if (stored.error || !stored.data)
          throw new SupplyError(409, "Leia a etiqueta desta caixa novamente.");
        resumeManifest = stored.data.manifesto;
        receipt = { data: { operationId: stored.data.operacao_id }, error: null };
      } else
        receipt = await db.rpc("cd_abastecimento_ler_caixa", {
          p_id: input.eventId || crypto.randomUUID(),
          p_user: user.id,
          p_local: input.storeId,
          p_codigo: code,
          p_position: input.position || null,
        });
      if (receipt.error) throw new SupplyError(409, receipt.error.message);
      if (receipt.data.wrongStore) return respond(receipt.data);
      const opId = receipt.data.operationId;
      const op = await db
        .from("cd_operacoes")
        .select("dados,etapa,simulacao,local_id,data_rota")
        .eq("id", opId)
        .single();
      if (op.data && !op.data.simulacao && !realVmLocation(op.data.local_id))
        throw new SupplyError(409, "Pedido real bloqueado durante os testes. Use uma simulação.");
      if (
        op.error ||
        ![
          "estoque_pronto",
          "coletado",
          "transito",
          "entregue",
          "conferindo",
          "abastecido",
        ].includes(op.data.etapa)
      )
        throw new SupplyError(409, "Caixa indisponível para conferência.");
      if (resuming) {
        const local = await db
          .from("cd_locais")
          .select("vm_location_id")
          .eq("id", input.storeId)
          .single();
        if (local.error || String(local.data.vm_location_id) !== op.data.local_id)
          throw new SupplyError(403, "Caixa fora desta loja.");
      }
      const box = (op.data.dados.boxes as SupplyBox[]).find((b) => b.code === code);
      if (!box || box.status !== "closed")
        throw new SupplyError(409, "Caixa indisponível para conferência.");
      if (resuming && JSON.stringify(resumeManifest) !== JSON.stringify(box))
        throw new SupplyError(409, "Leia a etiqueta da caixa atualizada novamente.");
      const check = await db
        .from("cd_abastecimento_caixas")
        .select("contagens,revisao,nao_conferidos")
        .eq("operacao_id", opId)
        .eq("codigo", code)
        .maybeSingle();
      if (check.error) throw Error("Não foi possível consultar a conferência anterior.");
      const extras = await db
        .from("cd_abastecimento_extras")
        .select("produto_id,nome,quantidade,aceito,nao_conferido")
        .eq("operacao_id", opId)
        .eq("codigo", code);
      const counted = await db
        .from("cd_abastecimento_itens")
        .select("linha_id,quantidade,revisao")
        .eq("operacao_id", opId)
        .eq("codigo", code);
      if (extras.error || counted.error)
        throw Error("Não foi possível consultar os produtos conferidos.");
      const previous = new Map((counted.data || []).map((i) => [i.linha_id, i.quantidade]));
      return respond({
        ...receipt.data,
        readOnly: !!receipt.data.readOnly || op.data.etapa === "abastecido",
        plannedDate: op.data.data_rota,
        countVersion: (counted.data || [])
          .map((i) => `${i.linha_id}:${i.revisao}`)
          .sort()
          .join("|"),
        operationId: opId,
        kind: box.kind || "box",
        beverageName: box.productName || null,
        code,
        products: [
          ...boxProducts(box, op.data.dados).map((p) => ({
            ...p,
            vmProductId: (op.data.dados.products || []).find(
              (item: { id: string }) => item.id === p.id,
            )?.vmProductId,
            lineRevision: (counted.data || []).find((i) => i.linha_id === p.id)?.revisao || 0,
            counted: previous.has(p.id),
            previousQuantity: previous.get(p.id) ?? null,
            // Só o sinal de divergência; a quantidade prevista nunca vai ao aparelho.
            mismatch: previous.has(p.id) && previous.get(p.id) !== box.items[p.id],
          })),
          ...(extras.data || []).map((e) => ({
            id: `extra:${e.produto_id}`,
            name: e.nome,
            extra: true,
            vmProductId: e.produto_id,
            lineRevision:
              (counted.data || []).find((i) => i.linha_id === `extra:${e.produto_id}`)?.revisao ||
              0,
            counted: e.aceito && !e.nao_conferido,
            previousQuantity: e.quantidade,
            mismatch: e.aceito && e.quantidade !== 0,
          })),
        ],
        revision: check.data?.revisao || 0,
        previousCounts: check.data?.contagens || null,
        unverified: check.data?.nao_conferidos || [],
      });
    }
    if (path === "check" && req.method === "POST") {
      const input = z
        .object({
          storeId: z.string().uuid(),
          operationId: z.string().uuid(),
          code: z.string().max(100),
          counts: z.record(z.string(), z.number().int().min(0).max(1000000)).optional(),
          acceptDifference: z.boolean().default(false),
          revision: z.number().int().min(0),
          acknowledgeUnchecked: z.boolean().default(false),
        })
        .parse(await req.json());
      const store = await storeSnapshot(db, user.id, input.storeId);
      if (!store.operations.some((o) => o.id === input.operationId))
        throw new SupplyError(403, "Pedido fora desta loja.");
      const saved = await db.rpc("cd_abastecimento_fechar_caixa_parcial", {
        p_user: user.id,
        p_op: input.operationId,
        p_codigo: normalizedBoxCode(input.code),
        p_revisao: input.revision,
        p_ciente: input.acknowledgeUnchecked,
      });
      if (saved.error) throw new SupplyError(409, saved.error.message);
      return respond(saved.data);
    }
    if (path === "cleaning" && req.method === "GET") {
      const storeId = z.string().uuid().parse(new URL(req.url).searchParams.get("storeId"));
      const store = await storeSnapshot(db, user.id, storeId);
      const pending = store.operations.filter((o) => o.stage !== "abastecido");
      const manifest = cleaningManifest(pending);
      const rows = await cleaningPhotos(db, storeId, user.id);
      const photos = [];
      for (const row of rows.filter(
        (p) => pending.length && Object.entries(manifest).every(([id, m]) => p.manifesto[id] === m),
      )) {
        const url = await db.storage.from("cd-supply-cleaning").createSignedUrl(row.arquivo, 900);
        if (url.error) throw Error("Não foi possível abrir a foto da limpeza.");
        photos.push({ id: row.id, task: row.tarefa, url: url.data.signedUrl });
      }
      return respond({ photos, missing: missingCleaningTasks(pending, rows), manifest });
    }
    if (path === "cleaning" && req.method === "POST") {
      const input = cleaningPhotoInput.parse(await req.json());
      const store = await storeSnapshot(db, user.id, input.storeId);
      const pending = store.operations.filter((o) => o.stage !== "abastecido");
      if (!cleaningReady(pending))
        throw new SupplyError(
          409,
          "Conclua a conferência de todas as caixas antes de registrar a limpeza.",
        );
      return respond(await saveCleaningPhoto(db, user.id, input, pending));
    }
    if (path === "finish" && req.method === "POST") {
      const { operationPosition } = await import("./operation-position");
      const input = z
        .object({
          storeId: z.string().uuid(),
          eventId: z.string().uuid().optional(),
          position: operationPosition.nullable().optional(),
        })
        .parse(await req.json());
      const store = await storeSnapshot(db, user.id, input.storeId);
      const pending = store.operations.filter((o) => o.stage !== "abastecido");
      if (!pending.length) return respond({ status: "done", results: [] });
      if (
        pending.some(
          (o) =>
            o.unlabelled ||
            !o.boxes.length ||
            o.boxes.some((b) => !(b.delivered || b.received) || !b.checked),
        )
      )
        throw new SupplyError(
          409,
          "Aguarde a mercadoria e analise todas as caixas entregues antes de finalizar.",
        );
      await requireCleaning(db, input.storeId, user.id, pending);
      const results = [];
      if (input.eventId) {
        const { supplyLocationAudit } = await import("./supply-location-audit.server");
        await supplyLocationAudit(
          db,
          { eventId: input.eventId, storeId: input.storeId, position: input.position || null },
          user.id,
          pending.map((o) => o.id),
        );
      }
      for (const op of pending)
        results.push({
          id: op.id,
          ...(await applySupply(db, { id: op.id, vm_id: op.vmId, teste: false }, user)),
        });
      if (results.every((r) => r.status === "done")) {
        const closed = await db.rpc("cd_abastecimento_encerrar_local", {
          p_user: user.id,
          p_local: input.storeId,
        });
        if (closed.error)
          throw Error(
            "Estoque confirmado no VM; atualização da rota pendente. Atualize para consultar sem reenviar.",
          );
      }
      return respond({
        status: results.every((r) => r.status === "done") ? "done" : "pending",
        results,
      });
    }
    throw new SupplyError(404, "Ação não encontrada.");
  } catch (e) {
    if (e instanceof z.ZodError) return respond({ error: "Confira os campos informados." }, 400);
    return respond(
      {
        error:
          e instanceof Error
            ? safeDiagnosticText(e.message)
            : "Não foi possível salvar. Sua conferência foi preservada.",
      },
      e instanceof SupplyError ? e.status : 503,
    );
  }
}
