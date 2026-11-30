import type { Pick as Demand } from "../../../pwa-repositor/src/domain";
import type { VmLifecycle } from "@/lib/cd/vm-lifecycle";
export type Operation = {
  divergencias_estoque?: {
    extras: number;
    contagem: number;
    pendentes: number;
    resolvidas: number;
    total: number;
  };
  recuperacao_caixa?: {
    codigo: string;
    origem_id: string;
    local_encontrado: string | null;
    local_encontrado_nome?: string | null;
  };
  designar_nova_rota?: boolean;
  simulacao?: boolean;
  abastecimento_app?: {
    state: string;
    error: string | null;
    checked: number;
    differences: number;
    at: string;
    by: string;
    source?: string;
  } | null;
  vm_estado?: VmLifecycle | null;
  vm_verificacao_indisponivel?: boolean;
  rota_local_sessao?: string | null;
  rota_data?: string | null;
  local_id?: string;
  id: string;
  vm_id: number;
  data_rota: string;
  rota: string;
  liberada: boolean;
  etapa: string;
  revisao: number;
  pronto_em: string | null;
  criado_em?: string;
  dados: Demand;
};
export type HistoryEvent = {
  id: string;
  at: string;
  action: string;
  label: string;
  actor: string;
  reason?: string;
  revision?: number;
};
export function pendingSupplyAge(o: Pick<Operation, "etapa" | "data_rota">, referenceDate: string) {
  if (!["entregue", "conferindo"].includes(o.etapa)) return null;
  const day = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value + "T00:00:00Z") : NaN;
  const days = Math.round((day(referenceDate) - day(o.data_rota)) / 86400000);
  if (!Number.isFinite(days) || days < 1) return null;
  return days === 1 ? "De ontem" : `Há ${days} dias`;
}
export type MerchandiseCounts = {
  separacao: number;
  transporte: number;
  abastecimento: number;
  ocorrencias?: number;
  alertasRotaErrada?: Partial<Record<"separacao" | "transporte" | "abastecimento", number>>;
  historico?: number;
};
export function inMerchandiseHistory(o: Operation) {
  return o.etapa === "abastecido" || ["applied", "cancelled"].includes(o.vm_estado?.status || "");
}
/** O estado final no VM prevalece sobre uma etapa local que ficou para trás. */
export function activeMerchandiseOperation(o: Operation, date: string) {
  if (o.vm_estado?.status === "cancelled") return false;
  // Uma conclusão confirmada pelo app também registra "applied". Ela pertence
  // à coluna de concluídos do seu dia; somente a aplicação externa sai do fluxo.
  if (o.etapa === "abastecido") return o.data_rota === date;
  return o.vm_estado?.status !== "applied";
}
export function countLocations(operations: Operation[]) {
  return new Set(operations.map((o) => String(o.local_id || o.dados.storeId || o.id))).size;
}
export function merchandiseCounts(operations: Operation[], date: string): MerchandiseCounts {
  const stages = {
    separacao: ["separacao", "estoque_pronto", "coletado", "retornado_cd"],
    transporte: ["coletado", "transito", "entregue"],
    abastecimento: ["entregue", "conferindo", "abastecido"],
  };
  return Object.fromEntries(
    Object.entries(stages).map(([view, allowed]) => [
      view,
      countLocations(
        operations.filter(
          (o) =>
            activeMerchandiseOperation(o, date) &&
            allowed.includes(o.etapa) &&
            (o.etapa !== "separacao" || o.liberada) &&
            (o.data_rota === date ||
              (view === "transporte"
                ? ["coletado", "transito"]
                : view === "abastecimento"
                  ? ["entregue", "conferindo"]
                  : stages.separacao
              ).includes(o.etapa)),
        ),
      ),
    ]),
  ) as Pick<MerchandiseCounts, "separacao" | "transporte" | "abastecimento">;
}
export function operationStatus(o: Operation) {
  if (o.etapa === "retornado_cd") return { label: "Retornado ao CD", rank: 2, tone: "waiting" };
  if (o.etapa === "abastecido")
    return { label: "Abastecimento concluído", rank: 7, tone: "delivered" };
  if (o.etapa === "conferindo") return { label: "Em conferência", rank: 6, tone: "checking" };
  if (o.etapa === "entregue") return { label: "Entregue à loja", rank: 5, tone: "delivered" };
  if (o.etapa === "transito") return { label: "Em trânsito", rank: 4, tone: "transit" };
  if (o.etapa === "coletado") return { label: "Coletando", rank: 3, tone: "collecting" };
  if (o.etapa === "estoque_pronto") return { label: "Aguardando coleta", rank: 2, tone: "ready" };
  if (o.dados.status === "separated")
    return { label: "Confirmando no VM", rank: 1, tone: "working" };
  if (o.dados.status === "in_separation")
    return { label: "Em separação", rank: 1, tone: "working" };
  return { label: o.liberada ? "Disponível no PWA" : "A organizar", rank: 0, tone: "waiting" };
}
export function needsAttention(o: Operation) {
  return (
    !!o.recuperacao_caixa ||
    !!o.divergencias_estoque?.pendentes ||
    ["conflict", "error", "uncertain"].includes(o.dados.vmSync?.status || "")
  );
}
export function syncDescription(o: Operation) {
  if (o.simulacao)
    return o.etapa === "estoque_pronto" || o.dados.vmSync?.vmState === "separated"
      ? "Simulação · separação confirmada no Logística"
      : "Simulação · sem envio ao VM";
  const state = o.dados.vmSync;
  return state?.status === "confirmed"
    ? state.vmState === "separated"
      ? "Separação confirmada no VM"
      : "Contagem sincronizada"
    : {
        conflict: "Revisão necessária no VM",
        error: "Envio interrompido",
        uncertain: "Resultado pendente de confirmação",
        pending: "Aguardando sincronização",
        sending: "Sincronizando",
      }[state?.status || ""] || "Conexão não iniciada";
}
export function progress(o: Operation) {
  const total = o.dados.products.reduce((n, p) => n + p.requested, 0);
  const counted = o.dados.products.reduce((n, p) => n + (o.dados.entries[p.id]?.quantity || 0), 0);
  const shortages = o.dados.products.filter(
    (p) =>
      o.dados.entries[p.id]?.confirmed !== false &&
      !!o.dados.entries[p.id] &&
      (o.dados.entries[p.id]?.quantity || 0) < p.requested,
  );
  return { total, counted, shortages };
}
export const actionLabel: Record<string, string> = {
  "bebidas-rota": "Bebidas separadas no consolidado da rota",
  "gestao-corrigir-etapa": "Etapa corrigida pela gestão",
  "gestao-abastecer-simulacao": "Abastecida pela gestão · simulação",
  "descarga-incompleta": "Descarga encerrada com caixas faltantes",
  "motorista-caixa-em-rota-errada": "Caixa identificada em rota errada",
  "simulacao-criada": "Pedido simulado criado no Logística",
  "simulacao-cancelada": "Pedido simulado cancelado · sem alteração no VM",
  "simulacao-abastecida": "Abastecimento simulado concluído · estoque local",
  "cancelamento-solicitado": "Cancelamento solicitado pela gestão",
  "cancelamento-confirmado": "Picklist cancelada pelo Logística",
  "cancelamento-incerto": "Cancelamento pendente de confirmação",
  "cancelamento-recusado": "Cancelamento recusado pelo VM",
  "ocorrencia-aberta": "Ocorrência registrada",
  "ocorrencia-corrigir": "Leitura corrigida com histórico preservado",
  "ocorrencia-autorizar-retorno": "Retorno ao CD autorizado",
  "ocorrencia-receber-retorno": "Caixa recebida de volta no CD",
  "ocorrencia-autorizar-parcial": "Entrega parcial / com avaria autorizada",
  "ocorrencia-autorizar-transferencia": "Transferência autorizada pela gestão",
  "ocorrencia-receber-transferencia": "Caixa conferida no caminhão de destino",
  "ocorrencia-resolver": "Ocorrência resolvida",
  "ocorrencia-recusar": "Solicitação recusada",
  "ocorrencia-assumir": "Gestão assumiu tratamento da ocorrência",
  "rota-local": "Vínculo da rota local atualizado",
  "motorista-load": "Motorista registrou caixa na coleta",
  "motorista-depart": "Motorista iniciou o trajeto",
  "motorista-arrival": "Motorista chegou à loja",
  "motorista-unload": "Motorista descarregou caixa",
  "motorista-deliver": "Motorista registrou a entrega",
  liberar: "Disponibilidade alterada no PWA",
  packs: "Plano de caixas e packs revisado",
  "pack-ready": "Preparação dos packs atualizada",
  start: "Loja assumida",
  save: "Contagem de produto registrada",
  remove: "Contagem de produto desfeita",
  "open-box": "Caixa aberta",
  "close-box": "Caixa fechada",
  "discard-box": "Caixa vazia descartada",
  finish: "Separação concluída no PWA",
  "concluir-packs": "Preparo dos packs concluído",
  transferir: "Loja devolvida ao pool",
  reabrir: "Caixa devolvida para revisão",
  coletar: "Conferência de carregamento iniciada",
  "iniciar-transito": "Transporte iniciado",
  entregar: "Mercadoria entregue à loja",
  "iniciar-conferencia": "Conferência da loja iniciada",
  "concluir-abastecimento": "Abastecimento concluído",
};
