import type { Pick as Demand } from "../../pwa-repositor/src/domain";
import type { DriverRoute } from "./driver-contract";
import type { VmLifecycle } from "./cd/vm-lifecycle";
export type ChecklistOperation = {
  id: string;
  vm_id: number;
  local_id: string;
  local_nome: string;
  rota_local_sessao: string | null;
  etapa: string;
  dados: Demand;
  vm_estado?: VmLifecycle | null;
  vm_verificacao_indisponivel?: boolean;
};
export type ChecklistVolume = {
  beverage?: boolean;
  kind: "box" | "pack";
  label: string;
  count: number;
  units: number;
};
export type ChecklistStore = {
  id: string;
  name: string;
  picklists: number[];
  volumes: ChecklistVolume[];
};
export type RouteChecklist = {
  id: string;
  title: string;
  date: string;
  driver: string;
  plate: string;
  ready: boolean;
  total: number;
  completed: number;
  boxes: number;
  packs: number;
  stores: ChecklistStore[];
  orders: { id: string; picklist: number; store: string; ready: boolean; issues: string[] }[];
  beverages?: { name: string; units: number; unitsPerPack: number }[];
  generatedAt: string;
};
export function buildRouteChecklist(
  id: string,
  route: DriverRoute,
  operations: ChecklistOperation[],
  now = new Date(),
): RouteChecklist {
  const orders: RouteChecklist["orders"] = [];
  const stores = new Map<string, ChecklistStore>();
  const codes = new Set<string>();
  const beverages = new Map<string, { name: string; units: number; unitsPerPack: number }>();
  for (const op of operations.filter((o) => o.rota_local_sessao === id)) {
    if (
      op.vm_estado?.status === "cancelled" ||
      (op.vm_estado?.status === "applied" && op.etapa !== "abastecido")
    )
      continue;
    const issues: string[] = [];
    if (op.etapa === "separacao" || op.dados.status !== "separated")
      issues.push("Separação não concluída");
    if (
      !["estoque_pronto", "coletado", "transito", "entregue", "conferindo", "abastecido"].includes(
        op.etapa,
      ) &&
      op.etapa !== "separacao"
    )
      issues.push("Pedido fora do fluxo de transporte");
    if (op.vm_estado?.status === "missing") issues.push("Pedido indisponível no VM");
    if (op.vm_verificacao_indisponivel)
      issues.push("A confirmação do VM está indisponível. Atualize antes de gerar.");
    if (!route.stops.some((s) => s.vmLocationIds.includes(Number(op.local_id))))
      issues.push("Loja não pertence ao planejamento desta rota");
    const boxes = op.dados.boxes || [],
      packs = (op.dados.packs || []).filter((p) => p.quantity > 0);
    if (boxes.some((b) => b.status !== "closed" || b.provisional))
      issues.push("Há caixa aberta ou etiqueta provisória");
    if (packs.some((p) => !p.ready)) issues.push("Há pack não concluído");
    if (!boxes.length && !packs.length) issues.push("Pedido sem caixas ou packs");
    const store = stores.get(op.local_id) || {
      id: op.local_id,
      name: op.local_nome,
      picklists: [],
      volumes: [],
    };
    store.picklists.push(op.vm_id);
    for (const box of boxes.filter((b) => b.status === "closed" && !b.provisional)) {
      const units = Object.values(box.items).reduce((s, n) => s + n, 0);
      if (!box.code || codes.has(box.code)) issues.push("Código de caixa ausente ou duplicado");
      if (units <= 0) issues.push("Há caixa sem produtos");
      codes.add(box.code);
      if (box.kind === "beverage") {
        const per = Math.max(1, box.unitsPerPack || 1),
          name = box.productName || "Bebida",
          key = `${name}:${per}`,
          old = beverages.get(key);
        beverages.set(key, { name, units: units + (old?.units || 0), unitsPerPack: per });
        store.volumes.push({
          kind: "pack",
          beverage: true,
          label: `${name} · ${per} un./fardo · ${units} un. para a loja`,
          count: Math.floor(units / per),
          units,
        });
      } else store.volumes.push({ kind: "box", label: box.code, count: 1, units });
    }
    for (const pack of packs) {
      if (
        !Number.isInteger(pack.count) ||
        pack.count < 1 ||
        pack.unitsPerPack < 1 ||
        pack.quantity !== pack.count * pack.unitsPerPack
      )
        issues.push("Quantidade de packs inconsistente");
      store.volumes.push({
        kind: "pack",
        label: `${pack.name} · ${pack.unitsPerPack} un./pack`,
        count: pack.count,
        units: pack.quantity,
      });
    }
    stores.set(op.local_id, store);
    orders.push({
      id: op.id,
      picklist: op.vm_id,
      store: op.local_nome,
      ready: issues.length === 0,
      issues: [...new Set(issues)],
    });
  }
  const ordered = [...stores.values()].sort((a, b) => {
    const index = (s: ChecklistStore) =>
      route.stops.findIndex((p) => p.vmLocationIds.includes(Number(s.id)));
    return index(a) - index(b) || a.name.localeCompare(b.name, "pt-BR");
  });
  const volumes = ordered.flatMap((s) => s.volumes);
  return {
    id,
    title: route.title || "Rota do caminhão",
    date: route.date,
    driver: route.driver.name,
    plate: route.driver.plate || "",
    ready: orders.length > 0 && orders.every((o) => o.ready),
    total: orders.length,
    completed: orders.filter((o) => o.ready).length,
    boxes: volumes.filter((v) => v.kind === "box").length,
    packs:
      volumes.filter((v) => v.kind === "pack" && !v.beverage).reduce((s, v) => s + v.count, 0) +
      [...beverages.values()].reduce((s, b) => s + Math.floor(b.units / b.unitsPerPack), 0),
    stores: ordered,
    orders,
    beverages: [...beverages.values()],
    generatedAt: now.toISOString(),
  };
}
