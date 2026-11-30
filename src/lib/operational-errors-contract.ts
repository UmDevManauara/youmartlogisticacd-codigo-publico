export const errorStates = {
  pendente: "Pendente",
  em_analise: "Em análise",
  resolvido: "Resolvido",
};
export const errorCauses = {
  nao_apurada: "Não apurada",
  separacao: "Separação",
  transporte: "Transporte",
  conferencia: "Conferência",
  cadastro: "Cadastro",
  falta_estoque: "Falta no estoque",
  outro: "Outro",
};
export type ErrorOrigin = "separacao" | "abastecimento_visita";
export type OperationalError = {
  id: string;
  origem: ErrorOrigin;
  operacao_id: string;
  codigo: string;
  linha_id: string;
  vm_id: number;
  local_nome: string;
  produto_nome: string;
  produto_id: number | null;
  enviado: number;
  conferido_inicial: number;
  conferido_atual: number;
  detectado_por: string | null;
  separador_id: string | null;
  estado: keyof typeof errorStates;
  causa: keyof typeof errorCauses;
  responsavel_id: string | null;
  motivo: string | null;
  criado_em: string;
  atualizado_em: string;
  conferente: string;
  separador: string;
  responsavel: string;
  vm_estado?: string | null;
};
export function errorSummary(rows: OperationalError[]) {
  return {
    total: rows.length,
    separacao: rows.filter((r) => r.origem === "separacao").length,
    abastecimento: rows.filter((r) => r.origem === "abastecimento_visita").length,
    caixas: new Set(rows.filter((r) => r.codigo).map((r) => r.operacao_id + ":" + r.codigo)).size,
    pendentes: rows.filter((r) => r.estado !== "resolvido").length,
    faltas: rows.reduce((n, r) => n + Math.max(0, r.enviado - r.conferido_inicial), 0),
    sobras: rows.reduce((n, r) => n + Math.max(0, r.conferido_inicial - r.enviado), 0),
    corrigidos: rows.filter((r) => r.conferido_atual === r.enviado).length,
  };
}
export function errorRanking(
  rows: OperationalError[],
  key: "local_nome" | "produto_nome" | "conferente",
) {
  const groups = new Map<string, { name: string; count: number; units: number }>();
  for (const r of rows) {
    const name = r[key] || "Não identificado",
      prev = groups.get(name) || { name, count: 0, units: 0 };
    prev.count++;
    prev.units += Math.abs(r.conferido_inicial - r.enviado);
    groups.set(name, prev);
  }
  return [...groups.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 10);
}
