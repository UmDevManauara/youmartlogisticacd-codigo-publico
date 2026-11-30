import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CloudOff,
  Info,
  ListChecks,
  LogOut,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Send,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CodigoBarras } from "@/components/codigo-barras";
import { FotoProduto } from "@/components/foto-produto";
import { abrirDemanda, listarDemandasAtivas, salvarProgresso, type ItemDemanda } from "@/lib/demandas.functions";
import youmartLogo from "@/assets/youmart-logo.png.asset.json";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/contagem")({
  head: () => ({
    meta: [
      { title: "Contagem de Estoque — Youmart" },
      { name: "description", content: "App de contagem de estoque do CD Youmart pelo celular." },
      { property: "og:title", content: "Contagem de Estoque — Youmart" },
      { property: "og:description", content: "Conte o estoque do CD pelo celular e envie para a logística." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Contagem,
});

type Contagens = Record<string, number>;
type Filtro = "faltam" | "todos" | "contados";
type DemandaAberta = {
  codigo: string;
  tipo: "contagem" | "recontagem";
  titulo: string;
  apelido: string | null;
  localNome: string;
  status: string;
  itens: ItemDemanda[];
  contagens: Contagens;
  operador: string | null;
};


const KEY_ULTIMO = "youmart-contagem-demanda";
const KEY_NOME = "youmart-contagem-operador";
const keyRasc = (c: string) => `youmart-contagem-d-${c}`;

const KEY_CODIGOS = "youmart-contagem-codigos";
function lerCodigos(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY_CODIGOS) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

type Ativa = {
  id: string;
  titulo: string;
  apelido: string | null;
  tipo: string;
  localNome: string;
  qtdItens: number;
  criadoEm: string;
};


function Contagem() {
  const abrir = useServerFn(abrirDemanda);
  const listar = useServerFn(listarDemandasAtivas);
  const [pronto, setPronto] = useState(false);
  const [demanda, setDemanda] = useState<DemandaAberta | null>(null);
  const [ativas, setAtivas] = useState<Ativa[] | null>(null);
  const [escolhida, setEscolhida] = useState<Ativa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);

  async function carregarLista() {
    try {
      const r = await listar();
      setAtivas(r.demandas);
      if (r.erro) setErro(r.erro);
    } catch {
      setAtivas([]);
      setErro("Sem conexão agora. Verifique a internet e tente de novo.");
    }
  }

  async function carregar(codigo: string, id?: string) {
    setAbrindo(true);
    setErro(null);
    try {
      const r = await abrir({ data: { codigo: codigo.trim().toUpperCase(), id } });
      if (!r.ok) {
        setErro(r.motivo);
        localStorage.removeItem(KEY_ULTIMO);
        if (id) {
          const m = lerCodigos();
          delete m[id];
          localStorage.setItem(KEY_CODIGOS, JSON.stringify(m));
        }
        return;
      }
      localStorage.setItem(KEY_ULTIMO, r.demanda.codigo);
      if (id) localStorage.setItem(KEY_CODIGOS, JSON.stringify({ ...lerCodigos(), [id]: r.demanda.codigo }));
      setDemanda(r.demanda as DemandaAberta);
    } catch {
      setErro("Sem conexão agora. Verifique a internet e tente de novo.");
    } finally {
      setAbrindo(false);
    }
  }

  useEffect(() => {
    void carregarLista();
    const d = localStorage.getItem(KEY_ULTIMO);
    if (d) void carregar(d).finally(() => setPronto(true));
    else setPronto(true);
    /* demandas finalizadas somem da lista sem precisar recarregar */
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void carregarLista();
    }, 20_000);
    const foco = () => void carregarLista();
    window.addEventListener("focus", foco);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", foco);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!pronto) return <main className="theme-light min-h-screen" />;
  if (demanda)
    return (
      <AppContagem
        demanda={demanda}
        onSair={() => {
          localStorage.removeItem(KEY_ULTIMO);
          setDemanda(null);
          setEscolhida(null);
          void carregarLista();
        }}
      />
    );
  if (escolhida)
    return (
      <TelaCodigo
        demanda={escolhida}
        erro={erro}
        abrindo={abrindo}
        onVoltar={() => {
          setErro(null);
          setEscolhida(null);
        }}
        onEnviar={(c) => void carregar(c, escolhida.id)}
      />
    );
  return (
    <main className="theme-light min-h-screen p-5">
      <div className="mx-auto max-w-md">
        <div className="flex items-center gap-3">
          <img src={youmartLogo.url} alt="Youmart" className="h-12 w-12 object-contain" />
          <div>
            <h1 className="text-xl font-bold tracking-tight">Contagem de estoque</h1>
            <p className="text-sm text-muted-foreground">Escolha a demanda que você vai contar.</p>
          </div>
        </div>
        {erro && (
          <p className="mt-4 flex items-start gap-2 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {erro}
          </p>
        )}
        <div className="mt-5 space-y-3">
          {ativas === null && <p className="text-sm text-muted-foreground">Carregando demandas…</p>}
          {ativas?.length === 0 && (
            <div className="panel-card rounded-3xl p-6 text-center text-sm text-muted-foreground">
              Nenhuma demanda ativa agora.
              <Button variant="outline" className="mt-4 w-full rounded-2xl" onClick={() => void carregarLista()}>
                <RotateCcw className="h-4 w-4" /> Atualizar
              </Button>
            </div>
          )}
          {ativas?.map((a) => {
            const salvo = typeof window !== "undefined" ? lerCodigos()[a.id] : undefined;
            return (
              <Button
                variant="ghost"
                key={a.id}
                disabled={abrindo}
                onClick={() => {
                  setErro(null);
                  if (salvo) void carregar(salvo, a.id);
                  else setEscolhida(a);
                }}
                className="panel-card grid h-auto w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-3xl p-4 text-left hover:bg-card"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10">
                  <UserRound className="h-5 w-5 text-primary" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold uppercase text-muted-foreground">Demanda de</p>
                  <p className="truncate text-lg font-bold text-primary">{a.apelido || "Contador não identificado"}</p>
                  <p className="mt-0.5 truncate text-sm font-medium text-foreground">
                    {a.tipo === "recontagem" ? "Recontagem · " : ""}
                    {a.titulo}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {a.localNome} · {a.qtdItens} itens · {new Date(a.criadoEm).toLocaleDateString("pt-BR")}
                  </p>

                </div>
                {salvo && <Badge className="rounded-full bg-accent/15 text-[10px] text-accent hover:bg-accent/15">Liberada</Badge>}
              </Button>
            );
          })}
        </div>
      </div>
    </main>
  );
}

function TelaCodigo({
  demanda,
  erro,
  abrindo,
  onEnviar,
  onVoltar,
}: {
  demanda: Ativa;
  erro: string | null;
  abrindo: boolean;
  onEnviar: (c: string) => void;
  onVoltar: () => void;
}) {
  const [codigo, setCodigo] = useState("");
  return (
    <main className="theme-light flex min-h-screen items-center justify-center p-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (codigo.trim().length === 6) onEnviar(codigo);
        }}
        className="panel-card w-full max-w-sm rounded-3xl p-6"
      >
        <Button type="button" variant="ghost" onClick={onVoltar} className="h-auto gap-1 p-0 text-sm text-muted-foreground hover:bg-transparent">
          <ArrowLeft className="h-4 w-4" /> Voltar
        </Button>
        <div className="mt-5 flex items-center gap-3 rounded-2xl bg-primary/10 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <UserRound className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase text-muted-foreground">Esta demanda é de</p>
            <h1 className="truncate text-2xl font-bold text-primary">{demanda.apelido || "Contador não identificado"}</h1>
          </div>
        </div>
        <p className="mt-4 truncate text-sm font-semibold text-foreground">{demanda.titulo}</p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{demanda.localNome} · {demanda.qtdItens} itens</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Digite o código desta demanda que a logística passou (6 letras e números).
        </p>
        <Input
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.toUpperCase().slice(0, 6))}
          placeholder="ABC123"
          autoComplete="off"
          autoFocus
          className="mt-5 h-12 rounded-2xl text-center font-mono text-lg tracking-[0.4em]"
        />
        {erro && (
          <p className="mt-3 flex items-start gap-2 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {erro}
          </p>
        )}
        <Button type="submit" disabled={abrindo || codigo.length !== 6} className="mt-4 h-12 w-full rounded-2xl text-base">
          {abrindo ? "Abrindo…" : "Abrir contagem"}
        </Button>
      </form>
    </main>
  );
}

