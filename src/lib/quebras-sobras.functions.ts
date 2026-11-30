import { createServerFn } from "@tanstack/react-start";
import { exigirGestor } from "./geral-auth-middleware";
import { z } from "zod";
import { getWebYoumart } from "./quebras-sobras-api.server";

/** Quebras e Sobras: toda leitura do WebYoumart passa por aqui (chave só no servidor).
 *  Valores monetários são devolvidos em centavos inteiros. */

export type GrupoRotas = "INVENTARIO_123" | "EQUIPE_NILTON" | "TODAS";
export type Metrica = "quebra" | "sobra" | "liquido";
export type FiltroCategoriaQS = "TODOS" | "EXCETO_SORVETE" | "SOMENTE_SORVETE";
export type BasePreco = "venda" | "custo";

export type CicloQS = { id: string; instalacaoId: string; inicio: string; fim: string; dias: number; valor: number | null; valorIncompleto: boolean };
export type SemanaQS = { id: string; inicio: string; fim: string; valor: number | null; visitas: number; inventarios: number; equipeNilton: number; valorIncompleto: boolean };
export type LinhaQS = {
  instalacaoId: string;
  localId: string;
  local: string;
  tipoLocal: string;
  totalMes: number;
  previousTotalMes: number | null;
  faturamentoMes: number;
  faturamentoMesAnterior: number | null;
  mediaDiaria: number;
  previousMediaDiaria: number | null;
  diasMes: number;
  valorIncompleto: boolean;
  quantidadeInventarios: number;
  quantidadeEquipeNilton: number;
  ciclos: CicloQS[];
  semanas: SemanaQS[];
};
export type PainelQS = {
  mes: string;
  grupoRotas: GrupoRotas;
  filtroCategoria?: FiltroCategoriaQS;
  metrica: Metrica;
  base: BasePreco;
  atualizadoEm: string | null;
  dadosAte: string | null;
  faturamentoGeral: number | null;
  semanalVersao: number | null;
  avisos: string[];
  linhas: LinhaQS[];
  paginas: number;
};

type Obj = Record<string, unknown>;
const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
/** decimal (string ou número) → centavos inteiros */
export const cent = (v: unknown): number | null => {
  const n = num(v);
  return n === null ? null : Math.round(n * 100);
};
const arr = (v: unknown) => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Obj[]) : []);

function linha(l: Obj): LinhaQS {
  return {
    instalacaoId: txt(l["instalacaoId"] ?? l["installationId"]),
    localId: txt(l["localId"]) || txt(l["instalacaoId"]),
    local: txt(l["local"] ?? l["nomeLocal"]) || "Local sem nome",
    tipoLocal: txt(l["tipoLocal"]),
    totalMes: cent(l["totalMes"]) ?? 0,
    previousTotalMes: cent(l["previousTotalMes"]),
    faturamentoMes: cent(l["faturamentoMes"]) ?? 0,
    faturamentoMesAnterior: cent(l["faturamentoMesAnterior"]),
    mediaDiaria: cent(l["mediaDiaria"]) ?? 0,
    previousMediaDiaria: cent(l["previousMediaDiaria"]),
    diasMes: num(l["diasMes"]) ?? 0,
    valorIncompleto: Boolean(l["valorIncompleto"]),
    quantidadeInventarios: num(l["quantidadeInventarios"]) ?? 0,
    quantidadeEquipeNilton: num(l["quantidadeEquipeNilton"]) ?? 0,
    ciclos: arr(l["ciclos"])
      .map((c) => ({ id: txt(c["id"]), instalacaoId: txt(c["instalacaoId"] ?? c["installationId"]), inicio: txt(c["inicio"]), fim: txt(c["fim"]), dias: num(c["dias"]) ?? 0, valor: cent(c["valor"]), valorIncompleto: Boolean(c["valorIncompleto"]) }))
      .sort((a, b) => a.fim.localeCompare(b.fim) || a.inicio.localeCompare(b.inicio)),
    semanas: arr(l["semanas"]).map((s) => ({
      id: txt(s["id"]) || txt(s["inicio"]),
      inicio: txt(s["inicio"]),
      fim: txt(s["fim"]),
      valor: cent(s["valor"]),
      visitas: num(s["visitas"]) ?? 0,
      inventarios: num(s["inventarios"]) ?? 0,
      equipeNilton: num(s["equipeNilton"]) ?? 0,
      valorIncompleto: Boolean(s["valorIncompleto"]),
    })),
  };
}

const sub = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) - (b ?? 0));

