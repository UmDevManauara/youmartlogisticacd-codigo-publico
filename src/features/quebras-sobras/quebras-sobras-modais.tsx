import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ChevronLeft, ChevronRight, Info, RefreshCw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  carregarImpacto,
  carregarTopProdutos,
  type BasePreco,
  type FiltroCategoriaQS,
  type GrupoRotas,
  type ImpactoLocal,
  type Metrica,
  type TopProdutos,
} from "@/lib/quebras-sobras.functions";
import { brlCentavos, dataCurta, deslocarMes, percentual, rotuloMes } from "./utils";

const TODAS = "__todas__";
const modoApi = (m: Metrica) => (m === "sobra" ? ("SOBRA" as const) : ("QUEBRA" as const));
const baseApi = (b: BasePreco) => (b === "venda" ? ("VENDA" as const) : ("CUSTO" as const));

export type AlvoTop = {
  local: string;
  localId: string;
  mes: string;
  inicio: string;
  fim: string;
  cycleId?: string;
  semanaInicio?: string;
};

function Carregando() {
  return <div className="space-y-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>;
}

function Erro({ texto, onTentar }: { texto: string; onTentar: () => void }) {
  return <div className="flex flex-col items-center gap-3 rounded-lg bg-secondary p-6 text-center text-sm">
    <AlertTriangle className="size-5 text-destructive" />{texto}
    <Button size="sm" variant="outline" onClick={onTentar}><RefreshCw />Tentar de novo</Button>
  </div>;
}

