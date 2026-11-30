import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Bike, Boxes, ChevronDown, ChevronLeft, ChevronRight, Download, Info, Search, PackageX, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  carregarPainelQuebrasSobras,
  type BasePreco,
  type FiltroCategoriaQS,
  type CicloQS,
  type GrupoRotas,
  type LinhaQS,
  type Metrica,
  type PainelQS,
  type SemanaQS,
} from "@/lib/quebras-sobras.functions";
import { ModalImpacto, ModalTopProdutos, type AlvoImpacto, type AlvoTop } from "./quebras-sobras-modais";
import {
  brlCentavos,
  brlCompacto,
  ciclosPorColuna,
  colunasSemanas,
  dataCurta,
  dataHora,
  deslocarMes,
  evolucaoLinha,
  impactoLinha,
  percentual,
  rotuloMes,
  semanasPorColuna,
} from "./utils";

const MES_ATUAL = new Date().toLocaleDateString("en-CA", { timeZone: "America/Manaus" }).slice(0, 7);
const TODOS = "__todos__";
const PREFS = "youmart-qs-preferencias";
type Ordenacao = "total" | "impacto" | "evolucao" | "nome";

const GRUPOS: { valor: GrupoRotas; rotulo: string }[] = [
  { valor: "INVENTARIO_123", rotulo: "Inventário 1/2/3" },
  { valor: "EQUIPE_NILTON", rotulo: "Equipe do Nilton" },
  { valor: "TODAS", rotulo: "Todas as rotas" },
];
const METRICAS: { valor: Metrica; rotulo: string }[] = [
  { valor: "quebra", rotulo: "Quebra" },
  { valor: "sobra", rotulo: "Sobra" },
  { valor: "liquido", rotulo: "Quebra − Sobra" },
];
const BASES: { valor: BasePreco; rotulo: string }[] = [
  { valor: "venda", rotulo: "Preço de venda" },
  { valor: "custo", rotulo: "Preço de custo" },
];
const CATEGORIAS: { valor: FiltroCategoriaQS; rotulo: string }[] = [
  { valor: "TODOS", rotulo: "Todos" },
  { valor: "EXCETO_SORVETE", rotulo: "Exceto sorvete" },
  { valor: "SOMENTE_SORVETE", rotulo: "Somente sorvete" },
];
const nomeMetrica = (m: Metrica) => (m === "liquido" ? "quebra − sobra" : m);

