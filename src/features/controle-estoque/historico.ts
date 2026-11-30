export type StatusItem = "enviado" | "falhou";

export type Alteracao = {
  id: number;
  nome: string;
  codigo?: string | null;
  antes: number;
  depois: number;
  status: StatusItem;
  erro?: string | undefined;
};

export type StatusLote = "concluido" | "parcial" | "pendente";

export type Lote = {
  id: string;
  data: string;
  operador: string;
  localId: number;
  localNome: string;
  fonte: "vm" | "demo";
  status: StatusLote;
  alteracoes: Alteracao[];
  falhas: number;
};

const KEY_HIST = "youmart-contagem-historico";

export const keyRascunho = (cdId: number) => `youmart-contagem-rascunho-${cdId}`;
export const keyEstoque = (cdId: number) => `youmart-contagem-estoque-${cdId}`;

/** Aceita apenas lotes com estrutura completa, evitando histórico corrompido. */
export function loteValido(l: unknown): l is Lote {
  const o = l as Lote | null;
  return Boolean(
    o &&
      typeof o.id === "string" &&
      typeof o.data === "string" &&
      !Number.isNaN(Date.parse(o.data)) &&
      typeof o.operador === "string" &&
      o.operador.trim().length > 0 &&
      Number.isFinite(o.localId) &&
      typeof o.localNome === "string" &&
      Array.isArray(o.alteracoes) &&
      o.alteracoes.length > 0 &&
      o.alteracoes.every(
        (a) =>
          Number.isFinite(a.id) &&
          typeof a.nome === "string" &&
          Number.isInteger(a.antes) &&
          Number.isInteger(a.depois) &&
          a.antes !== a.depois,
      ),
  );
}

export function lerHistorico(): Lote[] {
  if (typeof window === "undefined") return [];
  try {
    const bruto = JSON.parse(localStorage.getItem(KEY_HIST) ?? "[]");
    return Array.isArray(bruto) ? bruto.filter(loteValido) : [];
  } catch {
    return [];
  }
}

export function salvarLote(l: Lote): { ok: boolean; erro?: string } {
  if (!loteValido(l)) return { ok: false, erro: "Registro incompleto: nada foi gravado." };
  try {
    localStorage.setItem(KEY_HIST, JSON.stringify([l, ...lerHistorico()].slice(0, 200)));
    return { ok: true };
  } catch {
    return { ok: false, erro: "Sem espaço no aparelho para gravar o histórico." };
  }
}

export function atualizarLote(id: string, patch: Partial<Lote>) {
  const lista = lerHistorico().map((l) => (l.id === id ? { ...l, ...patch } : l));
  try {
    localStorage.setItem(KEY_HIST, JSON.stringify(lista));
  } catch {
    /* ignora */
  }
}

export function lotesPendentes(): Lote[] {
  return lerHistorico().filter((l) => l.status !== "concluido");
}