function AppContagem({ demanda, onSair }: { demanda: DemandaAberta; onSair: () => void }) {
  const salvar = useServerFn(salvarProgresso);
  const fechada = demanda.status !== "aberta" && demanda.status !== "em_andamento";
  const itens = demanda.itens;

  const [contagens, setContagens] = useState<Contagens>(() => {
    try {
      const local = JSON.parse(localStorage.getItem(keyRasc(demanda.codigo)) ?? "{}") as Contagens;
      return { ...demanda.contagens, ...local };
    } catch {
      return demanda.contagens;
    }
  });
  const [operador, setOperador] = useState(
    () => demanda.operador || localStorage.getItem(KEY_NOME) || demanda.apelido || "",
  );

  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [agrupar, setAgrupar] = useState(() => localStorage.getItem("youmart-contagem-agrupar") === "1");
  const [resumo, setResumo] = useState(false);
  const [final, setFinal] = useState(false);
  const [enviado, setEnviado] = useState(fechada);
  const [enviando, setEnviando] = useState(false);
  const [sync, setSync] = useState<"ok" | "salvando" | "offline">("ok");
  const [erro, setErro] = useState<string | null>(null);
  const [detalhe, setDetalhe] = useState<ItemDemanda | null>(null);
  const rolou = useRef(false);

  useEffect(() => {
    localStorage.setItem("youmart-contagem-agrupar", agrupar ? "1" : "0");
  }, [agrupar]);
  useEffect(() => {
    localStorage.setItem(KEY_NOME, operador);
  }, [operador]);

  /* salva no aparelho na hora e no sistema a cada 3 s */
  useEffect(() => {
    if (enviado) return;
    try {
      localStorage.setItem(keyRasc(demanda.codigo), JSON.stringify(contagens));
    } catch {
      /* sem espaço */
    }
    const t = setTimeout(() => {
      setSync("salvando");
      salvar({ data: { codigo: demanda.codigo, contagens, operador: operador || undefined } })
        .then((r) => setSync(r.ok ? "ok" : "offline"))
        .catch(() => setSync("offline"));
    }, 3000);
    return () => clearTimeout(t);
  }, [contagens, demanda.codigo, salvar, enviado, operador]);

  const contadoSet = useMemo(() => new Set(Object.keys(contagens).map(Number)), [contagens]);

  useEffect(() => {
    if (rolou.current) return;
    rolou.current = true;
    const ultimo = [...itens].reverse().find((i) => contadoSet.has(i.id));
    if (ultimo)
      requestAnimationFrame(() => document.getElementById(`item-${ultimo.id}`)?.scrollIntoView({ block: "center" }));
  }, [itens, contadoSet]);

  // Itens mexidos continuam visíveis no filtro atual até trocar de aba ou busca.
  const [fixos, setFixos] = useState<Set<number>>(() => new Set());
  useEffect(() => setFixos(new Set()), [filtro, busca]);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return itens.filter((i) => {
      if (filtro === "faltam" && contadoSet.has(i.id) && !fixos.has(i.id)) return false;
      if (filtro === "contados" && !contadoSet.has(i.id) && !fixos.has(i.id)) return false;
      if (!q) return true;
      return (
        i.nome.toLowerCase().includes(q) ||
        (i.codigo ?? "").includes(q) ||
        (i.upc ?? "").includes(q) ||
        (i.fabricante ?? "").toLowerCase().includes(q)
      );
    });
  }, [itens, busca, filtro, contadoSet, fixos]);

  const grupos = useMemo<[string, ItemDemanda[]][]>(() => {
    if (!agrupar) return [["Todos", filtrados]];
    const mapa = new Map<string, ItemDemanda[]>();
    for (const i of filtrados) {
      const c = i.categoria ?? "Sem categoria";
      mapa.set(c, [...(mapa.get(c) ?? []), i]);
    }
    return [...mapa.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
  }, [filtrados, agrupar]);

  const contados = itens
    .filter((i) => contadoSet.has(i.id))
    .map((i) => ({ item: i, contado: contagens[String(i.id)]! }));
  const faltando = itens.length - contados.length;

  const fixar = (id: number) => setFixos((s) => (s.has(id) ? s : new Set(s).add(id)));
  const definir = (id: number, v: number) => {
    fixar(id);
    setContagens((c) => ({ ...c, [String(id)]: Math.max(0, Math.min(999999, Math.floor(v || 0))) }));
  };
  const limpar = (id: number) => {
    fixar(id);
    setContagens((c) => {
      const n = { ...c };
      delete n[String(id)];
      return n;
    });
  };

  async function finalizar() {
    if (!operador.trim()) {
      setErro("Digite seu nome antes de finalizar.");
      return;
    }
    setEnviando(true);
    setErro(null);
    try {
      const r = await salvar({ data: { codigo: demanda.codigo, contagens, operador, finalizar: true } });
      if (!r.ok) {
        setErro(r.motivo ?? "Não foi possível finalizar.");
        return;
      }
      localStorage.removeItem(keyRasc(demanda.codigo));
      localStorage.removeItem(KEY_ULTIMO);
      setEnviado(true);
    } catch {
      setErro("Sem conexão. Sua contagem está salva no aparelho: tente finalizar de novo quando o sinal voltar.");
    } finally {
      setEnviando(false);
    }
  }

  if (enviado) {
    return (
      <main className="theme-light flex min-h-screen items-center justify-center p-6">
        <div className="panel-card w-full max-w-sm rounded-3xl p-6 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-accent" />
          <h1 className="mt-3 text-xl font-bold">Contagem enviada</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            A logística já recebeu a demanda <b className="font-mono">{demanda.codigo}</b>. Pode fechar esta tela.
          </p>
          <Button variant="outline" onClick={onSair} className="mt-5 h-12 w-full rounded-2xl">
            Abrir outra demanda
          </Button>
        </div>
      </main>
    );
  }

  if (final) {
    return (
      <main className="theme-light min-h-screen pb-40">
        <div className="mx-auto max-w-md p-4">
          <button onClick={() => setFinal(false)} className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
            <ArrowLeft className="h-4 w-4" /> Voltar para a contagem
          </button>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">Resumo final</h1>
          <p className="text-sm text-muted-foreground">
            {demanda.titulo} · <b className="text-foreground">{demanda.localNome}</b>
          </p>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            <Kpi t="Contados" v={contados.length} />
            <Kpi t="Faltam" v={faltando} />
            <Kpi t="Unidades" v={contados.reduce((s, m) => s + m.contado, 0)} />
          </div>
          {faltando > 0 && (
            <p className="mt-3 flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" /> Ainda faltam {faltando} produtos.
              Conte todos (use 0 se não houver nenhum) para poder finalizar.
            </p>
          )}
          <Input
            value={operador}
            onChange={(e) => setOperador(e.target.value)}
            placeholder="Seu nome"
            className="mt-4 h-12 rounded-2xl"
          />
          {erro && (
            <p className="mt-3 flex items-start gap-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {erro}
            </p>
          )}
          <ListaContagem contados={contados} />
        </div>
        <Rodape>
          <Button disabled={!contados.length || faltando > 0 || enviando} onClick={() => void finalizar()} className="h-14 w-full rounded-2xl text-base">
            <Send className="h-4 w-4" /> {enviando ? "Enviando…" : `Finalizar e enviar ${contados.length} itens`}
          </Button>
        </Rodape>
      </main>
    );
  }

  return (
    <main className="theme-light min-h-screen pb-32">
      <header className="sticky top-0 z-10 border-b border-border bg-background/85 backdrop-blur-xl">
        <div className="mx-auto max-w-md space-y-3 p-4">
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
            <img src={youmartLogo.url} alt="Youmart" className="h-10 w-10 object-contain" />
            <div className="min-w-0 flex-1">
              <p className="text-[9px] font-semibold uppercase text-muted-foreground">Contagem de</p>
              <h1 className="truncate text-lg font-bold leading-tight text-primary">
                {demanda.apelido || "Contador não identificado"}
              </h1>
              <p className="truncate text-[11px] text-muted-foreground">
                {demanda.titulo} · <b className="text-foreground">{demanda.localNome}</b> · {contados.length}/{itens.length}
              </p>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${itens.length ? (contados.length / itens.length) * 100 : 0}%` }}
                />
              </div>

            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Badge className="rounded-full bg-primary/10 font-mono text-[10px] text-primary hover:bg-primary/10">
                {demanda.tipo === "recontagem" ? "Recontagem" : demanda.codigo}
              </Badge>
              <Button variant="ghost" size="icon" onClick={onSair} className="h-8 w-8" aria-label="Sair">
                <LogOut className="h-4 w-4 text-muted-foreground" />
              </Button>
            </div>
          </div>

          {demanda.tipo === "recontagem" && (
            <p className="rounded-2xl border border-primary/30 bg-primary/10 p-3 text-xs">
              A logística pediu a recontagem destes {itens.length} produtos. Conte de novo com calma.
            </p>
          )}

          <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
            {sync === "offline" ? (
              <>
                <CloudOff className="h-3 w-3" /> Sem sinal — salvo só no aparelho
              </>
            ) : sync === "salvando" ? (
              "Salvando…"
            ) : (
              <>
                <Check className="h-3 w-3" /> Progresso salvo
              </>
            )}
          </p>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar produto ou código de barras"
              className="h-11 rounded-2xl pl-9"
            />
          </div>

          <div className="flex gap-2">
            {(
              [
                ["todos", "Todos"],
                ["faltam", `Faltam (${faltando})`],
                ["contados", `Contados (${contados.length})`],
              ] as [Filtro, string][]
            ).map(([v, t]) => (
              <button
                key={v}
                onClick={() => setFiltro(v)}
                className={cn(
                  "flex-1 rounded-2xl border border-border px-2 py-2 text-xs font-medium",
                  filtro === v ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground",
                )}
              >
                {t}
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between rounded-2xl border border-border bg-card px-3 py-2 text-xs font-medium">
            Agrupar por categoria
            <input
              type="checkbox"
              checked={agrupar}
              onChange={(e) => setAgrupar(e.target.checked)}
              className="h-4 w-4 accent-[var(--primary)]"
            />
          </label>
        </div>
      </header>

      <div className="mx-auto max-w-md space-y-3 p-4">
        {!filtrados.length && (
          <p className="py-10 text-center text-sm text-muted-foreground">
            {filtro === "faltam" ? "Tudo contado! Toque em Finalizar." : "Nenhum produto com esse filtro."}
          </p>
        )}
        {grupos.map(([cat, lista]) => (
          <section key={cat} className="space-y-1.5">
            {agrupar && (
              <h2 className="px-1 pt-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                {cat} · {lista.length}
              </h2>
            )}
            {lista.map((i) => {
              const valor = contagens[String(i.id)];
              const contado = valor !== undefined;
              return (
                <div
                  key={i.id}
                  id={`item-${i.id}`}
                  style={{ contentVisibility: "auto", containIntrinsicSize: "auto 64px" }}
                  className={cn(
                    "panel-card flex items-center gap-2 rounded-2xl px-3 py-2",
                    contado && "opacity-80 ring-1 ring-accent/50",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border",
                      contado ? "border-accent bg-accent text-accent-foreground" : "border-border text-transparent",
                    )}
                  >
                    <Check className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => setDetalhe(i)}
                      className="group flex w-full items-center gap-1 text-left"
                    >
                      <span className="truncate text-sm font-semibold leading-tight underline decoration-border decoration-dotted underline-offset-2 group-active:opacity-60">
                        {i.nome}
                      </span>
                      <Info className="h-3 w-3 shrink-0 text-muted-foreground/70" />
                    </button>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {!agrupar && `${i.categoria ?? "Sem categoria"} · `}
                      {i.fabricante ? `${i.fabricante} · ` : ""}
                      {i.codigo ?? i.upc ?? "sem código"}
                    </p>
                  </div>
                  {contado && (
                    <button onClick={() => limpar(i.id)} aria-label="Apagar contagem" className="shrink-0 p-1">
                      <RotateCcw className="h-3.5 w-3.5 text-muted-foreground" />
                    </button>
                  )}
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-10 w-10 rounded-xl"
                      onClick={() => definir(i.id, (valor ?? 0) - 1)}
                      aria-label="Diminuir"
                    >
                      <Minus className="h-4 w-4" />
                    </Button>
                    <Input
                      type="number"
                      inputMode="numeric"
                      value={valor ?? ""}
                      placeholder="—"
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => (e.target.value === "" ? limpar(i.id) : definir(i.id, Number(e.target.value)))}
                      className="h-10 w-16 rounded-xl px-1 text-center text-base font-semibold"
                    />
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-10 w-10 rounded-xl"
                      onClick={() => definir(i.id, (valor ?? 0) + 1)}
                      aria-label="Aumentar"
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>

      <Rodape>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setResumo(true)} className="h-14 flex-1 rounded-2xl">
            <ListChecks className="h-4 w-4" /> Resumo ({contados.length})
          </Button>
          <Button disabled={!contados.length} onClick={() => setFinal(true)} className="h-14 flex-1 rounded-2xl">
            Finalizar
          </Button>
        </div>
      </Rodape>

      <Sheet open={resumo} onOpenChange={setResumo}>
        <SheetContent side="bottom" className="theme-light max-h-[80vh] overflow-y-auto rounded-t-3xl">
          <SheetHeader>
            <SheetTitle>O que você já contou</SheetTitle>
          </SheetHeader>
          {contados.length ? (
            <ListaContagem contados={contados} />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">Nenhum item contado ainda.</p>
          )}
        </SheetContent>
      </Sheet>

      {/* Janela de detalhes do produto: ajuda a não trocar embalagens parecidas. */}
      <Sheet open={detalhe !== null} onOpenChange={(v) => { if (!v) setDetalhe(null); }}>
        <SheetContent side="bottom" className="theme-light max-h-[85vh] overflow-y-auto rounded-t-3xl">
          <SheetHeader>
            <SheetTitle className="pr-6 text-left leading-snug">{detalhe?.nome}</SheetTitle>
          </SheetHeader>
          {detalhe && (
            <div className="space-y-3 pb-8">
              <FotoProduto key={detalhe.id} id={detalhe.id} nome={detalhe.nome} />
              {(() => {
                // usa o campo com 12/13 dígitos (código ou upc); senão não desenha
                const cb = [detalhe.upc, detalhe.codigo].find((c) => {
                  const d = (c ?? "").replace(/\D/g, "");
                  return d.length === 12 || d.length === 13;
                })?.replace(/\D/g, "");
                return cb ? (
                  <div className="flex flex-col items-center rounded-2xl border border-border bg-background px-3 py-3">
                    <CodigoBarras valor={cb} />
                    <p className="mt-1.5 font-mono text-sm tracking-[0.25em]">{cb}</p>
                  </div>
                ) : null;
              })()}
              <dl className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card text-sm">
                {(
                  [
                    ["Categoria", detalhe.categoria],
                    ["Fabricante", detalhe.fabricante],
                    ["Código do produto", detalhe.codigo],
                    ["Código de barras", detalhe.upc],
                    [
                      "Sua contagem",
                      contagens[String(detalhe.id)] !== undefined ? String(contagens[String(detalhe.id)]) : "ainda não contado",
                    ],
                  ] as [string, string | null | undefined][]
                )
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <dt className="shrink-0 text-muted-foreground">{k}</dt>
                      <dd className="min-w-0 truncate text-right font-medium">{v}</dd>
                    </div>
                  ))}
              </dl>
              <p className="text-center text-xs text-muted-foreground">
                Confira a embalagem e o código de barras antes de contar, para não trocar produtos parecidos.
              </p>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </main>
  );
}

function Kpi({ t, v }: { t: string; v: string | number }) {
  return (
    <div className="panel-card rounded-2xl p-3">
      <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{t}</p>
      <p className="text-xl font-bold">{v}</p>
    </div>
  );
}

function ListaContagem({ contados }: { contados: { item: ItemDemanda; contado: number }[] }) {
  return (
    <div className="mt-4 divide-y divide-border rounded-2xl border border-border bg-card">
      {contados.map(({ item, contado }) => (
        <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
          <span className="min-w-0 truncate">{item.nome}</span>
          <span className="shrink-0 font-semibold">{contado}</span>
        </div>
      ))}
    </div>
  );
}

function Rodape({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 border-t border-border bg-background/90 backdrop-blur-xl">
      <div className="mx-auto max-w-md p-4">{children}</div>
    </div>
  );
}
