import type { SupabaseClient } from "@supabase/supabase-js";
import { importDemand } from "./operations";
import type { DemandPreview } from "./vm-demand.server";
import { DemandError } from "./vm-demand.server";
import type { VmPick, VmLine } from "./vmstock";
import { realVmLocation } from "./vm-write-policy";
import { packsBelowPar } from "../../../shared/picklist-pack-limit";

export async function simulationPreview(
  db: SupabaseClient,
  location: number,
  preview: DemandPreview,
) {
  if (realVmLocation(location)) return preview;
  const r = await db
    .from("cd_simulacao_estoque")
    .select("produto_id,quantidade")
    .eq("local_id", String(location));
  if (r.error) throw Error("Não foi possível consultar o saldo simulado.");
  const balances = new Map((r.data || []).map((p) => [Number(p.produto_id), Number(p.quantidade)]));
  const lines = preview.lines.map((l) => {
    const balance = balances.get(l.productId) ?? l.balance;
    const pack = l.packing?.quantity || 1;
    const target = packsBelowPar(l.par, balance, pack);
    const available = l.available == null ? Infinity : Math.floor(l.available / pack) * pack;
    return {
      ...l,
      balance,
      targetQuantity: target,
      quantity: preview.mode === "custom" && !l.packing ? l.quantity : Math.min(target, available),
    };
  });
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify({ base: preview.fingerprint, balances: lines.map((l) => [l.id, l.balance]) }),
    ),
  );
  return {
    ...preview,
    lines,
    fingerprint: Array.from(new Uint8Array(hash))
      .map((x) => x.toString(16).padStart(2, "0"))
      .join(""),
  };
}

export async function simulatedOrder(db: SupabaseClient, id: number) {
  const r = await db
    .from("cd_operacoes")
    .select("*")
    .eq("vm_id", id)
    .eq("simulacao", true)
    .maybeSingle();
  if (r.error) throw Error("Não foi possível consultar o pedido simulado.");
  return r.data?.simulacao === true ? r.data : null;
}
export async function createSimulation(
  db: SupabaseClient,
  input: {
    requestId: string;
    lines: { id: number; quantity: number }[];
    transportDate?: string | undefined;
    fingerprint: string;
  },
  preview: DemandPreview,
  installation: { locationId: number; name: string; place: string },
  category: string,
  actor: { id: string; name: string },
) {
  if (input.fingerprint !== preview.fingerprint)
    throw new DemandError(
      "O saldo simulado mudou. Revise a lista atualizada antes de criar.",
      409,
      preview,
    );
  const selected = input.lines.filter((l) => l.quantity > 0);
  if (!selected.length || new Set(input.lines.map((l) => l.id)).size !== input.lines.length)
    throw Error("Selecione produtos diferentes e quantidades positivas.");
  const detail: VmPick = {
    id: 1,
    status: "confirmed",
    separate_status: "pending",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    location: { id: installation.locationId, name: installation.name },
    machine: { id: preview.machineId, name: installation.name },
    supply_category: { id: preview.categoryId, name: category },
    routes: [],
  };
  const lines: VmLine[] = selected.map((l) => {
    const p = preview.lines.find((p) => p.id === l.id);
    if (
      !p ||
      !Number.isSafeInteger(l.quantity) ||
      l.quantity < 0 ||
      l.quantity > p.quantity ||
      (p.packing && l.quantity % p.packing.quantity)
    )
      throw Error("Revise os produtos e quantidades da simulação.");
    return {
      id: l.id,
      pick_list_id: 1,
      quantity: l.quantity,
      separated: false,
      separated_quantity: null,
      good: { id: p.productId, name: p.name },
      category: { id: preview.categoryId, name: category },
      packing: p.packing || null,
    };
  });
  const pick = {
    ...importDemand(detail, lines),
    simulation: true,
    simulationInitialBalances: Object.fromEntries(
      preview.lines.map((l) => [l.productId, l.balance]),
    ),
    // Retrato do momento do pedido, usado pelo Histórico: nível par, saldo da loja e CD.
    demandSnapshot: Object.fromEntries(
      preview.lines.map((l) => [
        l.productId,
        { par: l.par, balance: l.balance, cd: l.available ?? null },
      ]),
    ),
  };
  const r = await db.rpc("cd_simulacao_criar", {
    p_request: input.requestId,
    p_actor: actor.id,
    p_nome: actor.name,
    p_data:
      input.transportDate ||
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date()),
    p_detail: detail,
    p_lines: lines,
    p_dados: pick,
  });
  if (r.error) throw Error(r.error.message);
  return r.data as { id: number; operationId: string; recovered: boolean; simulation: boolean };
}
