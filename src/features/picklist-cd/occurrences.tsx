import { useCallback, useEffect, useState, useRef } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  listarOcorrencias,
  detalharOcorrencia,
  decidirOcorrencia,
  criarOcorrenciaGestor,
  revisarEncerramentoRota,
} from "@/lib/occurrences.functions";
import {
  occurrenceLabels,
  type Occurrence,
  type RouteExceptionSummary,
} from "@/lib/occurrences-contract";
import { occurrencePhoto } from "@/lib/occurrence-photo";

const field = "w-full rounded-xl border border-border bg-background p-3 text-sm";
const actionLabels: Record<string, string> = {
  assumir: "Assumir tratamento",
  resolver: "Resolver ocorrência",
  recusar: "Recusar solicitação",
  "autorizar-retorno": "Autorizar retorno ao CD",
  "autorizar-parcial": "Autorizar entrega com avaria / parcial",
  "receber-retorno": "Confirmar retorno no CD",
  corrigir: "Aplicar correção",
  "autorizar-transferencia": "Autorizar transferência",
};
const statusLabels: Record<string, string> = {
  aberta: "Aberta",
  em_tratamento: "Em tratamento",
  autorizada: "Aguardando execução",
  resolvida: "Resolvida",
  recusada: "Recusada",
};
const when = (value: string) =>
  new Date(value).toLocaleString("pt-BR", { timeZone: "America/Manaus" });