export function ModalTopProdutos({ alvo, filtroCategoria, grupo, metrica, base, onClose }: { alvo: AlvoTop | null; filtroCategoria: FiltroCategoriaQS; grupo: GrupoRotas; metrica: Metrica; base: BasePreco; onClose: () => void }) {
  const buscar = useServerFn(carregarTopProdutos);
  const [categoria, setCategoria] = useState(TODAS);
  const [rota, setRota] = useState(TODAS);
  const [dados, setDados] = useState<TopProdutos | null>(null);
  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0);
  const [rotasBase, setRotasBase] = useState<TopProdutos["rotas"]>([]);

  useEffect(() => { setCategoria(TODAS); setRota(TODAS); setRotasBase([]); }, [alvo]);

  useEffect(() => {
    if (!alvo) return;
    let ativo = true;
    setDados(null);
    setErro("");
    buscar({
      data: {
        filtroCategoria,
        mes: alvo.mes,
        localId: alvo.localId,
        cycleId: alvo.cycleId,
        semanaInicio: alvo.semanaInicio,
        grupoRotas: alvo.semanaInicio ? grupo : undefined,
        modo: modoApi(metrica),
        base: baseApi(base),
        categoria: categoria === TODAS ? undefined : categoria,
        routeId: rota === TODAS ? undefined : rota,
      },
    })
      .then((d) => { if (!ativo) return; setDados(d); if (d.rotas.length) setRotasBase((r) => (r.length ? r : d.rotas)); })
      .catch(() => ativo && setErro("Não foi possível carregar o Top 10 agora."));
    return () => { ativo = false; };
  }, [alvo, filtroCategoria, grupo, metrica, base, categoria, rota, tentativa, buscar]);

  const semanal = Boolean(alvo?.semanaInicio);
  return <Sheet open={Boolean(alvo)} onOpenChange={(o) => !o && onClose()}>
    <SheetContent side="right" className="theme-light flex w-full flex-col gap-3 overflow-y-auto bg-background text-foreground sm:max-w-lg">
      <SheetHeader>
        <SheetTitle>Top 10 — {alvo?.local}</SheetTitle>
        <SheetDescription>
          {semanal ? "Semana" : "Ciclo"} de {alvo ? dataCurta(alvo.inicio, true) : ""} a {alvo ? dataCurta(alvo.fim, true) : ""}
          {dados?.rota ? ` · ${dados.rota}` : ""}{dados?.visitas ? ` · ${dados.visitas} visitas` : ""}
          {" · "}{metrica === "sobra" ? "Sobra" : "Quebra"} a preço de {base}
        </SheetDescription>
      </SheetHeader>
      {metrica === "liquido" && <p className="flex gap-2 rounded-lg bg-secondary p-3 text-xs text-muted-foreground"><Info className="size-4 shrink-0 text-primary" />O Top 10 mostra os produtos de quebra deste período.</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger aria-label="Categoria"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={TODAS}>Todas as categorias</SelectItem>{(dados?.categorias ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent>
        </Select>
        {semanal && rotasBase.length > 0 && <Select value={rota} onValueChange={setRota}>
          <SelectTrigger aria-label="Rota"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={TODAS}>Todas as rotas</SelectItem>{rotasBase.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}</SelectContent>
        </Select>}
      </div>
      {erro ? <Erro texto={erro} onTentar={() => setTentativa((t) => t + 1)} /> : !dados ? <Carregando /> : dados.produtos.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">Nenhum produto neste filtro.</p> :
        <ol className="divide-y divide-border rounded-lg border border-border">
          {dados.produtos.map((p, i) => <li key={p.id + i} className="flex items-center gap-3 px-3 py-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-muted-foreground">{i + 1}</span>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{p.nome}</p><p className="text-xs text-muted-foreground">{p.categoria || "Sem categoria"} · {p.quantidade} un.</p></div>
            <div className="text-right"><p className="text-sm font-bold tabular-nums">{brlCentavos(p.valor)}</p>{p.incompleto && <p className="flex items-center justify-end gap-1 text-[11px] text-destructive"><AlertTriangle className="size-3" />Preço incompleto</p>}</div>
          </li>)}
        </ol>}
    </SheetContent>
  </Sheet>;
}

export type AlvoImpacto = { local: string; localId: string; mes: string };

export function ModalImpacto({ alvo, filtroCategoria, grupo, metrica, base, mesMaximo, onClose }: { alvo: AlvoImpacto | null; filtroCategoria: FiltroCategoriaQS; grupo: GrupoRotas; metrica: Metrica; base: BasePreco; mesMaximo: string; onClose: () => void }) {
  const buscar = useServerFn(carregarImpacto);
  const [mes, setMes] = useState("");
  const [dados, setDados] = useState<ImpactoLocal | null>(null);
  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => { if (alvo) setMes(alvo.mes); }, [alvo]);

  useEffect(() => {
    if (!alvo || !mes) return;
    let ativo = true;
    setDados(null);
    setErro("");
    buscar({ data: { filtroCategoria, mes, localId: alvo.localId, grupoRotas: grupo, modo: modoApi(metrica), base: baseApi(base) } })
      .then((d) => ativo && setDados(d))
      .catch(() => ativo && setErro("Não foi possível calcular o impacto agora."));
    return () => { ativo = false; };
  }, [alvo, mes, filtroCategoria, grupo, metrica, base, tentativa, buscar]);

  return <Dialog open={Boolean(alvo)} onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="theme-light bg-background text-foreground max-h-[90vh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>Impacto — {alvo?.local}</DialogTitle>
        <DialogDescription>{metrica === "sobra" ? "Sobra" : "Quebra"} versus vendas, a preço de {base}.</DialogDescription>
      </DialogHeader>
      <div className="flex items-center justify-center gap-1 rounded-lg bg-secondary p-1">
        <Button variant="ghost" size="icon" className="size-8" onClick={() => setMes((m) => deslocarMes(m, -1))} aria-label="Mês anterior"><ChevronLeft /></Button>
        <span className="min-w-24 text-center text-xs font-bold">{mes ? rotuloMes(mes) : ""}</span>
        <Button variant="ghost" size="icon" className="size-8" onClick={() => setMes((m) => deslocarMes(m, 1))} disabled={mes >= mesMaximo} aria-label="Próximo mês"><ChevronRight /></Button>
      </div>
      {metrica === "liquido" && <p className="flex gap-2 rounded-lg bg-secondary p-3 text-xs text-muted-foreground"><Info className="size-4 shrink-0 text-primary" />O impacto é calculado sobre a quebra.</p>}
      {erro ? <Erro texto={erro} onTentar={() => setTentativa((t) => t + 1)} /> : !dados ? <Carregando /> : <>
        <div className="grid gap-2 sm:grid-cols-3">
          <Resumo rotulo="Valor no mês" valor={brlCentavos(dados.totalValor)} />
          <Resumo rotulo="Impacto 1:1" valor={percentual(dados.impactoIntervalos)} detalhe={`Vendas nos ciclos: ${brlCentavos(dados.vendasIntervalos)}`} />
          <Resumo rotulo="Impacto mensal" valor={percentual(dados.impactoMes)} detalhe={`Vendas do mês: ${brlCentavos(dados.vendasMes)}`} />
        </div>
        {dados.avisos.map((a) => <p key={a} className="flex gap-2 rounded-lg bg-secondary p-3 text-xs"><AlertTriangle className="size-4 shrink-0 text-destructive" />{a}</p>)}
        {dados.ciclos.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">Sem ciclos neste mês.</p> :
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-secondary text-xs text-muted-foreground"><tr><th className="px-3 py-2 text-left">Ciclo</th><th className="px-3 py-2 text-right">Valor</th><th className="px-3 py-2 text-right">Vendas 1:1</th><th className="px-3 py-2 text-right">Impacto 1:1</th></tr></thead>
              <tbody className="divide-y divide-border">{dados.ciclos.map((c) => <tr key={c.id}>
                <td className="px-3 py-2">{dataCurta(c.inicio)} a {dataCurta(c.fim)} <span className="text-xs text-muted-foreground">· {c.dias} {c.dias === 1 ? "dia" : "dias"}</span></td>
                <td className="px-3 py-2 text-right tabular-nums">{brlCentavos(c.valor)}{c.valorIncompleto && <AlertTriangle className="ml-1 inline size-3 text-destructive" aria-label="Preço incompleto" />}</td>
                <td className="px-3 py-2 text-right tabular-nums">{brlCentavos(c.vendas)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{percentual(c.impacto)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
      </>}
    </DialogContent>
  </Dialog>;
}

function Resumo({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe?: string }) {
  return <div className="rounded-lg bg-secondary p-3"><p className="text-[11px] font-semibold uppercase text-muted-foreground">{rotulo}</p><p className="mt-1 text-lg font-bold tabular-nums">{valor}</p>{detalhe && <p className="text-xs text-muted-foreground">{detalhe}</p>}</div>;
}
