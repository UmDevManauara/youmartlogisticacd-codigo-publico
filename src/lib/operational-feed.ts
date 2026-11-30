import type { OperationalError } from "./operational-errors-contract";
import { occurrenceLabels, type Occurrence } from "./occurrences-contract";
export const feedStages = {
  separacao: "Separação",
  motorista: "Motorista",
  abastecimento_visita: "Abastecimento",
  gestao: "Gestão / origem não informada",
};
export type FeedStage = keyof typeof feedStages;
export type OperationalFeedRow = {
  id: string;
  source: "quantity" | "occurrence";
  stage: FeedStage;
  date: string;
  store: string;
  box: string;
  picklist: number | null;
  product: string;
  description: string;
  actor: string;
  state: string;
  closed: boolean;
  simulation: boolean | null;
  expected: number | null;
  counted: number | null;
  unit: "un." | "caixas" | null;
};
export function quantityFeedRow(
  r: OperationalError & { cd_operacoes?: { simulacao: boolean } },
): OperationalFeedRow {
  const delta = r.conferido_inicial - r.enviado;
  return {
    id: r.id,
    source: "quantity",
    stage: r.origem,
    date: r.criado_em,
    store: r.local_nome,
    box: r.codigo,
    picklist: r.vm_id,
    product: r.produto_nome,
    actor: r.conferente,
    description: `${delta < 0 ? "Faltaram" : "Sobraram"} ${Math.abs(delta)} un. · ${r.origem === "separacao" ? "Solicitado" : "Enviado"}: ${r.enviado} · ${r.origem === "separacao" ? "Separado" : "Conferido"}: ${r.conferido_inicial}${r.conferido_atual !== r.conferido_inicial ? ` · Recontagem: ${r.conferido_atual}` : ""}`,
    state: r.estado,
    closed: r.estado === "resolvido",
    simulation: r.cd_operacoes?.simulacao ?? null,
    expected: r.enviado,
    counted: r.conferido_inicial,
    unit: "un.",
  };
}
export function occurrenceFeedRow(r: Occurrence, actor: string, role?: string): OperationalFeedRow {
  const op = r.cd_operacoes as
    (NonNullable<Occurrence["cd_operacoes"]> & { vm_id?: number; simulacao?: boolean }) | null;
  // Legacy automatic store-check records carry differences; other unknown actors must not be labelled as drivers.
  const stage: FeedStage =
    role === "motorista" || r.dados.origem === "App Motorista"
      ? "motorista"
      : role === "separador"
        ? "separacao"
        : role === "repositor" || r.dados.differences
          ? "abastecimento_visita"
          : "gestao";
  return {
    id: r.id,
    source: "occurrence",
    stage,
    date: r.criado_em,
    store: op?.local_nome || (r.sessao_id ? "Problema da rota" : "Loja não informada"),
    box: r.caixa,
    picklist: op?.vm_id ?? null,
    product: r.dados.product || "",
    actor,
    description: `${occurrenceLabels[r.tipo] || r.tipo}: ${r.motivo}${r.dados.faltantes?.length ? ` · Caixas faltantes: ${r.dados.faltantes.join(", ")}` : ""}${r.dados.quantity ? ` · ${r.dados.quantity} un. afetadas` : ""}${r.dados.differences?.length ? ` · ${r.dados.differences.map((d) => `${d.product}: enviado ${d.sent}, conferido ${d.received}`).join("; ")}` : ""}`,
    state: r.status,
    closed: ["resolvida", "recusada"].includes(r.status),
    simulation: op?.simulacao ?? null,
    expected: null,
    counted: null,
    unit: null,
  };
}
