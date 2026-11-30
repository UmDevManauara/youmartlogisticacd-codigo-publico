import { describe, it, expect } from "vitest";
import { quantityFeedRow, occurrenceFeedRow } from "../../src/lib/operational-feed";
import type { OperationalError } from "../../src/lib/operational-errors-contract";
import type { Occurrence } from "../../src/lib/occurrences-contract";
describe("Concrete operational occurrence history", () => {
  const quantity = {
    id: "q",
    origem: "abastecimento_visita",
    operacao_id: "op",
    codigo: "YC-000003",
    vm_id: 8,
    local_nome: "Loja",
    produto_nome: "Palitos",
    enviado: 2,
    conferido_inicial: 1,
    conferido_atual: 2,
    conferente: "Ana",
    estado: "pendente",
    criado_em: "2026-11-05T12:00:00Z",
    cd_operacoes: { simulacao: true },
  } as OperationalError & { cd_operacoes: { simulacao: boolean } };
  it("identifies the missing item, box, original count and recount without losing the initial shortage", () => {
    expect(quantityFeedRow(quantity)).toMatchObject({
      stage: "abastecimento_visita",
      product: "Palitos",
      box: "YC-000003",
      simulation: true,
      description: "Faltaram 1 un. · Enviado: 2 · Conferido: 1 · Recontagem: 2",
      closed: false,
    });
  });
  it("distinguishes separation shortage from store counts", () => {
    expect(quantityFeedRow({ ...quantity, origem: "separacao" })).toMatchObject({
      stage: "separacao",
      description: "Faltaram 1 un. · Solicitado: 2 · Separado: 1 · Recontagem: 2",
    });
  });
  const occurrence = {
    id: "i",
    tipo: "outro",
    caixa: "YC-2",
    motivo: "Caixa não encontrada na descarga",
    status: "aberta",
    criado_em: "2026-11-05T13:00:00Z",
    dados: {},
    cd_operacoes: { local_nome: "Loja", simulacao: true, vm_id: 9 },
  } as unknown as Occurrence;
  it("shows an actual driver report without inventing a missing item quantity", () => {
    expect(occurrenceFeedRow(occurrence, "João", "motorista")).toMatchObject({
      stage: "motorista",
      actor: "João",
      box: "YC-2",
      expected: null,
      counted: null,
      closed: false,
    });
    expect(occurrenceFeedRow(occurrence, "João", "motorista").description).toContain(
      "Caixa não encontrada na descarga",
    );
  });
  it("does not label an unknown manager or route-only occurrence as a driver or real operation", () => {
    expect(occurrenceFeedRow({ ...occurrence, cd_operacoes: null }, "Gestor")).toMatchObject({
      stage: "gestao",
      simulation: null,
      picklist: null,
    });
  });
  it("preserves legacy store differences and closed incidents", () => {
    expect(
      occurrenceFeedRow(
        {
          ...occurrence,
          status: "resolvida",
          dados: { differences: [{ product: "Palitos", sent: 2, received: 1 }] },
        },
        "Ana",
      ),
    ).toMatchObject({ stage: "abastecimento_visita", closed: true });
  });
});
