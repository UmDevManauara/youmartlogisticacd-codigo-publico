import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ArrowLeft, CheckCircle2, RefreshCw, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { aplicarAjustesCD, listarEstoqueCD, type ItemEstoque } from "@/lib/vmpay.functions";
import { registrarAcuracidadeDemanda } from "@/lib/indicadores.functions";
import { cancelarDemanda, criarDemanda, encerrarDemanda, listarDemandas, marcarAplicados, type Demanda } from "@/lib/demandas.functions";
import { salvarLote, type Alteracao, type Lote } from "./historico";
import { BotaoCopiar, corStatus, linkDemanda, rotuloStatus } from "./aplicativo";
import { cn } from "@/lib/utils";

type Linha = {
  id: number;
  nome: string;
  codigo: string | null;
  categoria: string | null;
  sistema: number | null;
  primeira: number | null;
  recontado: number | null;
  contado: number | null;
  diff: number | null;
  aplicado: boolean;
  quem: string | null;
  parteId: string | null;
};

type Filtro = "todos" | "divergentes" | "faltaram" | "recontados";
type Ordem = "divergencia" | "padrao" | "alfabetica";


export function AbaCheckup() {
  const listar = useServerFn(listarDemandas);
  const [demandas, setDemandas] = useState<Demanda[]>([]);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);

  const recarregar = useCallback(() => {
    setCarregando(true);
    listar()
      /* falha de leitura nunca esvazia a lista: o checkup aberto não pode fechar sozinho */
      .then((r) => { if (!r.erro) setDemandas(r.demandas); })
      .catch(() => {})
      .finally(() => setCarregando(false));
  }, [listar]);

  useEffect(() => {
    recarregar();
    /* atualização silenciosa: contagens novas aparecem sem recarregar a página */
    const silencioso = () => {
      if (document.visibilityState !== "visible") return;
      listar()
        .then((r) => {
          if (!r.erro) setDemandas(r.demandas);
        })
        .catch(() => {});
    };
    const t = window.setInterval(silencioso, 15_000);
    window.addEventListener("focus", silencioso);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("focus", silencioso);
    };
  }, [recarregar, listar]);

  const principais = demandas.filter((d) => d.tipo === "contagem" && !d.parteDe && d.status !== "cancelada");
  const ultimaRef = useRef<Demanda | null>(null);
  const encontrada = principais.find((d) => d.id === selecionada) ?? null;
  if (encontrada) ultimaRef.current = encontrada;
  /* se a demanda sumir por um instante da lista, mantém o checkup aberto até o gestor voltar */
  const atual = selecionada ? encontrada ?? (ultimaRef.current?.id === selecionada ? ultimaRef.current : null) : null;

  if (atual) {
    return (
      <DetalheCheckup
        demanda={atual}
        partes={demandas.filter((p) => p.parteDe === atual.id && p.status !== "cancelada")}
        recontagens={demandas.filter((d) => d.origemId === atual.id && d.status !== "cancelada")}
        onVoltar={() => setSelecionada(null)}
        onMudou={recarregar}
      />
    );
  }


  return (
    <div className="panel-card rounded-3xl p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Checkup das contagens</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            As contagens chegam aqui sozinhas quando a equipe finaliza. Só nesta tela o saldo do sistema aparece.
          </p>
        </div>
        <Button variant="outline" className="rounded-2xl" onClick={recarregar}>
          <RefreshCw className={cn("h-4 w-4", carregando && "animate-spin")} /> Atualizar
        </Button>
      </div>
      {!carregando && !principais.length && (
        <p className="mt-6 text-sm text-muted-foreground">Nenhuma demanda ainda. Crie uma na aba Demandas.</p>
      )}
      <div className="mt-4 divide-y divide-border">
        {principais.map((d) => {
          const rec = demandas.filter((r) => r.origemId === d.id && r.status !== "cancelada");
          const partes = demandas.filter((p) => p.parteDe === d.id && p.status !== "cancelada");
          const contados = partes.length
            ? partes.reduce((s, p) => s + Object.keys(p.contagens).length, 0)
            : Object.keys(d.contagens).length;
          const prontas = partes.filter((p) => p.status === "finalizada" || p.status === "aplicada" || p.status === "encerrada").length;
          return (
            <button
              key={d.id}
              onClick={() => setSelecionada(d.id)}
              className="flex w-full flex-wrap items-center gap-3 py-3 text-left text-sm hover:bg-secondary/50"
            >
              <span className="font-mono font-semibold tracking-widest">{d.codigo}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{d.titulo}</span>
                <span className="text-xs text-muted-foreground">
                  {contados}/{d.itens.length} contados
                  {partes.length ? ` · ${prontas}/${partes.length} colaboradores prontos` : ""}
                  {!partes.length && d.operador ? ` · ${d.operador}` : ""}
                  {d.finalizadoEm ? ` · finalizada ${new Date(d.finalizadoEm).toLocaleString("pt-BR")}` : ""}
                  {rec.length ? ` · ${rec.length} recontagem(ns)` : ""}
                </span>
              </span>
              <Badge className={cn("rounded-full text-[10px]", corStatus(d.status))}>{rotuloStatus[d.status]}</Badge>
            </button>
          );
        })}

      </div>
    </div>
  );
}

