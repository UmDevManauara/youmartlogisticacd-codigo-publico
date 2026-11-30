import type { SupabaseClient } from "@supabase/supabase-js";
import type { CDClient } from "./schema";
import { ApiError, tokenFor } from "./api.server";
import { vmstock } from "./vmstock";
import { importDemand } from "./operations";
import { requireLocalDriver } from "../local-operation.server";
export async function validateDemandRoute(
  client: CDClient,
  sessionId: string,
  date: string,
  locationId: number,
) {
  const db = client as unknown as SupabaseClient;
  const { data: session, error } = await db
    .from("cd_motorista_testes")
    .select("rota,ativo,expira_em")
    .eq("id", sessionId)
    .maybeSingle();
  if (error) throw new ApiError(503, "Não foi possível conferir a rota.");
  if (
    !session?.ativo ||
    session.expira_em <= new Date().toISOString() ||
    session.rota.routeOnly !== true ||
    session.rota.date !== date
  )
    throw new ApiError(409, "Rota indisponível para a data de transporte.");
  if (
    !session.rota.stops.some((s: { vmLocationIds: number[] }) =>
      s.vmLocationIds.includes(locationId),
    )
  )
    throw new ApiError(
      409,
      "A loja não pertence à rota selecionada. Ajuste o planejamento antes de continuar.",
    );
  try {
    await requireLocalDriver(db, session.rota.sourceDriverUserId);
  } catch (e) {
    throw new ApiError(409, e instanceof Error ? e.message : "Motorista indisponível.");
  }
  const summary = await db.rpc("cd_rota_resumo", { p_sessao: sessionId });
  if (summary.error) throw new ApiError(503, "Não foi possível conferir a saída do caminhão.");
  if (summary.data?.trajeto_iniciado || summary.data?.encerramento)
    throw new ApiError(409, "O caminhão já saiu ou a rota foi encerrada. Escolha outra rota.");
  return session.rota as { title: string; date: string };
}
export async function linkDemandRoute(
  client: CDClient,
  vmId: number,
  sessionId: string,
  date: string,
  device: string,
  actor: string,
) {
  const db = client as unknown as SupabaseClient;
  let existing = await db
    .from("cd_operacoes")
    .select("id,revisao,rota_local_sessao,local_id,simulacao,original")
    .eq("vm_id", vmId)
    .maybeSingle();
  if (existing.error)
    throw new ApiError(503, "Não foi possível conferir a importação da picklist.");
  if (existing.data?.rota_local_sessao === sessionId) {
    const s = await db.from("cd_motorista_testes").select("rota").eq("id", sessionId).single();
    if (s.error || s.data.rota.date !== date) throw new ApiError(409, "Data da rota divergente.");
    return existing.data.id as string;
  }
  if (existing.data?.rota_local_sessao)
    throw new ApiError(
      409,
      "Picklist já vinculada a outro caminhão. Use a gestão para revisar o vínculo.",
    );
  const simulated = existing.data?.simulacao;
  const vm = simulated ? null : vmstock(await tokenFor(client, device));
  const [detail, lines] = simulated
    ? ([existing.data!.original.detail, existing.data!.original.lines] as [
        import("./vmstock").VmPick,
        import("./vmstock").VmLine[],
      ])
    : await Promise.all([vm!.detail(vmId), vm!.lines(vmId)]);
  if (detail.id !== vmId) throw new ApiError(502, "O VM retornou outra picklist.");
  const route = await validateDemandRoute(client, sessionId, date, detail.location.id);
  if (!existing.data) {
    const pick = { ...importDemand(detail, lines), route: route.title };
    const insert = await db
      .from("cd_operacoes")
      .insert({
        vm_id: vmId,
        local_id: String(pick.storeId),
        local_nome: pick.store,
        data_rota: date,
        rota: "",
        dados: pick,
        original: { detail, lines },
        criado_por: actor,
      })
      .select("id,revisao,rota_local_sessao,local_id,simulacao,original")
      .single();
    if (insert.error && insert.error.code !== "23505")
      throw new ApiError(
        503,
        "Picklist criada no VM; não foi possível importar para a gestão. Tente vincular novamente.",
      );
    existing = insert.error
      ? await db
          .from("cd_operacoes")
          .select("id,revisao,rota_local_sessao,local_id,simulacao,original")
          .eq("vm_id", vmId)
          .single()
      : insert;
  }
  if (!existing.data) throw new ApiError(503, "Importação não confirmada.");
  if (existing.data.rota_local_sessao === sessionId) return existing.data.id as string;
  if (existing.data.rota_local_sessao)
    throw new ApiError(409, "Outra rota recebeu esta picklist. Revise na gestão.");
  const bound = await db.rpc("cd_motorista_vincular_rota_local", {
    p_op: existing.data.id,
    p_sessao: sessionId,
    p_gestor: actor,
    p_revisao: existing.data.revisao,
  });
  if (bound.error) throw new ApiError(409, bound.error.message);
  return existing.data.id as string;
}
