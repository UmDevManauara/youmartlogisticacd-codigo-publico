import { it, expect } from "vitest";
import { repairPortugueseText } from "../../src/lib/portuguese-text";
import { cancellationStageMessage } from "../../src/lib/cd/cancellation-policy";
it("repairs database messages and preserves correct Portuguese", () => {
  expect(repairPortugueseText("Pedido jÃ¡ embarcado; registre ocorrÃªncia")).toBe(
    "Pedido já embarcado; registre ocorrência",
  );
  expect(repairPortugueseText("OperaÃ§Ã£o nÃ£o encontrada")).toBe("Operação não encontrada");
  expect(repairPortugueseText("ConferÃƒÂªncia")).toBe("Conferência");
  const valid = "SEPARAÇÃO · João · ação · quantidade: 0";
  expect(repairPortugueseText(valid)).toBe(valid);
});
it("offers cancellation before boarding and explains the correct exception process afterwards", () => {
  expect(cancellationStageMessage(undefined)).toBe("");
  expect(cancellationStageMessage("separacao")).toBe("");
  expect(cancellationStageMessage("estoque_pronto")).toBe("");
  for (const state of ["coletado", "transito", "entregue", "conferindo"])
    expect(cancellationStageMessage(state)).toContain("ocorrência em Gestão de Mercadoria");
  expect(cancellationStageMessage("abastecido")).toContain("já foi abastecido");
});
