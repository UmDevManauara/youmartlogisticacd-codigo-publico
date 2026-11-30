import { it, expect } from "vitest";
import { wrongRouteBoxes } from "../../src/features/picklist-cd/route-alerts";
import type { Occurrence } from "../../src/lib/occurrences-contract";
const alert = (override: Partial<Occurrence> = {}) =>
  ({
    operacao_id: "order",
    tipo: "fora_rota",
    caixa: "BOX-1",
    status: "aberta",
    dados: { rota_errada: true },
    ...override,
  }) as Occurrence;
it("highlights only confirmed wrong-route boxes of the exact order", () => {
  expect(
    wrongRouteBoxes(
      [alert(), alert({ operacao_id: "other" }), alert({ caixa: "BOX-2", dados: {} })],
      "order",
    ),
  ).toEqual(["BOX-1"]);
});
it("keeps urgency during handling and clears it after resolution or rejection", () => {
  expect(
    wrongRouteBoxes(
      [
        alert({ status: "em_tratamento" }),
        alert({ caixa: "BOX-2", status: "resolvida" }),
        alert({ caixa: "BOX-3", status: "recusada" }),
      ],
      "order",
    ),
  ).toEqual(["BOX-1"]);
});
it("does not multiply the same physical box when there are repeated reports", () => {
  expect(wrongRouteBoxes([alert(), alert()], "order")).toEqual(["BOX-1"]);
});
