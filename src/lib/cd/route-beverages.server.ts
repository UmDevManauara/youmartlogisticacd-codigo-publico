import type { SupabaseClient } from "@supabase/supabase-js";
import {
  beverageGroups,
  prepareBeverageBatch,
  type BeverageSource,
  type BeverageAllocation,
} from "../../../shared/route-beverages";
import type { Operation } from "./api.server";
import { reconcileVmOperations } from "./vm-lifecycle.server";
import type { CDClient } from "./schema";
import { externalVmLabel } from "./vm-lifecycle";
export async function routeBeverageSources(db: SupabaseClient, routeId: string, actorId: string) {
  const route = await db
    .from("cd_motorista_testes")
    .select("id,rota")
    .eq("id", routeId)
    .eq("ativo", true)
    .gt("expira_em", new Date().toISOString())
    .single();
  if (route.error || !route.data?.rota?.routeOnly) throw Error("Rota indisponível.");
  const rows = await db
    .from("cd_operacoes")
    .select("*")
    .eq("teste", false)
    .eq("liberada", true)
    .eq("rota_local_sessao", routeId)
    .eq("etapa", "separacao");
  if (rows.error) throw Error("Não foi possível consultar os pedidos da rota.");
  const reconciled = await reconcileVmOperations(
    db as unknown as CDClient,
    rows.data as Operation[],
  );
  const operations = reconciled.filter(
    (o) => !externalVmLabel(o) && o.dados.status !== "separated",
  );
  const sources: BeverageSource[] = operations.map((o) => ({
    id: o.id,
    revision: o.revisao,
    store: o.local_nome,
    pick: o.dados,
  }));
  const relevant = new Set(
    beverageGroups(sources).flatMap((g) => g.allocations.map((a) => a.operationId)),
  );
  const selected = operations.filter((o) => relevant.has(o.id));
  if (selected.some((o) => o.vm_verificacao_indisponivel))
    throw Error(
      "Não foi possível confirmar os pedidos no VM. Atualize antes de separar as bebidas.",
    );
  if (selected.some((o) => o.responsavel && o.responsavel !== actorId))
    throw Error(
      "Há pedidos desta rota em separação por outro operador. A gestão precisa revisar a atribuição.",
    );
  if (selected.some((o) => o.dados.boxes?.some((b) => b.status === "open")))
    throw Error("Feche a caixa aberta da loja antes de separar as bebidas por rota.");
  if (selected.some((o) => ["conflict", "uncertain"].includes(o.sync.status || "")))
    throw Error("A gestão precisa revisar a sincronização desta rota.");
  return { route: route.data.rota, sources: sources.filter((o) => relevant.has(o.id)) };
}
export async function saveRouteBeverages(
  db: SupabaseClient,
  routeId: string,
  actor: { id: string; name: string },
  device: string,
  id: string,
  hash: string,
  revisions: Record<string, number>,
  allocations: BeverageAllocation[],
) {
  const existing = await db
    .from("cd_bebidas_lotes")
    .select("id,rota_id,ator,aparelho,hash")
    .eq("id", id)
    .maybeSingle();
  if (existing.error) throw Error("Não foi possível verificar o lote anterior.");
  if (existing.data) {
    const e = existing.data;
    if (e.rota_id !== routeId || e.ator !== actor.id || e.aparelho !== device || e.hash !== hash)
      throw Error("Comando já utilizado.");
    return;
  }
  const { sources } = await routeBeverageSources(db, routeId, actor.id);
  if (
    sources.some((o) => revisions[o.id] !== o.revision) ||
    Object.keys(revisions).length !== sources.length
  )
    throw Error("A lista da rota mudou. Atualize e confira os pedidos adicionais.");
  const items = prepareBeverageBatch(sources, allocations, actor, id);
  const saved = await db.rpc("cd_bebidas_confirmar", {
    p_id: id,
    p_rota: routeId,
    p_ator: actor.id,
    p_aparelho: device,
    p_hash: hash,
    p_itens: items,
  });
  if (saved.error) {
    const message = /demanda_assumida|local_em_separacao|posse_expirada/.test(saved.error.message)
      ? "Há um pedido em outro aparelho ou operador. Atualize ou solicite revisão à gestão."
      : /sincronizacao_em_andamento/.test(saved.error.message)
        ? "Aguarde a sincronização em andamento e tente novamente."
        : saved.error.message;
    throw Error(message);
  }
}
