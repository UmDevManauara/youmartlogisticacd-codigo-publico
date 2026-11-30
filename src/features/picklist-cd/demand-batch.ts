import type { DemandPreview, DemandResolution } from "@/lib/cd/vm-demand.server";
import { CDRequestError } from "./cd-request-error";
import type { Demand } from "./picklist-row";
import { packsBelowPar } from "../../../shared/picklist-pack-limit";

export function demandLineLimit(line: DemandPreview["lines"][number]) {
  return line.packing
    ? Math.min(line.quantity, packsBelowPar(line.par, line.balance, line.packing.quantity))
    : line.quantity;
}

export type DemandDraft = {
  createdDemand?: Demand | undefined;
  source?: "route" | "isolated";
  routeSessionId?: string;
  routeName?: string;
  transportDate?: string;
  allowAdditional?: boolean;
  operationId?: string;
  routeLinked?: boolean;
  routeError?: string | undefined;
  mode?: "par" | "custom" | undefined;
  key: string;
  locationId: number;
  locationName: string;
  categoryName: string;
  categoryId: number;
  preview?: DemandPreview;
  installationId?: number;
  resolution?: DemandResolution;
  quantities: Record<number, number>;
  allocationTargets?: Record<number, number>;
  requestId: string;
  state:
    | "empty"
    | "queued"
    | "searching"
    | "search_failed"
    | "ready"
    | "sending"
    | "created"
    | "review"
    | "uncertain"
    | "blocked";
  message?: string | undefined;
  vmId?: number;
};

export function draftTotals(draft: DemandDraft) {
  if (!draft.preview) return { products: 0, units: 0, valid: false };
  const lines = draft.preview.lines.filter((l) => (draft.quantities[l.id] ?? 0) > 0);
  return {
    products: lines.length,
    units: lines.reduce((n, l) => n + (draft.quantities[l.id] ?? 0), 0),
    valid:
      lines.length > 0 &&
      draft.preview.lines.every(
        (l) =>
          Number.isSafeInteger(draft.quantities[l.id]) &&
          (draft.quantities[l.id] ?? -1) >= 0 &&
          (!l.packing || (draft.quantities[l.id] ?? 0) % l.packing.quantity === 0) &&
          (draft.quantities[l.id] ?? Infinity) <= demandLineLimit(l),
      ),
  };
}

