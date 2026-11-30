import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowDownUp,
  ClipboardList,
  Download,
  Layers,
  RefreshCw,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { listarEstoqueCD, type ItemEstoque } from "@/lib/vmpay.functions";
import { criarDemanda } from "@/lib/demandas.functions";
import { BotaoCopiar, linkDemanda } from "./aplicativo";
import { cn } from "@/lib/utils";

type FiltroId = "todos" | "comSaldo" | "semSaldo" | "negativo" | "reservado" | "semRegistro";

const FILTROS: { id: FiltroId; rotulo: string; dica: string }[] = [
  { id: "todos", rotulo: "Todos", dica: "Todo o catálogo do CD" },
  { id: "comSaldo", rotulo: "Com saldo", dica: "Disponível maior que zero" },
  { id: "semSaldo", rotulo: "Sem saldo disponível", dica: "Disponível igual a zero" },
  { id: "negativo", rotulo: "Saldo negativo", dica: "Saldo total abaixo de zero — erro de lançamento" },
  { id: "reservado", rotulo: "Todo reservado", dica: "Tem estoque, mas tudo já está separado" },
  { id: "semRegistro", rotulo: "Sem registro", dica: "Produto sem inventário neste CD" },
];

function total(i: ItemEstoque) {
  return i.total ?? i.sistema + (i.reservado ?? 0);
}

function classificar(i: ItemEstoque): FiltroId[] {
  const t = total(i);
  const r = i.reservado ?? 0;
  const tags: FiltroId[] = ["todos"];
  if (i.semRegistro) tags.push("semRegistro");
  if (t < 0) tags.push("negativo");
  if (i.sistema > 0) tags.push("comSaldo");
  else tags.push("semSaldo");
  if (i.sistema === 0 && t > 0 && r >= t) tags.push("reservado");
  return tags;
}