export function OccurrenceForm({
  operationId,
  onSaved,
  onBusyChange,
}: {
  operationId: string;
  onSaved?: () => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [kind, setKind] = useState("outro");
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        onBusyChange?.(true);
        setError("");
        const f = new FormData(e.currentTarget);
        try {
          await criarOcorrenciaGestor({
            data: {
              eventId: crypto.randomUUID(),
              date: new Date().toLocaleDateString("en-CA", { timeZone: "America/Manaus" }),
              operationId,
              kind: String(f.get("kind")) as "outro",
              code: String(f.get("code")),
              reason: String(f.get("reason")),
              product: kind === "avaria" ? String(f.get("product")) : "",
              quantity: kind === "avaria" ? Number(f.get("quantity")) : 0,
              photo: kind === "avaria" ? await occurrencePhoto(f.get("photo") as File) : null,
              correction: f.get("correction") as "load" | "unload",
              occurredAt: new Date().toISOString(),
              position: null,
            },
          });
          await onSaved?.();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
          onBusyChange?.(false);
        }
      }}
    >
      <label>
        Tipo
        <select
          className={field}
          name="kind"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {Object.entries(occurrenceLabels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {kind === "avaria" && (
        <>
          <label>
            Produto afetado
            <input className={field} name="product" required maxLength={200} />
          </label>
          <label>
            Quantidade afetada
            <input
              className={field}
              type="number"
              name="quantity"
              min={1}
              max={100000}
              step={1}
              required
            />
          </label>
          <label>
            Foto
            <input className={field} type="file" name="photo" accept="image/*" required />
          </label>
        </>
      )}
      <label>
        Código da caixa
        <input className={field} name="code" maxLength={100} />
      </label>
      <label hidden={kind !== "correcao"}>
        Leitura a corrigir
        <select name="correction" className={field}>
          <option value="load">Leitura de coleta</option>
          <option value="unload">Leitura de descarga</option>
        </select>
      </label>
      <label>
        Descrição
        <textarea className={field} name="reason" required minLength={5} maxLength={1000} />
      </label>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <button disabled={busy} className="rounded-xl bg-primary p-3 text-primary-foreground">
        {busy ? "Registrando…" : "Registrar"}
      </button>
    </form>
  );
}
export function OccurrenceLauncher({ operationId, store }: { operationId: string; store: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        <AlertTriangle size={16} /> Registrar ocorrência
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogTitle>Registrar ocorrência · {store}</DialogTitle>
          <DialogDescription>
            Registre a exceção sem alterar o estoque ou a separação.
          </DialogDescription>
          <OccurrenceForm operationId={operationId} onSaved={async () => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
export default function Occurrences({
  onCount,
  onReady,
  onLoadError,
  active = true,
}: {
  onCount?: (n: number) => void;
  onReady?: ((view: string) => void) | undefined;
  onLoadError?: ((message: string) => void) | undefined;
  active?: boolean | undefined;
} = {}) {
  const loaded = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [rows, setRows] = useState<Occurrence[]>([]),
    [summaries, setSummaries] = useState<RouteExceptionSummary[]>([]),
    [routes, setRoutes] = useState<{ id: string; name: string }[]>([]),
    [status, setStatus] = useState("pendentes"),
    [query, setQuery] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof detalharOcorrencia>> | null>(null);
  const load = useCallback(async () => {
    const data = await listarOcorrencias();
    if (!mounted.current) return;
    setRows(data.occurrences);
    onCount?.(data.occurrences.filter((r) => !["resolvida", "recusada"].includes(r.status)).length);
    setRoutes(data.routes);
    setSummaries(data.summaries);
    loaded.current = true;
    onReady?.("ocorrencias");
  }, [onCount, onReady]);
  useEffect(() => {
    const update = () => {
      if (!active && loaded.current) return;
      void load().catch((e) => {
        setError(e.message);
        if (!loaded.current) onLoadError?.(e.message);
      });
    };
    update();
    const timer = setInterval(update, 15000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [load, active, onLoadError]);
  const selected = detail?.occurrence;
  const filtered = rows.filter(
    (r) =>
      (status === "todas" ||
        (status === "pendentes"
          ? !["resolvida", "recusada"].includes(r.status)
          : r.status === status)) &&
      `${r.cd_operacoes?.local_nome || ""} ${r.caixa} ${r.motivo} ${occurrenceLabels[r.tipo]}`
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
  );
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Central de ocorrências</h2>
          <p className="text-sm text-muted-foreground">
            {rows.filter((r) => !["resolvida", "recusada"].includes(r.status)).length} pendentes ·
            mostrando também as 100 encerradas mais recentes.
          </p>
        </div>
        <button
          className={field + " !w-auto"}
          onClick={() => void load().catch((e) => setError(e.message))}
        >
          <RefreshCw size={16} /> Atualizar
        </button>
      </div>
      <details className="rounded-2xl border p-4">
        <summary className="cursor-pointer font-semibold">
          Pendências e encerramento das rotas ({summaries.length})
        </summary>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {summaries.map((r) => (
            <article key={r.id} className="rounded-xl border p-4">
              <strong>
                {r.nome} · {r.motorista}
              </strong>
              <p className="text-sm">
                {r.data.split("-").reverse().join("/")} ·{" "}
                {r.resumo.encerramento
                  ? r.resumo.encerramento.status === "concluida"
                    ? "Concluída"
                    : "Encerrada com pendências"
                  : "Em operação"}
              </p>
              <p className="text-sm text-muted-foreground">
                {r.resumo.caixas_pendentes} caixas sem destino resolvido ·{" "}
                {r.resumo.entregas_pendentes} entregas pendentes · {r.resumo.ocorrencias_abertas}{" "}
                ocorrências{r.resumo.coleta_pendente ? " · Coleta pendente" : ""}
              </p>
              <form
                className="mt-3 grid gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  setBusy(true);
                  try {
                    await revisarEncerramentoRota({
                      data: {
                        sessionId: r.id,
                        action: String(f.get("action")) as "encerrar" | "reabrir",
                        reason: String(f.get("reason")),
                      },
                    });
                    await load();
                    setError("");
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <select className={field} name="action" aria-label="Ação sobre a rota">
                  <option value="encerrar">Revisar encerramento</option>
                  {r.resumo.encerramento && <option value="reabrir">Reabrir rota</option>}
                </select>
                <input
                  className={field}
                  name="reason"
                  minLength={5}
                  maxLength={1000}
                  placeholder="Motivo e encaminhamento"
                  required
                />
                <button disabled={busy} className="rounded-xl border p-2 text-sm">
                  Registrar decisão da rota
                </button>
              </form>
            </article>
          ))}
        </div>
      </details>
      <div className="flex gap-3">
        <input
          className={field}
          aria-label="Buscar ocorrência"
          placeholder="Loja, etiqueta ou descrição"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          className={field}
          aria-label="Estado da ocorrência"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="pendentes">Pendentes</option>
          <option value="todas">Todas</option>
          {Object.entries(statusLabels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
      {filtered.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {filtered.map((r) => {
            const closed = ["resolvida", "recusada"].includes(r.status);
            const hours = Math.max(0, Math.floor((Date.now() - Date.parse(r.criado_em)) / 3600000));
            return (
              <li key={r.id}>
                <button
                  className="grid w-full gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-muted/50 md:grid-cols-[9rem_1fr_auto] md:items-center"
                  onClick={async () => {
                    try {
                      setDetail(await detalharOcorrencia({ data: { id: r.id } }));
                      setError("");
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  <span
                    className={`w-fit rounded-full px-3 py-1 text-xs ${r.status === "resolvida" ? "bg-emerald-100 text-emerald-800" : closed ? "bg-muted text-muted-foreground" : "bg-amber-100 text-amber-900"}`}
                  >
                    {statusLabels[r.status]}
                  </span>
                  <span className="min-w-0">
                    <strong className="block truncate text-sm">
                      {occurrenceLabels[r.tipo]} ·{" "}
                      {r.cd_operacoes?.local_nome || "Etiqueta fora da rota"}
                    </strong>
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.caixa || "Carga / loja"}
                      {r.cd_operacoes?.rota ? ` · ${r.cd_operacoes.rota}` : ""} · {r.motivo}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground md:text-right">
                    {when(r.criado_em)} · há {hours} h
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!filtered.length && (
        <p className="rounded-2xl border p-6 text-muted-foreground">
          Nenhuma ocorrência neste filtro.
        </p>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
          <DialogTitle>{selected && occurrenceLabels[selected.tipo]}</DialogTitle>
          <DialogDescription>
            Histórico preservado. Resolver um relato não altera quantidades no VM.
          </DialogDescription>
          {selected && (
            <>
              <p>
                <strong>{selected.caixa || "Carga / loja"}</strong> ·{" "}
                {statusLabels[selected.status]}
              </p>
              <p>{selected.motivo}</p>
              {selected.dados.product && (
                <p>
                  Produto: {selected.dados.product} · {selected.dados.quantity} unidades
                </p>
              )}
              {selected.dados.photo && (
                <img
                  className="max-h-80 rounded-xl object-contain"
                  src={selected.dados.photo}
                  alt="Foto da ocorrência"
                />
              )}
              {selected.dados.differences && (
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th>Produto</th>
                      <th>Enviado</th>
                      <th>Recebido</th>
                      <th>Diferença</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.dados.differences.map((d) => (
                      <tr key={d.product} className="bg-amber-50 text-amber-950">
                        <td className="p-2">{d.product}</td>
                        <td>{d.sent}</td>
                        <td>{d.received}</td>
                        <td>{d.received - d.sent}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {selected.decisao && (
                <p className="rounded-xl bg-muted p-3">Última decisão: {selected.decisao}</p>
              )}
              {!["resolvida", "recusada"].includes(selected.status) && (
                <form
                  key={selected.id}
                  className="grid gap-3 rounded-xl border p-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    setBusy(true);
                    setError("");
                    try {
                      await decidirOcorrencia({
                        data: {
                          id: selected.id,
                          eventId: crypto.randomUUID(),
                          action: String(f.get("action")) as "assumir",
                          reason: String(f.get("reason")),
                          destination: String(f.get("destination") || "") || null,
                          code: String(f.get("code") || ""),
                        },
                      });
                      setDetail(await detalharOcorrencia({ data: { id: selected.id } }));
                      await load();
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <label>
                    Ação
                    <select name="action" className={field}>
                      {[
                        "assumir",
                        "recusar",
                        ...(!["transferencia", "correcao", "retorno"].includes(selected.tipo)
                          ? ["resolver"]
                          : []),
                        ...(selected.caixa ? ["autorizar-retorno"] : []),
                        ...(selected.tipo === "avaria" ? ["autorizar-parcial"] : []),
                        ...(selected.dados.tratamento === "retorno_cd" &&
                        selected.status === "autorizada"
                          ? ["receber-retorno"]
                          : []),
                        ...(selected.tipo === "correcao" ? ["corrigir"] : []),
                        ...(selected.tipo === "transferencia" ? ["autorizar-transferencia"] : []),
                      ].map((a) => (
                        <option key={a} value={a}>
                          {actionLabels[a]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selected.tipo === "transferencia" && (
                    <label>
                      Caminhão / rota de destino
                      <select name="destination" className={field}>
                        <option value="">Selecione</option>
                        {routes
                          .filter((r) => r.id !== selected.sessao_id)
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  {selected.dados.tratamento === "retorno_cd" && (
                    <label>
                      Confira a etiqueta recebida no CD
                      <input name="code" className={field} placeholder={selected.caixa} />
                    </label>
                  )}
                  <label>
                    Motivo / encaminhamento
                    <textarea
                      className={field}
                      name="reason"
                      minLength={5}
                      maxLength={1000}
                      required
                      placeholder="Descreva a decisão e quem executará o próximo passo"
                    />
                  </label>
                  {error && (
                    <p className="text-destructive" role="alert">
                      {error}
                    </p>
                  )}
                  <button
                    disabled={busy}
                    className="rounded-xl bg-primary p-3 text-primary-foreground"
                  >
                    {busy ? "Salvando…" : "Registrar decisão"}
                  </button>
                </form>
              )}
              <h3 className="font-semibold">Histórico</h3>
              {detail?.history.map((e) => (
                <div className="border-l-2 pl-3 text-sm" key={e.id}>
                  <strong>{actionLabels[e.acao] || statusLabels[e.acao] || e.acao}</strong>
                  <p>{e.detalhes.motivo}</p>
                  <small>
                    {when(e.criado_em)} · {e.ator.slice(0, 8)}
                  </small>
                </div>
              ))}
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
