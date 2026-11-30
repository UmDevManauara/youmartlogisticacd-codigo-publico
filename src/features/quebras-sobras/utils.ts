import type { LinhaQS, SemanaQS } from "@/lib/quebras-sobras.functions";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export const brlCentavos = (c: number | null | undefined) => (c === null || c === undefined ? "—" : brl.format(c / 100));
export const brlCompacto = (c: number | null | undefined) => {
  if (c === null || c === undefined) return "—";
  const v = c / 100;
  return Math.abs(v) >= 1000 ? `R$ ${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : brl.format(v);
};
export const percentual = (v: number | null | undefined, sinal = false) =>
  v === null || v === undefined || !Number.isFinite(v)
    ? "—"
    : `${sinal && v > 0 ? "+" : ""}${v.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: Math.abs(v) < 10 ? 1 : 0 })}%`;

/** "2026-09-15" → "15/09" (ou com ano). Datas puras, sem fuso. */
export const dataCurta = (iso: string, ano = false) => {
  const [a, m, d] = iso.slice(0, 10).split("-");
  return a && m && d ? (ano ? `${d}/${m}/${a}` : `${d}/${m}`) : "—";
};
export const dataHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Manaus", dateStyle: "short", timeStyle: "short" }) : "—";

export const deslocarMes = (mes: string, n: number) => {
  const d = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
export const rotuloMes = (mes: string) =>
  new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, 15)).toLocaleDateString("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" }).replace(".", "").toUpperCase();

const diasNoMes = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();

/** Colunas semanais do mês: 01, 08, 15, 22, 29… (semanal v3). */
export function colunasSemanas(mes: string) {
  const ult = diasNoMes(mes);
  const cols: { inicio: string; fim: string }[] = [];
  for (let d = 1; d <= ult; d += 7)
    cols.push({ inicio: `${mes}-${String(d).padStart(2, "0")}`, fim: `${mes}-${String(Math.min(d + 6, ult)).padStart(2, "0")}` });
  return cols;
}

/** Posiciona cada semana pela data de início, nunca pela ordem do array. */
export function semanasPorColuna(linha: LinhaQS, mes: string): (SemanaQS | undefined)[] {
  const cols = colunasSemanas(mes);
  const res: (SemanaQS | undefined)[] = cols.map(() => undefined);
  for (const s of linha.semanas) {
    let i = cols.findIndex((c) => c.inicio === s.inicio);
    if (i < 0) i = cols.findIndex((c) => s.inicio >= c.inicio && s.inicio <= c.fim);
    if (i >= 0 && !res[i]) res[i] = s;
  }
  return res;
}

/** Últimos quatro ciclos alinhados à direita: [-3, -2, -1, mais recente]. */
export const ciclosPorColuna = (linha: LinhaQS) => {
  const ult = linha.ciclos.slice(-4);
  return [...Array.from({ length: 4 - ult.length }, () => undefined), ...ult];
};

export const evolucaoLinha = (l: LinhaQS) =>
  l.previousTotalMes ? ((l.totalMes - l.previousTotalMes) / Math.abs(l.previousTotalMes)) * 100 : null;
export const impactoLinha = (l: LinhaQS) => (l.faturamentoMes ? (l.totalMes / l.faturamentoMes) * 100 : null);
