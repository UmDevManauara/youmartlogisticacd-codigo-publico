import { apply, type Pick, type Command, type PackPlan } from "../../../pwa-repositor/src/domain";
import type { VmLine, VmPick } from "./vmstock";

export function importDemand(detail: VmPick, lines: VmLine[]): Pick {
  if (!detail.location?.id || !detail.location.name || !Number.isSafeInteger(detail.id))
    throw Error("O VM não identificou o local desta demanda.");
  if (
    detail.status !== "confirmed" ||
    detail.separate_status !== "pending" ||
    lines.some((l) => l.separated || (l.separated_quantity ?? 0) > 0)
  )
    throw Error(
      "Importe uma demanda ainda não iniciada no VM. Separações anteriores precisam ser conciliadas antes.",
    );
  if (!lines.length || lines.length > 2000 || new Set(lines.map((l) => l.id)).size !== lines.length)
    throw Error("Lista de produtos inválida ou vazia.");
  const products = lines
    .map((l) => {
      if (
        !Number.isSafeInteger(l.id) ||
        l.id <= 0 ||
        l.pick_list_id !== detail.id ||
        !l.good?.id ||
        !Number.isSafeInteger(l.quantity) ||
        l.quantity < 0 ||
        l.good.fractionable
      )
        throw Error(
          "Esta demanda contém linha inválida ou produto fracionável. Revise no VM antes de liberar.",
        );
      return {
        id: String(l.id),
        vmProductId: l.good.id,
        name: l.good.name,
        category: l.category?.name || "Sem categoria",
        requested: l.quantity,
        barcodes: l.good.barcodes || [],
        imageUrl: safeImage(l.good.image_url),
        packSize: Number.isSafeInteger(l.packing?.quantity) ? l.packing?.quantity : undefined,
      };
    })
    .filter((p) => p.requested > 0);
  if (!products.length) throw Error("A demanda não possui quantidades para separar.");
  return {
    id: String(detail.id),
    storeId: detail.location.id,
    store: detail.location.name,
    machine: detail.machine?.name || detail.machine?.asset_number || "Instalação VM",
    route: "", // VM routes identify VM users, not the truck route.
    category: detail.supply_category?.name || "Mercadoria",
    createdAt: detail.created_at,
    status: "pending",
    products,
    entries: {},
    boxes: [],
    packs: [],
  };
}
export function safeImage(value?: string): string | undefined {
  try {
    const u = new URL(value || "");
    return u.protocol === "https:" && !u.username && !u.password ? u.href : undefined;
  } catch {
    return undefined;
  }
}
export function operatorCommand(
  pick: Pick,
  command: Command,
  actor: { id: string; name: string },
  now?: string,
): Pick {
  if (command.id !== pick.id) throw Error("Comando de outra demanda.");
  const cmd = { ...command, ...("by" in command ? { by: actor.name } : {}) };
  const next = apply({ version: 1, picks: [pick] }, cmd, now).picks[0]!;
  if (command.type === "finish") delete next.reviewReason;
  if (command.type === "close-box") {
    const box = next.boxes?.find(
      (b) => b.closedAt && !pick.boxes?.some((old) => old.id === b.id && old.status === "closed"),
    );
    if (box) box.closedById = actor.id;
  }
  return next;
}
export function desiredLines(pick: Pick): Record<string, { quantity: number; processed: boolean }> {
  const out: Record<string, { quantity: number; processed: boolean }> = {};
  for (const p of pick.products) {
    const entry = pick.entries[p.id];
    out[p.id] = { quantity: entry?.quantity || 0, processed: !!entry };
  }
  for (const p of pick.packs || []) out[p.lineId] = { quantity: p.quantity, processed: p.ready };
  return out;
}
export function readyToFinish(pick: Pick) {
  return (
    pick.status === "separated" &&
    !pick.boxes?.some((b) => b.status === "open") &&
    (pick.packs || []).every((p) => p.ready)
  );
}
export function configurePacks(
  pick: Pick,
  allLines: VmLine[],
  config: {
    lineId: string;
    via: "box" | "pack";
    unitsPerPack: number;
    count: number;
    ready: boolean;
    responsible: string;
  }[],
): Pick {
  if (pick.status !== "pending" || pick.boxes?.length)
    throw Error("Defina os packs antes de liberar a separação.");
  const next = structuredClone(pick),
    ids = new Set<string>();
  const packPlans: PackPlan[] = [];
  const original = new Map(allLines.filter((l) => l.quantity > 0).map((l) => [String(l.id), l]));
  if (config.length !== original.size)
    throw Error("Revise todos os produtos antes de salvar o plano.");
  for (const p of config) {
    const l = original.get(p.lineId);
    if (!l || ids.has(p.lineId)) throw Error("Produto inválido no plano.");
    ids.add(p.lineId);
    if (p.via === "pack") {
      if (
        !Number.isSafeInteger(p.unitsPerPack) ||
        p.unitsPerPack < 1 ||
        !Number.isSafeInteger(p.count) ||
        p.count < 0 ||
        p.count > 10000 ||
        p.unitsPerPack > 10000
      )
        throw Error("Informe uma quantidade válida de packs e unidades.");
      if (p.ready && (!p.responsible.trim() || p.count < 1))
        throw Error("Indique o responsável e a quantidade dos packs prontos.");
      packPlans.push({
        lineId: p.lineId,
        productId: l.good.id,
        name: l.good.name,
        requested: l.quantity,
        imageUrl: safeImage(l.good.image_url),
        category: l.category?.name || "Sem categoria",
        unitsPerPack: p.unitsPerPack,
        count: p.count,
        quantity: p.count * p.unitsPerPack,
        ready: p.ready,
        responsible: p.responsible.trim(),
      });
    }
  }
  const packed = new Set(packPlans.map((p) => p.lineId));
  next.products = allLines
    .filter((l) => l.quantity > 0 && !packed.has(String(l.id)))
    .map((l) => ({
      id: String(l.id),
      vmProductId: l.good.id,
      name: l.good.name,
      requested: l.quantity,
      category: l.category?.name || "Sem categoria",
      barcodes: l.good.barcodes || [],
      imageUrl: safeImage(l.good.image_url),
      packSize: Number.isSafeInteger(l.packing?.quantity) ? l.packing?.quantity : undefined,
    }));
  next.packs = packPlans;
  return next;
}
