import { describe, it, expect } from "vitest";
import { apply, initialState } from "./domain";
describe("Separação no fluxo VMstock", () => {
  it("preserva demanda, registra falta e bloqueia edição após finalizar", () => {
    let s = initialState();
    const id = s.picks[0].id;
    s = apply(s, { type: "start", id });
    s = apply(s, { type: "open-box", id });
    s = apply(s, { type: "save", id, productId: "44541478", quantity: 3, by: "Ana" });
    s = apply(s, { type: "save", id, productId: "44541474", quantity: 2, by: "Ana" });
    s = apply(s, { type: "close-box", id, by: "Ana" });
    s = apply(s, { type: "finish", id });
    expect(s.picks[0].status).toBe("separated");
    expect(s.picks[0].products[1].requested).toBe(3);
    expect(s.picks[0].entries["44541474"].quantity).toBe(2);
    expect(() => apply(s, { type: "remove", id, productId: "44541474" })).toThrow("bloqueada");
  });
  it("zero processado difere de produto não tratado", () => {
    let s = initialState();
    const id = s.picks[0].id;
    s = apply(s, { type: "start", id });
    s = apply(s, { type: "open-box", id });
    expect(() => apply(s, { type: "finish", id })).toThrow("caixa");
    for (const product of s.picks[0].products)
      s = apply(s, { type: "save", id, productId: product.id, quantity: 0, by: "Ana" });
    s = apply(s, { type: "discard-box", id });
    expect(apply(s, { type: "finish", id }).picks[0].status).toBe("separated");
  });
  it("valida excedentes por saldo conhecido e não aceita quantidades inválidas", () => {
    let s = initialState();
    const id = s.picks[0].id;
    s = apply(s, { type: "start", id });
    s = apply(s, { type: "open-box", id });
    expect(
      apply(s, { type: "save", id, productId: "44541478", quantity: 4, by: "Ana" }).picks[0]
        .entries["44541478"].quantity,
    ).toBe(4);
    expect(() =>
      apply(s, { type: "save", id, productId: "44541478", quantity: 9999, by: "Ana" }),
    ).toThrow("disponível");
    expect(() =>
      apply(s, { type: "save", id, productId: "44541478", quantity: -1, by: "Ana" }),
    ).toThrow("válida");
  });
  it("inclui bebidas e permite desfazer antes do encerramento", () => {
    let s = initialState();
    const p = s.picks[1];
    expect(p.products.some((p) => p.category.toLowerCase().includes("bebida"))).toBe(true);
    s = apply(s, { type: "start", id: p.id });
    s = apply(s, { type: "open-box", id: p.id });
    s = apply(s, { type: "save", id: p.id, productId: p.products[0].id, quantity: 1, by: "Ana" });
    s = apply(s, { type: "remove", id: p.id, productId: p.products[0].id });
    expect(s.picks[1].entries).toEqual({});
  });
});