export function AbaEstoque() {
  const buscar = useServerFn(listarEstoqueCD);
  const criar = useServerFn(criarDemanda);

  const [itens, setItens] = useState<ItemEstoque[]>([]);
  const [local, setLocal] = useState({ id: 2313, nome: "CD Padrão" });
  const [fonte, setFonte] = useState<"vm" | "demo">("vm");
  const [atualizadoEm, setAtualizadoEm] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const [filtro, setFiltro] = useState<FiltroId>("todos");
  const [busca, setBusca] = useState("");
  const [agrupar, setAgrupar] = useState(false);
  const [ordem, setOrdem] = useState<"nome" | "maior" | "menor">("nome");
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [criando, setCriando] = useState(false);
  const [criada, setCriada] = useState<string | null>(null);

  function carregar(forcar = false) {
    setCarregando(true);
    setErro(null);
    buscar({ data: { cdId: 2313, forcar } })
      .then((r) => {
        setItens(r.itens);
        setLocal(r.local);
        setFonte(r.fonte);
        setAtualizadoEm(r.atualizadoEm);
      })
      .catch(() => setErro("Não foi possível ler o estoque do VM agora."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => {
    carregar(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const contagens = useMemo(() => {
    const c: Record<FiltroId, number> = {
      todos: 0,
      comSaldo: 0,
      semSaldo: 0,
      negativo: 0,
      reservado: 0,
      semRegistro: 0,
    };
    for (const i of itens) for (const t of classificar(i)) c[t] += 1;
    return c;
  }, [itens]);

  const busca_ = busca.trim().toLowerCase();

  const lista = useMemo(() => {
    const l = itens.filter((i) => {
      if (!classificar(i).includes(filtro)) return false;
      if (!busca_) return true;
      return (
        i.nome.toLowerCase().includes(busca_) ||
        (i.codigo ?? "").includes(busca_) ||
        (i.upc ?? "").includes(busca_) ||
        (i.fabricante ?? "").toLowerCase().includes(busca_) ||
        (i.categoria ?? "").toLowerCase().includes(busca_)
      );
    });
    return l.sort((a, b) =>
      ordem === "nome"
        ? a.nome.localeCompare(b.nome, "pt-BR")
        : ordem === "maior"
          ? total(b) - total(a)
          : total(a) - total(b),
    );
  }, [itens, filtro, busca_, ordem]);

  const grupos = useMemo(() => {
    if (!agrupar) return [["", lista]] as [string, ItemEstoque[]][];
    const m = new Map<string, ItemEstoque[]>();
    for (const i of lista) {
      const c = i.categoria ?? "Sem categoria";
      m.set(c, [...(m.get(c) ?? []), i]);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
  }, [lista, agrupar]);

  const unidades = useMemo(() => itens.reduce((s, i) => s + i.sistema, 0), [itens]);
  const reservadas = useMemo(() => itens.reduce((s, i) => s + (i.reservado ?? 0), 0), [itens]);

  function alternar(id: number) {
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function baixarCsv() {
    const linhas = [
      ["Produto", "Categoria", "Fabricante", "Codigo", "Total", "Reservado", "Disponivel"],
      ...lista.map((i) => [
        i.nome,
        i.categoria ?? "",
        i.fabricante ?? "",
        i.codigo ?? "",
        String(total(i)),
        String(i.reservado ?? 0),
        String(i.sistema),
      ]),
    ];
    const csv = linhas.map((l) => l.map((c) => `"${c.replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `estoque-${local.nome.replace(/\s+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function criarDemandaComSelecionados() {
    const escolhidos = itens.filter((i) => sel.has(i.id));
    if (escolhidos.length === 0) return;
    setCriando(true);
    try {
      const r = await criar({
        data: {
          titulo: `Contagem — ${FILTROS.find((f) => f.id === filtro)?.rotulo ?? "Estoque"}`,
          localId: local.id,
          localNome: local.nome,
          tipo: "contagem" as const,
          itens: escolhidos.map((i) => ({
            id: i.id,
            nome: i.nome,
            codigo: i.codigo,
            categoria: i.categoria,
            fabricante: i.fabricante ?? null,
            upc: i.upc ?? null,
          })),
        },
      });
      setCriada(r.codigo);
      setSel(new Set());
    } catch {
      setErro("Não foi possível criar a demanda agora.");
    } finally {
      setCriando(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4 overflow-hidden">
      <div className="panel-card rounded-3xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Estoque do {local.nome}</h2>
            <p className="text-xs text-muted-foreground">
              Situação atual dos produtos, sem alterar nada no sistema.
              {atualizadoEm && ` Lido em ${new Date(atualizadoEm).toLocaleString("pt-BR")}.`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {fonte === "demo" && (
              <Badge className="rounded-full bg-amber-500/15 text-[10px] uppercase tracking-widest text-amber-700 hover:bg-amber-500/15">
                Dados demonstrativos
              </Badge>
            )}
            <Button variant="outline" size="sm" className="rounded-xl" onClick={baixarCsv}>
              <Download className="h-3.5 w-3.5" /> Planilha
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={() => carregar(true)}
              disabled={carregando}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", carregando && "animate-spin")} /> Atualizar
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { r: "Produtos no catálogo", v: itens.length },
            { r: "Com saldo disponível", v: contagens.comSaldo },
            { r: "Unidades disponíveis", v: unidades },
            { r: "Unidades reservadas", v: reservadas },
          ].map((k) => (
            <div key={k.r} className="rounded-2xl border border-border bg-secondary/40 p-4">
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{k.r}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {k.v.toLocaleString("pt-BR")}
              </p>
            </div>
          ))}
        </div>

        {contagens.negativo > 0 && (
          <div className="mt-3 flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              {contagens.negativo} produto(s) estão com saldo negativo no VM, o que normalmente
              indica lançamento errado. Vale abrir uma contagem para esses itens.
            </p>
          </div>
        )}

        {erro && (
          <p className="mt-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
            {erro}
          </p>
        )}
      </div>

      <div className="panel-card flex min-h-0 flex-1 flex-col rounded-3xl p-5">
        <div className="flex flex-wrap gap-2">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              title={f.dica}
              onClick={() => setFiltro(f.id)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs transition-colors",
                filtro === f.id
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-border text-muted-foreground hover:bg-secondary",
              )}
            >
              {f.rotulo}{" "}
              <span className="tabular-nums opacity-70">{contagens[f.id].toLocaleString("pt-BR")}</span>
            </button>
          ))}
        </div>

        <p className="mt-2 text-[11px] text-muted-foreground">
          {FILTROS.find((f) => f.id === filtro)?.dica}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por nome, código, fabricante ou categoria"
              className="rounded-xl pl-9"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            className="rounded-xl"
            onClick={() => setOrdem(ordem === "nome" ? "menor" : ordem === "menor" ? "maior" : "nome")}
          >
            <ArrowDownUp className="h-3.5 w-3.5" />
            {ordem === "nome" ? "Nome" : ordem === "menor" ? "Menor saldo" : "Maior saldo"}
          </Button>
          <Button
            variant={agrupar ? "default" : "outline"}
            size="sm"
            className="rounded-xl"
            onClick={() => setAgrupar((v) => !v)}
          >
            <Layers className="h-3.5 w-3.5" /> Por categoria
          </Button>
        </div>

        {sel.size > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/30 bg-primary/5 p-3">
            <p className="text-xs">
              <span className="font-semibold">{sel.size}</span> produto(s) marcados
            </p>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" className="rounded-xl" onClick={() => setSel(new Set())}>
                Limpar
              </Button>
              <Button size="sm" className="rounded-xl" onClick={criarDemandaComSelecionados} disabled={criando}>
                <ClipboardList className="h-3.5 w-3.5" />
                {criando ? "Criando…" : "Criar contagem com estes itens"}
              </Button>
            </div>
          </div>
        )}

        {criada && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-secondary/40 p-3">
            <p className="text-xs">
              Contagem criada com o código <span className="font-semibold">{criada}</span>.
            </p>
            <div className="flex items-center gap-2">
              <BotaoCopiar texto={linkDemanda(criada)} rotulo="Copiar link" />
              <Button variant="ghost" size="sm" className="rounded-xl" onClick={() => setCriada(null)}>
                Fechar
              </Button>
            </div>
          </div>
        )}

        <div className="mt-4 min-h-0 flex-1 overflow-y-auto">
          {carregando && itens.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Lendo o estoque do VM…</p>
          ) : lista.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Nenhum produto neste filtro.
            </p>
          ) : (
            <div className="space-y-5">
              {grupos.map(([cat, l]) => (
                <div key={cat || "tudo"}>
                  {agrupar && (
                    <p className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                      {cat} · {l.length}
                    </p>
                  )}
                  <div className="overflow-hidden rounded-2xl border border-border">
                    <table className="w-full text-sm">
                      <thead className="bg-secondary/60 text-[10px] uppercase tracking-widest text-muted-foreground">
                        <tr>
                          <th className="w-10 px-3 py-2" />
                          <th className="px-3 py-2 text-left font-medium">Produto</th>
                          <th className="hidden px-3 py-2 text-left font-medium lg:table-cell">
                            Categoria
                          </th>
                          <th className="px-3 py-2 text-right font-medium">Total</th>
                          <th className="px-3 py-2 text-right font-medium">Reservado</th>
                          <th className="px-3 py-2 text-right font-medium">Disponível</th>
                        </tr>
                      </thead>
                      <tbody>
                        {l.map((i) => {
                          const t = total(i);
                          return (
                            <tr
                              key={i.id}
                              className={cn(
                                "border-t border-border",
                                t < 0 && "bg-destructive/5",
                                sel.has(i.id) && "bg-primary/5",
                              )}
                            >
                              <td className="px-3 py-2">
                                <Checkbox
                                  checked={sel.has(i.id)}
                                  onCheckedChange={() => alternar(i.id)}
                                  aria-label={`Marcar ${i.nome}`}
                                />
                              </td>
                              <td className="px-3 py-2">
                                <p className="font-medium leading-tight">{i.nome}</p>
                                <p className="text-[11px] text-muted-foreground">
                                  {[i.fabricante, i.codigo].filter(Boolean).join(" · ") || "—"}
                                </p>
                              </td>
                              <td className="hidden px-3 py-2 text-muted-foreground lg:table-cell">
                                {i.categoria ?? "Sem categoria"}
                              </td>
                              <td
                                className={cn(
                                  "px-3 py-2 text-right tabular-nums",
                                  t < 0 && "font-semibold text-destructive",
                                )}
                              >
                                {t.toLocaleString("pt-BR")}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                                {(i.reservado ?? 0).toLocaleString("pt-BR")}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                {i.sistema.toLocaleString("pt-BR")}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
