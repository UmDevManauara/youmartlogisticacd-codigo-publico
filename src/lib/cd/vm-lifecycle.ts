export type VmLifecycleStatus = "open" | "applied" | "cancelled" | "missing";
export type VmLifecycle = { status: VmLifecycleStatus; checkedAt: string; identifiedAt?: string };
export type LifecycleOperation = {
  id: string;
  vm_id: number;
  etapa: string;
  teste?: boolean;
  vm_estado?: VmLifecycle | null;
};
/** Fresh VMstock responses are authoritative too. Separation is independent of
 * application: confirmed + separated remains an open order. */
export function openNativePicklists<
  T extends { id: number; status: string; location?: { id: number } },
>(rows: T[]): T[] {
  const result = new Map<number, T>();
  for (const row of rows) {
    if (
      !Number.isSafeInteger(row.id) ||
      row.id <= 0 ||
      !["confirmed", "applied", "cancelled", "canceled"].includes(row.status)
    )
      throw Error(
        "O VM retornou um estado não reconhecido na lista de picklists. Atualize para conferir novamente.",
      );
    if (row.status !== "confirmed") continue;
    if (!Number.isSafeInteger(row.location?.id) || !row.location || row.location.id <= 0)
      throw Error("O VM não identificou o local de uma picklist aberta.");
    result.set(row.id, row);
  }
  return [...result.values()];
}
export function lifecycleStatus(
  body: Record<string, unknown>,
  id: number,
): VmLifecycleStatus | null {
  if (body["id"] !== id) return null;
  if (body["status"] === "applied") return "applied";
  if (["cancelled", "canceled"].includes(String(body["status"]))) return "cancelled";
  if (body["pending"] === true && (body["status"] === "confirmed" || body["status"] === undefined))
    return "open";
  return null;
}
export function externalVmLabel(op: {
  simulacao?: boolean;
  etapa: string;
  vm_estado?: VmLifecycle | null;
}): string | null {
  if (op.etapa === "abastecido") return null;
  if (op.simulacao) return op.vm_estado?.status === "cancelled" ? "Pedido simulado cancelado" : null;
  return {
    applied: "Aplicado diretamente pelo VM",
    cancelled: "Cancelado no VM",
    missing: "Não disponível no VM",
    open: null,
  }[op.vm_estado?.status || "open"];
}
