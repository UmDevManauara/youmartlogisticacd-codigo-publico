import { it, expect } from "vitest";
import { apply, initialState, resetState } from "./domain";
it('não reduz quantidades já fechadas ao zerar a quantidade da caixa seguinte',()=>{
 let s=initialState();const id=s.picks[0].id;s=apply(s,{type:'start',id});s=apply(s,{type:'open-box',id});s=apply(s,{type:'save',id,productId:'44541478',quantity:2,by:'Ana',finishProduct:false});s=apply(s,{type:'close-box',id,by:'Ana'});
 expect(()=>apply(s,{type:'save',id,productId:'44541478',quantity:0,by:'Ana'})).toThrow('Abra');
 s=apply(s,{type:'open-box',id});s=apply(s,{type:'save',id,productId:'44541478',quantity:0,by:'Ana',finishProduct:false});expect(s.picks[0].entries['44541478'].quantity).toBe(2);expect(s.picks[0].boxes![0].items['44541478']).toBe(2);expect(()=>apply(s,{type:'remove',id,productId:'44541478'})).toThrow('bloqueado');
});
it("divide um produto em caixas sequenciais, preservando conteúdo fechado e código após F5", () => {
  let s = initialState();
  const id = s.picks[0].id;
  s = apply(s, { type: "start", id });
  s = apply(s, { type: "open-box", id });
  const code = s.picks[0].boxes![0].code;
  expect(code).toMatch(/^YCD-000001$/);
  s = apply(s, {
    type: "save",
    id,
    productId: "44541478",
    quantity: 1,
    by: "Ana",
    finishProduct: false,
  });
  s = apply(s, { type: "close-box", id, by: "Ana" });
  expect(s.picks[0].entries["44541478"].confirmed).toBe(false);
  expect(() => apply(s, { type: "remove", id, productId: "44541478" })).toThrow("bloqueado");
  s = apply(JSON.parse(JSON.stringify(s)), { type: "open-box", id });
  expect(s.picks[0].boxes![1].code).toBe("YCD-000002");
  s = apply(s, {
    type: "save",
    id,
    productId: "44541478",
    quantity: 2,
    by: "Ana",
    finishProduct: true,
  });
  s = apply(s, { type: "save", id, productId: "44541474", quantity: 3, by: "Ana" });
  s = apply(s, { type: "close-box", id, by: "Ana" });
  s = apply(s, { type: "finish", id });
  expect(s.picks[0].entries["44541478"].quantity).toBe(3);
  expect(s.picks[0].boxes![0].items["44541478"]).toBe(1);
});
it("bloqueia caixa duplicada, fechamento vazio e separação sem caixa", () => {
  let s = initialState();
  const id = s.picks[0].id;
  s = apply(s, { type: "start", id });
  expect(() =>
    apply(s, { type: "save", id, productId: "44541478", quantity: 1, by: "Ana" }),
  ).toThrow("Abra");
  s = apply(s, { type: "open-box", id });
  expect(() => apply(s, { type: "open-box", id })).toThrow("aberta");
  expect(() => apply(s, { type: "close-box", id, by: "Ana" })).toThrow("Adicione");
});
it("mantém sequência por ID do local entre picklists, descartes e reinício do teste", () => {
  let s = initialState();
  const id = s.picks[0].id;
  s = apply(s, { type: "start", id });
  s = apply(s, { type: "open-box", id });
  s = apply(s, { type: "discard-box", id });
  s.picks.push({
    ...structuredClone(s.picks[0]),
    id: "outra-picklist",
    store: "Youmart CD renomeada",
    status: "pending",
    boxes: [],
    entries: {},
  });
  s = apply(s, { type: "start", id: "outra-picklist" });
  s = apply(s, { type: "open-box", id: "outra-picklist" });
  expect(s.picks.at(-1)!.boxes![0].code).toBe("YCD-000002");
  s = resetState(s);
  s = apply(s, { type: "start", id });
  s = apply(s, { type: "open-box", id });
  expect(s.picks[0].boxes![0].code).toBe("YCD-000003");
});
it("fixa a sigla por local e diferencia condomínios com mesmas iniciais", () => {
  let s = initialState();
  const id = s.picks[0].id;
  s.picks[0].store = "Forest Hill";
  s.picks[0].storeId = 900001;
  s = apply(s, { type: "start", id });
  s = apply(s, { type: "open-box", id });
  expect(s.picks[0].boxes![0].code).toBe("FH-000001");
  s = apply(s, { type: "discard-box", id });
  s.picks[0].store = "Nome alterado";
  s = apply(s, { type: "open-box", id });
  expect(s.picks[0].boxes![0].code).toBe("FH-000002");
  s.picks.push({
    ...structuredClone(s.picks[0]),
    id: "outro-local",
    store: "Forest House",
    storeId: 900002,
    boxes: [],
    entries: {},
  });
  s = apply(s, { type: "open-box", id: "outro-local" });
  expect(s.picks.at(-1)!.boxes![0].code).toBe("FHA-000001");
});
it("preserva códigos legados e bloqueia estouro da sequência", () => {
  let s = initialState();
  const id = s.picks[0].id;
  s = apply(s, { type: "start", id });
  s = apply(s, { type: "open-box", id });
  s.picks[0].boxes![0].code = "AB1234-01";
  s.picks[0].boxes![0].status = "closed";
  s = apply(s, { type: "open-box", id });
  expect(s.picks[0].boxes![0].code).toBe("AB1234-01");
  expect(s.picks[0].boxes![1].code).toBe("YCD-000002");
  s = apply(s, { type: "discard-box", id });
  s.boxSeries!["vm:182548"].lastNumber = 999999;
  expect(() => apply(s, { type: "open-box", id })).toThrow("esgotada");
});
