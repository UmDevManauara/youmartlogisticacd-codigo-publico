import type { SupabaseClient } from "@supabase/supabase-js";
import { catalogDelta } from "./supply-catalog-delta";
export async function readSharedStoreCatalog(
  db: SupabaseClient,
  userId: string,
  storeId: string,
  knownId?: string,
) {
  const auth = await db.rpc("cd_abastecimento_autorizado", { p_user: userId, p_local: storeId });
  if (auth.error || !auth.data) throw Error("Loja fora da sua rota.");
  const installations = await db
    .from("cd_catalog_installations")
    .select("produtos,sincronizado_em")
    .eq("local_id", storeId)
    .eq("ativo", true);
  if (installations.error) throw Error("Não foi possível consultar o catálogo salvo.");
  if (!installations.data?.length || installations.data.some((i) => !i.sincronizado_em))
    throw Error(
      "O catálogo desta loja está na primeira atualização em segundo plano. Tente novamente em instantes; sua conferência foi preservada.",
    );
  const ids = [...new Set(installations.data.flatMap((i) => i.produtos as number[]))];
  const products: any[] = [];
  for (let start = 0; start < ids.length; start += 500) {
    const rows = await db
      .from("cd_catalog_products")
      .select("id,nome,barcodes,foto_url,foto_origem")
      .eq("ativo", true)
      .in("id", ids.slice(start, start + 500));
    if (rows.error) throw Error("Falha ao consultar produtos salvos.");
    products.push(...(rows.data || []));
  }
  if (products.length !== ids.length) {
    // Deleted/fractionable products are deliberately ineligible; missing metadata
    // must not silently turn a partially initialized catalog into a complete one.
    const all = ids.length
      ? await db.from("cd_catalog_products").select("id").in("id", ids)
      : { data: [], error: null };
    if (all.error || (all.data || []).length !== ids.length)
      throw Error(
        "Alguns produtos ainda estão sendo preparados em segundo plano. Tente novamente em instantes.",
      );
  }
  const rows = products.map((p) => ({
    id: p.id,
    name: p.nome,
    barcodes: p.barcodes,
    imageUrl: p.foto_url || p.foto_origem || null,
  }));
  const state = await db.from("cd_catalog_state").select("ultimo_sucesso").eq("id", true).single();
  const asOf = installations.data.map((i) => i.sincronizado_em).sort()[0];
  const previous = knownId
    ? await db
        .from("cd_abastecimento_catalogos")
        .select("produtos")
        .eq("id", knownId)
        .eq("local_id", storeId)
        .eq("completo", true)
        .maybeSingle()
    : null;
  if (previous?.error) throw Error("Falha ao conferir a versão do catálogo.");
  const snapshot = await db
    .from("cd_abastecimento_catalogos")
    .insert({ local_id: storeId, produtos: rows, completo: true, origem_em: asOf })
    .select("id")
    .single();
  if (snapshot.error) throw Error("Falha ao salvar versão do catálogo.");
  return previous?.data
    ? {
        id: snapshot.data.id,
        asOf,
        lastSuccessfulSync: state.data?.ultimo_sucesso,
        baseId: knownId,
        ...catalogDelta(rows, previous.data.produtos as any),
      }
    : {
        id: snapshot.data.id,
        asOf,
        lastSuccessfulSync: state.data?.ultimo_sucesso,
        products: rows,
      };
}
