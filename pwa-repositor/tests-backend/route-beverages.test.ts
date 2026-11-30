import { describe, it, expect } from "vitest";
import { beverageGroups, prepareBeverageBatch, isBeverage } from "../../shared/route-beverages";
import { desiredLines } from "../../src/lib/cd/operations";
import type { Pick } from "../src/domain";
const pick = (id: string, store: string, quantity = 12): Pick => ({
  id,
  store,
  storeId: 1,
  machine: "VM",
  route: "Rota",
  category: "Bebidas, congelados, ovos e carvão",
  createdAt: "2026-11-30",
  status: "pending",
  products: [
    {
      id: id + "-line",
      vmProductId: 10,
      name: "Água",
      category: "Bebidas Não Álcoolicas",
      requested: quantity,
      packSize: 6,
      barcodes: ["123"],
    },
  ],
  entries: {},
  boxes: [],
  packs: [],
});
const sources = () => [
  { id: "op-1", revision: 1, store: "A", pick: pick("1", "A") },
  { id: "op-2", revision: 2, store: "B", pick: pick("2", "B", 6) },
];
describe("bebidas por rota preservam os pedidos do VM", () => {
  it("preserva o pedido original quando a gestão já planejou fardos completos",()=>{
    const p=pick("pack","A",10);p.products=[];p.packs=[{lineId:"vm-line",productId:10,name:"Água",category:"Bebidas Não Álcoolicas",requested:10,unitsPerPack:6,count:2,quantity:12,ready:false,responsible:""}];
    const g=beverageGroups([{id:"op",revision:0,store:"A",pick:p}]);expect(g[0]!.requested).toBe(12);
    const [change]=prepareBeverageBatch([{id:"op",revision:0,store:"A",pick:p}],[{operationId:"op",lineId:"vm-line",quantity:12}],{id:"x",name:"X"},"batch");
    expect(change!.pick.products[0]!.requested).toBe(10);expect(desiredLines(change!.pick)["vm-line"]!.quantity).toBe(12);expect(change!.pick.packs).toEqual([]);
  });
  it("agrupa produto e tamanho do fardo; não inclui sorvete, ovos ou carvão", () => {
    const s = sources();
    s[0]!.pick.products.push({
      id: "frozen",
      vmProductId: 20,
      name: "Sorvete",
      category: "Congelados/Frios",
      requested: 3,
      barcodes: [],
    });
    const g = beverageGroups(s);
    expect(g).toHaveLength(1);
    expect(g[0]!.requested).toBe(18);
    expect(g[0]!.allocations).toHaveLength(2);
    expect(isBeverage({ category: "Congelados/Frios" })).toBe(false);
  });
  it("mantém IDs e linhas originais para a futura separação no VM", () => {
    const s = sources();
    const changes = prepareBeverageBatch(
      s,
      [
        { operationId: "op-1", lineId: "1-line", quantity: 12 },
        { operationId: "op-2", lineId: "2-line", quantity: 6 },
      ],
      { id: "actor", name: "Operador" },
      "lote",
    );
    expect(changes.map((c) => c.pick.id)).toEqual(["1", "2"]);
    expect(changes.map((c) => desiredLines(c.pick))).toEqual([
      { "1-line": { quantity: 12, processed: true } },
      { "2-line": { quantity: 6, processed: true } },
    ]);
    expect(changes.every((c) => c.pick.status === "separated")).toBe(true);
    expect(changes[0]!.pick.boxes![0]!.kind).toBe("beverage");
    expect(s[0]!.pick.entries).toEqual({});
  });
  it("falta exige distribuição explícita, sem alterar pedidos nem caixas fechadas", () => {
    const s = sources();
    expect(() =>
      prepareBeverageBatch(
        s,
        [{ operationId: "op-1", lineId: "1-line", quantity: 20 }],
        { id: "x", name: "X" },
        "x",
      ),
    ).toThrow();
    const changes = prepareBeverageBatch(
      s,
      [
        { operationId: "op-1", lineId: "1-line", quantity: 6 },
        { operationId: "op-2", lineId: "2-line", quantity: 0 },
      ],
      { id: "x", name: "X" },
      "x",
    );
    expect(desiredLines(changes[0]!.pick)["1-line"]!.quantity).toBe(6);
    expect(changes[1]!.pick.entries["2-line"]!.quantity).toBe(0);
    expect(changes[0]!.pick.products[0]!.requested).toBe(12);
  });
  it("pedido adicional cria novo complemento sem editar o lote anterior; pedidos mistos continuam em separação", () => {
    const s = sources();
    s[0]!.pick.products.push({
      id: "food",
      name: "Pão",
      category: "Matinal",
      requested: 2,
      barcodes: [],
    });
    const c = prepareBeverageBatch(
      s,
      [
        { operationId: "op-1", lineId: "1-line", quantity: 12 },
        { operationId: "op-2", lineId: "2-line", quantity: 6 },
      ],
      { id: "x", name: "X" },
      "x",
    );
    expect(c[0]!.pick.status).toBe("in_separation");
    expect(
      beverageGroups(
        c.map((o) => ({
          id: o.operationId,
          revision: o.revision,
          store: o.pick.store,
          pick: o.pick,
        })),
      ),
    ).toEqual([]);
    const extra = { id: "op-3", revision: 0, store: "C", pick: pick("3", "C", 6) };
    expect(beverageGroups([...s.slice(0, 0), extra])[0]!.requested).toBe(6);
  });
});
