export function cancellationStageMessage(stage: string | undefined): string {
  if (!stage || stage === "separacao" || stage === "estoque_pronto") return "";
  return stage === "abastecido"
    ? "Este pedido já foi abastecido. Registre uma ocorrência em Gestão de Mercadoria para solicitar uma correção."
    : "Esta mercadoria já foi embarcada. Registre uma ocorrência em Gestão de Mercadoria para tratar o retorno ou a perda.";
}
