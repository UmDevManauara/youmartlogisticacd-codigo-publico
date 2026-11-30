import type { SupabaseClient } from "@supabase/supabase-js";
import { safeDiagnosticText, recordDiagnostic } from "./cd/diagnostics.server";
import type { CDClient } from "./cd/schema";
import { planSchema } from "./cd/vm-demand.server";
export function productMetadata(p: any) {
  if (!Number.isSafeInteger(p.id) || typeof p.name !== "string")
    throw Error("Cadastro de produto inválido");
  const barcodes = [
    ...new Set(
      [
        p.barcode,
        ...(p.additional_barcodes || []).map((b: any) =>
          typeof b === "string" ? b : b.value || b.barcode,
        ),
      ].filter((b) => typeof b === "string" && b.length > 0),
    ),
  ];
  const raw = p.image_url || p.photo_url || p.image?.url;
  let image: string | null = null;
  try {
    if (typeof raw === "string") {
      const u = new URL(raw, "https://vmpay.vertitecnologia.com.br");
      if (u.protocol === "https:") image = u.href;
    }
  } catch {}
  return {
    id: p.id,
    nome: p.name,
    barcodes,
    ativo: !p.deleted_at && !p.unit?.fractionable,
    ...(image ? { foto_origem: image } : {}),
  };
}
async function readVm(path: string, params: Record<string, string> = {}) {
  const token = process.env["VMPAY_TOKEN"];
  if (!token) throw Error("Credencial VM não configurada");
  const u = new URL("https://vmpay.vertitecnologia.com.br/api/v1" + path);
  u.searchParams.set("access_token", token);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  let status: number | undefined;
  try {
    const r = await fetch(u, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    status = r.status;
    if (!r.ok) throw Error("HTTP " + r.status);
    return await r.json();
  } catch {
    throw Error("Falha na consulta VM: " + path + (status ? " HTTP " + status : " timeout/rede"));
  }
}
async function enqueue(
  db: SupabaseClient,
  run: string,
  tipo: string,
  chave: string,
  dados: unknown,
) {
  const r = await db
    .from("cd_catalog_tasks")
    .upsert(
      { run_id: run, tipo, chave, dados },
      { onConflict: "run_id,tipo,chave", ignoreDuplicates: true },
    );
  if (r.error) throw Error("Falha ao salvar continuação do catálogo");
}
export async function copyCatalogPhoto(db: SupabaseClient, id: number, url: string) {
  const u = new URL(url);
  if (
    u.protocol !== "https:" ||
    /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(u.hostname) ||
    u.hostname.includes(":")
  )
    throw Error("Origem da foto inválida");
  const r = await fetch(u, { redirect: "error", signal: AbortSignal.timeout(12000) });
  const mime = r.headers.get("content-type")?.split(";")[0] || "";
  const ext: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
  };
  if (!r.ok || !ext[mime] || Number(r.headers.get("content-length") || 0) > 5242880)
    throw Error("Foto indisponível ou formato inválido");
  const reader = r.body?.getReader();
  if (!reader) throw Error("Foto vazia");
  const parts: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > 5242880) {
      await reader.cancel();
      throw Error("Foto excedeu 5MB");
    }
    parts.push(chunk.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const p of parts) {
    bytes.set(p, offset);
    offset += p.length;
  }
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const path = `${id}/${hash}.${ext[mime]}`;
  const bucket = db.storage.from("cd-product-images");
  const upload = await bucket.upload(path, bytes, {
    contentType: mime,
    upsert: true,
    cacheControl: "31536000",
  });
  if (upload.error) throw Error("Falha ao salvar foto");
  const saved = await db
    .from("cd_catalog_products")
    .update({ foto_url: bucket.getPublicUrl(path).data.publicUrl, foto_baixada: url })
    .eq("id", id)
    .eq("foto_origem", url);
  if (saved.error) throw Error("Falha ao vincular foto");
}
async function processTask(db: SupabaseClient, t: any) {
  if (t.tipo === "photo") {
    await copyCatalogPhoto(db, t.dados.productId, t.dados.url);
    return;
  }
  if (t.tipo === "products") {
    // Continue an in-flight initial 100-row page using equivalent 20-row offsets.
    const page = t.dados.pageSize
      ? t.dados.page
      : t.dados.previousIds?.length === 100
        ? (t.dados.page - 1) * 5 + 1
        : t.dados.page;
    const params: Record<string, string> = {
      page: String(page),
      per_page: "20",
      include_deleted: "true",
    };
    if (t.dados.since)
      params["start_updated"] = new Date(Date.parse(t.dados.since) - 300000).toISOString();
    const rows = await readVm("/products", params);
    if (!Array.isArray(rows)) throw Error("Resposta do catálogo inválida");
    if (t.dados.page > 1000 || rows.some((p: any) => (t.dados.previousIds || []).includes(p.id)))
      throw Error("Paginação do VM repetida ou excessiva");
    const previous = rows.length
      ? await db
          .from("cd_catalog_products")
          .select("id,foto_origem,foto_url,foto_baixada")
          .in(
            "id",
            rows.map((p: any) => p.id),
          )
      : { data: [], error: null };
    if (previous.error) throw Error("Falha ao consultar catálogo anterior");
    const old = new Map((previous.data || []).map((p) => [p.id, p]));
    const metadata = rows.map((p: any) => ({
      ...productMetadata(p),
      foto_origem: productMetadata(p).foto_origem || old.get(p.id)?.foto_origem || null,
    }));
    if (metadata.length) {
      const saved = await db.from("cd_catalog_products").upsert(metadata);
      if (saved.error) throw Error("Falha ao salvar produtos");
    }
    if (rows.length === 20)
      await enqueue(db, t.run_id, "products", String(page + 1), {
        ...t.dados,
        page: page + 1,
        pageSize: 20,
        previousIds: rows.map((p: any) => p.id),
      });
    else {
      const run = await db.from("cd_catalog_runs").select("inicio").eq("id", t.run_id).single();
      if (run.error) throw Error("Falha ao consultar o marco da sincronização");
      const marked = await db
        .from("cd_catalog_state")
        .update({ produtos_ate: run.data.inicio })
        .eq("id", true);
      if (marked.error) throw Error("Falha ao salvar o marco dos produtos");
    }
    const photos = metadata
      .filter(
        (p: any) =>
          p.foto_origem &&
          (!old.get(p.id)?.foto_url || old.get(p.id)?.foto_baixada !== p.foto_origem),
      )
      .map((p: any) => ({
        run_id: t.run_id,
        tipo: "photo",
        chave: String(p.id),
        dados: { productId: p.id, url: p.foto_origem },
      }));
    if (photos.length) {
      const queued = await db
        .from("cd_catalog_tasks")
        .upsert(photos, { onConflict: "run_id,tipo,chave", ignoreDuplicates: true });
      if (queued.error) throw Error("Falha ao agendar fotos");
    }
    return;
  }
  if (t.tipo === "installations") {
    const rows = await readVm("/installations", { page: String(t.dados.page), per_page: "100" });
    if (!Array.isArray(rows)) throw Error("Instalações inválidas");
    const locals = await db.from("cd_locais").select("id,vm_location_id");
    if (locals.error) throw Error("Falha ao consultar lojas");
    const map = new Map((locals.data || []).map((l) => [Number(l.vm_location_id), l.id]));
    for (const p of rows) {
      const local = map.get(p.location_id);
      if (!local) continue;
      const saved = await db.from("cd_catalog_installations").upsert({
        id: p.id,
        machine_id: p.machine_id,
        local_id: local,
        ativo: !p.removed_at,
        visto_run: t.run_id,
      });
      if (saved.error) throw Error("Falha ao salvar instalação");
      if (!p.removed_at)
        await enqueue(db, t.run_id, "plan", String(p.id), { id: p.id, machine: p.machine_id });
    }
    if (rows.length === 100)
      await enqueue(db, t.run_id, "installations", String(t.dados.page + 1), {
        page: t.dados.page + 1,
      });
    return;
  }
  if (t.tipo === "plan") {
    const plan = planSchema.parse(
      await readVm(`/machines/${t.dados.machine}/installations/${t.dados.id}/current_planogram`),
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
    const saved = await db
      .from("cd_catalog_installations")
      .update({ produtos: ids, sincronizado_em: new Date().toISOString() })
      .eq("id", t.dados.id);
    if (saved.error) throw Error("Falha ao salvar produtos da loja");
    return;
  }
  throw Error("Tarefa de catálogo desconhecida");
}
export async function catalogTick(db: SupabaseClient) {
  const start = Date.now();
  let processed = 0;
  while (processed < 15 && Date.now() - start < 35000) {
    let r = await db.rpc(processed % 5 === 4 ? "cd_catalog_claim_photo" : "cd_catalog_claim");
    if (!r.error && !r.data && processed % 5 === 4) r = await db.rpc("cd_catalog_claim");
    if (r.error) throw Error("Falha ao iniciar atualização");
    const task = r.data;
    if (!task) break;
    let error: string | null = null;
    try {
      await processTask(db, task);
    } catch (e) {
      error = safeDiagnosticText(e instanceof Error ? e.message : "Falha no catálogo");
    }
    const finished = await db.rpc("cd_catalog_finish_task", {
      p_id: task.id,
      p_lease: task.lease,
      p_erro: error,
    });
    if (finished.error) throw Error("Falha ao confirmar atualização");
    await recordDiagnostic(db as unknown as CDClient, {
      origin: "api",
      event: "catalog.background." + task.tipo,
      level: error ? "warn" : "info",
      details: { taskId: task.id, message: error, elapsedMs: Date.now() - start },
    });
    processed++;
  }
  return { processed };
}
