import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { demandClient, planSchema } from "./cd/vm-demand.server";
import { catalogDelta } from "./supply-catalog-delta";
import { recordDiagnostic } from "./cd/diagnostics.server";
import type { CDClient } from "./cd/schema";

const productSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  barcode: z.string().nullish(),
  additional_barcodes: z
    .array(
      z.union([z.string(), z.object({ value: z.string() }), z.object({ barcode: z.string() })]),
    )
    .nullish(),
  deleted_at: z.string().nullish(),
  unit: z.object({ fractionable: z.boolean().optional() }).optional(),
});
export type SupplyCatalogProduct = {
  id: number;
  name: string;
  barcodes: string[];
  imageUrl?: string | null;
};
export function barcodeProducts(raw: unknown, allowed: Set<number>): SupplyCatalogProduct[] {
  return z
    .array(productSchema)
    .parse(raw)
    .filter((p) => allowed.has(p.id) && !p.deleted_at && !p.unit?.fractionable)
    .map((p) => ({
      id: p.id,
      name: p.name,
      barcodes: [
        ...new Set(
          [
            p.barcode,
            ...(p.additional_barcodes || []).map((b) =>
              typeof b === "string" ? b : "value" in b ? b.value : b.barcode,
            ),
          ].filter((b): b is string => !!b),
        ),
      ],
    }));
}
type Job = {
  ids: number[];
  remaining: number[];
  rows: SupplyCatalogProduct[];
  excluded: number[];
  sourceAt: string;
  since?: string | undefined;
  page: number | null;
  seen: number[];
  baseId?: string | undefined;
  baseRows?: SupplyCatalogProduct[];
};
type Reporter = (details: {
  resource: string;
  status?: number | undefined;
  elapsedMs: number;
  attempt: number;
  failure?: string;
}) => Promise<void>;
async function vmGet(
  path: string,
  report: Reporter,
  params: Record<string, string> = {},
  allowMissing = false,
) {
  const token = process.env["VMPAY_TOKEN"];
  if (!token) throw Error("Cadastro de produtos indisponível.");
  const url = new URL("https://vmpay.vertitecnologia.com.br/api/v1" + path);
  url.searchParams.set("access_token", token);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now();
    let status: number | undefined;
    try {
      const response = await fetch(url, {
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(12000),
      });
      status = response.status;
      if (status === 404 && allowMissing) {
        await report({ resource: path, status, elapsedMs: Date.now() - started, attempt });
        return null;
      }
      if (!response.ok) throw Error("http");
      const result = await response.json();
      await report({ resource: path, status, elapsedMs: Date.now() - started, attempt });
      return result;
    } catch {
      await report({
        resource: path,
        status,
        elapsedMs: Date.now() - started,
        attempt,
        failure: status ? "http" : "timeout-or-network",
      });
      if (attempt === 1 && (!status || status === 429 || status >= 500)) continue;
      throw Error(
        status
          ? `O VM respondeu HTTP ${status} ao consultar ${path}. Sua conferência foi preservada.`
          : `O VM demorou ao consultar ${path}. Tente novamente para continuar de onde parou.`,
      );
    }
  }
  throw Error("Não foi possível atualizar o cadastro.");
}
async function persistCatalog(db: SupabaseClient, storeId: string, job: Job, complete: boolean) {
  const r = await db
    .from("cd_abastecimento_catalogos")
    .insert({
      local_id: storeId,
      produtos: complete ? job.rows : [],
      completo: complete,
      sync: complete ? null : job,
      origem_em: job.sourceAt,
    })
    .select("id,criado_em")
    .single();
  if (r.error) throw Error("Não foi possível salvar o progresso da lista. Tente novamente.");
  if (!complete)
    return {
      pending: true,
      cursor: r.data.id,
      checked: job.ids.length - job.remaining.length,
      total: job.ids.length,
      phase: job.page ? "changes" : "products",
    };
  return job.baseId
    ? {
        id: r.data.id,
        asOf: job.sourceAt,
        baseId: job.baseId,
        ...catalogDelta(job.rows, job.baseRows || []),
      }
    : { id: r.data.id, asOf: job.sourceAt, products: job.rows };
}
export async function storeCatalog(
  db: SupabaseClient,
  userId: string,
  storeId: string,
  knownId?: string,
  options: { cursor?: string | undefined; staged?: boolean } = {},
) {
  const auth = await db.rpc("cd_abastecimento_autorizado", { p_user: userId, p_local: storeId });
  if (auth.error || !auth.data) throw Error("Loja fora da sua rota.");
  const report: Reporter = async (d) => {
    await recordDiagnostic(db as unknown as CDClient, {
      actor: userId,
      origin: "vm",
      event: "supply.vm.catalog-read",
      level: d.failure ? "warn" : "info",
      details: { storeId, ...d },
    });
  };
  let job: Job | null = null;
  if (options.cursor) {
    const checkpoint = await db
      .from("cd_abastecimento_catalogos")
      .select("sync")
      .eq("id", options.cursor)
      .eq("local_id", storeId)
      .eq("completo", false)
      .gt("criado_em", new Date(Date.now() - 15 * 60000).toISOString())
      .maybeSingle();
    if (checkpoint.error) throw Error("Não foi possível recuperar o progresso da lista.");
    job = checkpoint.data?.sync as Job | null;
  }
  if (!job) {
    const sourceAt = new Date().toISOString();
    const previous = knownId
      ? await db
          .from("cd_abastecimento_catalogos")
          .select("*")
          .eq("id", knownId)
          .eq("local_id", storeId)
          .eq("completo", true)
          .maybeSingle()
      : { data: null, error: null };
    if (previous.error) throw Error("Não foi possível conferir a versão da lista.");
    const baseline = previous.data
      ? previous
      : await db
          .from("cd_abastecimento_catalogos")
          .select("*")
          .eq("local_id", storeId)
          .eq("completo", true)
          .order("criado_em", { ascending: false })
          .limit(1)
          .maybeSingle();
    if (baseline.error) throw Error("Não foi possível carregar a lista anterior.");
    const local = await db.from("cd_locais").select("vm_location_id").eq("id", storeId).single();
    if (local.error) throw Error("Loja indisponível.");
    const resolvingAt = Date.now();
    let resolution;
    try {
      resolution = await demandClient(process.env["VMPAY_TOKEN"] || "").resolveLocation(
        local.data.vm_location_id,
      );
      await report({
        resource: "location-resolution",
        elapsedMs: Date.now() - resolvingAt,
        attempt: 1,
      });
    } catch (error) {
      await report({
        resource: "location-resolution",
        elapsedMs: Date.now() - resolvingAt,
        attempt: 1,
        failure: "resolution",
      });
      throw error;
    }
    const install = resolution.candidates.find((c) => c.id === resolution.selectedId);
    if (!install) throw Error("Cadastro da loja precisa de revisão.");
    const plan = planSchema.parse(
      await vmGet(
        `/machines/${install.machineId}/installations/${install.id}/current_planogram`,
        report,
      ),
    );
    const ids = [
      ...new Set(
        plan.items
          .filter(
            (i) =>
              i.type === "Coil" &&
              i.status === "active" &&
              !i.alternative_only &&
              (i.par_level || 0) > 0,
          )
          .map((i) => i.good_id),
      ),
    ];
    const prior = (baseline.data?.produtos || []) as SupplyCatalogProduct[];
    const rows = prior.filter((p) => ids.includes(p.id));
    const since = baseline.data
      ? new Date(
          Date.parse(baseline.data.origem_em || baseline.data.criado_em) - 300000,
        ).toISOString()
      : undefined;
    job = {
      ids,
      remaining: ids.filter((id) => !rows.some((p) => p.id === id)),
      rows,
      excluded: [],
      sourceAt,
      since,
      page: since ? 1 : null,
      seen: [],
      ...(previous.data
        ? { baseId: knownId, baseRows: previous.data.produtos as SupplyCatalogProduct[] }
        : {}),
    };
    // Save the plan first. A subsequent product timeout must not discard it.
    if (options.staged) return persistCatalog(db, storeId, job, false);
  }
  do {
    if (job.page) {
      if (job.page > 1000) throw Error("Muitas alterações no cadastro. Solicite revisão à gestão.");
      const changes = z.array(productSchema).parse(
        await vmGet("/products", report, {
          page: String(job.page),
          per_page: "100",
          include_deleted: "true",
          start_updated: job.since!,
        }),
      );
      if (changes.some((p) => job!.seen.includes(p.id)))
        throw Error("O VM repetiu uma página de alterações. Tente novamente.");
      job.seen.push(...changes.map((p) => p.id));
      const rows = new Map(job.rows.map((p) => [p.id, p]));
      for (const raw of changes) {
        if (!job.ids.includes(raw.id)) continue;
        const product = barcodeProducts([raw], new Set(job.ids))[0];
        if (product) rows.set(product.id, product);
        else {
          rows.delete(raw.id);
          job.excluded.push(raw.id);
        }
      }
      job.rows = [...rows.values()];
      job.page = changes.length === 100 ? job.page + 1 : null;
      job.remaining = job.ids.filter((id) => !rows.has(id) && !job!.excluded.includes(id));
    } else {
      const batch = job.remaining.slice(0, 6);
      const products: SupplyCatalogProduct[] = [];
      for (let offset = 0; offset < batch.length; offset += 3) {
        const found = await Promise.all(
          batch.slice(offset, offset + 3).map(async (id) => {
            const raw = await vmGet(`/products/${id}`, report, {}, true);
            if (!raw) return null;
            const parsed = productSchema.parse(raw);
            if (parsed.id !== id) throw Error("O VM retornou outro produto. Atualize a lista.");
            return barcodeProducts([parsed], new Set([id]))[0] || null;
          }),
        );
        products.push(...found.filter((p): p is SupplyCatalogProduct => !!p));
      }
      job.rows.push(...products);
      job.excluded.push(...batch.filter((id) => !products.some((p) => p.id === id)));
      job.remaining = job.remaining.slice(batch.length);
    }
    const complete = job.page === null && job.remaining.length === 0;
    if (complete || options.staged) return persistCatalog(db, storeId, job, complete);
  } while (true);
}
export async function catalogProduct(
  db: SupabaseClient,
  catalogId: string,
  storeId: string,
  barcode: string,
) {
  const r = await db
    .from("cd_abastecimento_catalogos")
    .select("produtos")
    .eq("completo", true)
    .eq("id", catalogId)
    .eq("local_id", storeId)
    .gt("expira_em", new Date().toISOString())
    .single();
  if (r.error) throw Error("Atualize a lista de produtos desta loja antes de sincronizar.");
  const products = r.data.produtos as SupplyCatalogProduct[];
  const matches = products.filter((p) => p.barcodes.includes(barcode));
  return matches.length === 1 ? { ...matches[0], barcode } : null;
}
