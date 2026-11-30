import type { Occurrence } from "@/lib/occurrences-contract";
export function wrongRouteBoxes(occurrences: readonly Occurrence[], operationId: string): string[] {
  return [
    ...new Set(
      occurrences
        .filter(
          (r) =>
            r.operacao_id === operationId &&
            r.tipo === "fora_rota" &&
            r.dados.rota_errada === true &&
            !["resolvida", "recusada"].includes(r.status),
        )
        .map((r) => r.caixa)
        .filter(Boolean),
    ),
  ];
}
