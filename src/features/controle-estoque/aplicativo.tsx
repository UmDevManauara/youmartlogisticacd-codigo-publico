import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Plus,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { listarEstoqueCD, type ItemEstoque } from "@/lib/vmpay.functions";
import {
  cancelarDemanda,
  criarDemanda,
  criarDemandaDividida,
  listarDemandas,
  type Demanda,
} from "@/lib/demandas.functions";
import { dividirInteligente, resumoCategorias } from "./dividir";
import { cn } from "@/lib/utils";


export const rotuloStatus: Record<Demanda["status"], string> = {
  aberta: "Aguardando contagem",
  em_andamento: "Contando agora",
  finalizada: "Pronta para checkup",
  aplicada: "Aplicada no VM",
  encerrada: "Finalizada sem envio completo ao VM",
  cancelada: "Cancelada",
};

export function corStatus(s: Demanda["status"]) {
  return s === "finalizada"
    ? "bg-primary/15 text-primary hover:bg-primary/15"
    : s === "aplicada"
      ? "bg-accent/15 text-accent hover:bg-accent/15"
      : s === "encerrada"
        ? "bg-amber-500/15 text-amber-700 hover:bg-amber-500/15"
      : s === "em_andamento"
        ? "bg-amber-500/15 text-amber-700 hover:bg-amber-500/15"
        : "bg-secondary text-muted-foreground hover:bg-secondary";
}

/** O link do app é único; a demanda só carrega o código. */
export function linkDemanda(_codigo?: string) {
  return `${window.location.origin}/contagem`;
}

export function AbaLinkAplicativo() {
  const link = typeof window !== "undefined" ? linkDemanda() : "/contagem";
  return (
    <div className="panel-card rounded-3xl p-6">
      <h2 className="text-lg font-semibold">Aplicativo de contagem</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Mande este link para a equipe. No celular, ela escolhe a demanda ativa e digita o código que você criou em
        Demandas (só na primeira vez).
      </p>
      <p className="mt-4 break-all rounded-2xl bg-secondary px-4 py-3 font-mono text-sm">{link}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <BotaoCopiar texto={link} rotulo="Copiar link" />
        <Button asChild variant="outline" size="sm" className="rounded-xl">
          <a href="/contagem" target="_blank" rel="noreferrer">
            <ExternalLink className="h-3.5 w-3.5" /> Abrir
          </a>
        </Button>
      </div>
    </div>
  );
}

export function BotaoCopiar({ texto, rotulo }: { texto: string; rotulo: string }) {
  const [ok, setOk] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      className="rounded-xl"
      onClick={async () => {
        await navigator.clipboard.writeText(texto);
        setOk(true);
        setTimeout(() => setOk(false), 2000);
      }}
    >
      {ok ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {ok ? "Copiado" : rotulo}
    </Button>
  );
}

