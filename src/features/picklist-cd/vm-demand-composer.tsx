import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  AlertCircle,
  Beer,
  Check,
  CheckCheck,
  ChevronDown,
  ClipboardList,
  Clock3,
  Coffee,
  Croissant,
  Layers3,
  ListChecks,
  Monitor,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBasket,
  Snowflake,
  Store,
  Trash2,
  X,
} from "lucide-react";
import type { DemandSearchResult, DemandPreview } from "@/lib/cd/vm-demand.server";
import { cdCall } from "./cd-api";
import {
  allocateSuggestions,
  batchStockExceeded,
  batchLineStock,
  updateDraftWithinStock,
  draftTotals,
  submitDraft,
  checkDraft,
  type DemandDraft,
} from "./demand-batch";
import "./vm-demand-composer.css";
import { realVmLocation } from "@/lib/cd/vm-write-policy";
import type { Demand } from "./picklist-row";
import { RouteDemandWizard, type ExistingDemand } from "./route-demand-wizard";
import ProductRedistribution from "./product-redistribution";
import {
  allocationProducts,
  redistributeLowStock,
  applyAllocationChanges,
} from "./demand-redistribution";

export type DemandOptions = {
  installations: {
    id: number;
    machineId: number;
    locationId: number;
    name: string;
    place: string;
  }[];
  categories: { id: number; name: string }[];
};
type Props = {
  device?: string;
  existing?: ExistingDemand[];
  options: DemandOptions | undefined;
  optionsLoading: boolean;
  drafts: DemandDraft[];
  onDrafts: Dispatch<SetStateAction<DemandDraft[]>>;
  onCheckpoint: () => void;
  onBusy: (busy: boolean) => void;
  onCreated: (demand?: Demand) => void;
  onReload: () => void;
  onClose?: () => void;
};
const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
const count = (n: number) => n.toLocaleString("pt-BR");
const matchesProduct = (line: DemandPreview["lines"][number], query: string) => {
  const text = normalize(`${line.name} ${line.productId} ${line.id}`);
  return normalize(query)
    .trim()
    .split(/\s+/)
    .every((term) => text.includes(term));
};
const labels: Record<DemandDraft["state"], string> = {
  empty: "Sem quantidade para envio",
  queued: "Aguardando pesquisa",
  searching: "Pesquisando produtos",
  search_failed: "Pesquisa pendente",
  ready: "Aguardando criação",
  sending: "Conferindo no VM",
  created: "Pedido criado",
  review: "Revisão necessária",
  uncertain: "Resultado não confirmado",
  blocked: "Não criada",
};
const draftLabel = (d: DemandDraft) =>
  d.mode === "custom" && d.state === "empty"
    ? "Selecione os produtos"
    : `${realVmLocation(d.locationId) ? "Real · VM" : "Simulação"} · ${labels[d.state]}`;
const locked = (d: DemandDraft) =>
  ["searching", "sending", "created", "uncertain"].includes(d.state);