/** Quebra − Sobra: combina as duas respostas por instalação, ciclo (id) e semana (início). */
function combinar(q: LinhaQS | undefined, s: LinhaQS | undefined): LinhaQS {
  const base = (q ?? s)!;
  const cs = new Map((s?.ciclos ?? []).map((c) => [c.id, c]));
  const ss = new Map((s?.semanas ?? []).map((x) => [x.inicio, x]));
  const ciclosIds = new Map<string, CicloQS>();
  for (const c of [...(q?.ciclos ?? []), ...(s?.ciclos ?? [])]) if (!ciclosIds.has(c.id)) ciclosIds.set(c.id, c);
  const semanasIni = new Map<string, SemanaQS>();
  for (const x of [...(q?.semanas ?? []), ...(s?.semanas ?? [])]) if (!semanasIni.has(x.inicio)) semanasIni.set(x.inicio, x);
  const qc = new Map((q?.ciclos ?? []).map((c) => [c.id, c]));
  const qs = new Map((q?.semanas ?? []).map((x) => [x.inicio, x]));
  return {
    ...base,
    totalMes: (q?.totalMes ?? 0) - (s?.totalMes ?? 0),
    previousTotalMes: sub(q?.previousTotalMes ?? null, s?.previousTotalMes ?? null),
    mediaDiaria: (q?.mediaDiaria ?? 0) - (s?.mediaDiaria ?? 0),
    previousMediaDiaria: sub(q?.previousMediaDiaria ?? null, s?.previousMediaDiaria ?? null),
    valorIncompleto: Boolean(q?.valorIncompleto || s?.valorIncompleto),
    ciclos: [...ciclosIds.values()]
      .map((c) => ({ ...c, valor: sub(qc.get(c.id)?.valor ?? null, cs.get(c.id)?.valor ?? null), valorIncompleto: Boolean(qc.get(c.id)?.valorIncompleto || cs.get(c.id)?.valorIncompleto) }))
      .sort((a, b) => a.fim.localeCompare(b.fim) || a.inicio.localeCompare(b.inicio)),
    semanas: [...semanasIni.values()]
      .map((x) => ({ ...x, valor: sub(qs.get(x.inicio)?.valor ?? null, ss.get(x.inicio)?.valor ?? null), valorIncompleto: Boolean(qs.get(x.inicio)?.valorIncompleto || ss.get(x.inicio)?.valorIncompleto) }))
      .sort((a, b) => a.inicio.localeCompare(b.inicio)),
  };
}

async function dashboardCompleto(mes: string, grupoRotas: GrupoRotas, modo: "QUEBRA" | "SOBRA", base: "VENDA" | "CUSTO", filtroCategoria: FiltroCategoriaQS) {
  const porLocal = new Map<string, LinhaQS>();
  let cursor: string | undefined;
  let paginas = 0;
  let meta: Obj = {};
  const avisos = new Set<string>();
  while (paginas < 50) {
    const d = await getWebYoumart<Obj>("/v1/dashboard", { mes, grupoRotas, modo, base, filtroCategoria: filtroCategoria === "TODOS" ? undefined : filtroCategoria, limite: 100, cursor });
    paginas++;
    if (paginas === 1) meta = d;
    for (const a of Array.isArray(d["avisos"]) ? d["avisos"] : []) avisos.add(String(a));
    for (const l of arr(d["linhas"])) {
      const x = linha(l);
      if (x.localId) porLocal.set(x.localId, x); // dedup por localId (loja), nunca por instalação
    }
    const prox = txt(d["proximoCursor"]);
    if (!prox || prox === cursor) break;
    cursor = prox;
  }
  return {
    linhas: porLocal,
    paginas,
    avisos: [...avisos],
    atualizadoEm: txt(meta["atualizadoEm"]) || null,
    dadosAte: txt(meta["dadosAte"]) || null,
    faturamentoGeral: cent(meta["faturamentoGeral"]),
    semanalVersao: num(meta["semanalVersao"]),
  };
}

const mesSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const grupoSchema = z.enum(["INVENTARIO_123", "EQUIPE_NILTON", "TODAS"]);
const metricaSchema = z.enum(["quebra", "sobra", "liquido"]);
const filtroCategoriaSchema = z.enum(["TODOS", "EXCETO_SORVETE", "SOMENTE_SORVETE"]).default("TODOS");
const baseSchema = z.enum(["venda", "custo"]);
const idSchema = z.string().trim().min(1).max(60).regex(/^[\w-]+$/);

export const carregarPainelQuebrasSobras = createServerFn({ method: "GET" }).middleware([exigirGestor])
  .inputValidator((d) => z.object({ mes: mesSchema, grupoRotas: grupoSchema, metrica: metricaSchema, base: baseSchema, filtroCategoria: filtroCategoriaSchema }).parse(d))
  .handler(async ({ data }): Promise<PainelQS> => {
    const B = data.base === "venda" ? "VENDA" : "CUSTO";
    let linhas: LinhaQS[];
    let r: Awaited<ReturnType<typeof dashboardCompleto>>;
    if (data.metrica === "liquido") {
      const [q, s] = await Promise.all([
        dashboardCompleto(data.mes, data.grupoRotas, "QUEBRA", B, data.filtroCategoria),
        dashboardCompleto(data.mes, data.grupoRotas, "SOBRA", B, data.filtroCategoria),
      ]);
      const ids = new Set([...q.linhas.keys(), ...s.linhas.keys()]);
      linhas = [...ids].map((id) => combinar(q.linhas.get(id), s.linhas.get(id)));
      r = { ...q, paginas: q.paginas + s.paginas, avisos: [...new Set([...q.avisos, ...s.avisos])] };
    } else {
      r = await dashboardCompleto(data.mes, data.grupoRotas, data.metrica === "quebra" ? "QUEBRA" : "SOBRA", B, data.filtroCategoria);
      linhas = [...r.linhas.values()];
    }
    return {
      mes: data.mes,
      grupoRotas: data.grupoRotas,
      filtroCategoria: data.filtroCategoria,
      metrica: data.metrica,
      base: data.base,
      atualizadoEm: r.atualizadoEm,
      dadosAte: r.dadosAte,
      faturamentoGeral: r.faturamentoGeral,
      semanalVersao: r.semanalVersao,
      avisos: r.avisos,
      linhas,
      paginas: r.paginas,
    };
  });

