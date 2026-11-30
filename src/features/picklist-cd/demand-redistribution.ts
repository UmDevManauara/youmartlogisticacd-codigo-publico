import type { DemandDraft } from "./demand-batch";
import { demandLineLimit } from "./demand-batch";
export type AllocationRow = {
  draftKey: string;
  lineId: number;
  store: string;
  category: string;
  balance: number;
  par: number;
  quantity: number;
  cap: number;
  step: number;
  editable: boolean;
  state: DemandDraft["state"];
};
export type ProductAllocation = {
  key: string;
  productId: number;
  centerId: number;
  name: string;
  available: number | null;
  rows: AllocationRow[];
  valid: boolean;
  lowStock: boolean;
};
const editable = (d: DemandDraft) => ["ready", "empty"].includes(d.state);
const included = (d: DemandDraft) =>
  !["created", "queued", "searching", "search_failed"].includes(d.state);
const rowKey = (r: AllocationRow) => `${r.draftKey}:${r.lineId}`;
function targetFor(drafts: DemandDraft[], r: AllocationRow) {
  const d = drafts.find((d) => d.key === r.draftKey),
    requested = d?.mode === "custom" ? (d.allocationTargets?.[r.lineId] ?? r.quantity) : r.cap;
  return Number.isFinite(requested)
    ? Math.max(0, Math.floor(Math.min(r.cap, requested) / r.step) * r.step)
    : 0;
}
export function allocationProducts(drafts: DemandDraft[]): ProductAllocation[] {
  const groups = new Map<string, ProductAllocation>();
  for (const d of drafts) {
    if (!d.preview || !included(d)) continue;
    for (const line of d.preview.lines) {
      if (line.distributionCenterId == null) continue;
      const key = `${line.distributionCenterId}:${line.productId}`;
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          productId: line.productId,
          centerId: line.distributionCenterId,
          name: line.name,
          available: null,
          rows: [],
          valid: true,
          lowStock: false,
        };
        groups.set(key, g);
      }
      if (line.available != null)
        g.available = g.available == null ? line.available : Math.min(g.available, line.available);
      const step = line.packing?.quantity || 1,
        quantity = d.quantities[line.id] ?? 0;
      g.valid &&=
        Number.isSafeInteger(d.quantities[line.id]) &&
        Number.isSafeInteger(step) &&
        step > 0 &&
        quantity >= 0 &&
        quantity % step === 0;
      g.rows.push({
        draftKey: d.key,
        lineId: line.id,
        store: d.locationName,
        category: d.categoryName,
        balance: line.balance,
        par: line.par,
        quantity: Number.isFinite(quantity) ? quantity : 0,
        cap: Math.max(0, Math.floor(demandLineLimit(line) / step) * step),
        step,
        editable: editable(d),
        state: d.state,
      });
    }
  }
  for (const g of groups.values()) {
    const wanted = g.rows.reduce((n, r) => n + (r.editable ? targetFor(drafts, r) : r.quantity), 0);
    g.lowStock = g.available != null && wanted > g.available;
    if (g.available != null) g.valid &&= Number.isFinite(g.available) && g.available >= 0;
  }
  return [...groups.values()]
    .filter((g) => g.rows.some((r) => r.cap > 0 || r.quantity > 0))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.centerId - b.centerId);
}
export function allocationFree(g: ProductAllocation) {
  return g.available == null
    ? 0
    : Math.max(0, g.available - g.rows.reduce((n, r) => n + r.quantity, 0));
}
function updateQuantities(drafts: DemandDraft[], values: Map<string, number>) {
  return drafts.map((d) => {
    if (!editable(d)) return d;
    const quantities = { ...d.quantities };
    let changed = false;
    for (const line of d.preview?.lines || []) {
      const value = values.get(`${d.key}:${line.id}`);
      if (value !== undefined && value !== quantities[line.id]) {
        quantities[line.id] = value;
        changed = true;
      }
    }
    return changed
      ? {
          ...d,
          quantities,
          state: Object.values(quantities).some((q) => q > 0)
            ? ("ready" as const)
            : ("empty" as const),
        }
      : d;
  });
}
/** Moves one unit/whole pack through the free pool. Never silently takes from another store. */
export function adjustAllocation(
  drafts: DemandDraft[],
  productKey: string,
  draftKey: string,
  lineId: number,
  direction: 1 | -1,
) {
  const g = allocationProducts(drafts).find((g) => g.key === productKey),
    row = g?.rows.find((r) => r.draftKey === draftKey && r.lineId === lineId);
  if (!g || !g.valid || g.available == null || !row?.editable) return drafts;
  const quantity = row.quantity + direction * row.step;
  if (quantity < 0 || quantity > row.cap || (direction === 1 && allocationFree(g) < row.step))
    return drafts;
  return updateQuantities(drafts, new Map([[rowKey(row), quantity]]));
}
/** Prioritize zero balances, then lower balances; fair whole-pack rounds within each balance tier. */
export function redistributeLowStock(drafts: DemandDraft[]) {
  const values = new Map<string, number>();
  for (const g of allocationProducts(drafts)) {
    if (!g.lowStock || !g.valid || g.available == null) continue;
    const rows = g.rows
      .filter((r) => r.editable)
      .map((r) => ({
        ...r,
        cap: targetFor(drafts, r),
        quantity: 0,
      }));
    let left = Math.max(
      0,
      g.available - g.rows.filter((r) => !r.editable).reduce((n, r) => n + r.quantity, 0),
    );
    const tiers = [...new Set(rows.map((r) => Math.max(0, r.balance)))].sort((a, b) => a - b);
    for (const tier of tiers) {
      const bucket = rows.filter((r) => Math.max(0, r.balance) === tier);
      while (true) {
        const active = bucket.filter((r) => r.quantity + r.step <= r.cap && r.step <= left);
        if (!active.length) break;
        const rounds = Math.min(
          Math.floor(left / active.reduce((n, r) => n + r.step, 0)),
          ...active.map((r) => Math.floor((r.cap - r.quantity) / r.step)),
        );
        if (rounds > 0) {
          for (const r of active) {
            r.quantity += rounds * r.step;
            left -= rounds * r.step;
          }
        } else {
          for (const r of active) {
            if (r.step <= left) {
              r.quantity += r.step;
              left -= r.step;
            }
          }
        }
      }
    }
    for (const r of rows) values.set(rowKey(r), r.quantity);
  }
  return updateQuantities(drafts, values);
}
/** Apply only edited quantities, rejecting a batch changed since the dialog was opened. */
export function applyAllocationChanges(
  current: DemandDraft[],
  baseline: DemandDraft[],
  proposed: DemandDraft[],
) {
  const values = new Map<string, number>();
  for (const d of proposed) {
    const before = baseline.find((b) => b.key === d.key),
      now = current.find((c) => c.key === d.key);
    if (!before) continue;
    for (const line of d.preview?.lines || []) {
      const q = d.quantities[line.id];
      if (Object.is(q, before.quantities[line.id])) continue;
      if (
        !now ||
        !editable(now) ||
        now.requestId !== before.requestId ||
        now.preview?.fingerprint !== before.preview?.fingerprint ||
        !Object.is(now.quantities[line.id], before.quantities[line.id])
      )
        throw Error("A lista mudou. Reabra a distribuição para revisar.");
      values.set(`${d.key}:${line.id}`, q!);
    }
  }
  const next = updateQuantities(current, values);
  for (const g of allocationProducts(next)) {
    if (!g.rows.some((r) => values.has(rowKey(r)))) continue;
    if (
      !g.valid ||
      g.available == null ||
      g.rows.some((r) => r.editable && r.quantity > r.cap) ||
      g.rows.reduce((n, r) => n + r.quantity, 0) > g.available
    )
      throw Error("A distribuição ultrapassa o estoque disponível ou os limites do pedido.");
  }
  return next.map((d) => {
    if (d.mode !== "custom") return d;
    const targets = { ...d.allocationTargets };
    for (const line of d.preview?.lines || [])
      if (values.has(`${d.key}:${line.id}`)) targets[line.id] = d.quantities[line.id]!;
    return { ...d, allocationTargets: targets };
  });
}