export default function VMDemandComposer(p: Props) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [progressError, setProgressError] = useState("");
  const [redistributing, setRedistributing] = useState(false),
    [allocationNotice, setAllocationNotice] = useState("");
  const [adding, setAdding] = useState(false),
    [running, setRunning] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]),
    [productSearch, setProductSearch] = useState("");
  const [active, setActive] = useState<string>();
  const [completion, setCompletion] = useState<{
    created: number;
    pending: number;
    linked?: boolean;
  } | null>(null);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const gate = useRef(false),
    addButton = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLElement>(null);
  const searchedDrafts = p.drafts.filter((d) => !["queued", "searching"].includes(d.state));
  const groups = [...new Map(searchedDrafts.map((d) => [d.locationId, d.locationName])).entries()];
  const totals = p.drafts.map(draftTotals);
  const allocations = allocationProducts(p.drafts);
  const units = totals.reduce((n, t) => n + t.units, 0);
  const pendingSearch = p.drafts.filter((d) => ["queued", "search_failed"].includes(d.state));
  const searching = p.drafts.some((d) => d.state === "searching");
  const stockExceeded = batchStockExceeded(p.drafts);
  const created = p.drafts.filter((d) => d.state === "created").length;
  const routePending = p.drafts.filter(
    (d) => d.state === "created" && d.routeSessionId && !d.routeLinked,
  ).length;
  const ready = p.drafts.filter((d) => d.state === "ready" && draftTotals(d).valid);
  const invalidReady = p.drafts.filter((d) => d.state === "ready" && !draftTotals(d).valid).length;
  const problem = p.drafts.filter((d) =>
    ["review", "uncertain", "blocked"].includes(d.state),
  ).length;
  const searchingProducts = !!productSearch.trim();
  const reviewDrafts = searchingProducts
    ? searchedDrafts.filter((d) =>
        d.preview?.lines.some((line) => matchesProduct(line, productSearch)),
      )
    : searchedDrafts;
  const productMatches = reviewDrafts.reduce(
    (n, d) =>
      n + (d.preview?.lines.filter((line) => matchesProduct(line, productSearch)).length || 0),
    0,
  );
  function locateProduct(value: string) {
    setProductSearch(value);
    if (value.trim())
      setExpanded(
        p.drafts
          .filter((d) => d.preview?.lines.some((line) => matchesProduct(line, value)))
          .map((d) => d.key),
      );
  }
  function patch(key: string, update: Partial<DemandDraft>) {
    p.onDrafts((old) => updateDraftWithinStock(old, key, update));
  }
  function focusDraft(d: DemandDraft) {
    setProductSearch("");
    setActive(d.key);
    if (["queued", "searching"].includes(d.state)) return;
    setExpanded((old) => (old.includes(d.key) ? old : [...old, d.key]));
    setActive(d.key);
    setProductSearch("");
    requestAnimationFrame(() =>
      content.current
        ?.querySelector(`[data-draft="${d.key}"]`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
    );
  }
  async function searchList() {
    if (gate.current || !pendingSearch.length) return;
    gate.current = true;
    setRunning(true);
    setExpanded([]);
    p.onBusy(true);
    const keys = new Set(pendingSearch.map((d) => d.key));
    p.onDrafts((old) =>
      old.map((d) => (keys.has(d.key) ? { ...d, state: "searching", message: undefined } : d)),
    );
    try {
      const response: { results: DemandSearchResult[] } = await cdCall("demand-search", {
        items: pendingSearch.map((d) => ({
          locationId: d.locationId,
          key: d.key,
          categoryId: d.categoryId,
          mode: d.mode ?? "par",
          ...(d.installationId ? { installationId: d.installationId } : {}),
        })),
      });
      p.onDrafts((old) =>
        allocateSuggestions(
          old.map((d) => {
            if (!keys.has(d.key)) return d;
            const r = response.results.find((r) => r.key === d.key);
            if (!r?.preview)
              return {
                ...d,
                state: "search_failed",
                message: r?.error ?? "Escolha a instala\u00e7\u00e3o para pesquisar este local.",
                ...(r?.resolution ? { resolution: r.resolution } : {}),
              };
            return {
              ...d,
              preview: r.preview,
              quantities: Object.fromEntries(
                r.preview.lines.map((l) => [l.id, d.mode === "custom" ? 0 : l.quantity]),
              ),
              requestId: crypto.randomUUID(),
              state: "ready",
              message: undefined,
            };
          }),
        ),
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "N\u00e3o foi poss\u00edvel pesquisar a lista.";
      p.onDrafts((old) =>
        old.map((d) => (keys.has(d.key) ? { ...d, state: "search_failed", message } : d)),
      );
    } finally {
      gate.current = false;
      setRunning(false);
      p.onBusy(false);
    }
  }
  async function create(entries: DemandDraft[]) {
    if (gate.current || !entries.length || batchStockExceeded(p.drafts)) return;
    gate.current = true;
    setRunning(true);
    p.onBusy(true);
    let anyCreated = false;
    setProgressError("");
    let createdCount = 0;
    let notSent: DemandDraft | undefined;
    const completedKeys = new Set<string>();
    try {
      // Sequential writes keep the VM load bounded. Never retry a failed item automatically.
      for (const draft of entries) {
        if (!mounted.current) break;
        notSent = draft;
        setProgress({ current: entries.indexOf(draft) + 1, total: entries.length });
        if (draft.state !== "uncertain") patch(draft.key, { state: "sending", message: undefined });
        // This synchronous durable checkpoint must succeed before issuing any POST.
        p.onCheckpoint();
        notSent = undefined;
        const next =
          draft.state === "uncertain"
            ? await checkDraft(draft, (body) => cdCall("demand-status", body))
            : await submitDraft(draft, (body) =>
                cdCall("demand-create", { ...body, ...(p.device ? { device: p.device } : {}) }),
              );
        p.onDrafts((old) => old.map((d) => (d.key === next.key ? next : d)));
        anyCreated ||= next.state === "created";
        if (next.state === "created") {
          if (next.createdDemand) p.onCreated(next.createdDemand);
          createdCount++;
          if (!next.routeSessionId || next.routeLinked) completedKeys.add(next.key);
        }
        if (next.state !== "created") focusDraft(next);
        if (next.state === "uncertain") break;
      }
    } catch (e) {
      if (notSent) {
        const unsent = notSent;
        p.onDrafts((old) => old.map((d) => (d.key === unsent.key ? unsent : d)));
      }
      setProgressError(
        (e as Error).message ||
          "Não foi possível salvar o progresso. Nenhum novo pedido foi enviado.",
      );
    } finally {
      gate.current = false;
      setRunning(false);
      p.onBusy(false);
      if (anyCreated) {
        p.onDrafts((old) => old.filter((d) => !completedKeys.has(d.key)));
        setProductSearch("");
        setExpanded([]);
        setActive(undefined);
        setCompletion({ created: createdCount, pending: p.drafts.length - completedKeys.size });
        p.onCreated();
      }
    }
  }
  async function retryRoute(d: DemandDraft) {
    if (gate.current || !d.vmId || !d.routeSessionId || !d.transportDate || !p.device) return;
    gate.current = true;
    setRunning(true);
    p.onBusy(true);
    try {
      const result = await cdCall("demand-route", {
        vmId: d.vmId,
        routeSessionId: d.routeSessionId,
        transportDate: d.transportDate,
        device: p.device,
      });
      patch(d.key, { operationId: result.operationId, routeLinked: true, routeError: undefined });
      p.onDrafts((old) => old.filter((item) => item.key !== d.key));
      setProductSearch("");
      setExpanded([]);
      setCompletion({ created: 0, pending: p.drafts.length - 1, linked: true });
      p.onCreated();
    } catch (e) {
      patch(d.key, { routeError: (e as Error).message });
    } finally {
      gate.current = false;
      setRunning(false);
      p.onBusy(false);
    }
  }
  if (completion)
    return (
      <section className="vm-completion" aria-label="Resultado da criação">
        <span className="vm-completion-icon">
          <CheckCheck size={32} />
        </span>
        <h3>
          {completion.linked
            ? "Vínculo com a rota concluído"
            : completion.pending
              ? "Criação concluída com pendências"
              : "Picklists criadas com sucesso"}
        </h3>
        <p role="status">
          {completion.linked
            ? "Picklist vinculada à rota sem criar outro pedido."
            : `${completion.created} picklist(s) criada(s).`}{" "}
          {completion.pending
            ? `${completion.pending} pedido(s) permanece(m) na lista para revisão ou conclusão do vínculo com a rota.`
            : "Os pedidos concluídos saíram da lista. Deseja preparar novos pedidos?"}
        </p>
        <div>
          <button
            className="vm-composer-primary"
            autoFocus
            onClick={() => {
              setCompletion(null);
              if (!completion.pending) setAdding(true);
            }}
          >
            {completion.pending ? "Revisar pendências" : "Criar novos pedidos"}
          </button>
          {p.onClose && <button onClick={p.onClose}>Fechar</button>}
        </div>
      </section>
    );
  return (
    <div className="vm-composer vm-batch">
      {progressError && (
        <p role="alert" className="cd-error">
          {progressError}
        </p>
      )}
      {p.drafts.some((d) => d.state === "uncertain") && (
        <p className="cd-notice">
          Há um envio sem confirmação. Use “Conferir resultado” para recuperar o pedido sem
          reenviá-lo. Os demais pedidos salvos podem ser retomados.
        </p>
      )}
      <div className="vm-composer-layout" inert={adding || redistributing}>
        <aside className="vm-batch-sidebar" aria-label="Lista de demandas">
          <div className="vm-batch-sidebar-heading">
            <div className="vm-composer-section-title">
              <ClipboardList size={17} />
              <h3>Pedidos de picklist</h3>
              <span>{p.drafts.length}</span>
            </div>
            <p>Prepare pedidos por rota ou adicione lojas isoladamente.</p>
            <button
              ref={addButton}
              className="vm-composer-primary"
              disabled={running || p.optionsLoading || !p.options || p.drafts.length >= 50}
              onClick={() => setAdding(true)}
            >
              <Plus size={16} />
              Adicionar
            </button>
          </div>
          <div className="vm-batch-queue">
            {p.optionsLoading && (
              <p role="status" className="vm-batch-soft">
                <RefreshCw size={15} className="vm-spinning" />
                Carregando locais…
              </p>
            )}
            {!p.options && !p.optionsLoading && (
              <button onClick={p.onReload}>
                <RefreshCw size={14} />
                Recarregar locais
              </button>
            )}
            {!p.drafts.length && (
              <div className="vm-batch-queue-empty">
                <Plus size={23} />
                <p>Adicione os locais e categorias que deseja preparar.</p>
              </div>
            )}
            {p.drafts.map((d, i) => (
              <div
                className={`vm-batch-queue-item ${active === d.key ? "is-active" : ""}`}
                key={d.key}
              >
                <button className="vm-batch-queue-select" onClick={() => focusDraft(d)}>
                  <span className="vm-batch-number">{String(i + 1).padStart(2, "0")}</span>
                  <span>
                    <strong>{d.locationName}</strong>
                    <small>
                      {d.categoryName}
                      {d.mode === "custom" && " · Personalizada"}
                    </small>
                    {d.routeName && (
                      <small>
                        {d.routeName} · {d.transportDate?.split("-").reverse().join("/")}
                      </small>
                    )}
                    {d.state === "created" && d.routeSessionId && (
                      <small>
                        {d.routeLinked ? "Vinculada à rota" : "⚠ Vínculo com a rota pendente"}
                      </small>
                    )}
                    <span className={`vm-batch-status is-${d.state}`}>
                      <StatusIcon state={d.state} />
                      {d.state === "created" ? `Criada · #${d.vmId}` : draftLabel(d)}
                    </span>
                  </span>
                </button>
                {!locked(d) && (
                  <button
                    className="vm-batch-remove"
                    aria-label={`Remover ${d.locationName} — ${d.categoryName}`}
                    disabled={running}
                    onClick={() => p.onDrafts((old) => old.filter((x) => x.key !== d.key))}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="vm-batch-search-action">
            {(pendingSearch.length > 0 || searching) && (
              <button
                className="vm-composer-primary"
                disabled={running || !pendingSearch.length}
                onClick={() => void searchList()}
              >
                {searching ? <RefreshCw size={15} className="vm-spinning" /> : <Search size={15} />}
                {searching ? "Pesquisando lista…" : `Pesquisar lista (${pendingSearch.length})`}
              </button>
            )}
            <button
              className="vm-composer-primary"
              disabled={
                running ||
                !ready.length ||
                invalidReady > 0 ||
                stockExceeded ||
                pendingSearch.length > 0
              }
              onClick={() => void create(ready)}
            >
              <CheckCheck size={15} />
              {running ? "Processando…" : `Realizar picklists (${ready.length})`}
            </button>
          </div>
          <div className="vm-batch-sidebar-note">
            <ShieldCheck size={15} />
            <span>Todas as lojas em simulação, incluindo Youmart CD. Sem alterar o VM.</span>
          </div>
        </aside>
        <section className="vm-composer-review" aria-label="Resumo das picklists">
          <header className="vm-composer-review-heading">
            <div className="vm-composer-section-title">
              <ListChecks size={18} />
              <h3>Resumo das picklists</h3>
              <span>{groups.length} locais</span>
            </div>
            <p>
              {pendingSearch.length
                ? "Clique em Pesquisar lista para carregar os produtos dos pedidos adicionados."
                : "Busque um produto para localizar os pedidos que o contêm, ou abra uma loja para revisar."}
            </p>
          </header>
          {!!searchedDrafts.length && (
            <div className="vm-batch-metrics" aria-live="polite">
              <span>
                <ClipboardList size={16} />
                <strong>{searchedDrafts.length}</strong> picklists
              </span>
              <span>
                <Package size={16} />
                <strong>{count(units)}</strong> unidades
              </span>
              {created > 0 && (
                <span>
                  <CheckCheck size={16} />
                  <strong>{created}</strong> criadas
                </span>
              )}
            </div>
          )}
          {searchedDrafts.some((d) => d.preview) && (
            <div className="vm-redistribution-actions">
              <button
                disabled={
                  running ||
                  searching ||
                  !allocations.some((g) => g.lowStock && g.valid && g.rows.some((r) => r.editable))
                }
                title="Redistribui os produtos disputados no CD, priorizando lojas com saldo zero. Respeita packs inteiros e mantém pedidos protegidos."
                onClick={() => {
                  p.onDrafts((old) => redistributeLowStock(old));
                  setAllocationNotice(
                    "Redistribuição aplicada com prioridade para lojas com saldo zero. Você pode ajustar um produto manualmente.",
                  );
                }}
              >
                Redistribuir produtos com baixo estoque
              </button>
              <button
                disabled={running || searching || !allocations.length}
                title="Escolha um produto e use + e − para transferir unidades entre lojas, sem ultrapassar o estoque do CD."
                onClick={() => setRedistributing(true)}
              >
                Redistribuir um produto
              </button>
              {allocationNotice && <p role="status">{allocationNotice}</p>}
            </div>
          )}
          {searchedDrafts.some((d) => d.preview) && (
            <label className="vm-composer-search vm-composer-product-search">
              <Search size={15} />
              <input
                aria-label="Buscar produto no resumo"
                placeholder="Localizar produto por nome ou código…"
                value={productSearch}
                disabled={!p.drafts.some((d) => d.preview)}
                onChange={(e) => locateProduct(e.target.value)}
              />
              {productSearch && (
                <button aria-label="Limpar busca de produto" onClick={() => setProductSearch("")}>
                  <X size={13} />
                </button>
              )}
            </label>
          )}
          {searchingProducts && (
            <p className="vm-product-search-result" role="status">
              {productMatches} resultado(s) em {reviewDrafts.length} pedido(s). A busca não altera
              os produtos selecionados.
            </p>
          )}
          {reviewDrafts.length > 1 && (
            <nav className="vm-review-folders" aria-label="Exibição dos pedidos">
              <button onClick={() => setExpanded(reviewDrafts.map((d) => d.key))}>
                Abrir todos
              </button>
              <button onClick={() => setExpanded([])}>Recolher todos</button>
            </nav>
          )}
          <section className="vm-batch-summary" ref={content}>
            {!p.drafts.length && (
              <div className="vm-composer-empty">
                <span className="vm-batch-empty-icon">
                  <ClipboardList size={34} />
                  <Plus size={13} />
                </span>
                <strong>Prepare várias lojas de uma vez</strong>
                <p>
                  Adicione um local, escolha a categoria e monte sua lista. Os produtos aparecem
                  aqui para revisão.
                </p>
                <button disabled={!p.options || p.optionsLoading} onClick={() => setAdding(true)}>
                  <Plus size={15} />
                  Adicionar primeira demanda
                </button>
              </div>
            )}
            {reviewDrafts.map((draft) => {
              const index = p.drafts.findIndex((d) => d.key === draft.key);
              const id = draft.key,
                name = draft.locationName,
                entries = [draft],
                open = expanded.includes(id);
              const groupUnits = entries.reduce((n, d) => n + draftTotals(d).units, 0);
              return (
                <section className="vm-batch-location" data-picklist={id} key={id}>
                  <button
                    className="vm-batch-location-heading"
                    aria-expanded={open}
                    aria-controls={`vm-location-${id}`}
                    onClick={() =>
                      setExpanded((old) => (open ? old.filter((x) => x !== id) : [...old, id]))
                    }
                  >
                    <span className="vm-batch-store-icon">
                      <Store size={18} />
                    </span>
                    <span>
                      <strong>{name}</strong>
                      <small>
                        Pedido {index + 1} · {draft.categoryName} · {draftTotals(draft).products}{" "}
                        produtos · {count(groupUnits)} unidades
                      </small>
                      {open && draft.routeName && (
                        <small>
                          {draft.routeName} · {draft.transportDate?.split("-").reverse().join("/")}
                        </small>
                      )}
                    </span>
                    <ChevronDown size={17} className={open ? "is-open" : ""} />
                  </button>
                  {open && (
                    <div id={`vm-location-${id}`} className="vm-batch-location-body">
                      {entries.map((d) => (
                        <DraftReview
                          key={d.key}
                          draft={d}
                          drafts={p.drafts}
                          busy={running}
                          search={productSearch}
                          onPatch={(update) => patch(d.key, update)}
                          onRetry={() =>
                            void create([
                              { ...d, state: d.state === "blocked" ? "ready" : d.state },
                            ])
                          }
                        />
                      ))}
                      {draft.state === "created" && draft.routeSessionId && !draft.routeLinked && (
                        <div className="vm-batch-message">
                          <p>
                            Picklist #{draft.vmId} criada.{" "}
                            {draft.routeError || "Vínculo com a rota pendente."}
                          </p>
                          <button disabled={running} onClick={() => void retryRoute(draft)}>
                            Tentar vincular à rota sem recriar picklist
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </section>
        </section>
      </div>
      <footer className="vm-composer-footer" inert={adding || redistributing}>
        <div>
          <span className="vm-composer-footer-icon">
            <ClipboardList size={18} />
          </span>
          <span>
            <strong>
              {running
                ? p.drafts.some((d) => d.state === "searching")
                  ? "Pesquisando os produtos da lista…"
                  : `Conferindo e criando pedidos · ${progress.current} de ${progress.total}`
                : routePending
                  ? `${routePending} vínculo(s) com rota aguardando confirmação`
                  : created === p.drafts.length && created
                    ? "Todas as picklists foram criadas"
                    : `${ready.length} picklist(s) prontas para criar`}
            </strong>
            <small>
              {stockExceeded
                ? "O total da lista ultrapassa o estoque do CD. Ajuste as quantidades."
                : pendingSearch.length
                  ? "Pesquise as demandas adicionadas antes de criar."
                  : invalidReady
                    ? `Ajuste as quantidades em ${invalidReady} demanda(s) antes de criar o lote.`
                    : problem
                      ? `${problem} demanda(s) precisam de atenção. As já criadas não serão reenviadas.`
                      : "Revise as quantidades. O VM será consultado antes de cada criação."}
            </small>
          </span>
        </div>
        <button
          className="vm-composer-primary"
          disabled={
            running ||
            adding ||
            !ready.length ||
            invalidReady > 0 ||
            stockExceeded ||
            pendingSearch.length > 0
          }
          onClick={() => void create(ready)}
        >
          {running ? <RefreshCw size={16} className="vm-spinning" /> : <CheckCheck size={16} />}
          {running
            ? "Processando…"
            : created || problem
              ? `Criar pendentes (${ready.length})`
              : `Criar todas as picklists (${ready.length})`}
        </button>
      </footer>
      {adding && (
        <RouteDemandWizard
          options={p.options}
          drafts={p.drafts}
          existing={p.existing || []}
          onClose={() => {
            setAdding(false);
            requestAnimationFrame(() => addButton.current?.focus());
          }}
          onCommit={(added, removeKeys) => {
            setProductSearch("");
            p.onDrafts((old) => [
              ...old.filter((d) => !removeKeys.includes(d.key) || locked(d)),
              ...added,
            ]);
            setActive(added[0]?.key);
          }}
        />
      )}
      {redistributing && (
        <ProductRedistribution
          drafts={p.drafts}
          onClose={() => setRedistributing(false)}
          onApply={(baseline, next) => {
            p.onDrafts((current) => applyAllocationChanges(current, baseline, next));
            setAllocationNotice("Distribuição personalizada aplicada à lista.");
          }}
        />
      )}
    </div>
  );
}

function StatusIcon({ state }: { state: DemandDraft["state"] }) {
  return state === "created" ? (
    <Check size={12} />
  ) : ["sending", "searching"].includes(state) ? (
    <RefreshCw size={12} className="vm-spinning" />
  ) : ["review", "uncertain", "blocked", "search_failed"].includes(state) ? (
    <AlertCircle size={12} />
  ) : (
    <Clock3 size={12} />
  );
}

function CategoryIcon({ name, size = 17 }: { name: string; size?: number }) {
  const key = normalize(name);
  const Icon = key.includes("cafe")
    ? Coffee
    : key.includes("bebida")
      ? Beer
      : /sorvete|congelad/.test(key)
        ? Snowflake
        : /paes|pao/.test(key)
          ? Croissant
          : key.includes("mercearia")
            ? ShoppingBasket
            : Layers3;
  return <Icon size={size} />;
}

function DraftReview({
  draft: d,
  drafts,
  busy,
  search,
  onPatch,
  onRetry,
}: {
  draft: DemandDraft;
  drafts: DemandDraft[];
  busy: boolean;
  search: string;
  onPatch: (patch: Partial<DemandDraft>) => void;
  onRetry: () => void;
}) {
  if (!d.preview)
    return (
      <article className="vm-batch-draft" data-draft={d.key}>
        <header>
          <span>
            <CategoryIcon name={d.categoryName} size={15} />
            <strong>
              {d.categoryName}
              {d.mode === "custom" && " · Personalizada"}
            </strong>
          </span>
          <span className="vm-batch-status">
            <StatusIcon state={d.state} />
            {draftLabel(d)}
          </span>
        </header>
        <p className="vm-batch-soft">
          {d.state === "searching"
            ? "Consultando produtos, packs e estoque do CD…"
            : "Adicionada à lista. Clique em Pesquisar lista para carregar os produtos."}
        </p>
        {d.message && (
          <p role="status" className="vm-batch-message">
            {d.message}
          </p>
        )}
        {d.resolution && (
          <div
            className="vm-composer-installations"
            role="group"
            aria-label={`Instalações de ${d.locationName}`}
          >
            <p>Este local tem instalações diferentes. Escolha uma e pesquise novamente.</p>
            {d.resolution.candidates.map((i) => (
              <button
                key={i.id}
                disabled={busy}
                onClick={() =>
                  onPatch({ installationId: i.id, state: "queued", message: undefined })
                }
              >
                <Monitor size={14} />
                {i.label}
                {d.installationId === i.id && <Check size={14} />}
              </button>
            ))}
          </div>
        )}
      </article>
    );
  const totals = draftTotals(d),
    products = d.preview.lines.filter((l) => matchesProduct(l, search));
  return (
    <article className="vm-batch-draft" data-draft={d.key}>
      <header>
        <span>
          <CategoryIcon name={d.categoryName} size={15} />
          <strong>
            {d.categoryName}
            {d.mode === "custom" && " · Personalizada"}
          </strong>
        </span>
        <span className={`vm-batch-status is-${d.state}`}>
          <StatusIcon state={d.state} />
          {draftLabel(d)}
          {d.vmId && ` · #${d.vmId}`}
        </span>
      </header>
      <div className="vm-batch-draft-meta">
        <span>
          {totals.products} produtos · {count(totals.units)} unidades
        </span>
        {d.preview.asOf && (
          <span>
            <Clock3 size={11} />
            {d.preview.source === "integration" ? "Cadastro atualizado" : "Conferido no VM"} ·{" "}
            {new Intl.DateTimeFormat("pt-BR", {
              timeZone: "America/Manaus",
              day: "2-digit",
              month: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
            }).format(new Date(d.preview.asOf))}
          </span>
        )}
      </div>
      {d.preview.stockAsOf && (
        <p className="vm-batch-stock-note">
          <ShieldCheck size={12} />
          Estoque do CD consultado no VM · packs completos, descontando o que já está comprometido.
        </p>
      )}
      {d.message && (
        <div role="status" className={`vm-batch-message is-${d.state}`}>
          <StatusIcon state={d.state} />
          <span>
            {d.message}
            {d.state === "uncertain" && (
              <small>
                As quantidades estão preservadas. Confira o resultado antes de tentar uma nova
                criação.
              </small>
            )}
          </span>
        </div>
      )}
      {d.mode === "custom" && (
        <p className="vm-batch-stock-note">
          <Check size={12} /> Personalizada: marque os produtos e ajuste packs ou unidades. Apenas
          os selecionados serão enviados.
        </p>
      )}
      <table className="vm-composer-table">
        <thead>
          <tr>
            <th>Produto</th>
            <th>PAR</th>
            <th>Saldo</th>
            <th>Disponível no CD</th>
            <th
              className="vm-other-demand-heading"
              title="Quantidade deste produto destinada aos demais pedidos deste lote, no mesmo CD"
            >
              Destinado a outras lojas
            </th>
            <th>Packs</th>
            <th>Unidades</th>
          </tr>
        </thead>
        <tbody>
          {products.map((l) => {
            const shared = batchLineStock(drafts, d, l);
            return (
              <tr key={l.id} className={d.quantities[l.id] === 0 ? "is-omitted" : ""}>
                <td>
                  {d.mode === "custom" ? (
                    <label className="vm-custom-product">
                      <input
                        type="checkbox"
                        aria-label={`Selecionar ${l.name}`}
                        checked={(d.quantities[l.id] ?? 0) > 0}
                        disabled={busy || locked(d) || shared.limit === 0}
                        onChange={(e) =>
                          onPatch({
                            state: "ready",
                            quantities: {
                              ...d.quantities,
                              [l.id]: e.target.checked
                                ? Math.min(shared.limit, l.packing?.quantity ?? 1)
                                : 0,
                            },
                          })
                        }
                      />
                      <span>{l.name}</span>
                    </label>
                  ) : (
                    l.name
                  )}
                  {l.packing && (
                    <small className="vm-batch-pack">
                      <Layers3 size={11} />
                      {l.packing.name} · {l.packing.quantity} un./pack
                    </small>
                  )}
                  {l.rawBalance !== undefined && l.rawBalance < 0 && (
                    <small className="vm-composer-adjusted">
                      Saldo VM: {l.rawBalance} · considerado zero na reposição
                    </small>
                  )}
                  {d.mode !== "custom" && d.quantities[l.id] !== l.quantity && (
                    <small className="vm-composer-adjusted">
                      Necessidade da loja: {l.targetQuantity ?? l.quantity} un.
                    </small>
                  )}
                </td>
                <td>{l.par}</td>
                <td>{l.balance}</td>
                <td>{shared.available == null ? "—" : count(shared.available)}</td>
                <td
                  className={
                    shared.others > 0
                      ? `vm-other-demand shared ${shared.limit === 0 ? "exhausted" : "partial"}`
                      : "vm-other-demand"
                  }
                >
                  <span
                    title={
                      shared.peers
                        .map((peer) => `${peer.store}: ${count(peer.quantity)} un.`)
                        .join("\n") || "Nenhum outro pedido usando este produto"
                    }
                  >
                    {count(shared.others)} un.
                  </span>
                  {shared.others > 0 && (
                    <small>
                      {shared.limit === 0
                        ? "Sem saldo para esta loja"
                        : `Restam ${count(shared.limit)} un. para esta loja`}
                    </small>
                  )}
                </td>
                <td className="vm-quantity-cell">
                  <input
                    aria-label={`Packs de ${l.name} \u2014 ${d.locationName} \u2014 ${d.categoryName}`}
                    type="number"
                    min={0}
                    max={l.packing ? Math.floor(shared.limit / l.packing.quantity) : 0}
                    step={1}
                    value={
                      !l.packing || Number.isNaN(d.quantities[l.id])
                        ? ""
                        : (d.quantities[l.id] ?? 0) / l.packing.quantity
                    }
                    disabled={
                      !l.packing ||
                      busy ||
                      locked(d) ||
                      (d.mode === "custom" && !((d.quantities[l.id] ?? 0) > 0))
                    }
                    onChange={(e) =>
                      onPatch({
                        ...(d.state === "empty" ? { state: "ready" } : {}),
                        quantities: {
                          ...d.quantities,
                          [l.id]:
                            e.target.value === ""
                              ? NaN
                              : Number(e.target.value) * (l.packing?.quantity ?? 1),
                        },
                      })
                    }
                  />
                </td>
                <td className="vm-quantity-cell">
                  <input
                    aria-label={`Quantidade de ${l.name} \u2014 ${d.locationName} \u2014 ${d.categoryName}`}
                    type="number"
                    min={0}
                    max={shared.limit}
                    step={1}
                    value={Number.isNaN(d.quantities[l.id]) ? "" : (d.quantities[l.id] ?? 0)}
                    disabled={
                      !!l.packing ||
                      busy ||
                      locked(d) ||
                      (d.mode === "custom" && !((d.quantities[l.id] ?? 0) > 0))
                    }
                    onChange={(e) =>
                      onPatch({
                        ...(d.state === "empty" ? { state: "ready" } : {}),
                        quantities: {
                          ...d.quantities,
                          [l.id]: e.target.value === "" ? NaN : Number(e.target.value),
                        },
                      })
                    }
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!products.length && (
        <p className="vm-composer-no-results">
          {d.preview.lines.length
            ? "Nenhum produto encontrado. A busca não altera o envio."
            : "Nenhuma reposição sugerida nesta categoria."}
        </p>
      )}
      {!!d.preview.excluded.length && (
        <details className="vm-composer-excluded">
          <summary>{d.preview.excluded.length} itens sem sugestão</summary>
          {d.preview.excluded.map((e, i) => (
            <p key={i}>
              {e.name} — {e.reason}
            </p>
          ))}
        </details>
      )}
      {!totals.valid && !locked(d) && (
        <p className="vm-batch-validation" role="status">
          {d.mode === "custom"
            ? "Selecione pelo menos um produto e informe quantidades inteiras dentro do estoque disponível."
            : "Informe quantidades inteiras dentro da sugestão e mantenha pelo menos um produto."}
        </p>
      )}
      {d.state === "review" && (
        <button
          className="vm-batch-review-action"
          disabled={busy || !totals.valid}
          onClick={() => onPatch({ state: "ready", message: undefined })}
        >
          <Check size={14} />
          Revisei as alterações
        </button>
      )}
      {["uncertain", "blocked"].includes(d.state) && (
        <button
          className="vm-batch-review-action"
          disabled={busy || !totals.valid}
          onClick={onRetry}
        >
          <RefreshCw size={14} />
          {d.state === "uncertain" ? "Conferir resultado no VM" : "Tentar esta demanda novamente"}
        </button>
      )}
    </article>
  );
}