function DetalheCheckup({
  demanda,
  partes,
  recontagens,
  onVoltar,
  onMudou,
}: {
  demanda: Demanda;
  partes: Demanda[];
  recontagens: Demanda[];
  onVoltar: () => void;
  onMudou: () => void;
}) {
  const buscar = useServerFn(listarEstoqueCD);
  const enviarVM = useServerFn(aplicarAjustesCD);
  const criar = useServerFn(criarDemanda);
  const aplicarMarca = useServerFn(marcarAplicados);
  const encerrar = useServerFn(encerrarDemanda);
  const cancelar = useServerFn(cancelarDemanda);
  const registrarAcuracidade = useServerFn(registrarAcuracidadeDemanda);

  const [estoque, setEstoque] = useState<ItemEstoque[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [ordem, setOrdem] = useState<Ordem>("divergencia");
  const [quemFiltro, setQuemFiltro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [novasRecontagens, setNovasRecontagens] = useState<{ codigo: string; apelido: string | null }[]>([]);

  const [recarga, setRecarga] = useState(0);
  useEffect(() => {
    setCarregando(true);
    buscar({ data: { cdId: demanda.localId, forcar: true } })
      .then((r) => {
        setEstoque(r.itens);
        if (r.erro) setErro(`O VM respondeu com erro (${r.erro}).`);
      })
      .catch(() => setErro("Não foi possível ler o saldo do sistema agora."))
      .finally(() => setCarregando(false));
  }, [demanda.localId, buscar, recarga]);

  /* contagem consolidada: a demanda principal ou as partes de cada colaborador */
  const primeiraPorId = useMemo(() => {
    const m = new Map<number, { valor: number; quem: string | null; parteId: string | null }>();
    for (const [k, v] of Object.entries(demanda.contagens))
      m.set(Number(k), { valor: v, quem: demanda.operador, parteId: null });
    for (const p of partes)
      for (const [k, v] of Object.entries(p.contagens))
        m.set(Number(k), { valor: v, quem: p.apelido ?? p.operador, parteId: p.id });
    return m;
  }, [demanda, partes]);

  /* de qual parte cada item veio, mesmo sem contagem ainda */
  const parteDoItem = useMemo(() => {
    const m = new Map<number, Demanda>();
    for (const p of partes) for (const i of p.itens) m.set(i.id, p);
    return m;
  }, [partes]);

  /* recontagem finalizada mais recente vence a primeira contagem */
  const recontadoPorId = useMemo(() => {
    const m = new Map<number, number>();
    const fechadas = recontagens
      .filter((r) => r.status === "finalizada" || r.status === "aplicada" || r.status === "encerrada")
      .sort((a, b) => (a.finalizadoEm ?? "").localeCompare(b.finalizadoEm ?? ""));
    for (const r of fechadas) for (const [k, v] of Object.entries(r.contagens)) m.set(Number(k), v);
    return m;
  }, [recontagens]);

  const recontagensAbertas = recontagens.filter((r) => r.status === "aberta" || r.status === "em_andamento");
  const aplicadosSet = useMemo(() => new Set(demanda.aplicados), [demanda.aplicados]);

  const linhas = useMemo<Linha[]>(() => {
    const porId = new Map(estoque.map((i) => [i.id, i]));
    const base = demanda.itens
      .map((i) => {
        const base = porId.get(i.id);
        const sistema = base ? base.sistema : null;
        const p = primeiraPorId.get(i.id);
        const primeira = p?.valor ?? null;
        const recontado = recontadoPorId.get(i.id) ?? null;
        const contado = recontado ?? primeira;
        const parte = parteDoItem.get(i.id);
        return {
          id: i.id,
          nome: base?.nome ?? i.nome,
          codigo: base?.codigo ?? i.codigo ?? null,
          categoria: i.categoria ?? null,
          sistema,
          primeira,
          recontado,
          contado,
          diff: sistema === null || contado === null ? null : contado - sistema,
          aplicado: aplicadosSet.has(i.id),
          quem: p?.quem ?? parte?.apelido ?? parte?.operador ?? demanda.operador ?? null,
          parteId: p?.parteId ?? parte?.id ?? null,
        };
      });
    if (ordem === "padrao") return base;
    if (ordem === "alfabetica") return [...base].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    return [...base].sort((a, b) => Math.abs(b.diff ?? 0) - Math.abs(a.diff ?? 0));
  }, [demanda, estoque, primeiraPorId, parteDoItem, recontadoPorId, aplicadosSet, ordem]);

  /** Enquanto o VM não responde, não mostra a lista: evita parecer que algo foi zerado. */
  const [envio, setEnvio] = useState<null | "confirmar" | "enviando" | "fim">(null);
  const [fila, setFila] = useState<Linha[]>([]);
  const [feitos, setFeitos] = useState<{ id: number; nome: string; ok: boolean; erro?: string }[]>([]);
  const [fonteEnvio, setFonteEnvio] = useState<"vm" | "demo">("vm");
  const [finalizando, setFinalizando] = useState(false);

  useEffect(() => {
    if (envio !== "enviando") return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [envio]);

  if (carregando) {
    return (
      <div className="panel-card rounded-3xl p-10 text-center">
        <RefreshCw className="mx-auto h-8 w-8 animate-spin text-primary" />
        <h2 className="mt-4 text-lg font-semibold">Lendo o saldo do VM…</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          Estamos buscando o saldo disponível dos {demanda.itens.length} produtos da demanda{" "}
          <b className="font-mono">{demanda.codigo}</b> antes de mostrar a contagem.
        </p>
        <p className="mt-4 text-xs text-muted-foreground">
          Leva alguns segundos. Os números da contagem não são alterados.
        </p>
      </div>
    );
  }

  const n = {
    divergentes: linhas.filter((l) => l.diff !== null && l.diff !== 0).length,
    faltaram: linhas.filter((l) => l.contado === null).length,
    recontados: linhas.filter((l) => l.recontado !== null).length,
  };

  const visiveis = linhas
    .filter((l) =>
      filtro === "divergentes"
        ? l.diff !== null && l.diff !== 0
        : filtro === "faltaram"
          ? l.contado === null
          : filtro === "recontados"
            ? l.recontado !== null
            : true,
    )
    .filter((l) => !quemFiltro || l.parteId === quemFiltro);

  const selecionadas = linhas.filter((l) => marcados.has(l.id));
  const aplicaveis = selecionadas.filter((l) => !l.aplicado && l.diff !== null && l.diff !== 0);

  function alternar(id: number) {
    setMarcados((s) => {
      const x = new Set(s);
      if (x.has(id)) x.delete(id);
      else x.add(id);
      return x;
    });
  }

  function marcarVisiveis() {
    const todos = visiveis.every((l) => marcados.has(l.id));
    setMarcados((s) => {
      const x = new Set(s);
      for (const l of visiveis) (todos ? x.delete(l.id) : x.add(l.id));
      return x;
    });
  }

  /** Uma recontagem por origem: cada colaborador recebe de volta só o que ele contou. */
  async function gerarRecontagem() {
    if (!selecionadas.length) return;
    setErro(null);
    try {
      const porParte = new Map<string, Linha[]>();
      for (const l of selecionadas) {
        const k = l.parteId ?? "principal";
        porParte.set(k, [...(porParte.get(k) ?? []), l]);
      }
      const criadas: { codigo: string; apelido: string | null }[] = [];
      for (const [k, linhasDaParte] of porParte) {
        const parte = partes.find((p) => p.id === k);
        const apelido = parte?.apelido ?? parte?.operador ?? null;
        const ids = new Set(linhasDaParte.map((l) => l.id));
        const r = await criar({
          data: {
            titulo: apelido ? `${demanda.titulo} — recontagem de ${apelido}` : `${demanda.titulo} — recontagem`,
            localId: demanda.localId,
            localNome: demanda.localNome,
            tipo: "recontagem",
            origemId: demanda.id,
            apelido,
            itens: demanda.itens.filter((i) => ids.has(i.id)),
          },
        });
        criadas.push({ codigo: r.codigo, apelido });
      }
      setNovasRecontagens(criadas);
      setMarcados(new Set());
      onMudou();
    } catch {
      setErro("Não foi possível criar a recontagem.");
    }
  }



  function abrirEnvio(lista: Linha[]) {
    if (!lista.length) return;
    setFila(lista);
    setFeitos([]);
    setEnvio("confirmar");
  }

  async function enviar() {
    const lista = fila;
    setEnvio("enviando");
    setSalvando(true);
    setErro(null);
    const acumulado: { id: number; nome: string; ok: boolean; erro?: string }[] = [];
    let fonte: "vm" | "demo" = "vm";
    try {
    // indicadores: foto do saldo VM × contagem antes de alterar o VM (só a primeira vale)
    await registrarAcuracidade({
      data: {
        demandaId: demanda.id,
        sku: estoque.filter((e) => !e.semRegistro).length,
        itens: linhas
          .filter((l) => l.sistema !== null && l.contado !== null && !l.aplicado)
          .map((l) => ({ sistema: l.sistema!, contado: l.contado! })),
      },
    }).catch(() => {});
    for (let i = 0; i < lista.length; i += 12) {
      const lote = lista.slice(i, i + 12);
      try {
        const r = await enviarVM({
          data: { cdId: demanda.localId, ajustes: lote.map((l) => ({ id: l.id, delta: l.diff! })) },
        });
        fonte = r.fonte;
        const porId = new Map(r.resultados.map((x) => [x.id, x]));
        const res: { id: number; nome: string; ok: boolean; erro?: string }[] = lote.map((l) => ({ id: l.id, nome: l.nome, ok: !!porId.get(l.id)?.ok, ...(porId.get(l.id)?.erro ? { erro: porId.get(l.id)!.erro } : {}) }));
        acumulado.push(...res);
        const okIds = res.filter((x) => x.ok).map((x) => x.id);
        if (okIds.length) await aplicarMarca({ data: { id: demanda.id, ids: okIds } }).catch(() => {});
      } catch (e) {
        // falha de conexão: não reenvia sozinho, fica como pendente para conferência
        acumulado.push(...lote.map((l) => ({ id: l.id, nome: l.nome, ok: false, erro: "Sem resposta do VM — confira o saldo antes de reenviar" })));
      }
      setFeitos([...acumulado]);
    }
    setFonteEnvio(fonte);
    const porId = new Map(acumulado.map((x) => [x.id, x]));
    const alteracoes: Alteracao[] = lista.map((l) => ({
      id: l.id, nome: l.nome, codigo: l.codigo, antes: l.sistema!, depois: l.contado!,
      status: porId.get(l.id)?.ok ? "enviado" : "falhou", erro: porId.get(l.id)?.erro,
    }));
    const falhas = alteracoes.filter((a) => a.status === "falhou").length;
    const okN = alteracoes.length - falhas;
    salvarLote({
      id: crypto.randomUUID(), data: new Date().toISOString(),
      operador: `Demanda ${demanda.codigo} · contado por ${demanda.operador ?? "equipe"}`,
      localId: demanda.localId, localNome: demanda.localNome, fonte,
      status: falhas === 0 ? "concluido" : okN > 0 ? "parcial" : "pendente", falhas, alteracoes,
    });
    } catch {
      /* erro inesperado: os itens sem confirmação ficam como falha; nada é marcado como aplicado */
      const vistos = new Set(acumulado.map((x) => x.id));
      acumulado.push(...lista.filter((l) => !vistos.has(l.id)).map((l) => ({ id: l.id, nome: l.nome, ok: false, erro: "Erro inesperado — confira o saldo antes de reenviar" })));
      setFeitos([...acumulado]);
    } finally {
      setMarcados(new Set());
      setSalvando(false);
      setEnvio("fim");
      onMudou();
    }
  }

  function fecharEnvio() {
    setEnvio(null);
    const ok = feitos.filter((f) => f.ok).length;
    if (feitos.length) setAviso(`${ok} de ${feitos.length} produtos atualizados no VM.`);
    setRecarga((n) => n + 1);
  }

  async function finalizarDemanda() {
    const pendentes = linhas.filter((l) => l.diff !== null && l.diff !== 0 && !l.aplicado).length;
    const msg = pendentes > 0
      ? `ATENÇÃO: ${pendentes} produto(s) com divergência ainda NÃO foram atualizados no VM.\n\nSe finalizar agora, o estoque do VM desses produtos continua como está e a demanda fica como "Finalizada sem envio completo ao VM".\n\nDeseja finalizar mesmo assim?`
      : "Finalizar esta demanda? Ela e as partes dos colaboradores saem da lista de demandas ativas.";
    if (!confirm(msg)) return;
    setFinalizando(true);
    try {
      await encerrar({ data: { id: demanda.id, pendentes } });
      onMudou();
      onVoltar();
    } catch {
      setErro("Não foi possível finalizar a demanda.");
    } finally {
      setFinalizando(false);
    }
  }

  async function excluirDemanda() {
    if (!confirm("Excluir esta demanda? Ela some da lista dos contadores e do Checkup. O estoque do VM não muda.")) return;
    try {
      await cancelar({ data: { id: demanda.id } });
      onMudou();
      onVoltar();
    } catch {
      setErro("Não foi possível excluir a demanda.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="panel-card rounded-3xl p-6">
        <button onClick={onVoltar} className="flex items-center gap-2 text-sm text-muted-foreground">
          <ArrowLeft className="h-4 w-4" /> Todas as demandas
        </button>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              {demanda.titulo} <span className="font-mono text-base text-muted-foreground">· {demanda.codigo}</span>
            </h2>
            <p className="text-xs text-muted-foreground">
              {demanda.localNome}
              {partes.length
                ? ` · ${partes.filter((p) => p.status === "finalizada" || p.status === "aplicada" || p.status === "encerrada").length} de ${partes.length} colaboradores finalizaram`
                : ` · contado por ${demanda.operador ?? "—"}`}
              {demanda.finalizadoEm ? ` · ${new Date(demanda.finalizadoEm).toLocaleString("pt-BR")}` : ""}
            </p>
          </div>
          <Badge className={cn("rounded-full text-[10px]", corStatus(demanda.status))}>
            {rotuloStatus[demanda.status]}
          </Badge>
        </div>

        {partes.length > 0 && (
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {partes.map((p) => {
              const feitos = Object.keys(p.contagens).length;
              return (
                <div key={p.id} className="rounded-2xl border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-mono text-xs font-semibold tracking-widest">{p.codigo}</span>
                    <b className="min-w-0 flex-1 truncate">{p.apelido ?? p.operador ?? "Colaborador"}</b>
                    <Badge className={cn("rounded-full text-[10px]", corStatus(p.status))}>
                      {rotuloStatus[p.status]}
                    </Badge>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${p.itens.length ? (feitos / p.itens.length) * 100 : 0}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    {feitos}/{p.itens.length} itens{p.operador ? ` · ${p.operador}` : ""}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {(demanda.status === "aberta" || demanda.status === "em_andamento") && (
          <p className="mt-3 rounded-2xl border border-border bg-secondary p-3 text-xs text-muted-foreground">
            A equipe ainda não finalizou. Os números abaixo são parciais.
          </p>
        )}
        {recontagensAbertas.map((r) => (
          <div
            key={r.id}
            className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-primary/30 bg-primary/10 p-3 text-xs"
          >
            Recontagem <b className="font-mono">{r.codigo}</b>
            {r.apelido ? ` · ${r.apelido}` : ""} em aberto ({Object.keys(r.contagens).length}/{r.itens.length}).
            <BotaoCopiar texto={r.codigo} rotulo="Código" />
            <BotaoCopiar texto={linkDemanda(r.codigo)} rotulo="Link" />
          </div>
        ))}
        {novasRecontagens.length > 0 && (
          <div className="mt-3 space-y-2 rounded-2xl border border-accent/40 bg-accent/10 p-3 text-sm">
            <p className="font-semibold">
              {novasRecontagens.length === 1 ? "Recontagem criada" : `${novasRecontagens.length} recontagens criadas`}
            </p>
            {novasRecontagens.map((r) => (
              <div key={r.codigo} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono text-sm font-semibold tracking-widest">{r.codigo}</span>
                <span className="min-w-0 flex-1 truncate">{r.apelido ?? "Contagem geral"}</span>
                <BotaoCopiar texto={r.codigo} rotulo="Copiar código" />
              </div>
            ))}
          </div>
        )}

        {erro && (
          <p className="mt-3 flex items-start gap-2 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {erro}
          </p>
        )}
        {aviso && (
          <p className="mt-3 flex items-start gap-2 text-sm text-accent">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {aviso}
          </p>
        )}
      </div>

      <div className="panel-card rounded-3xl p-6">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["todos", `Todos (${linhas.length})`],
              ["divergentes", `Divergências (${n.divergentes})`],
              ["faltaram", `Não contados (${n.faltaram})`],
              ["recontados", `Recontados (${n.recontados})`],
            ] as [Filtro, string][]
          ).map(([v, t]) => (
            <button
              key={v}
              onClick={() => setFiltro(v)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium",
                filtro === v ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card",
              )}
            >
              {t}
            </button>
          ))}
          <div className="ml-auto flex flex-wrap gap-2">
            <Button variant="outline" className="rounded-2xl" disabled={!selecionadas.length} onClick={gerarRecontagem}>
              <RefreshCw className="h-4 w-4" /> Gerar recontagem ({selecionadas.length})
            </Button>
            <Button className="rounded-2xl" disabled={!aplicaveis.length || salvando} onClick={() => abrirEnvio(aplicaveis)}>
              <Upload className="h-4 w-4" /> {salvando ? "Enviando…" : `Atualizar no VM (${aplicaveis.length})`}
            </Button>
            {demanda.status !== "aplicada" && demanda.status !== "encerrada" && (
              <Button variant="outline" className="rounded-2xl border-accent/50 text-accent" disabled={salvando || finalizando} onClick={() => void finalizarDemanda()}>
                <CheckCircle2 className="h-4 w-4" /> {finalizando ? "Finalizando…" : "Finalizar demanda"}
              </Button>
            )}
            <Button variant="ghost" className="rounded-2xl text-destructive hover:text-destructive" disabled={salvando} onClick={() => void excluirDemanda()}>
              <Trash2 className="h-4 w-4" /> Excluir
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] uppercase tracking-widest text-muted-foreground">Ordenar</span>
          {(
            [
              ["divergencia", "Maior divergência"],
              ["padrao", "Padrão"],
              ["alfabetica", "A-Z"],
            ] as [Ordem, string][]
          ).map(([v, t]) => (
            <button
              key={v}
              onClick={() => setOrdem(v)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium",
                ordem === v ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card",
              )}
            >
              {t}
            </button>
          ))}
        </div>

        {partes.length > 1 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] uppercase tracking-widest text-muted-foreground">Colaborador</span>
            <button
              onClick={() => setQuemFiltro(null)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs",
                !quemFiltro ? "border-primary bg-primary/10 text-primary" : "border-border bg-card",
              )}
            >
              Todos
            </button>
            {partes.map((p) => (
              <button
                key={p.id}
                onClick={() => setQuemFiltro(quemFiltro === p.id ? null : p.id)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs",
                  quemFiltro === p.id ? "border-primary bg-primary/10 text-primary" : "border-border bg-card",
                )}
              >
                {p.apelido ?? p.operador ?? "Colaborador"} ({p.itens.length})
              </button>
            ))}
          </div>
        )}


        <div className="mt-4 overflow-x-auto rounded-2xl border border-border">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-[11px] uppercase tracking-widest text-muted-foreground">
              <tr>
                <th className="w-10 p-3">
                  <input
                    type="checkbox"
                    aria-label="Marcar todos visíveis"
                    checked={visiveis.length > 0 && visiveis.every((l) => marcados.has(l.id))}
                    onChange={marcarVisiveis}
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                </th>
                <th className="p-3 text-left">Produto</th>
                {partes.length > 0 && <th className="p-3 text-left">Quem contou</th>}

                <th className="p-3 text-right">Disponível</th>
                <th className="p-3 text-right">Contado</th>
                <th className="p-3 text-right">Diferença</th>
                <th className="p-3 text-left">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visiveis.map((l) => (
                <tr
                  key={l.id}
                  onClick={() => alternar(l.id)}
                  className={cn(
                    "cursor-pointer",
                    l.recontado !== null && "bg-primary/[0.07]",
                    l.contado === null && "bg-destructive/[0.05]",
                    l.aplicado && "opacity-60",
                    marcados.has(l.id) && "outline outline-1 -outline-offset-1 outline-primary",
                  )}
                >
                  <td className="p-3 text-center">
                    <input
                      type="checkbox"
                      checked={marcados.has(l.id)}
                      onChange={() => alternar(l.id)}
                      onClick={(e) => e.stopPropagation()}
                      className="h-4 w-4 accent-[var(--primary)]"
                    />
                  </td>
                  <td className="p-3">
                    <span className="font-medium">{l.nome}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {l.categoria ?? "Sem categoria"} · {l.codigo ?? "sem código"}
                    </span>
                  </td>
                  {partes.length > 0 && (
                    <td className="p-3 text-xs text-muted-foreground">{l.quem ?? "—"}</td>
                  )}

                  <td className="p-3 text-right">{l.sistema ?? "—"}</td>
                  <td className="p-3 text-right font-semibold">
                    {l.contado ?? "—"}
                    {l.recontado !== null && l.primeira !== null && l.primeira !== l.recontado && (
                      <span className="block text-[10px] font-normal text-muted-foreground line-through">
                        {l.primeira}
                      </span>
                    )}
                  </td>
                  <td
                    className={cn(
                      "p-3 text-right font-semibold",
                      (l.diff ?? 0) < 0 ? "text-destructive" : (l.diff ?? 0) > 0 ? "text-accent" : "",
                    )}
                  >
                    {l.diff === null ? "—" : l.diff > 0 ? `+${l.diff}` : l.diff}
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1">
                      {l.aplicado && <Badge className="rounded-full bg-accent/15 text-[10px] text-accent hover:bg-accent/15">Aplicado</Badge>}
                      {l.recontado !== null && (
                        <Badge className="rounded-full bg-primary/15 text-[10px] text-primary hover:bg-primary/15">Recontado</Badge>
                      )}
                      {l.contado === null && (
                        <Badge className="rounded-full bg-destructive/15 text-[10px] text-destructive hover:bg-destructive/15">
                          Não contado
                        </Badge>
                      )}
                      {l.diff === 0 && !l.aplicado && (
                        <Badge className="rounded-full bg-secondary text-[10px] text-muted-foreground hover:bg-secondary">OK</Badge>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={envio !== null} onOpenChange={(v) => { if (!v && envio !== "enviando") { if (envio === "fim") fecharEnvio(); else setEnvio(null); } }}>
        <DialogContent
          className="max-w-lg"
          onInteractOutside={(e) => envio === "enviando" && e.preventDefault()}
          onEscapeKeyDown={(e) => envio === "enviando" && e.preventDefault()}
        >
          {envio === "confirmar" && (() => {
            const mais = fila.filter((l) => (l.diff ?? 0) > 0);
            const menos = fila.filter((l) => (l.diff ?? 0) < 0);
            return (
              <>
                <DialogHeader>
                  <DialogTitle>Atualizar estoque no VM</DialogTitle>
                  <DialogDescription>
                    Só estes produtos mudam no CD {demanda.localNome}. Os demais ficam como estão.
                  </DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-2xl border border-border bg-secondary p-3">
                    <p className="text-2xl font-semibold">{fila.length}</p><p className="text-[11px] text-muted-foreground">produtos</p>
                  </div>
                  <div className="rounded-2xl border border-border bg-secondary p-3">
                    <p className="text-2xl font-semibold text-accent">+{mais.reduce((s, l) => s + l.diff!, 0)}</p>
                    <p className="text-[11px] text-muted-foreground">{mais.length} com acréscimo</p>
                  </div>
                  <div className="rounded-2xl border border-border bg-secondary p-3">
                    <p className="text-2xl font-semibold text-destructive">{menos.reduce((s, l) => s + l.diff!, 0)}</p>
                    <p className="text-[11px] text-muted-foreground">{menos.length} com redução</p>
                  </div>
                </div>
                <DialogFooter className="gap-2">
                  <Button variant="outline" className="rounded-2xl" onClick={() => setEnvio(null)}>Cancelar</Button>
                  <Button className="rounded-2xl" onClick={() => void enviar()}><Upload className="h-4 w-4" /> Confirmar e atualizar</Button>
                </DialogFooter>
              </>
            );
          })()}

          {envio !== null && envio !== "confirmar" && (() => {
            const ok = feitos.filter((f) => f.ok).length;
            const falhos = feitos.filter((f) => !f.ok);
            const pct = fila.length ? Math.round((feitos.length / fila.length) * 100) : 0;
            return (
              <>
                <DialogHeader>
                  <DialogTitle>{envio === "enviando" ? "Enviando ao VM…" : falhos.length ? "Envio concluído com pendências" : "Estoque atualizado"}</DialogTitle>
                  <DialogDescription>
                    {envio === "enviando"
                      ? "Não feche esta aba nem recarregue a página até terminar."
                      : falhos.length
                        ? `${ok} atualizados e ${falhos.length} não foram enviados.`
                        : `${ok} produtos atualizados com sucesso${fonteEnvio === "demo" ? " (modo demonstração)" : ""}.`}
                  </DialogDescription>
                </DialogHeader>
                {envio === "enviando" && (
                  <p className="flex items-center gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive">
                    <AlertTriangle className="h-4 w-4 shrink-0" /> Não feche esta aba nem recarregue a página.
                  </p>
                )}
                <div>
                  <Progress value={pct} className="h-3" />
                  <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs">
                    <span className="font-medium">{feitos.length} de {fila.length} processados · {pct}%</span>
                    <span>
                      <span className="text-accent">{ok} aprovados</span> ·{" "}
                      <span className={falhos.length ? "text-destructive" : "text-muted-foreground"}>{falhos.length} com erro</span>
                    </span>
                  </div>
                </div>
                {envio === "fim" && falhos.length > 0 && (
                  <div className="max-h-48 space-y-1 overflow-y-auto rounded-2xl border border-border p-2 text-xs">
                    {falhos.map((f) => (
                      <p key={f.id}><b>{f.nome}</b> <span className="text-muted-foreground">— {f.erro ?? "falhou"}</span></p>
                    ))}
                  </div>
                )}
                {envio === "fim" && (
                  <DialogFooter className="gap-2">
                    <Button variant={falhos.length ? "outline" : "default"} className="rounded-2xl" onClick={fecharEnvio}>
                      Concluir e recarregar saldos
                    </Button>
                  </DialogFooter>
                )}
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
