import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ClipboardList,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  X,
  MoreHorizontal,
  CircleX,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { cdCall as call } from "./cd-api";
import type { VmLine } from "@/lib/cd/vmstock";
import type { DemandDraft } from "./demand-batch";
import "./cd-management.css";
import "./vm-picklists.css";
import VMDemandComposer, { type DemandOptions } from "./vm-demand-composer";
import { rotasParaPedidos } from "@/lib/weekly-routes.functions";
import { releasePicklists, type ReleaseCommand } from "./bulk-release";

import type { Demand } from "./picklist-row";
import { mergeConfirmedRows, type ConfirmedRows } from "./confirmed-picklists";
import { useDemandJournal } from "./use-demand-journal";
import { cancellationStageMessage } from "@/lib/cd/cancellation-policy";

const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
const status = (s: string) =>
  s === "pending"
    ? "A separar"
    : s === "in_separation"
      ? "Em separação"
      : s === "separated"
        ? "Separada"
        : "Estado não reconhecido";
const rank = (s: string) => (s === "pending" ? 0 : s === "in_separation" ? 1 : 2);
export default function VMPicklists() {
  const [devices, setDevices] = useState<{ id: string; nome: string }[]>([]),
    [device, setDevice] = useState("");
  const [rows, setRows] = useState<Demand[]>([]),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Demand | null>(null),
    [lines, setLines] = useState<VmLine[]>([]),
    [detailLoading, setDetailLoading] = useState(false),
    [date, setDate] = useState(today),
    [route, setRoute] = useState("");
  const [routeLoading, setRouteLoading] = useState(false),
    [routeError, setRouteError] = useState("");
  const [creating, setCreating] = useState(false),
    [options, setOptions] = useState<DemandOptions>(),
    [optionsLoading, setOptionsLoading] = useState(false),
    [optionsError, setOptionsError] = useState("");
  const [managerId, setManagerId] = useState("");
  const {
    drafts,
    update: setDrafts,
    checkpoint,
    ready: journalReady,
    error: journalError,
  } = useDemandJournal(managerId);
  const [cancelTarget, setCancelTarget] = useState<Demand | null>(null),
    [cancelReason, setCancelReason] = useState("");
  const generation = useRef(0);
  const confirmedRows = useRef<ConfirmedRows>(new Map());
  function showConfirmed(row: Demand) {
    generation.current++;
    setLoading(false);
    confirmedRows.current.set(row.id, { row, at: Date.now() });
    setRows((old) => [...old.filter((r) => r.id !== row.id), row]);
  }
  const [checked, setChecked] = useState<number[]>([]),
    [bulkOpen, setBulkOpen] = useState(false),
    [bulkDone, setBulkDone] = useState(0);
  const releaseCommands = useRef(new Map<number, ReleaseCommand>());
  useEffect(() => {
    let stop = false;
    void call("devices")
      .then((r) => {
        if (stop) return;
        setManagerId(r.managerId || "");
        const active = r.devices.filter((d: { ativo: boolean }) => d.ativo);
        setDevices(active);
        setDevice(active[0]?.id || "");
      })
      .catch((e) => {
        if (!stop) setError(e.message);
      });
    return () => {
      stop = true;
    };
  }, []);
  const load = useCallback(
    async (preserveError = false) => {
      if (!device) return;
      const version = ++generation.current;
      setLoading(true);
      try {
        const result = await call("vm?all=1&device=" + device);
        if (version === generation.current) {
          setRows(mergeConfirmedRows(result.demands, confirmedRows.current));
          setSelected((old) =>
            old && result.demands.some((r: Demand) => r.id === old.id)
              ? {
                  ...old,
                  operation:
                    result.demands.find((r: Demand) => r.id === old.id)?.operation || old.operation,
                }
              : null,
          );
          if (!preserveError) setError("");
        }
      } catch (e) {
        if (version === generation.current) setError((e as Error).message);
      } finally {
        if (version === generation.current) setLoading(false);
      }
    },
    [device],
  );
  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  useEffect(() => {
    confirmedRows.current.clear();
    setRows([]);
    void load();
    return invalidate;
  }, [load, invalidate]);
  useEffect(() => {
    const update = () => {
      if (
        !document.hidden &&
        !busy &&
        !loading &&
        !selected &&
        !creating &&
        !cancelTarget &&
        !bulkOpen
      )
        void load();
    };
    const timer = setInterval(update, 30000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [load, busy, loading, selected, creating, cancelTarget, bulkOpen]);
  const selectedId = selected?.id;
  useEffect(() => {
    if (!selectedId) return;
    let stop = false;
    setLines([]);
    setDetailLoading(true);
    setError("");
    void call(`vm-detail?device=${device}&id=${selectedId}`)
      .then((r) => {
        if (!stop) setLines(r.lines);
      })
      .catch((e) => {
        if (!stop) setError(e.message);
      })
      .finally(() => {
        if (!stop) setDetailLoading(false);
      });
    return () => {
      stop = true;
    };
  }, [selectedId, device]);
  useEffect(() => {
    if (!selected) return;
    let stopped = false;
    setRoute("");
    setRouteError("");
    const linked = selected.operation;
    if (linked?.rota_local_sessao && linked.data_rota === date && linked.rota) {
      setRoute(linked.rota);
      setRouteLoading(false);
      return;
    }
    setRouteLoading(true);
    void rotasParaPedidos({ data: { date } })
      .then((r) => {
        if (!stopped)
          setRoute(
            [
              ...new Set<string>(
                r
                  .filter((x) => x.stores.some((store) => store.id === selected.location.id))
                  .map((x) => x.name),
              ),
            ].join(", "),
          );
      })
      .catch(() => {
        if (!stopped) setRouteError("Não foi possível consultar as rotas do Logística.");
      })
      .finally(() => {
        if (!stopped) setRouteLoading(false);
      });
    return () => {
      stopped = true;
    };
  }, [
    selectedId,
    selected?.location.id,
    selected?.operation?.rota,
    selected?.operation?.rota_local_sessao,
    selected?.operation?.data_rota,
    date,
  ]);
  async function move() {
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    try {
      let op = selected.operation;
      if (!op) {
        const r = await call("import", { device, vmId: selected.id, date, route });
        op = { id: r.id, revisao: 0, liberada: false, etapa: "separacao", data_rota: date };
        setSelected({ ...selected, operation: op });
      }
      const saved = await call("command", {
        operationId: op.id,
        commandId: crypto.randomUUID(),
        revision: op.revisao,
        action: "liberar",
        released: true,
      });
      showConfirmed({
        ...selected,
        operation: { ...op, liberada: true, revisao: saved.pick?.revision ?? op.revisao },
      });
      setSelected(null);
      setNotice(`Picklist #${selected.id} disponível no PWA.`);
      void load(true);
    } catch (e) {
      setError((e as Error).message);
      void load(true);
    } finally {
      setBusy(false);
    }
  }
  async function openCreate() {
    setCreating(true);
    setError("");
    setOptionsError("");
    setOptionsLoading(true);
    setBusy(true);
    try {
      setOptions(await call("demand-options"));
    } catch (e) {
      setOptionsError((e as Error).message);
    } finally {
      setOptionsLoading(false);
      setBusy(false);
    }
  }
  function openCancel(target: Demand) {
    const blocked = cancellationStageMessage(target.operation?.etapa);
    if (blocked) {
      setNotice(blocked);
      return;
    }
    setSelected(null);
    setError("");
    setCancelReason("");
    setCancelTarget(target);
  }
  async function cancelPicklist() {
    if (!cancelTarget || busy || cancelReason.trim().length < 5) return;
    const blocked = cancellationStageMessage(cancelTarget.operation?.etapa);
    if (blocked) {
      setError(blocked);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await call("vm-cancel", {
        device,
        vmId: cancelTarget.id,
        reason: cancelReason.trim(),
      });
      if (result.status !== "done") {
        setError(result.message || "Cancelamento ainda não confirmado.");
        return;
      }
      setRows((old) => old.filter((r) => r.id !== cancelTarget.id));
      setNotice(
        result.message ||
          (cancelTarget.simulation
            ? `Simulação #${cancelTarget.id} cancelada somente no Logística. Histórico preservado.`
            : `Picklist #${cancelTarget.id} cancelada no VM. Histórico preservado na Gestão de Mercadoria.`),
      );
      setCancelTarget(null);
      setCancelReason("");
      void load(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const visible = rows
    .filter(
      (r) =>
        (!category || String(r.supply_category?.id) === category) &&
        (!filter || r.separate_status === filter) &&
        `${r.location.name} ${r.id}`
          .toLocaleLowerCase("pt-BR")
          .includes(query.toLocaleLowerCase("pt-BR")),
    )
    .sort(
      (a, b) =>
        rank(a.separate_status) - rank(b.separate_status) ||
        b.created_at.localeCompare(a.created_at) ||
        b.id - a.id,
    );
  const categories = [
    ...new Map(
      rows.filter((r) => r.supply_category).map((r) => [r.supply_category!.id, r.supply_category!]),
    ).values(),
  ];
  const canSelect = (r: Demand) =>
    r.separate_status === "pending" && !r.operation?.liberada && !r.writeBlocked;
  const selectable = visible.filter(canSelect);
  const bulkItems = rows.filter((r) => checked.includes(r.id) && canSelect(r));
  async function confirmBulk() {
    if (busy || !bulkItems.length) return;
    setBusy(true);
    setError("");
    setBulkDone(0);
    try {
      const result = await releasePicklists(
        bulkItems,
        device,
        call,
        releaseCommands.current,
        today(),
        (done, id, result, command) => {
          setBulkDone(done);
          const item = bulkItems.find((r) => r.id === id);
          if (item)
            showConfirmed({
              ...item,
              operation: {
                ...(item.operation || {
                  id: command.operationId,
                  revisao: command.revision,
                  etapa: "separacao",
                  data_rota: today(),
                }),
                liberada: true,
                revisao: result.pick?.revision ?? command.revision,
              },
            });
        },
      );
      for (const id of result.completed) releaseCommands.current.delete(id);
      setChecked((old) => old.filter((id) => !result.completed.includes(id)));
      if (result.completed.length)
        setNotice(`${result.completed.length} picklist(s) enviada(s) ao App Separação.`);
      if (result.error)
        setError(`${result.error} Os pedidos ainda não confirmados continuam selecionados.`);
      else setBulkOpen(false);
      void load(true);
    } finally {
      setBusy(false);
    }
  }
  const sendable =
    selected?.separate_status === "pending" &&
    !selected.operation?.liberada &&
    !selected.writeBlocked;
  const dialog = useRef<HTMLElement>(null);
  const modalOpen = !!selected || creating || !!cancelTarget || bulkOpen;
  useEffect(() => {
    if (!modalOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.querySelector<HTMLElement>("button:not(:disabled), input, select")?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const nodes = Array.from(
        dialog.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary",
        ) || [],
      ).filter((node) => node.offsetParent !== null);
      const first = nodes[0],
        last = nodes[nodes.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => {
      document.removeEventListener("keydown", trap);
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, [modalOpen]);
  const close = () => {
    if (!busy) {
      setSelected(null);
      setCreating(false);
      setCancelTarget(null);
      setBulkOpen(false);
      setError("");
    }
  };
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        setSelected(null);
        setCreating(false);
        setCancelTarget(null);
        setBulkOpen(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy]);
  return (
    <section className="cd-live vm-picklists">
      <header className="cd-heading">
        <div>
          <span>OPERAÇÃO DO CD</span>
          <h1>Picklists VM</h1>
          <p>
            Modo de testes: todas as lojas, incluindo Youmart CD, usam pedidos de simulação. Nenhuma
            movimentação é enviada ao VM.
          </p>
        </div>
        <button onClick={() => void openCreate()} disabled={busy || !journalReady}>
          <Plus size={16} />
          {drafts.length ? `Retomar criação (${drafts.length})` : "Criar picklist de demanda"}
        </button>
      </header>
      {journalError && (
        <p role="alert" className="cd-error">
          {journalError}
        </p>
      )}
      <div className="vm-filters">
        <label className="vm-search">
          <Search size={16} />
          <input
            aria-label="Buscar picklist ou loja"
            placeholder="Buscar loja ou número"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          aria-label="Categoria de abastecimento"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">Todas as categorias</option>
          {categories.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Estado da separação"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">Todos os estados</option>
          <option value="pending">A separar</option>
          <option value="in_separation">Em separação</option>
          <option value="separated">Separadas, não abastecidas</option>
        </select>
        <select
          aria-label="Aparelho de conexão"
          value={device}
          onChange={(e) => setDevice(e.target.value)}
        >
          {devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.nome}
            </option>
          ))}
        </select>
        <button
          aria-label="Atualizar picklists VM"
          disabled={loading || !device}
          onClick={() => void load()}
        >
          <RefreshCw size={16} className={loading ? "vm-spinning" : ""} />
        </button>
      </div>
      {!device && !loading && (
        <p className="cd-notice">
          <Smartphone size={16} /> Ative um aparelho no PWA para consultar as demandas do VMstock.
        </p>
      )}
      {notice && (
        <p className="vm-success" role="status">
          <Check size={16} />
          {notice}
          <button aria-label="Dispensar confirmação" onClick={() => setNotice("")}>
            <X size={14} />
          </button>
        </p>
      )}
      {error && !selected && !creating && !cancelTarget && !bulkOpen && (
        <p className="cd-error" role="alert">
          {error}
        </p>
      )}
      <div className="vm-results">
        <span>{visible.length} picklists abertas</span>
        <span>{rows.filter((r) => r.operation?.liberada).length} liberadas no PWA</span>
        <small>Ordenadas: a separar → em separação → separadas</small>
      </div>
      <div className="vm-bulk-toolbar">
        <label>
          <input
            type="checkbox"
            aria-label="Selecionar pedidos disponíveis nesta lista"
            disabled={busy || !selectable.length}
            checked={!!selectable.length && selectable.every((r) => checked.includes(r.id))}
            onChange={(e) =>
              setChecked((old) =>
                e.target.checked
                  ? [...new Set([...old, ...selectable.map((r) => r.id)])]
                  : old.filter((id) => !selectable.some((r) => r.id === id)),
              )
            }
          />{" "}
          Selecionar visíveis
        </label>
        <span>{bulkItems.length} selecionados</span>
        {!!checked.length && (
          <button disabled={busy} onClick={() => setChecked([])}>
            Limpar seleção
          </button>
        )}
        <button
          className="vm-bulk-move"
          disabled={busy || !bulkItems.length}
          onClick={() => {
            setError("");
            setBulkDone(0);
            setBulkOpen(true);
          }}
        >
          Mover para separação ({bulkItems.length}) <ArrowRight size={15} />
        </button>
      </div>
      <div className="vm-board">
        {[
          {
            title: "Pedidos disponíveis",
            subtitle: "Ainda não liberadas para o App Separação",
            released: false,
          },
          {
            title: "Enviadas para separação",
            subtitle: "Disponíveis para a equipe",
            released: true,
          },
        ].map((column) => {
          const cards = visible.filter((row) => !!row.operation?.liberada === column.released);
          return (
            <section className="vm-board-column" key={column.title} aria-label={column.title}>
              <header>
                <div>
                  <h2>
                    {column.title}
                    <span>{cards.length}</span>
                  </h2>
                  <p>{column.subtitle}</p>
                </div>
                {column.released ? <Smartphone size={20} /> : <ClipboardList size={20} />}
              </header>
              <div className="vm-board-cards">
                {cards.map((r) => (
                  <article className="vm-board-card" key={r.id}>
                    {!column.released && (
                      <label className="vm-bulk-check">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar picklist #${r.id} de ${r.location.name}`}
                          checked={checked.includes(r.id) && canSelect(r)}
                          disabled={busy || !canSelect(r)}
                          onChange={(e) =>
                            setChecked((old) =>
                              e.target.checked
                                ? [...new Set([...old, r.id])]
                                : old.filter((id) => id !== r.id),
                            )
                          }
                        />{" "}
                        Selecionar
                      </label>
                    )}
                    <span className={r.simulation ? "mode-seal simulation" : "mode-seal real"}>
                      {r.simulation ? "Simulação" : "Real · VM"}
                    </span>
                    {r.writeBlocked && (
                      <small className="mode-blocked">
                        Real preservado · movimentação bloqueada nos testes
                      </small>
                    )}
                    <div className="vm-card-top">
                      <span>#{r.id}</span>
                      <span className={"vm-state-chip state-" + r.separate_status}>
                        <i />
                        {status(r.separate_status)}
                      </span>
                    </div>
                    <button
                      className="vm-card-name"
                      onClick={() => {
                        setSelected(r);
                        setDate(r.operation?.data_rota || today());
                        setRoute("");
                      }}
                    >
                      {r.location.name}
                    </button>
                    <div className="vm-card-meta">
                      <span>{r.supply_category?.name || "Sem categoria"}</span>
                      <small>
                        {new Date(r.created_at).toLocaleDateString("pt-BR", {
                          timeZone: "America/Manaus",
                        })}
                      </small>
                    </div>
                    <footer>
                      <span>
                        {r.operation?.liberada ? (
                          <>
                            <Check size={13} />
                            No App Separação
                          </>
                        ) : r.operation ? (
                          "Importada na gestão"
                        ) : (
                          "Não enviada"
                        )}
                      </span>
                      <div className="vm-card-actions">
                        <button
                          disabled={busy || r.writeBlocked}
                          onClick={() => {
                            setSelected(r);
                            setDate(r.operation?.data_rota || today());
                            setRoute("");
                          }}
                        >
                          {r.separate_status === "pending" && !r.operation?.liberada
                            ? "Mover para App Separação"
                            : "Ver demanda"}
                          <ArrowRight size={14} />
                        </button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button disabled={busy} aria-label={`Opções da picklist #${r.id}`}>
                              <MoreHorizontal size={17} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            className="theme-light bg-background text-foreground"
                            align="end"
                          >
                            <DropdownMenuItem
                              disabled={
                                r.writeBlocked === true ||
                                !!cancellationStageMessage(r.operation?.etapa)
                              }
                              className="text-destructive focus:text-destructive"
                              onSelect={() => openCancel(r)}
                            >
                              <CircleX size={15} /> Cancelar picklist
                            </DropdownMenuItem>
                            {cancellationStageMessage(r.operation?.etapa) && (
                              <p className="max-w-64 px-2 py-2 text-xs text-muted-foreground">
                                {cancellationStageMessage(r.operation?.etapa)}
                              </p>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </footer>
                  </article>
                ))}
                {loading && !rows.length ? (
                  <p className="vm-empty" role="status">
                    Consultando VMstock…
                  </p>
                ) : (
                  !cards.length && (
                    <p className="vm-empty">
                      {column.released
                        ? "Nenhuma picklist liberada neste filtro."
                        : "Nenhuma picklist aguardando liberação neste filtro."}
                    </p>
                  )
                )}
              </div>
              <footer>{cards.length} picklist(s)</footer>
            </section>
          );
        })}
      </div>
      {(selected || creating || cancelTarget || bulkOpen) && (
        <div className="cd-overlay">
          <section
            ref={dialog}
            className={`cd-dialog vm-dialog ${creating ? "vm-create-dialog" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={
              bulkOpen
                ? "Mover pedidos para separação"
                : cancelTarget
                  ? "Cancelar picklist"
                  : creating
                    ? "Criar picklist de demanda"
                    : "Mover picklist para o App Separação"
            }
          >
            <header>
              <div>
                <h2>
                  {bulkOpen
                    ? "Mover para App Separação"
                    : cancelTarget
                      ? "Cancelar picklist"
                      : creating
                        ? "Criar picklist de demanda"
                        : selected?.location.name}
                </h2>
                <p>
                  {bulkOpen
                    ? `${bulkItems.length} pedidos · ${new Set(bulkItems.map((r) => r.location.id)).size} lojas`
                    : cancelTarget
                      ? `#${cancelTarget.id} · ${cancelTarget.location.name}`
                      : creating
                        ? "Monte sua lista por local e categoria. Revise e crie as picklists de uma vez."
                        : `Picklist #${selected?.id} · ${status(selected?.separate_status || "")}`}
                </p>
              </div>
              {!(creating && busy) && (
                <button aria-label="Fechar" onClick={close} disabled={busy}>
                  <X size={19} />
                </button>
              )}
            </header>
            {(creating ? optionsError : error) && (
              <p className="cd-error" role="alert">
                {creating ? optionsError : error}
              </p>
            )}
            {bulkOpen && (
              <div className="vm-bulk-summary">
                <p>
                  Confira os pedidos selecionados. As rotas e datas já vinculadas serão mantidas. O
                  envio disponibiliza os pedidos para a equipe iniciar a separação.
                </p>
                <ul>
                  {bulkItems.map((r) => (
                    <li key={r.id}>
                      <div>
                        <strong>{r.location.name}</strong>
                        <small>
                          {r.supply_category?.name || "Mercadoria"} · #{r.id}
                        </small>
                        <small>
                          {r.operation?.rota || "Sem rota vinculada"} ·{" "}
                          {r.operation?.data_rota?.split("-").reverse().join("/") ||
                            today().split("-").reverse().join("/")}
                        </small>
                      </div>
                      <span className={r.simulation ? "mode-seal simulation" : "mode-seal real"}>
                        {r.simulation ? "Simulação" : "Real · VM"}
                      </span>
                    </li>
                  ))}
                </ul>
                {busy && <p role="status">Confirmando envio: {bulkDone} pedidos confirmados…</p>}
                <footer>
                  <button disabled={busy} onClick={close}>
                    Voltar
                  </button>
                  <button
                    className="vm-bulk-move"
                    disabled={busy || !bulkItems.length}
                    onClick={() => void confirmBulk()}
                  >
                    {busy ? "Enviando…" : `Confirmar envio (${bulkItems.length})`}
                  </button>
                </footer>
              </div>
            )}
            {cancelTarget && (
              <form
                className="vm-cancel-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void cancelPicklist();
                }}
              >
                <p>
                  {cancelTarget.simulation
                    ? "Simulação · o pedido será cancelado somente no Logística, sem alterar o VM."
                    : "Real · VM · o pedido será cancelado no VM."}{" "}
                  Deixará de ficar disponível para separação. Os produtos e o motivo permanecem no
                  Histórico de Mercadoria.
                </p>
                {cancelTarget.separate_status !== "pending" && (
                  <p className="cd-notice">
                    A separação já foi iniciada. O cancelamento não registra retorno físico dos
                    produtos. Confira as mercadorias separadas com a equipe.
                  </p>
                )}
                <label htmlFor="vm-cancel-reason">Motivo do cancelamento</label>
                <textarea
                  id="vm-cancel-reason"
                  required
                  minLength={5}
                  maxLength={1000}
                  rows={3}
                  value={cancelReason}
                  disabled={busy}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Explique por que este pedido deve ser cancelado"
                />
                <footer>
                  <button type="button" onClick={close} disabled={busy}>
                    Voltar
                  </button>
                  <button
                    type="submit"
                    className="vm-cancel-confirm"
                    disabled={busy || cancelReason.trim().length < 5}
                  >
                    <CircleX size={16} />
                    {busy ? "Conferindo e cancelando…" : "Confirmar cancelamento"}
                  </button>
                </footer>
              </form>
            )}
            {selected && (
              <p className={selected.simulation ? "mode-seal simulation" : "mode-seal real"}>
                {selected.simulation ? "Simulação · sem envio ao VM" : "Real · VM"}
                {selected.writeBlocked ? " · Bloqueado durante os testes" : ""}
              </p>
            )}
            {selected && (
              <>
                <div className="vm-release-fields">
                  <label>
                    Data da rota
                    <input
                      type="date"
                      value={date}
                      disabled={!!selected.operation}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </label>
                  <label>
                    Rota
                    <input
                      placeholder={
                        routeLoading ? "Consultando rotas do Logística…" : "Sem rota nesta data"
                      }
                      value={route}
                      readOnly
                    />
                  </label>
                </div>
                {routeError && (
                  <p role="alert" className="cd-error">
                    {routeError}
                  </p>
                )}
                <p className="vm-hint">
                  Enviar disponibiliza a demanda para um operador assumir. A separação no VM só
                  começa durante o trabalho no PWA.
                </p>
                {detailLoading ? (
                  <p role="status">Carregando produtos…</p>
                ) : (
                  <div className="vm-items">
                    {lines
                      .filter((l) => l.quantity > 0)
                      .map((l) => (
                        <div key={l.id}>
                          <span>
                            {l.good?.name || `Produto ${l.good?.id}`}
                            <small>{l.category?.name}</small>
                          </span>
                          <strong>{l.quantity} un.</strong>
                        </div>
                      ))}
                  </div>
                )}
                {selected.separate_status !== "pending" && (
                  <p className="cd-notice">
                    Esta separação já foi iniciada ou concluída no VM. Consulte o conteúdo; não será
                    reiniciada pelo PWA.
                  </p>
                )}
                <footer>
                  <span>{lines.filter((l) => l.quantity > 0).length} produtos</span>
                  <button
                    disabled={busy || detailLoading || !date || !sendable}
                    onClick={() => void move()}
                  >
                    {selected.operation?.liberada ? (
                      <>
                        <Check size={16} />
                        Já disponível no PWA
                      </>
                    ) : (
                      <>
                        {busy ? "Enviando…" : "Mover para App Separação"}
                        <ArrowRight size={16} />
                      </>
                    )}
                  </button>
                </footer>
              </>
            )}
            {creating && (
              <VMDemandComposer
                device={device}
                existing={rows.map((r) => ({
                  id: r.id,
                  locationId: r.location.id,
                  categoryId: r.supply_category?.id || 0,
                  status: r.separate_status,
                }))}
                options={options}
                optionsLoading={optionsLoading}
                drafts={drafts}
                onDrafts={setDrafts}
                onCheckpoint={checkpoint}
                onBusy={setBusy}
                onCreated={(row) => (row ? showConfirmed(row) : void load(true))}
                onClose={close}
                onReload={() => void openCreate()}
              />
            )}
          </section>
        </div>
      )}
    </section>
  );
}
