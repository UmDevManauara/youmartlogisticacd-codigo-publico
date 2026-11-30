import type { SupabaseClient } from "@supabase/supabase-js";
import type { DriverRoute } from "./driver-contract";
import { buildRouteChecklist, type ChecklistOperation } from "./route-checklist";
import { reconcileVmOperations } from "./cd/vm-lifecycle.server";
export async function routeChecklists(db: SupabaseClient, filter: { date?: string; id?: string }) {
  let query = db
    .from("cd_motorista_testes")
    .select("id,rota")
    .eq("ativo", true)
    .gt("expira_em", new Date().toISOString())
    .contains("rota", { routeOnly: true })
    .order("id");
  if (filter.date) query = query.eq("rota->>date", filter.date);
  if (filter.id) query = query.eq("id", filter.id);
  const routes: { id: string; rota: DriverRoute }[] = [];
  for (let page = 0; ; page += 300) {
    const r = await query.range(page, page + 299);
    if (r.error) throw Error("Não foi possível consultar as rotas.");
    routes.push(...(r.data || []));
    if ((r.data?.length || 0) < 300) break;
  }
  const operations: ChecklistOperation[] = [];
  for (let start = 0; start < routes.length; start += 100) {
    const q = db
      .from("cd_operacoes")
      .select("id,vm_id,local_id,local_nome,rota_local_sessao,etapa,dados,simulacao,teste")
      .eq("teste", false)
      .in(
        "rota_local_sessao",
        routes.slice(start, start + 100).map((r) => r.id),
      )
      .order("id");
    for (let page = 0; ; page += 500) {
      const r = await q.range(page, page + 499);
      if (r.error) throw Error("Não foi possível conferir os pedidos desta rota.");
      operations.push(...(r.data || []));
      if ((r.data?.length || 0) < 500) break;
    }
  }
  const checked = await reconcileVmOperations(db, operations);
  return routes
    .map((r) => buildRouteChecklist(r.id, r.rota, checked))
    .sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
}