export function AbaAplicativo() {
  const buscar = useServerFn(listarEstoqueCD);
  const criar = useServerFn(criarDemanda);
  const criarDividida = useServerFn(criarDemandaDividida);
  const listar = useServerFn(listarDemandas);
  const cancelar = useServerFn(cancelarDemanda);

  const [itens, setItens] = useState<ItemEstoque[]>([]);
  const [local, setLocal] = useState({ id: 2313, nome: "CD Padrão" });
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [demandas, setDemandas] = useState<Demanda[]>([]);

  const [aberto, setAberto] = useState(false);
  const [etapa, setEtapa] = useState<"itens" | "dividir">("itens");
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [busca, setBusca] = useState("");
  const [soComSaldo, setSoComSaldo] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [criando, setCriando] = useState(false);
  const [nColabs, setNColabs] = useState(1);
  const [apelidos, setApelidos] = useState<string[]>([]);
  const [criada, setCriada] = useState<{ partes: { codigo: string; apelido: string | null; qtd: number }[] } | null>(
    null,
  );
  const [expandidas, setExpandidas] = useState<Set<string>>(new Set());


  const recarregarDemandas = useCallback(() => {
    listar()
      .then((r) => setDemandas(r.demandas))
      .catch(() => setDemandas([]));
  }, [listar]);

  useEffect(() => {
    buscar({ data: { cdId: 2313, forcar: false } })
      .then((r) => {
        setItens(r.itens);
        setLocal(r.local);
      })
      .catch(() => setErro("Não foi possível ler os produtos do VM agora."))
      .finally(() => setCarregando(false));
    recarregarDemandas();
  }, [buscar, recarregarDemandas]);

  const disponiveis = useMemo(() => itens.filter((i) => !soComSaldo || i.sistema > 0), [itens, soComSaldo]);

  const busca_ = busca.trim().toLowerCase();

  const grupos = useMemo(() => {
    const m = new Map<string, ItemEstoque[]>();
    for (const i of disponiveis) {
      const c = i.categoria ?? "Sem categoria";
      m.set(c, [...(m.get(c) ?? []), i]);
    }
    const lista = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
    if (!busca_) return lista;
    return lista
      .map(
        ([cat, l]) =>
          [
            cat,
            l.filter(
              (i) =>
                i.nome.toLowerCase().includes(busca_) ||
                (i.codigo ?? "").includes(busca_) ||
                (i.upc ?? "").includes(busca_) ||
                (i.fabricante ?? "").toLowerCase().includes(busca_),
            ),
          ] as [string, ItemEstoque[]],
      )
      .filter(([, l]) => l.length > 0);
  }, [disponiveis, busca_]);

  function alternarGrupo(lista: ItemEstoque[]) {
    const todos = lista.every((i) => sel.has(i.id));
    setSel((s) => {
      const n = new Set(s);
      for (const i of lista) (todos ? n.delete(i.id) : n.add(i.id));
      return n;
    });
  }

  function alternar(id: number) {
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function alternarAberta(cat: string) {
    setExpandidas((s) => {
      const n = new Set(s);
      if (n.has(cat)) n.delete(cat);
      else n.add(cat);
      return n;
    });
  }

  function abrirFluxo() {
    setCriada(null);
    setSel(new Set());
    setTitulo("");
    setBusca("");
    setExpandidas(new Set());
    setErro(null);
    setEtapa("itens");
    setNColabs(1);
    setApelidos([]);
    setAberto(true);
  }

  const escolhidos = useMemo(() => itens.filter((i) => sel.has(i.id)), [itens, sel]);

  const previa = useMemo(() => dividirInteligente(escolhidos, nColabs), [escolhidos, nColabs]);

  const variacao = useMemo(() => {
    if (previa.length < 2) return 0;
    const t = previa.map((p) => p.length);
    const max = Math.max(...t);
    const min = Math.min(...t);
    return max === 0 ? 0 : ((max - min) / max) * 100;
  }, [previa]);

  const tituloFinal = () => {
    const nomesCat = grupos.filter(([, l]) => l.every((i) => sel.has(i.id))).map(([c]) => c);
    return titulo.trim() || (nomesCat.length ? nomesCat.slice(0, 3).join(", ") : `${escolhidos.length} produtos`);
  };

  const paraItem = (i: ItemEstoque) => ({
    id: i.id,
    nome: i.nome,
    codigo: i.codigo,
    categoria: i.categoria,
    fabricante: i.fabricante ?? null,
    upc: i.upc ?? null,
  });

  async function criarAgora() {
    if (!escolhidos.length) return;
    setCriando(true);
    setErro(null);
    try {
      if (previa.length <= 1) {
        const r = await criar({
          data: {
            titulo: tituloFinal(),
            localId: local.id,
            localNome: local.nome,
            tipo: "contagem",
            apelido: apelidos[0]?.trim() || null,
            itens: escolhidos.map(paraItem),
          },
        });
        setCriada({ partes: [{ codigo: r.codigo, apelido: apelidos[0]?.trim() || null, qtd: escolhidos.length }] });
      } else {
        const r = await criarDividida({
          data: {
            titulo: tituloFinal(),
            localId: local.id,
            localNome: local.nome,
            partes: previa.map((p, idx) => ({ apelido: apelidos[idx]?.trim() || undefined, itens: p.map(paraItem) })),
          },
        });
        setCriada({ partes: r.partes });
      }
      setSel(new Set());
      setTitulo("");
      recarregarDemandas();
    } catch {
      setErro("Não foi possível criar a demanda. Tente de novo.");
    } finally {
      setCriando(false);
    }
  }

  const totalItens = grupos.reduce((s, [, l]) => s + l.length, 0);

  const [verConcluidas, setVerConcluidas] = useState(false);

  const principais = demandas.filter((d) => !d.parteDe);
  const ativas = principais.filter((d) => d.status === "aberta" || d.status === "em_andamento");
  const concluidas = principais.filter((d) => !(d.status === "aberta" || d.status === "em_andamento"));

  function linhaDemanda(d: Demanda) {
    const partes = demandas.filter((p) => p.parteDe === d.id);
    const contados = partes.length
      ? partes.reduce((s, p) => s + Object.keys(p.contagens).length, 0)
      : Object.keys(d.contagens).length;
    const prontas = partes.filter((p) => p.status === "finalizada" || p.status === "aplicada" || p.status === "encerrada").length;
    return (
      <div key={d.id} className="py-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {!partes.length && (
            <span className="font-mono text-base font-semibold tracking-widest">{d.codigo}</span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">
              {d.tipo === "recontagem" ? "Recontagem · " : ""}
              {d.titulo}
            </p>
            <p className="text-xs text-muted-foreground">
              {contados}/{d.itens.length} contados · {new Date(d.criadoEm).toLocaleString("pt-BR")}
              {partes.length ? ` · ${prontas}/${partes.length} colaboradores prontos` : ""}
              {!partes.length && d.operador ? ` · ${d.operador}` : ""}
            </p>
          </div>
          <Badge className={cn("rounded-full text-[10px]", corStatus(d.status))}>
            {rotuloStatus[d.status]}
          </Badge>
          {!partes.length && (d.status === "aberta" || d.status === "em_andamento") && (
            <BotaoCopiar texto={d.codigo} rotulo="Código" />
          )}
          {(d.status === "aberta" || d.status === "em_andamento") && (
            <Button
              variant="ghost"
              size="sm"
              className="rounded-xl"
              aria-label="Cancelar demanda"
              onClick={async () => {
                if (!confirm(`Cancelar a demanda "${d.titulo}"?`)) return;
                await cancelar({ data: { id: d.id } });
                recarregarDemandas();
              }}
            >
              <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
          )}
        </div>
        {partes.length > 0 && (
          <div className="mt-2 ml-1 space-y-1.5 border-l-2 border-border pl-4">
            {partes.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono text-sm font-semibold tracking-widest">{p.codigo}</span>
                <span className="min-w-0 flex-1 truncate">
                  <b>{p.apelido ?? "Colaborador"}</b> · {Object.keys(p.contagens).length}/{p.itens.length}{" "}
                  itens
                  {p.operador ? ` · ${p.operador}` : ""}
                </span>
                <Badge className={cn("rounded-full text-[10px]", corStatus(p.status))}>
                  {rotuloStatus[p.status]}
                </Badge>
                {(p.status === "aberta" || p.status === "em_andamento") && (
                  <BotaoCopiar texto={p.codigo} rotulo="Código" />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }




  return (
    <div className="space-y-4">
      <div className="panel-card flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Demandas de contagem</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Crie uma demanda, escolha os produtos por categoria e envie o link para a equipe contar.
            Local: <b className="text-foreground">{local.nome}</b>.
          </p>
        </div>
        <Button className="h-11 rounded-2xl px-5" onClick={abrirFluxo} disabled={carregando}>
          <Plus className="h-4 w-4" /> {carregando ? "Carregando produtos…" : "Nova demanda"}
        </Button>
      </div>

      {erro && !aberto && (
        <p className="flex items-start gap-2 px-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {erro}
        </p>
      )}

      <div className="panel-card rounded-3xl p-6">
        <p className="text-[11px] uppercase tracking-widest text-muted-foreground">Demandas ativas</p>
        {!ativas.length && <p className="mt-3 text-sm text-muted-foreground">Nenhuma demanda ativa agora.</p>}
        <div className="mt-3 divide-y divide-border">
          {ativas.map(linhaDemanda)}
        </div>

        {concluidas.length > 0 && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => setVerConcluidas((v) => !v)}
              aria-expanded={verConcluidas}
              className="flex w-full items-center gap-2 rounded-xl px-1 py-2.5 text-left text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ChevronDown className={cn("h-4 w-4 transition-transform", verConcluidas && "rotate-180")} />
              Concluídas ({concluidas.length})
              <span className="ml-auto text-xs font-normal">{verConcluidas ? "mostrar menos" : "mostrar"}</span>
            </button>
            {verConcluidas && (
              <div className="mt-1 divide-y divide-border">
                {concluidas.map(linhaDemanda)}
              </div>
            )}
          </div>
        )}


      </div>

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="theme-light flex max-h-[88vh] flex-col gap-0 overflow-hidden bg-background p-0 text-foreground sm:max-w-3xl">
          <DialogHeader className="border-b border-border px-6 py-5">
            <DialogTitle>Nova demanda de contagem</DialogTitle>
            <DialogDescription>
              Abra uma categoria para escolher item por item, ou marque a categoria inteira de uma vez.
            </DialogDescription>
          </DialogHeader>

          {criada ? (
            <div className="overflow-y-auto px-6 py-8">
              <div className="rounded-2xl border border-accent/40 bg-accent/10 p-5">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-accent" /> Demanda criada com{" "}
                  {criada.partes.length === 1 ? "1 código" : `${criada.partes.length} códigos`}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Mande um código para cada pessoa. No aplicativo, ela escolhe a parte dela e digita o código.
                </p>
                <div className="mt-4 space-y-2">
                  {criada.partes.map((p) => (
                    <div
                      key={p.codigo}
                      className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2.5"
                    >
                      <span className="font-mono text-base font-semibold tracking-widest">{p.codigo}</span>
                      <span className="min-w-0 flex-1 truncate text-sm">
                        <b>{p.apelido ?? "Contagem"}</b>{" "}
                        <span className="text-muted-foreground">· {p.qtd} itens</span>
                      </span>
                      <BotaoCopiar texto={p.codigo} rotulo="Copiar" />
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                <Button variant="outline" className="rounded-2xl" onClick={abrirFluxo}>
                  <Plus className="h-4 w-4" /> Criar outra
                </Button>
                <Button className="rounded-2xl" onClick={() => setAberto(false)}>
                  Concluir
                </Button>
              </div>
            </div>
          ) : etapa === "dividir" ? (
            <>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
                <div className="flex flex-wrap items-center gap-3">
                  <Users className="h-5 w-5 text-primary" />
                  <span className="text-sm font-medium">Quantas pessoas vão contar?</span>
                  <div className="flex flex-wrap gap-2">
                    {[1, 2, 3, 4, 5, 6].map((k) => (
                      <button
                        key={k}
                        onClick={() => setNColabs(k)}
                        className={cn(
                          "h-10 w-10 rounded-xl border text-sm font-semibold",
                          nColabs === k ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card",
                        )}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="text-xs text-muted-foreground">
                  {escolhidos.length} produtos divididos por categoria, mantendo as quantidades equilibradas
                  {previa.length > 1 && ` (variação de ${variacao.toFixed(1)}%)`}.
                </p>

                <div className="space-y-2">
                  {previa.map((p, idx) => (
                    <div key={idx} className="rounded-2xl border border-border bg-card p-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <Input
                          value={apelidos[idx] ?? ""}
                          onChange={(e) =>
                            setApelidos((a) => {
                              const n = [...a];
                              n[idx] = e.target.value;
                              return n;
                            })
                          }
                          placeholder={`Apelido de quem conta (ex.: João)`}
                          className="h-10 flex-1 rounded-xl"
                        />
                        <Badge className="rounded-full bg-primary/10 text-[10px] text-primary hover:bg-primary/10">
                          {p.length} itens
                        </Badge>
                      </div>
                      <p className="mt-2 truncate text-xs text-muted-foreground">{resumoCategorias(p)}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-4">
                <div className="text-sm">
                  {erro && (
                    <span className="inline-flex items-center gap-1 text-destructive">
                      <AlertTriangle className="h-3.5 w-3.5" /> {erro}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" className="rounded-2xl" onClick={() => setEtapa("itens")}>
                    Voltar
                  </Button>
                  <Button disabled={criando} onClick={() => void criarAgora()} className="rounded-2xl">
                    {criando
                      ? "Criando…"
                      : previa.length > 1
                        ? `Criar demanda e ${previa.length} códigos`
                        : "Criar demanda"}
                  </Button>
                </div>
              </div>
            </>
          ) : (

            <>
              <div className="space-y-3 border-b border-border px-6 py-4">
                <Input
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  placeholder="Nome da demanda (opcional), ex.: Bebidas — segunda"
                  className="h-11 rounded-2xl"
                />
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    placeholder="Buscar produto, fabricante ou código"
                    className="h-11 rounded-2xl pl-9"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={soComSaldo}
                      onChange={(e) => setSoComSaldo(e.target.checked)}
                      className="h-4 w-4 accent-[var(--primary)]"
                    />
                    Só produtos com saldo disponível
                  </label>
                  <span className="text-xs text-muted-foreground">
                    {totalItens} produtos em {grupos.length} categorias
                  </span>
                  {totalItens > 0 && (
                    <button
                      className="text-xs text-primary underline"
                      onClick={() => setSel(new Set(grupos.flatMap(([, l]) => l.map((i) => i.id))))}
                    >
                      marcar todos
                    </button>
                  )}
                  {sel.size > 0 && (
                    <button className="text-xs text-primary underline" onClick={() => setSel(new Set())}>
                      limpar seleção
                    </button>
                  )}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
                {!grupos.length && <p className="text-sm text-muted-foreground">Nenhum produto encontrado.</p>}
                <div className="space-y-2">
                  {grupos.map(([cat, lista]) => {
                    const n = lista.filter((i) => sel.has(i.id)).length;
                    const tudo = n === lista.length;
                    const aberta = expandidas.has(cat) || (!!busca_ && grupos.length <= 8);
                    return (
                      <div
                        key={cat}
                        className={cn(
                          "overflow-hidden rounded-2xl border transition",
                          n ? "border-primary/40 bg-primary/[0.04]" : "border-border bg-card",
                        )}
                      >
                        <div className="flex items-center gap-3 px-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={tudo}
                            ref={(el) => {
                              if (el) el.indeterminate = !tudo && n > 0;
                            }}
                            onChange={() => alternarGrupo(lista)}
                            className="h-4 w-4 accent-[var(--primary)]"
                            aria-label={`Marcar categoria ${cat}`}
                          />
                          <button
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                            onClick={() => alternarAberta(cat)}
                          >
                            <span className="truncate text-sm font-medium">{cat}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {n ? `${n}/${lista.length} selecionados` : `${lista.length} itens`}
                            </span>
                            <ChevronDown
                              className={cn(
                                "ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                                aberta && "rotate-180",
                              )}
                            />
                          </button>
                        </div>
                        {aberta && (
                          <div className="border-t border-border">
                            {lista.map((i) => (
                              <label
                                key={i.id}
                                style={{ contentVisibility: "auto", containIntrinsicSize: "auto 40px" }}
                                className={cn(
                                  "flex cursor-pointer items-center gap-3 border-b border-border/60 px-3 py-2 text-sm last:border-0",
                                  sel.has(i.id) && "bg-primary/[0.06]",
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={sel.has(i.id)}
                                  onChange={() => alternar(i.id)}
                                  className="h-4 w-4 accent-[var(--primary)]"
                                />
                                <span className="min-w-0 flex-1 truncate">{i.nome}</span>
                                <span className="hidden shrink-0 text-[11px] text-muted-foreground sm:block">
                                  {i.fabricante ?? i.codigo ?? ""}
                                </span>
                                <span className="w-12 shrink-0 text-right text-xs text-muted-foreground">
                                  {i.sistema}
                                </span>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-4">
                <div className="text-sm">
                  <b>{sel.size}</b> {sel.size === 1 ? "produto selecionado" : "produtos selecionados"}
                  {erro && (
                    <span className="ml-2 inline-flex items-center gap-1 text-destructive">
                      <AlertTriangle className="h-3.5 w-3.5" /> {erro}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" className="rounded-2xl" onClick={() => setAberto(false)}>
                    Cancelar
                  </Button>
                  <Button disabled={!sel.size} onClick={() => setEtapa("dividir")} className="rounded-2xl">
                    Continuar ({sel.size})
                  </Button>

                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
