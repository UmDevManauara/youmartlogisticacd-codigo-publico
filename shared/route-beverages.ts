import type { Pick, Product } from "../pwa-repositor/src/domain";
export const isBeverage = (p: { category?: string }) =>
  /^bebidas?(\s|$)/i.test((p.category || "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
export function beverageProducts(pick: Pick): Product[] {
  return [
    ...pick.products,
    ...(pick.packs || [])
      .filter((p) => !p.ready)
      .map((p) => ({
        id: p.lineId,
        vmProductId: p.productId,
        name: p.name,
        category: p.category || "",
        requested: p.quantity || p.requested,
        packSize: p.unitsPerPack,
        barcodes: [],
        imageUrl: p.imageUrl,
      })),
  ];
}
export const beverageKey = (p: Product) => `${p.vmProductId}:${Math.max(1, p.packSize || 1)}`;
export function looseDescription(units: number, perPack: number) {
  if (perPack <= 1) return `${units} unidades · embalagem não definida`;
  const packs = Math.floor(units / perPack),
    rest = units % perPack;
  return `${packs} ${packs === 1 ? "fardo" : "fardos"}${rest ? ` + ${rest} un. avulsas` : ""} · ${units} un.`;
}
export type BeverageSource = { id: string; revision: number; store: string; pick: Pick };
export function beverageGroups(sources: BeverageSource[]) {
  const groups = new Map<
    string,
    {
      key: string;
      name: string;
      imageUrl?: string | undefined;
      unitsPerPack: number;
      requested: number;
      allocations: { operationId: string; lineId: string; store: string; remaining: number }[];
    }
  >();
  for (const o of sources)
    for (const p of beverageProducts(o.pick)) {
      if (!isBeverage(p) || !p.vmProductId) continue;
      const entry = o.pick.entries[p.id];
      if (entry && entry.confirmed !== false) continue;
      const closed = (o.pick.boxes || [])
        .filter((b) => b.status === "closed")
        .reduce((n, b) => n + (b.items[p.id] || 0), 0);
      const remaining = Math.max(0, p.requested - closed);
      if (!remaining) continue;
      const key = beverageKey(p);
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          name: p.name,
          imageUrl: p.imageUrl,
          unitsPerPack: Math.max(1, p.packSize || 1),
          requested: 0,
          allocations: [],
        };
        groups.set(key, g);
      }
      g.requested += remaining;
      g.allocations.push({ operationId: o.id, lineId: p.id, store: o.store, remaining });
    }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
export type BeverageAllocation = { operationId: string; lineId: string; quantity: number };
export function prepareBeverageBatch(
  sources: BeverageSource[],
  counts: BeverageAllocation[],
  actor: { id: string; name: string },
  commandId: string,
  now = new Date().toISOString(),
) {
  const required = beverageGroups(sources).flatMap((g) => g.allocations);
  if (!required.length) throw Error("Não há bebidas pendentes nesta rota.");
  if (
    counts.length !== required.length ||
    new Set(counts.map((c) => `${c.operationId}:${c.lineId}`)).size !== counts.length
  )
    throw Error("Revise a distribuição de todas as bebidas por loja.");
  const changes = sources.map((o) => ({ ...o, pick: structuredClone(o.pick) }));
  for (const r of required) {
    const c = counts.find((c) => c.operationId === r.operationId && c.lineId === r.lineId);
    if (!c || !Number.isSafeInteger(c.quantity) || c.quantity < 0 || c.quantity > r.remaining)
      throw Error("Quantidade inválida na distribuição. Não ultrapasse o pedido da loja.");
    const o = changes.find((o) => o.id === r.operationId)!;
    let p = o.pick.products.find((p) => p.id === r.lineId);
    if (!p) {
      p = beverageProducts(o.pick).find((p) => p.id === r.lineId)!;
      const plan = o.pick.packs?.find((pack) => pack.lineId === r.lineId);
      if (plan) p = { ...p, requested: plan.requested };
      o.pick.products.push(p);
      o.pick.packs = o.pick.packs?.filter((p) => p.lineId !== r.lineId) || [];
    }
    const previous = (o.pick.boxes || [])
      .filter((b) => b.status === "closed")
      .reduce((n, b) => n + (b.items[p.id] || 0), 0);
    o.pick.entries[p.id] = {
      quantity: previous + c.quantity,
      confirmed: true,
      by: actor.name,
      at: now,
    };
    if (c.quantity) {
      const id = crypto.randomUUID();
      (o.pick.boxes ||= []).push({
        id,
        code: `BF-${id.replace(/-/g, "").toUpperCase()}`,
        number: 0,
        kind: "beverage",
        productName: p.name,
        unitsPerPack: Math.max(1, p.packSize || 1),
        status: "closed",
        items: { [p.id]: c.quantity },
        openedAt: now,
        closedAt: now,
        closedBy: actor.name,
        closedById: actor.id,
      });
    }
  }
  return changes
    .filter((o) => required.some((r) => r.operationId === o.id))
    .map((o) => {
      o.pick.status = "in_separation";
      o.pick.startedAt ||= now;
      if (
        !o.pick.boxes?.some((b) => b.status === "open") &&
        o.pick.products.every(
          (p) => o.pick.entries[p.id]?.confirmed !== false && !!o.pick.entries[p.id],
        ) &&
        (o.pick.packs || []).every((p) => p.ready)
      ) {
        o.pick.status = "separated";
        o.pick.finishedAt = now;
      }
      return { operationId: o.id, revision: o.revision, pick: o.pick, commandId };
    });
}