// A retry of an uncertain result must send the identical request ID and quantities.
// Only a confirmed rejection before writing may receive a new request ID.
export async function submitDraft(
  draft: DemandDraft,
  create: (body: object) => Promise<{
    id: number;
    recovered: boolean;
    simulation?: boolean;
    demand?: Demand;
    operationId?: string;
    routeLinked?: boolean;
    routeError?: string;
  }>,
): Promise<DemandDraft> {
  if (!draft.preview || !["ready", "uncertain"].includes(draft.state) || !draftTotals(draft).valid)
    return draft;
  const p = draft.preview;
  try {
    const result = await create({
      mode: draft.mode ?? "par",
      machineId: p.machineId,
      installationId: p.installationId,
      categoryId: p.categoryId,
      fingerprint: p.fingerprint,
      requestId: draft.requestId,
      ...(draft.allowAdditional ? { allowAdditional: true } : {}),
      ...(draft.routeSessionId
        ? { routeSessionId: draft.routeSessionId, transportDate: draft.transportDate }
        : {}),
      lines: p.lines.map((l) => ({ id: l.id, quantity: draft.quantities[l.id] ?? 0 })),
    });
    return {
      ...draft,
      state: "created",
      createdDemand: result.demand,
      vmId: result.id,
      ...(result.operationId ? { operationId: result.operationId } : {}),
      ...(result.routeLinked !== undefined ? { routeLinked: result.routeLinked } : {}),
      ...(result.routeError ? { routeError: result.routeError } : {}),
      message: result.simulation
        ? "Simulação criada no Logística"
        : result.recovered
          ? "Criação confirmada no VM"
          : "Criada no VM",
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Não foi possível confirmar a criação.";
    if (error instanceof CDRequestError && error.status === 409 && error.preview) {
      const live = error.preview;
      const previous = new Map(p.lines.map((l) => [l.id, l]));
      const quantities = Object.fromEntries(
        live.lines.map((l) => {
          const old = previous.get(l.id),
            value = draft.quantities[l.id];
          const reduced =
            old?.productId === l.productId && value !== undefined && value < old.quantity;
          const amount =
            draft.mode === "custom"
              ? old?.productId === l.productId
                ? Math.min(value ?? 0, l.quantity)
                : 0
              : reduced
                ? Math.min(value, l.quantity)
                : l.quantity;
          return [
            l.id,
            l.packing ? Math.floor(amount / l.packing.quantity) * l.packing.quantity : amount,
          ];
        }),
      );
      return {
        ...draft,
        preview: live,
        quantities,
        requestId: crypto.randomUUID(),
        state: "review",
        message,
      };
    }
    const rejected =
      error instanceof CDRequestError && [400, 401, 403, 409, 422].includes(error.status);
    return { ...draft, state: rejected ? "blocked" : "uncertain", message };
  }
}

/** An interrupted write is reconciled by reading its stable tag, never by posting again. */
export async function checkDraft(
  draft: DemandDraft,
  read: (body: object) => Promise<{
    found: boolean;
    id?: number;
    recovered?: boolean;
    simulation?: boolean;
    operationId?: string;
    routeLinked?: boolean;
  }>,
): Promise<DemandDraft> {
  const next = await submitDraft(draft, async (body) => {
    const result = await read(body);
    if (!result.found || !result.id)
      throw new Error(
        "Resultado ainda não confirmado. Consulte novamente; nenhum pedido foi reenviado.",
      );
    return { ...result, id: result.id, recovered: true };
  });
  return next.state === "created" ? next : { ...draft, state: "uncertain", message: next.message };
}

/** Reserve suggestions across this list in its visible order, without writing stock. */
export function allocateSuggestions(drafts: DemandDraft[]): DemandDraft[] {
  const remaining = new Map<string, number>();
  for (const d of drafts) {
    if (!d.preview || !holdsBatchStock(d)) continue;
    for (const line of d.preview.lines) {
      if (line.available == null || line.distributionCenterId == null) continue;
      const key = `${line.distributionCenterId}-${line.productId}`;
      remaining.set(key, Math.min(remaining.get(key) ?? line.available, line.available));
    }
  }
  // Preserve quantities awaiting review/result instead of allocating their
  // capacity again to a newly searched store.
  for (const d of drafts) {
    if (!d.preview || !holdsBatchStock(d) || ["ready", "empty"].includes(d.state)) continue;
    for (const line of d.preview.lines) {
      if (line.available == null || line.distributionCenterId == null) continue;
      const key = `${line.distributionCenterId}-${line.productId}`;
      remaining.set(
        key,
        Math.max(0, (remaining.get(key) ?? line.available) - (d.quantities[line.id] || 0)),
      );
    }
  }
  return drafts.map((d) => {
    if (!d.preview || !["ready", "empty"].includes(d.state)) return d;
    const quantities = { ...d.quantities };
    for (const line of d.preview.lines) {
      if (line.available == null || line.distributionCenterId == null) continue;
      const key = `${line.distributionCenterId}-${line.productId}`;
      const left = remaining.get(key) ?? line.available;
      let value = Math.min(quantities[line.id] ?? 0, left, demandLineLimit(line));
      if (line.packing) value = Math.floor(value / line.packing.quantity) * line.packing.quantity;
      quantities[line.id] = value;
      remaining.set(key, left - value);
    }
    return {
      ...d,
      ...(d.mode === "custom"
        ? { allocationTargets: d.allocationTargets ?? { ...d.quantities } }
        : {}),
      quantities,
      state: Object.values(quantities).some((q) => q > 0) ? "ready" : "empty",
    };
  });
}

export function batchStockExceeded(drafts: DemandDraft[]) {
  const stock = new Map<string, { available: number; selected: number }>();
  for (const d of drafts) {
    if (!d.preview || !holdsBatchStock(d)) continue;
    for (const l of d.preview.lines) {
      if (l.available == null || l.distributionCenterId == null) continue;
      const key = `${l.distributionCenterId}-${l.productId}`;
      const old = stock.get(key) ?? { available: l.available, selected: 0 };
      stock.set(key, {
        available: Math.min(old.available, l.available),
        selected: old.selected + (d.quantities[l.id] ?? 0),
      });
    }
  }
  return [...stock.values()].some((s) => s.selected > s.available);
}

function holdsBatchStock(d: DemandDraft) {
  return !["created", "queued", "searching", "search_failed"].includes(d.state);
}
/** Preview capacity is shared by exact product + distribution center identities.
 * These are local allocations, never a real inventory reservation. */
export function batchLineStock(
  drafts: DemandDraft[],
  draft: DemandDraft,
  line: DemandPreview["lines"][number],
) {
  let available = line.available ?? null;
  const peers: { store: string; quantity: number }[] = [];
  for (const other of drafts) {
    if (!other.preview || !holdsBatchStock(other)) continue;
    for (const item of other.preview.lines) {
      if (
        line.distributionCenterId == null ||
        item.distributionCenterId !== line.distributionCenterId ||
        item.productId !== line.productId
      )
        continue;
      if (item.available != null)
        available = available == null ? item.available : Math.min(available, item.available);
      if (other.key === draft.key && item.id === line.id) continue;
      const quantity = other.quantities[item.id] ?? 0;
      if (Number.isFinite(quantity) && quantity > 0)
        peers.push({ store: other.locationName, quantity });
    }
  }
  const others = peers.reduce((sum, p) => sum + p.quantity, 0);
  let limit = Math.max(
    0,
    Math.min(demandLineLimit(line), available == null ? line.quantity : available - others),
  );
  if (line.packing) limit = Math.floor(limit / line.packing.quantity) * line.packing.quantity;
  return { available, others, limit, peers };
}
export function updateDraftWithinStock(
  drafts: DemandDraft[],
  key: string,
  update: Partial<DemandDraft>,
) {
  const proposed = drafts.map((d) => (d.key === key ? { ...d, ...update } : d));
  const current = proposed.find((d) => d.key === key);
  if (!current?.preview || !update.quantities) return proposed;
  const quantities = { ...current.quantities };
  const previous = drafts.find((d) => d.key === key);
  const targets = { ...current.allocationTargets };
  for (const line of current.preview.lines) {
    const value = quantities[line.id];
    if (value === undefined || !Number.isFinite(value)) continue;
    if (current.mode === "custom" && !Object.is(value, previous?.quantities[line.id]))
      targets[line.id] = value;
    const capacity = batchLineStock(proposed, current, line);
    quantities[line.id] = Math.max(0, Math.min(value, capacity.limit));
    if (line.packing)
      quantities[line.id] =
        Math.floor(quantities[line.id]! / line.packing.quantity) * line.packing.quantity;
    current.quantities = quantities;
  }
  if (current.mode === "custom") current.allocationTargets = targets;
  return proposed;
}
