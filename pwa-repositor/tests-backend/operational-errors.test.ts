import { describe, it, expect } from "vitest";
import {
  errorSummary,
  errorRanking,
  type OperationalError,
} from "../../src/lib/operational-errors-contract";
function row(
  id: string,
  origin: "separacao" | "abastecimento_visita",
  sent: number,
  count: number,
  last = count,
) {
  return {
    id,
    origem: origin,
    operacao_id: "op",
    codigo: origin === "separacao" ? "" : "BOX-1",
    enviado: sent,
    conferido_inicial: count,
    conferido_atual: last,
    estado: "pendente",
    local_nome: "Loja",
    produto_nome: "Produto",
    conferente: "Conferente",
  } as OperationalError;
}
describe("Operational error analysis", () => {
  it("keeps separation and replenishment counts independent", () => {
    const s = errorSummary([row("a", "separacao", 3, 2), row("b", "abastecimento_visita", 2, 1)]);
    expect(s).toMatchObject({
      total: 2,
      separacao: 1,
      abastecimento: 1,
      caixas: 1,
      faltas: 2,
      sobras: 0,
    });
  });
  it("does not cancel shortages against surpluses", () => {
    expect(
      errorSummary([
        row("a", "abastecimento_visita", 2, 1),
        row("b", "abastecimento_visita", 2, 3),
      ]),
    ).toMatchObject({ total: 2, faltas: 1, sobras: 1 });
  });
  it("preserves original divergence when recounted and corrected", () => {
    expect(errorSummary([row("a", "separacao", 3, 2, 3)])).toMatchObject({
      total: 1,
      faltas: 1,
      corrigidos: 1,
    });
  });
  it("ranks occurrences without attributing blame to the detector", () => {
    const result = errorRanking(
      [row("a", "separacao", 3, 2), row("b", "abastecimento_visita", 2, 1)],
      "conferente",
    );
    expect(result).toEqual([{ name: "Conferente", count: 2, units: 2 }]);
  });
});