function Segmentado<T extends string>({ valor, opcoes, onChange }: { valor: T; opcoes: { valor: T; rotulo: string }[]; onChange: (v: T) => void; expansivel?: boolean }) {
  return <div className="inline-flex gap-0.5 rounded-md border border-border p-0.5">
    {opcoes.map((o) => <button key={o.valor} type="button" onClick={() => onChange(o.valor)} aria-pressed={valor === o.valor}
      className={cn("h-7 rounded px-2.5 text-xs transition-colors", valor === o.valor ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:bg-secondary hover:text-foreground")}>{o.rotulo}</button>)}
  </div>;
}

function Kpi({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe: string; destaque?: boolean }) {
  return <div className="min-w-0 px-4 py-2.5 transition-colors hover:bg-secondary/50">
    <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{rotulo}</p>
    <p className="text-lg font-semibold tabular-nums leading-tight">{valor}</p>
    <p className="truncate text-[11px] text-muted-foreground" title={detalhe}>{detalhe}</p>
  </div>;
}

function Aviso({ icone, texto }: { icone: ReactNode; texto: string }) {
  return <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground" title={texto}>{icone}<span className="max-w-64 truncate">{texto}</span></span>;
}

function Filtro({ rotulo, valor, onChange, children }: { rotulo: string; valor: string; onChange: (v: string) => void; children: ReactNode }) {
  return <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">{rotulo}
    <Select value={valor} onValueChange={onChange}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{children}</SelectContent></Select>
  </label>;
}

function Evolucao({ valor }: { valor: number | null }) {
  if (valor === null) return <span className="text-xs text-muted-foreground">Sem base</span>;
  return <span className={cn("font-semibold tabular-nums", valor > 0 ? "text-destructive" : "text-primary")}>{percentual(valor, true)}</span>;
}

function Contagens({ inventarios, nilton }: { inventarios: number; nilton: number }) {
  return <span className="inline-flex items-center gap-2 rounded-full bg-secondary/60 px-2 py-0.5 text-[11px] font-semibold text-foreground/70">
    <span className="inline-flex items-center gap-0.5" title="Inventários concluídos"><Boxes className="size-3" />{inventarios}</span>
    <span className="inline-flex items-center gap-0.5" title="Rotas da moto de carga (Equipe do Nilton)"><Bike className="size-3" />{nilton}</span>
  </span>;
}

function CelulaCiclo({ ciclo, onClick, maior = false }: { ciclo: CicloQS | undefined; onClick: () => void; maior?: boolean }) {
  if (!ciclo) return <div className="flex h-14 items-center justify-center text-xs text-muted-foreground/60">—</div>;
  return <button type="button" onClick={onClick} className="flex h-14 w-full flex-col items-center justify-center rounded-md px-2 transition-colors hover:bg-secondary">
    <span className="text-[11px] text-muted-foreground">fech. {dataCurta(ciclo.fim)}</span>
    <span className={cn("text-sm tabular-nums", maior ? "font-bold text-destructive" : "font-medium")}>{brlCentavos(ciclo.valor)}{ciclo.valorIncompleto && <AlertTriangle className="ml-1 inline size-3 text-destructive" aria-label="Preço incompleto" />}</span>
  </button>;
}

function CelulaSemana({ semana, onClick, maior = false }: { semana: SemanaQS | undefined; onClick: () => void; maior?: boolean }) {
  if (!semana) return <div className="flex h-20 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground/60">—</div>;
  return <button type="button" onClick={onClick} className="flex h-20 w-full flex-col items-center justify-between rounded-md border border-border bg-card px-2 py-1.5 transition-colors hover:bg-secondary">
    <span className="text-[10px] text-muted-foreground">{dataCurta(semana.inicio)} a {dataCurta(semana.fim)}</span>
    <span className={cn("text-sm tabular-nums", maior ? "font-bold text-destructive" : "font-medium")}>{brlCentavos(semana.valor)}{semana.valorIncompleto && <AlertTriangle className="ml-1 inline size-3 text-destructive" aria-label="Preço incompleto" />}</span>
    <Contagens inventarios={semana.inventarios} nilton={semana.equipeNilton} />
  </button>;
}

export function QuebrasSobras() {
  const buscar = useServerFn(carregarPainelQuebrasSobras);
  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;
  const sequencia = useRef(0);
  /* cache da navegação por mes+grupo+modo+base; "Atualizar" invalida */
  const cache = useRef(new Map<string, PainelQS>());
  const ultimoAtualizar = useRef(0);
  const [mes, setMes] = useState(MES_ATUAL);
  const [grupo, setGrupo] = useState<GrupoRotas>("INVENTARIO_123");
  const [metrica, setMetrica] = useState<Metrica>("quebra");
  const [base, setBase] = useState<BasePreco>("venda");
  const [filtroCategoria, setFiltroCategoria] = useState<FiltroCategoriaQS>("TODOS");
  const [local, setLocal] = useState(TODOS);
  const [tipoLocal, setTipoLocal] = useState(TODOS);
  const [ordenacao, setOrdenacao] = useState<Ordenacao>("total");
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [painel, setPainel] = useState<PainelQS | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [atualizarId, setAtualizarId] = useState(0);
  const [top, setTop] = useState<AlvoTop | null>(null);
  const [impacto, setImpacto] = useState<AlvoImpacto | null>(null);
  const [busca, setBusca] = useState("");
  const prefsLidas = useRef(false);
  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS) ?? "{}");
      if (GRUPOS.some((g) => g.valor === p.grupo)) setGrupo(p.grupo);
      if (METRICAS.some((m) => m.valor === p.metrica)) setMetrica(p.metrica);
      if (BASES.some((b) => b.valor === p.base)) setBase(p.base);
      if (CATEGORIAS.some((c) => c.valor === p.filtroCategoria)) setFiltroCategoria(p.filtroCategoria);
    } catch { /* ignora */ }
    prefsLidas.current = true;
  }, []);
  useEffect(() => { if (prefsLidas.current) localStorage.setItem(PREFS, JSON.stringify({ grupo, metrica, base, filtroCategoria })); }, [grupo, metrica, base, filtroCategoria]);

  useEffect(() => {
    const req = ++sequencia.current;
    if (atualizarId !== ultimoAtualizar.current) { cache.current.clear(); ultimoAtualizar.current = atualizarId; }
    const chave = `${mes}|${grupo}|${metrica}|${base}|${filtroCategoria}`;
    const emCache = cache.current.get(chave);
    if (emCache) { setPainel(emCache); setErro(""); setCarregando(false); return; }
    setCarregando(true);
    setErro("");
    void buscarRef.current({ data: { mes, grupoRotas: grupo, metrica, base, filtroCategoria } })
      .then((d) => { cache.current.set(chave, d); if (req === sequencia.current) setPainel(d); })
      .catch(() => { if (req === sequencia.current) setErro("Não foi possível atualizar os dados agora."); })
      .finally(() => { if (req === sequencia.current) setCarregando(false); });
  }, [grupo, mes, metrica, base, filtroCategoria, atualizarId]);

  useEffect(() => { setLocal(TODOS); setTipoLocal(TODOS); }, [grupo, mes]);

  /* nunca mistura grupos: só usa o painel da combinação selecionada */
  const atual = painel && painel.mes === mes && painel.grupoRotas === grupo && painel.metrica === metrica && (painel.filtroCategoria ?? "TODOS") === filtroCategoria && painel.base === base ? painel : null;
  /* enquanto carrega, a lista anterior aparece apagada e sem clique — nunca usada nos totais */
  const anterior = !atual && carregando ? painel : null;
  const linhas = useMemo(() => (atual ?? anterior)?.linhas ?? [], [atual, anterior]);
  const tipos = useMemo(() => [...new Set(linhas.map((l) => l.tipoLocal).filter(Boolean))].sort(), [linhas]);
  const filtradas = useMemo(() => {
    const r = linhas.filter((l) => (local === TODOS || l.localId === local) && (tipoLocal === TODOS || l.tipoLocal === tipoLocal) && (!busca.trim() || l.local.toLowerCase().includes(busca.trim().toLowerCase())));
    const val = (l: LinhaQS) => ordenacao === "impacto" ? impactoLinha(l) ?? -Infinity : ordenacao === "evolucao" ? evolucaoLinha(l) ?? -Infinity : l.totalMes;
    return r.sort((a, b) => ordenacao === "nome" ? a.local.localeCompare(b.local, "pt-BR") : val(b) - val(a));
  }, [linhas, local, tipoLocal, ordenacao, busca]);

  const totais = useMemo(() => {
    let total = 0, somaEvolucao = 0, comparaveis = 0;
    if (!atual) return { total: 0, faturamento: null, maior: null, comparaveis: 0, impacto: null, evolucao: null };
    for (const l of filtradas) {
      total += l.totalMes;
      const ev = evolucaoLinha(l);
      if (ev !== null && Number.isFinite(ev)) { somaEvolucao += ev; comparaveis++; }
    }
    // KPI de faturamento: sempre o consolidado da API (todas as lojas do mês), nunca a soma das linhas
    const faturamento = atual?.faturamentoGeral ?? null;
    const maior = filtradas.reduce<LinhaQS | null>((m, l) => (!m || l.totalMes > m.totalMes ? l : m), null);
    return {
      total, faturamento, maior, comparaveis,
      impacto: faturamento ? (total / faturamento) * 100 : null,
      evolucao: comparaveis ? somaEvolucao / comparaveis : null, // média das evoluções dos locais, como no WebYoumart
    };
  }, [filtradas, atual]);

  const semanal = grupo !== "INVENTARIO_123";
  const colunas = semanal ? colunasSemanas(mes) : [];
  const precoIncompleto = linhas.some((l) => l.valorIncompleto);
  const abrirCiclo = (l: LinhaQS, c: CicloQS) => setTop({ local: l.local, localId: l.localId, mes, inicio: c.inicio, fim: c.fim, cycleId: c.id });
  const abrirSemana = (l: LinhaQS, s: SemanaQS) => setTop({ local: l.local, localId: l.localId, mes, inicio: s.inicio, fim: s.fim, semanaInicio: s.inicio });
  const maxImpacto = Math.max(0, ...filtradas.map((l) => impactoLinha(l) ?? 0));
  const idxMaior = (vals: (number | null | undefined)[]) => { let m = -1, v = 0; vals.forEach((x, i) => { if (x != null && x > v) { v = x; m = i; } }); return m; };
  const exportar = () => {
    const cab = ["#", "Local", "Tipo", "Total do mês", "Média diária", "Evolução %", "Impacto %"];
    const n = (c: number | null) => (c === null ? "" : (c / 100).toFixed(2).replace(".", ","));
    const p = (v: number | null) => (v === null || !Number.isFinite(v) ? "" : v.toFixed(1).replace(".", ","));
    const csv = [cab, ...filtradas.map((l, i) => [i + 1, l.local, l.tipoLocal, n(l.totalMes), n(l.mediaDiaria), p(evolucaoLinha(l)), p(impactoLinha(l))])]
      .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `quebras-sobras-${grupo.toLowerCase()}-${metrica}-${filtroCategoria.toLowerCase()}-${mes}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  const abrirImpacto = (l: LinhaQS) => setImpacto({ local: l.local, localId: l.localId, mes });

  return <div className="flex flex-col gap-3">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2"><PackageX className="size-4 text-muted-foreground" /><h2 className="text-base font-semibold">Quebras & Sobras</h2>
        {erro && <Aviso icone={<AlertTriangle className="size-3 text-destructive" />} texto={`${erro}${painel ? " Os dados anteriores foram mantidos." : ""}`} />}
        {atual?.avisos.map((a) => <Aviso key={a} icone={<AlertTriangle className="size-3 text-destructive" />} texto={a} />)}
        {precoIncompleto && <Aviso icone={<Info className="size-3" />} texto="Há produtos sem preço; valores sinalizados podem estar incompletos." />}
      </div>
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span>Atualizado {dataHora(atual?.atualizadoEm ?? null)} · dados até {atual?.dadosAte ? dataCurta(atual.dadosAte, true) : "—"}</span>
        <Button variant="ghost" size="icon" className="size-7" onClick={() => setAtualizarId((v) => v + 1)} disabled={carregando} aria-label="Atualizar dados" title="Atualizar dados"><RefreshCw className={cn("size-3.5", carregando && "animate-spin")} /></Button>
      </div>
    </header>

    <div className="grid grid-cols-2 divide-border overflow-hidden rounded-lg border border-border bg-card xl:grid-cols-4 xl:divide-x [&>*:nth-child(odd)]:border-r [&>*:nth-child(odd)]:border-border xl:[&>*]:border-r-0">
      <Kpi rotulo={`Total de ${nomeMetrica(metrica)}`} valor={atual ? brlCentavos(totais.total) : "—"} detalhe={`${filtradas.length} locais · preço de ${base}`} />
      <Kpi rotulo="Faturamento" valor={atual ? brlCentavos(totais.faturamento) : "—"} detalhe={`Impacto consolidado: ${percentual(totais.impacto)}`} />
      <Kpi rotulo="Maior valor" valor={totais.maior ? brlCompacto(totais.maior.totalMes) : "—"} detalhe={totais.maior?.local ?? "Sem dados"} />
      <Kpi rotulo="Evolução média" valor={totais.evolucao === null ? "Sem base" : percentual(totais.evolucao, true)} detalhe={totais.comparaveis ? `vs. mês anterior · ${totais.comparaveis} locais` : "Sem mês anterior"} />
    </div>

    <section>
      <div className="flex flex-wrap items-center gap-2">
        <Segmentado valor={grupo} opcoes={GRUPOS} onChange={setGrupo} />
        <div className="inline-flex items-center rounded-md border border-border p-0.5">
          <Button variant="ghost" size="icon" className="size-7" onClick={() => setMes((v) => deslocarMes(v, -1))} aria-label="Mês anterior"><ChevronLeft /></Button>
          <span className="min-w-20 text-center text-xs font-semibold">{rotuloMes(mes)}</span>
          <Button variant="ghost" size="icon" className="size-7" onClick={() => setMes((v) => deslocarMes(v, 1))} disabled={mes >= MES_ATUAL} aria-label="Próximo mês"><ChevronRight /></Button>
        </div>
        <Segmentado valor={metrica} opcoes={METRICAS} onChange={setMetrica} />
        <Segmentado valor={base} opcoes={BASES} onChange={setBase} />
        <Select value={filtroCategoria} onValueChange={(v) => setFiltroCategoria(v as FiltroCategoriaQS)}><SelectTrigger aria-label="Categoria dos produtos" className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger><SelectContent>{CATEGORIAS.map((c) => <SelectItem key={c.valor} value={c.valor}>{c.rotulo}</SelectItem>)}</SelectContent></Select>
        <div className="relative sm:ml-auto"><Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" /><Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar loja" aria-label="Buscar loja" className="h-8 w-44 pl-7 text-xs" /></div>
        <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={exportar} disabled={!atual || !filtradas.length}><Download />Excel</Button>
        <Button variant="ghost" size="sm" className={cn("h-8 text-xs", filtrosAbertos && "bg-primary/10 text-primary")} onClick={() => setFiltrosAbertos((v) => !v)}><SlidersHorizontal />Filtros<ChevronDown className={cn("transition-transform", filtrosAbertos && "rotate-180")} /></Button>
      </div>
      {filtrosAbertos && <div className="mt-2 grid gap-3 rounded-lg border border-border bg-card p-3 sm:grid-cols-3">
        <Filtro rotulo="Local" valor={local} onChange={setLocal}><SelectItem value={TODOS}>Todos os locais</SelectItem>{[...linhas].sort((a, b) => a.local.localeCompare(b.local, "pt-BR")).map((l) => <SelectItem key={l.localId} value={l.localId}>{l.local}</SelectItem>)}</Filtro>
        <Filtro rotulo="Tipo de local" valor={tipoLocal} onChange={setTipoLocal}><SelectItem value={TODOS}>Todos</SelectItem>{tipos.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</Filtro>
        <Filtro rotulo="Ordenar por" valor={ordenacao} onChange={(v) => setOrdenacao(v as Ordenacao)}><SelectItem value="total">Total do mês</SelectItem><SelectItem value="impacto">Impacto</SelectItem><SelectItem value="evolucao">Evolução</SelectItem><SelectItem value="nome">Nome do local</SelectItem></Filtro>
      </div>}
    </section>

    <section className="panel-card relative overflow-hidden rounded-lg">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div><h3 className="text-sm font-semibold">Ranking — {nomeMetrica(metrica).replace(/^./, (c) => c.toUpperCase())}</h3><p className="text-xs text-muted-foreground">{GRUPOS.find((g) => g.valor === grupo)?.rotulo} · {semanal ? "semanas do mês" : "últimos 4 ciclos"}</p></div>
        <Badge variant="secondary">{filtradas.length} locais</Badge>
      </div>
      {carregando && !atual ? <div className="space-y-2 p-5">{Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-14 w-full rounded-lg" />)}</div>
        : filtradas.length ? <>
          <div className={cn("hidden max-h-[75vh] overflow-auto xl:block", anterior && "pointer-events-none opacity-40")}>
            <table className="w-full min-w-[1180px] text-sm">
              <thead className="sticky top-0 z-10 border-b border-border bg-card text-xs text-muted-foreground shadow-sm"><tr>
                <th className="w-12 px-3 py-3 text-left">#</th><th className="min-w-52 px-3 py-3 text-left">Local</th>
                {semanal ? colunas.map((c) => <th key={c.inicio} className="min-w-28 px-1 py-3 text-center">{dataCurta(c.inicio)}</th>)
                  : ["Ciclo -3", "Ciclo -2", "Ciclo -1", "Mais recente"].map((t) => <th key={t} className="min-w-28 px-1 py-3 text-center">{t}</th>)}
                <th className="px-3 py-3 text-right">Total do mês</th><th className="px-3 py-3 text-right">Média diária</th><th className="px-3 py-3 text-right">Evolução</th><th className="px-3 py-3 text-right">Impacto</th>
              </tr></thead>
              <tbody className="divide-y divide-border">{filtradas.map((l, i) => <tr key={l.localId} className="hover:bg-secondary/40">
                <td className="px-3 py-2"><span className="flex size-7 items-center justify-center rounded-full bg-secondary text-xs font-bold text-muted-foreground">{i + 1}</span></td>
                <td className="px-3 py-2"><p className="font-semibold">{l.local}{l.valorIncompleto && <AlertTriangle className="ml-1 inline size-3 text-destructive" aria-label="Preço incompleto" />}</p><p className="text-xs text-muted-foreground">{l.tipoLocal || "Local"} · {l.diasMes} dias</p></td>
                {semanal ? semanasPorColuna(l, mes).map((s, k, arr) => <td key={k} className="px-1 py-2"><CelulaSemana maior={k === idxMaior(arr.map((x) => x?.valor))} semana={s} onClick={() => s && abrirSemana(l, s)} /></td>)
                  : ciclosPorColuna(l).map((c, k, arr) => <td key={k} className="px-1 py-2"><CelulaCiclo maior={k === idxMaior(arr.map((x) => x?.valor))} ciclo={c} onClick={() => c && abrirCiclo(l, c)} /></td>)}
                <td className="px-3 py-2 text-right font-bold tabular-nums">{brlCentavos(l.totalMes)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{brlCentavos(l.mediaDiaria)}</td>
                <td className="px-3 py-2 text-right"><Evolucao valor={evolucaoLinha(l)} /></td>
                <td className="px-3 py-2 text-right"><button type="button" onClick={() => abrirImpacto(l)} className="ml-auto flex w-24 flex-col items-end gap-1 rounded-md px-2 py-1 hover:bg-secondary"><span className="font-semibold tabular-nums">{percentual(impactoLinha(l))}</span><span className="h-1 w-full overflow-hidden rounded-full bg-secondary"><span className="block h-full rounded-full bg-muted-foreground/50" style={{ width: `${maxImpacto ? Math.min(100, ((impactoLinha(l) ?? 0) / maxImpacto) * 100) : 0}%` }} /></span></button></td>
              </tr>)}</tbody>
            </table>
          </div>
          <div className={cn("space-y-3 p-4 xl:hidden", anterior && "pointer-events-none opacity-40")}>{filtradas.map((l, i) => <div key={l.localId} className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-start justify-between gap-2"><div className="flex items-center gap-2"><span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-muted-foreground">{i + 1}</span><div><p className="font-semibold">{l.local}</p><p className="text-xs text-muted-foreground">{l.tipoLocal || "Local"}</p></div></div><div className="text-right"><p className="font-bold tabular-nums">{brlCentavos(l.totalMes)}</p><Evolucao valor={evolucaoLinha(l)} /></div></div>
            <div className={cn("mt-3 grid gap-1", semanal ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-2 sm:grid-cols-4")}>
              {semanal ? semanasPorColuna(l, mes).map((s, k, arr) => <CelulaSemana key={k} maior={k === idxMaior(arr.map((x) => x?.valor))} semana={s} onClick={() => s && abrirSemana(l, s)} />)
                : ciclosPorColuna(l).map((c, k, arr) => <div key={k} className="rounded-md bg-secondary/50"><p className="pt-1 text-center text-[10px] text-muted-foreground">{["Ciclo -3", "Ciclo -2", "Ciclo -1", "Mais recente"][k]}</p><CelulaCiclo maior={k === idxMaior(arr.map((x) => x?.valor))} ciclo={c} onClick={() => c && abrirCiclo(l, c)} /></div>)}
            </div>
            <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>Média diária {brlCentavos(l.mediaDiaria)}</span><button type="button" onClick={() => abrirImpacto(l)} className="font-semibold text-foreground underline decoration-dotted underline-offset-4">Impacto {percentual(impactoLinha(l))}</button></div>
          </div>)}</div>
        </> : <div className="flex flex-col items-center gap-2 p-14 text-center"><PackageX className="size-8 text-muted-foreground" /><p className="text-sm font-medium">Nenhum local encontrado</p><p className="text-xs text-muted-foreground">Tente outro mês, visão ou filtro.</p></div>}
      {anterior && <div className="absolute inset-x-0 top-16 flex justify-center"><span className="flex items-center gap-2 rounded-lg bg-card px-4 py-3 text-sm shadow"><RefreshCw className="size-4 animate-spin" />Atualizando resultados...</span></div>}
    </section>

    <ModalTopProdutos alvo={top} filtroCategoria={filtroCategoria} grupo={grupo} metrica={metrica} base={base} onClose={() => setTop(null)} />
    <ModalImpacto alvo={impacto} filtroCategoria={filtroCategoria} grupo={grupo} metrica={metrica} base={base} mesMaximo={MES_ATUAL} onClose={() => setImpacto(null)} />
  </div>;
}