/* ------------------------------- Top 10 --------------------------------- */

export type TopProdutos = {
  produtos: { id: string; nome: string; categoria: string; quantidade: number; valor: number | null; incompleto: boolean }[];
  categorias: { id: string; nome: string }[];
  rotas: { id: string; nome: string }[];
  rota: string | null;
  visitas: number | null;
};

export const carregarTopProdutos = createServerFn({ method: "GET" }).middleware([exigirGestor])
  .inputValidator((d) =>
    z
      .object({
        mes: mesSchema,
        localId: idSchema,
        cycleId: idSchema.optional(),
        semanaInicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        grupoRotas: grupoSchema.optional(),
        modo: z.enum(["QUEBRA", "SOBRA"]),
        base: z.enum(["VENDA", "CUSTO"]),
        routeId: idSchema.optional(),
        filtroCategoria: filtroCategoriaSchema,
        categoria: z.string().trim().max(60).optional(),
      })
      .refine((x) => Boolean(x.cycleId) !== Boolean(x.semanaInicio))
      .parse(d),
  )
  .handler(async ({ data }): Promise<TopProdutos> => {
    const d = await getWebYoumart<Obj>("/v1/top-produtos", {
      mes: data.mes,
      localId: data.localId,
      cycleId: data.cycleId,
      semanaInicio: data.semanaInicio,
      grupoRotas: data.semanaInicio ? data.grupoRotas : undefined,
      modo: data.modo,
      base: data.base,
      routeId: data.routeId,
      categoria: data.categoria,
      filtroCategoria: data.filtroCategoria === "TODOS" ? undefined : data.filtroCategoria,
    });
    return {
      produtos: arr(d["produtos"]).map((p) => ({
        id: txt(p["produtoId"] ?? p["goodId"]),
        nome: txt(p["nome"]) || "Produto sem nome",
        categoria: txt(p["categoria"]),
        quantidade: num(p["quantidade"]) ?? 0,
        valor: cent(p["valor"]),
        incompleto: Boolean(p["incompleto"]),
      })),
      categorias: arr(d["categorias"]).map((c) => ({ id: txt(c["id"]), nome: txt(c["nome"]) })),
      rotas: arr(d["rotas"]).map((c) => ({ id: txt(c["id"]), nome: txt(c["nome"]) })),
      rota: txt(d["rota"]) || null,
      visitas: num(d["visitas"]),
    };
  });

/* ------------------------------- Impacto -------------------------------- */

export type ImpactoLocal = {
  local: string;
  mes: string;
  ciclos: { id: string; inicio: string; fim: string; dias: number; valor: number | null; vendas: number | null; impacto: number | null; valorIncompleto: boolean }[];
  totalValor: number | null;
  vendasIntervalos: number | null;
  impactoIntervalos: number | null;
  vendasMes: number | null;
  impactoMes: number | null;
  avisos: string[];
};

/** Consulta pontual (um local, um mês) — nunca em lote. */
export const carregarImpacto = createServerFn({ method: "GET" }).middleware([exigirGestor])
  .inputValidator((d) =>
    z
      .object({ mes: mesSchema, localId: idSchema, grupoRotas: grupoSchema, modo: z.enum(["QUEBRA", "SOBRA"]), base: z.enum(["VENDA", "CUSTO"]), filtroCategoria: filtroCategoriaSchema })
      .parse(d),
  )
  .handler(async ({ data }): Promise<ImpactoLocal> => {
    const d = await getWebYoumart<Obj>("/v1/impacto", { ...data, filtroCategoria: data.filtroCategoria === "TODOS" ? undefined : data.filtroCategoria });
    return {
      local: txt(d["local"]),
      mes: txt(d["mes"]) || data.mes,
      ciclos: arr(d["ciclos"]).map((c) => ({
        id: txt(c["id"]),
        inicio: txt(c["inicio"]),
        fim: txt(c["fim"]),
        dias: num(c["dias"]) ?? 0,
        valor: cent(c["valor"]),
        vendas: cent(c["vendas"]),
        impacto: num(c["impacto"]),
        valorIncompleto: Boolean(c["valorIncompleto"]),
      })),
      totalValor: cent(d["totalValor"]),
      vendasIntervalos: cent(d["totalVendasIntervalos"]),
      impactoIntervalos: num(d["impactoIntervalos"]),
      vendasMes: cent(d["vendasMes"]),
      impactoMes: num(d["impactoMes"]),
      avisos: Array.isArray(d["avisos"]) ? d["avisos"].map(String) : [],
    };
  });
