import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveSupplyProduct } from "./supply-product-catalog.server";
import { normalizedBoxCode } from "./abastecimento-contract";
import { catalogProduct } from "./supply-store-catalog.server";
export async function supplyProductAction(db: SupabaseClient, userId: string, raw: unknown) {
  const input = z
    .object({
      storeId: z.string().uuid(),
      operationId: z.string().uuid(),
      code: z.string().max(100),
      barcode: z.string().trim().min(1).max(100),
      expectedLine: z.string().max(100).optional(),
      add: z.boolean().default(false),
      eventId: z.string().uuid(),
      catalogId: z.string().uuid().optional(),
      expectedRevision: z.number().int().min(0).optional(),
    })
    .parse(raw);
  input.code = normalizedBoxCode(input.code);
  const op = await db
    .from("cd_operacoes")
    .select("id,local_id,dados")
    .eq("id", input.operationId)
    .single();
  const local = await db
    .from("cd_locais")
    .select("vm_location_id")
    .eq("id", input.storeId)
    .single();
  const allowed = await db.rpc("cd_abastecimento_autorizado", {
    p_user: userId,
    p_local: input.storeId,
  });
  if (
    op.error ||
    local.error ||
    allowed.error ||
    !allowed.data ||
    String(local.data.vm_location_id) !== op.data.local_id
  )
    throw Error("Produto fora desta loja.");
  const box = (op.data.dados.boxes || []).find(
    (b: { code: string }) => b.code === normalizedBoxCode(input.code),
  );
  if (!box) throw Error("Caixa fora desta loja.");
  let product = input.catalogId
    ? await catalogProduct(db, input.catalogId, input.storeId, input.barcode)
    : await resolveSupplyProduct(input.barcode, Number(op.data.local_id), false);
  if (!product && input.catalogId)
    product = await resolveSupplyProduct(input.barcode, Number(op.data.local_id), true);
  if (!product) return { unavailable: true };
  const existing = (op.data.dados.products || []).find(
    (p: { id: string; vmProductId: number }) =>
      p.vmProductId === product.id && Object.hasOwn(box.items, p.id),
  );
  if (input.expectedLine && (existing ? existing.id : `extra:${product.id}`) !== input.expectedLine)
    return { wrongProduct: true, product: { name: product.name } };
  if (!existing) {
    const available = input.catalogId
      ? product
      : await resolveSupplyProduct(input.barcode, Number(op.data.local_id), true);
    if (!available) return { unavailable: true };
    if (!input.add) {
      const extra = await db
        .from("cd_abastecimento_extras")
        .select("produto_id")
        .eq("operacao_id", input.operationId)
        .eq("codigo", input.code)
        .eq("produto_id", product.id)
        .maybeSingle();
      if (extra.error) throw Error("Não foi possível consultar os produtos extras.");
      if (!extra.data) return { needsAddition: true, product: { name: product.name } };
    }
  }
  if (input.expectedRevision !== undefined) {
    const line = existing?.id || `extra:${product.id}`;
    const current = await db
      .from("cd_abastecimento_itens")
      .select("revisao,ultima_validacao")
      .eq("operacao_id", input.operationId)
      .eq("codigo", input.code)
      .eq("linha_id", line)
      .maybeSingle();
    if (current.error) throw Error("Não foi possível conferir a versão desta contagem.");
    if (
      (current.data?.revisao || 0) !== input.expectedRevision &&
      current.data?.ultima_validacao !== input.eventId
    )
      throw Error("A contagem deste produto foi atualizada. Sincronize e revise antes de salvar.");
  }
  const ticket = await db.rpc("cd_abastecimento_validar_produto_versao", {
    p_id: input.eventId,
    p_user: userId,
    p_op: input.operationId,
    p_codigo: input.code,
    p_produto: product.id,
    p_nome: product.name,
    p_barcode: input.barcode,
    p_adicionar: input.add,
    p_revisao: input.expectedRevision ?? null,
  });
  if (ticket.error) throw Error(ticket.error.message);
  const previous = await db
    .from("cd_abastecimento_itens")
    .select("quantidade,revisao,ultima_validacao")
    .eq("operacao_id", input.operationId)
    .eq("codigo", input.code)
    .eq("linha_id", ticket.data.lineId)
    .maybeSingle();
  if (previous.error) throw Error("Não foi possível consultar a contagem anterior.");
  return {
    ...ticket.data,
    alreadySaved: previous.data?.ultima_validacao === input.eventId,
    product: {
      id: ticket.data.lineId,
      name: product.name,
      imageUrl: "imageUrl" in product ? product.imageUrl : null,
      extra: ticket.data.extra,
      previousQuantity: previous.data?.quantidade ?? null,
      lineRevision: previous.data?.revisao || 0,
    },
  };
}
