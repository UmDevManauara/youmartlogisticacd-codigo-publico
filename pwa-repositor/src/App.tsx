import RouteBeverages from "./RouteBeverages";
import { useModalScrollLock } from "./useModalScrollLock";
import { reportDiagnostic } from "./diagnostics";
import { snapshot, enqueue, connectionStatus } from "./connection";
import ProductPhoto from "./ProductPhoto";
import Scanner from "./Scanner";
import BoxLabel from "./BoxLabel";
import StoreBoxes from "./StoreBoxes";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  MoreVertical,
  ArrowDownUp,
  Barcode,
  Check,
  ChevronRight,
  ClipboardList,
  Filter,
  Package,
  LockKeyhole,
  Search,
  Settings2,
  Trash2,
  X,
  Minus,
  Plus,
  AlertTriangle,
  Tag,
  LoaderCircle,
} from "lucide-react";
import { type Pick, type Product, type State, type Command } from "./domain";
import { read, transact } from "./storage";
const displayDate = (s: string) =>
  new Date(s).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const completedDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Manaus",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const completionDay = (pick: Pick) =>
  completedDay.format(new Date(pick.finishedAt || pick.createdAt));
function StartingSeparation({
  store,
  title = "Iniciando separação…",
  message = "Aguarde enquanto preparamos a loja.",
}: {
  store: string;
  title?: string;
  message?: string;
}) {
  useModalScrollLock();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const block = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Tab") {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    document.addEventListener("keydown", block, true);
    return () => document.removeEventListener("keydown", block, true);
  }, []);
  return (
    <div
      className="starting-separation"
      role="dialog"
      aria-modal="true"
      aria-labelledby="starting-title"
      tabIndex={-1}
      ref={ref}
    >
      <div role="status" aria-live="polite">
        <LoaderCircle aria-hidden="true" />
        <h2 id="starting-title">{title}</h2>
        <p>{store}</p>
        <small>{message}</small>
      </div>
    </div>
  );
}
function Sheet({
  title,
  children,
  close,
  fullScreen = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  fullScreen?: boolean;
}) {
  useModalScrollLock();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    ref.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "Tab") {
        const nodes = ref.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled),input,select",
        );
        if (!nodes?.length) return;
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      if (!previous?.matches("input,textarea,select")) previous?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div
      className={fullScreen ? "overlay work-overlay" : "overlay"}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className={fullScreen ? "sheet work-sheet" : "sheet"}
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label={fullScreen ? "Voltar" : "Fechar"}>
            {fullScreen ? <ArrowLeft /> : <X />}
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
export default function App({
  connected = false,
  userName = "",
  userId = "",
  connectionControl,
}: {
  connected?: boolean;
  userName?: string;
  userId?: string;
  connectionControl?: ReactNode;
}) {
  const [beveragesOpen, setBeveragesOpen] = useState(false);
  const [merchandiseOpen, setMerchandiseOpen] = useState(!connected);
  const [state, setState] = useState<State>(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [starting, setStarting] = useState<Pick>(),
    [working, setWorking] = useState<string>(),
    [active, setActive] = useState<string>(),
    [boxStep, setBoxStep] = useState<"boxes" | "products">("boxes"),
    [productTab, setProductTab] = useState<"pending" | "packed">("pending"),
    [boxContentsId, setBoxContentsId] = useState<string>(),
    [listTab, setListTab] = useState<Pick["status"]>("pending"),
    [query, setQuery] = useState(""),
    [supplies, setSupplies] = useState<string[]>([]),
    [locations, setLocations] = useState<string[]>([]),
    [fromDate, setFromDate] = useState(""),
    [toDate, setToDate] = useState(""),
    [category, setCategory] = useState("Todas"),
    [sort, setSort] = useState(false),
    [filters, setFilters] = useState(false),
    [details, setDetails] = useState<Pick>(),
    [editing, setEditing] = useState<Product>(),
    [shortage, setShortage] = useState(false),
    [fromScanner, setFromScanner] = useState(false),
    [continuousScan, setContinuousScan] = useState(
      () => localStorage.getItem("youmart-continuous-scan") === "true",
    ),
    [closeBox, setCloseBox] = useState(false),
    [labelId, setLabelId] = useState<string>(),
    [reprint, setReprint] = useState(false),
    [qty, setQty] = useState("0"),
    [confirm, setConfirm] = useState(false),
    [scanner, setScanner] = useState(false),
    [settings, setSettings] = useState(false),
    [reset, setReset] = useState(false),
    [online, setOnline] = useState(navigator.onLine),
    [operator, setOperator] = useState(
      () => userName || localStorage.getItem("youmart-stock-operator") || "Operador de teste",
    );
  useEffect(() => {
    (connected ? Promise.resolve(snapshot()) : read())
      .then(setState)
      .catch(() =>
        setError("Não foi possível abrir os dados locais. Recarregue para tentar novamente."),
      );
    const changed = () => setState({ ...snapshot() });
    if (connected) window.addEventListener("ym-cd-change", changed);
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("ym-cd-change", changed);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 2400);
    return () => clearTimeout(timer);
  }, [notice]);
  const pick = state?.picks.find((p) => p.id === active);
  async function run(cmd: Command | "reset") {
    if (busy) return false;
    setBusy(true);
    const labels: Partial<Record<Command["type"], string>> = {
      "open-box": "Abrindo caixa…",
      "close-box": "Fechando caixa…",
      "discard-box": "Descartando caixa vazia…",
      save: "Salvando quantidade…",
      remove: "Atualizando produto…",
      finish: "Finalizando separação…",
    };
    if (cmd !== "reset" && cmd.type !== "start")
      setWorking(labels[cmd.type] || "Salvando alterações…");
    try {
      const next = await (connected
        ? cmd === "reset"
          ? Promise.reject(Error("Use o modo demo para reiniciar dados."))
          : enqueue(cmd)
        : transact(cmd));
      setState(next);
      if (connected && cmd !== "reset" && cmd.type === "start") {
        const status = connectionStatus();
        if (status.queued || status.error)
          throw Error(
            status.error ||
              "Não foi possível confirmar o início. Seu pedido foi preservado; reconecte para sincronizar.",
          );
      }
      setError("");
      if (cmd !== "reset") {
        const messages: Partial<Record<Command["type"], string>> = {
          "open-box": "Caixa aberta. Pode começar.",
          "close-box": "Caixa fechada. Quantidades protegidas.",
          finish: connected
            ? "Separação salva. Aguarde a confirmação do VM."
            : "Separação concluída.",
        };
        setNotice(messages[cmd.type] || "");
      }
      return true;
    } catch (e) {
      if (connected)
        reportDiagnostic({
          event: "ui.error",
          operationId: pick?.operationId,
          action: cmd === "reset" ? "reset" : cmd.type,
          message: e instanceof Error ? e.message : "Action failed",
        });
      setError(e instanceof Error ? e.message : "Não foi possível salvar.");
      return false;
    } finally {
      setBusy(false);
      setWorking(undefined);
    }
  }
  function open(p: Pick) {
    if (connected)
      reportDiagnostic({
        event: "ui.open",
        operationId: p.operationId,
        action: "start",
        revision: p.revision,
      });
    setActive(p.id);
    setBoxStep("boxes");
    setBoxContentsId(undefined);
    setQuery("");
    setCategory("Todas");
  }
  function edit(p: Product, scanned = false) {
    if (!pick?.boxes?.some((b) => b.status === "open")) {
      setError("Abra uma caixa antes de separar os produtos.");
      return;
    }
    const closed = pick.boxes
      .filter((b) => b.status === "closed")
      .reduce((sum, b) => sum + (b.items[p.id] || 0), 0);
    const current = pick.boxes.find((b) => b.status === "open")?.items[p.id];
    setQty(String(current ?? Math.max(0, p.requested - closed)));
    setShortage(false);
    setFromScanner(scanned);
    setEditing(p);
  }
  const filteredPicks = (state?.picks || [])
    .filter(
      (p) =>
        p.status === listTab &&
        (!supplies.length || supplies.includes(p.category)) &&
        (!locations.length || locations.includes(p.store)) &&
        (!fromDate || new Date(p.createdAt).toLocaleDateString("en-CA") >= fromDate) &&
        (!toDate || new Date(p.createdAt).toLocaleDateString("en-CA") <= toDate) &&
        `${p.store} ${p.machine} ${p.id}`.toLowerCase().includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        (sort ? 1 : -1) *
        (listTab === "separated"
          ? new Date(a.finishedAt || a.createdAt).getTime() -
            new Date(b.finishedAt || b.createdAt).getTime()
          : a.createdAt.localeCompare(b.createdAt)),
    );
  const items = (pick?.products || [])
    .filter(
      (p) =>
        (!pick?.entries[p.id] || pick.entries[p.id].confirmed === false) &&
        (category === "Todas" || category === p.category) &&
        `${p.name} ${p.barcodes.join(" ")}`.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort
        ? a.name.localeCompare(b.name, "pt-BR")
        : a.category.localeCompare(b.category, "pt-BR") ||
          b.requested - a.requested ||
          a.name.localeCompare(b.name, "pt-BR"),
    );
  const pending =
    pick?.products.filter((p) => !pick.entries[p.id] || pick.entries[p.id].confirmed === false)
      .length || 0;
  const openBox = pick?.boxes?.find((b) => b.status === "open");
  const showBoxList = pick?.status !== "separated" && (boxStep === "boxes" || !openBox);
  const packing = !!pick && pick.status !== "separated" && !showBoxList;
  const packed = (pick?.products || []).filter((p) => (openBox?.items[p.id] || 0) > 0);
  const visiblePacked = packed.filter(
    (p) =>
      (category === "Todas" || category === p.category) &&
      `${p.name} ${p.barcodes.join(" ")}`.toLowerCase().includes(query.toLowerCase()),
  );
  const contentsBox = pick?.boxes?.find((b) => b.id === boxContentsId && b.status === "closed");
  function enterBox() {
    setBoxStep("products");
    setProductTab("pending");
    setQuery("");
    setCategory("Todas");
  }
  const needsBox =
    pending > 0 ||
    !!pick?.products.some(
      (p) =>
        (pick.entries[p.id]?.quantity || 0) >
        (pick.boxes || []).reduce((sum, b) => sum + (b.items[p.id] || 0), 0),
    );
  const labelBox = pick?.boxes?.find(
    (b) => b.id === labelId && b.status === "closed" && !b.provisional,
  );
  function showLabel(id: string) {
    if (!pick?.boxes?.some((b) => b.id === id && b.status === "closed")) return;
    setReprint(true);
    setLabelId(id);
  }
  const closedEditing = editing
    ? (pick?.boxes || [])
        .filter((b) => b.status === "closed")
        .reduce((sum, b) => sum + (b.items[editing.id] || 0), 0)
    : 0;
  const validQuantity =
    qty !== "" && Number.isSafeInteger(Number(qty)) && Number(qty) >= 0 && !!operator.trim();
  async function saveProduct(withShortage = false) {
    if (!pick || !editing || !validQuantity) return;
    if (
      await run({
        type: "save",
        id: pick.id,
        productId: editing.id,
        quantity: Number(qty),
        by: operator,
        finishProduct: withShortage || Number(qty) + closedEditing >= editing.requested,
      })
    ) {
      setEditing(undefined);
      setShortage(false);
      if (fromScanner && continuousScan) setScanner(true);
    }
  }
  function productRow(p: Product, completed = false) {
    if (!pick) return null;
    const entry = pick.entries[p.id];
    return (
      <article
        key={p.id}
        className="product"
        data-processed={!!entry && entry.confirmed !== false}
        data-locked={pick.status !== "separated" && !openBox}
      >
        <div className="product-image">
          <ProductPhoto product={p} />
        </div>
        <div className="product-info">
          <span className="category">{p.category}</span>
          <h3>{p.name}</h3>
          {pick.status !== "separated" && (!entry || entry.confirmed === false) ? (
            <div className="product-packing-status">
              {!!pick.boxes?.some((b) => b.status === "closed" && (b.items[p.id] || 0) > 0) && (
                <div className="mini-boxes" aria-label="Quantidades em caixas fechadas">
                  {pick.boxes
                    .filter((b) => b.status === "closed" && (b.items[p.id] || 0) > 0)
                    .map((b) => (
                      <span key={b.id} title={b.code}>
                        <Package size={13} />
                        <span>Caixa {String(b.number).padStart(2, "0")}</span>
                        <LockKeyhole size={11} />
                        <strong>{b.items[p.id]} un.</strong>
                      </span>
                    ))}
                </div>
              )}
              {openBox ? (
                <div className="current-product-box">
                  <span className="current-box-name">
                    <Package size={14} />
                    Caixa {String(openBox.number).padStart(2, "0")}
                  </span>
                  {(openBox.items[p.id] || 0) > 0 ? (
                    <>
                      <strong>{openBox.items[p.id]} un.</strong>
                      <span className="current-box-badge">Aberta</span>
                    </>
                  ) : (
                    <span className="current-box-badge">Aguardando itens</span>
                  )}
                </div>
              ) : (
                <p className="waiting-box">Aguardando nova caixa</p>
              )}
              <p className="pending-quantity">
                <strong>Restam {Math.max(0, p.requested - (entry?.quantity || 0))}</strong> unidades
              </p>
            </div>
          ) : (
            <p>Solicitado: {p.requested}</p>
          )}
          {p.weight && <p>Peso esperado: {p.weight}</p>}
          {entry && (
            <>
              {entry.confirmed !== false && (
                <p className="separated-qty">
                  {entry.quantity === 0 ? "Não enviado" : `Separado: ${entry.quantity}`}
                </p>
              )}
              {(entry.confirmed !== false || pick.status === "separated") && (
                <p className="author">Por: {entry.by}</p>
              )}
              {(completed || pick.status === "separated") && (
                <div className="box-code-chips" aria-label="Caixas deste produto">
                  {pick.boxes
                    ?.filter((box) => box.kind !== "beverage" && (box.items[p.id] || 0) > 0)
                    .map((box) => (
                      <button
                        key={box.id}
                        className={box.status === "open" ? "box-code-open" : ""}
                        disabled={box.status === "open"}
                        aria-label={"Reimprimir etiqueta " + box.code}
                        title={
                          box.status === "open"
                            ? "Feche a caixa para emitir a etiqueta"
                            : "Reimprimir etiqueta"
                        }
                        onClick={() => showLabel(box.id)}
                      >
                        <Package size={14} />
                        {box.code}
                        <small>· {box.items[p.id]} un.</small>
                      </button>
                    ))}
                </div>
              )}
            </>
          )}
          {pick.status !== "separated" && (
            <button
              className={entry ? "text-button" : "small-primary"}
              disabled={busy || !openBox}
              onClick={() => edit(p)}
            >
              {entry?.confirmed === false
                ? "Continuar separando"
                : entry
                  ? "Editar quantidade"
                  : "Separar"}
            </button>
          )}
        </div>
        {entry && pick.status !== "separated" && (
          <details
            className="row-options"
            onClick={(event) => {
              if ((event.target as Element).closest("button")) event.currentTarget.open = false;
            }}
          >
            <summary aria-label={`Mais opções de ${p.name}`}>
              <MoreVertical size={18} />
            </summary>
            <div className="operation-menu-list">
              {" "}
              <button
                className="icon remove"
                disabled={
                  busy ||
                  !openBox ||
                  !!pick.boxes?.some((b) => b.status === "closed" && (b.items[p.id] || 0) > 0)
                }
                aria-label={`Desfazer separação de ${p.name}`}
                onClick={() => void run({ type: "remove", id: pick.id, productId: p.id })}
              >
                <Trash2 size={19} /> Desfazer registro
              </button>
            </div>
          </details>
        )}
      </article>
    );
  }
  const differences =
    pick?.products.filter(
      (p) => pick.entries[p.id] && pick.entries[p.id].quantity !== p.requested,
    ) || [];
  if (beveragesOpen && state)
    return (
      <RouteBeverages picks={state.picks} userId={userId} onClose={() => setBeveragesOpen(false)} />
    );
  return (
    <div
      className={`app ${packing ? "packing-workspace" : ""}`}
      aria-busy={!!starting || !!working}
    >
      {starting ? (
        <StartingSeparation store={starting.store} />
      ) : working ? (
        <StartingSeparation
          store={pick?.store || ""}
          title={working}
          message="Aguarde enquanto salvamos esta etapa."
        />
      ) : null}
      {!packing && (
        <header className="top">
          <div className="brand">
            <img src="./youmart-logo.png" alt="Youmart" />
            <span>SEPARAÇÃO</span>
          </div>
          <div className="top-actions">
            {connectionControl}
            {!connected && (
              <span className="connection">
                <i className={online ? "" : "offline"} />
                {online ? "Local" : "Offline"}
              </span>
            )}
            <button
              className="icon"
              aria-label={connected ? "Preferências" : "Configurações do teste"}
              onClick={() => setSettings(true)}
            >
              <Settings2 size={21} />
            </button>
          </div>
        </header>
      )}
      {notice && (
        <div className="action-notice" role="status">
          <Check size={18} />
          {notice}
        </div>
      )}
      {!connected && !packing && <div className="demo">Emulador · nenhuma alteração no VM</div>}
      {connected && pick?.reviewReason && (
        <div className="connection-warning" role="status">
          <strong>Revisão solicitada pela gestão</strong>
          <p>{pick.reviewReason}</p>
        </div>
      )}
      {error && (
        <div role="alert" className="error">
          {error}
          <button onClick={() => setError("")} aria-label="Dispensar aviso">
            <X size={18} />
          </button>
        </div>
      )}
      {!state ? (
        <main>
          <h1>Carregando separações…</h1>
        </main>
      ) : !pick && !merchandiseOpen ? (
        <main className="separation-entry">
          <h1>O que vai separar?</h1>
          <button className="secondary wide" disabled={!state.routeBeveragesAvailable} onClick={() => setBeveragesOpen(true)}>
            <Package /><span><strong>Separação de bebidas</strong><small>Quantidade de packs por rota</small></span><ChevronRight />
          </button>
          <button className="secondary wide" onClick={() => setMerchandiseOpen(true)}>
            <ClipboardList /><span><strong>Separação de mercadorias</strong><small>Locais, caixas e produtos</small></span><ChevronRight />
          </button>
        </main>
      ) : !pick ? (
        <>
          <main>
            <div className="title">
              {connected && <button className="icon" aria-label="Voltar aos tipos de separação" onClick={() => setMerchandiseOpen(false)}><ArrowLeft /></button>}
              <div>
                <p className="eyebrow">OPERAÇÃO DO CD</p>
                <h1>
                  Mercadorias<span>.</span>
                </h1>
              </div>
              <ClipboardList className="title-icon" />
            </div>
            <div className="tools">
              <label className="search">
                <Search size={20} />
                <input
                  aria-label="Buscar picklist"
                  placeholder="Procurar loja ou picklist"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <button
                className={
                  "icon " +
                  (supplies.length || locations.length || fromDate || toDate ? "selected" : "")
                }
                aria-label="Filtrar picklists"
                onClick={() => setFilters(true)}
              >
                <Filter size={21} />
              </button>
              <button
                className="icon"
                aria-label="Alternar ordem das picklists"
                onClick={() => setSort(!sort)}
              >
                <ArrowDownUp size={20} />
              </button>
            </div>
            <nav className="tabs" aria-label="Etapas">
              {(
                [
                  ["pending", "A Separar"],
                  ["in_separation", "Em Separação"],
                  ["separated", "Separados"],
                ] as const
              ).map(([value, label]) => (
                <button
                  className={value === listTab ? "active" : ""}
                  key={value}
                  onClick={() => {
                    setListTab(value);
                    setQuery("");
                  }}
                >
                  {label}
                  <small>{state.picks.filter((p) => p.status === value).length}</small>
                </button>
              ))}
            </nav>
            <div className="picklists">
              {filteredPicks.map((p, index) => (
                <Fragment key={p.id}>
                  {listTab === "separated" &&
                    (index === 0 ||
                      completionDay(p) !== completionDay(filteredPicks[index - 1]!)) && (
                      <h2 className="pick-day-divider">
                        <time dateTime={completionDay(p)}>
                          {completionDay(p).split("-").reverse().join("/")}
                        </time>
                      </h2>
                    )}
                  <article className="pick-card" data-status={p.status}>
                    <div className="card-meta">
                      <span>#{p.id.replace("-demo", "")}</span>
                      <span>{displayDate(p.finishedAt || p.createdAt)}</span>
                    </div>
                    <h2>{p.store}</h2>
                    <p className="machine">{p.machine}</p>
                    <div className="card-tags">
                      <span>
                        <Package size={14} />
                        {p.products.length} itens
                      </span>
                      <span>{p.route}</span>
                    </div>
                    <p className="supply">
                      {p.category} · {p.simulation ? "Simulação" : "Real · VM"}
                    </p>
                    {connected && p.status === "separated" && (
                      <p className="vm-state">
                        {p.simulation
                          ? "Simulação · confirmado no Logística"
                          : p.vmSync?.vmState === "separated"
                            ? "Confirmado no VM"
                            : "Caixas concluídas · aguardando confirmação VM / packs"}
                      </p>
                    )}
                    {p.status === "separated" && !!p.boxes?.length && (
                      <div className="box-code-chips" aria-label="Caixas desta separação">
                        {p.boxes
                          .filter((box) => box.kind !== "beverage")
                          .map((box) => (
                            <button
                              key={box.id}
                              aria-label={"Reimprimir etiqueta " + box.code}
                              onClick={() => {
                                open(p);
                                showLabel(box.id);
                              }}
                            >
                              <Package size={14} />
                              {box.code}
                            </button>
                          ))}
                      </div>
                    )}
                    {p.status === "separated" ? (
                      <button className="report-button" onClick={() => open(p)}>
                        <Check size={18} />
                        Separado · ver relatório
                        <ChevronRight size={16} />
                      </button>
                    ) : (
                      <div className="card-buttons">
                        <button className="secondary" onClick={() => setDetails(p)}>
                          Detalhes
                        </button>
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={async () => {
                            if (p.status === "in_separation" && (!connected || p.ownerId)) {
                              open(p);
                              return;
                            }
                            setStarting(p);
                            try {
                              if (await run({ type: "start", id: p.id })) open(p);
                            } finally {
                              setStarting(undefined);
                            }
                          }}
                        >
                          {p.status === "pending" ? "Separar" : "Continuar"}
                          <ChevronRight size={17} />
                        </button>
                      </div>
                    )}
                  </article>
                </Fragment>
              ))}
              {!filteredPicks.length && (
                <div className="empty">
                  <ClipboardList />
                  <h3>Nenhuma picklist aqui</h3>
                  <p>Confira a busca, o filtro ou a etapa selecionada.</p>
                </div>
              )}
            </div>
          </main>
        </>
      ) : (
        <>
          <div className={`page-bar ${pick.status !== "separated" ? "separating-heading" : ""}`}>
            <div className="packing-brand">
              {packing && <img src="./youmart-logo.png" alt="Youmart" />}
              <button
                className="icon"
                aria-label={
                  !showBoxList && pick.status !== "separated"
                    ? "Voltar às caixas"
                    : "Voltar às picklists"
                }
                onClick={() => {
                  if (!showBoxList && pick.status !== "separated") {
                    setBoxStep("boxes");
                    setQuery("");
                    return;
                  }
                  setActive(undefined);
                  setQuery("");
                  setListTab(pick.status);
                  setCategory("Todas");
                }}
              >
                <ArrowLeft />
              </button>
            </div>
            <h1>{pick.status === "separated" ? "Relatório de separação" : pick.store}</h1>
            {pick.status === "separated" ? (
              <span>#{pick.id.replace("-demo", "")}</span>
            ) : (
              <div className="packing-header-actions">
                {packing && connectionControl}
                <details
                  className="operation-menu"
                  onClick={(event) => {
                    if ((event.target as Element).closest("button"))
                      event.currentTarget.open = false;
                  }}
                >
                  <summary aria-label="Opções da separação">
                    <MoreVertical size={20} />
                  </summary>
                  <div className="operation-menu-list">
                    <button onClick={() => setDetails(pick)}>Detalhes do pedido</button>
                    {!showBoxList && (
                      <button disabled={!openBox} onClick={() => setScanner(true)}>
                        Ler produto
                      </button>
                    )}
                    {!showBoxList && (
                      <button onClick={() => setFilters(true)}>Filtrar produtos</button>
                    )}
                    {!showBoxList && (
                      <button onClick={() => setSort(!sort)}>Alterar ordenação</button>
                    )}
                    <button onClick={() => setSettings(true)}>Preferências</button>
                  </div>
                </details>
              </div>
            )}
          </div>
          <main
            className={`detail ${showBoxList && (needsBox || openBox) ? "compact-box-list" : ""}`}
          >
            {pick.status === "separated" && (
              <div className="store-card">
                <div>
                  <h2>{pick.store}</h2>
                  {pick.machine !== pick.store && <p>{pick.machine}</p>}
                </div>
                <button
                  className="icon"
                  aria-label="Detalhes da picklist"
                  onClick={() => setDetails(pick)}
                >
                  <ClipboardList size={22} />
                </button>
              </div>
            )}
            {pick.status !== "separated" ? (
              showBoxList ? (
                <StoreBoxes
                  pick={pick}
                  pending={pending}
                  needsBox={needsBox}
                  busy={busy}
                  onSelect={enterBox}
                  onLabel={showLabel}
                  onContents={setBoxContentsId}
                  onCreate={() =>
                    void (async () => {
                      if (await run({ type: "open-box", id: pick.id })) enterBox();
                    })()
                  }
                />
              ) : (
                <>
                  <div className="packing-toolbar">
                    <div className="box-focus">
                      <strong>
                        Caixa {String(openBox?.number).padStart(2, "0")} · {openBox?.code}
                      </strong>
                    </div>
                    <div className="tools packing-search">
                      <label className="search">
                        <Search size={19} />
                        <input
                          aria-label="Buscar produto"
                          placeholder="Procurar produto"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                        />
                      </label>
                      <button
                        className="icon barcode-action"
                        aria-label="Ler código de barras"
                        disabled={!openBox}
                        onClick={() => setScanner(true)}
                      >
                        <Barcode />
                      </button>
                    </div>
                    <nav className="packing-tabs" role="tablist" aria-label="Produtos da caixa">
                      <button
                        role="tab"
                        aria-selected={productTab === "pending"}
                        onClick={() => setProductTab("pending")}
                      >
                        A separar <small>{pending}</small>
                      </button>
                      <button
                        role="tab"
                        aria-selected={productTab === "packed"}
                        onClick={() => setProductTab("packed")}
                      >
                        Separados nesta caixa <small>{packed.length}</small>
                      </button>
                    </nav>
                  </div>
                </>
              )
            ) : (
              <div className="finished-banner">
                <Check size={20} />
                <div>
                  <strong>
                    {connected && pick.vmSync?.vmState !== "separated"
                      ? "Caixas concluídas · confirmação pendente"
                      : "Separação finalizada"}
                  </strong>
                  <span>
                    {displayDate(pick.finishedAt!)} ·{" "}
                    {pick.products.reduce((s, p) => s + pick.entries[p.id]!.quantity, 0)} unidades
                  </span>
                </div>
              </div>
            )}
            {!showBoxList && (
              <div className="products">
                {pick.status === "separated" && (
                  <div className="box-list">
                    {pick.boxes?.map((b) => (
                      <button
                        key={b.id}
                        className="box-chip closed"
                        onClick={() => showLabel(b.id)}
                      >
                        <Package size={20} />
                        <strong>{b.code}</strong>
                        <Check size={16} />
                      </button>
                    ))}
                  </div>
                )}
                {(pick.status === "separated"
                  ? pick.products
                  : productTab === "pending"
                    ? items
                    : []
                ).map((p) => productRow(p))}
                {packing &&
                  productTab === "packed" &&
                  visiblePacked.map((p) => (
                    <article className="product packed-product" key={p.id} data-processed="true">
                      <ProductPhoto product={p} />
                      <div className="product-info">
                        <h3>{p.name}</h3>
                        <p className="separated-qty">{openBox!.items[p.id]} un. nesta caixa</p>
                        <button className="text-button" disabled={busy} onClick={() => edit(p)}>
                          Editar quantidade
                        </button>
                      </div>
                      <Check size={20} />
                    </article>
                  ))}
                {packing && !(productTab === "pending" ? items : visiblePacked).length && (
                  <div className="empty">
                    <Check />
                    <h3>
                      {query || category !== "Todas"
                        ? "Nenhum produto encontrado"
                        : productTab === "packed"
                          ? "Nenhum produto nesta caixa"
                          : pending === 0
                            ? "Todos os produtos separados"
                            : "Nenhum produto nesta lista"}
                    </h3>
                    <p>
                      {query || category !== "Todas"
                        ? "Confira a busca e os filtros."
                        : productTab === "packed"
                          ? "Os produtos adicionados aparecem aqui."
                          : pending === 0
                            ? "Confira a aba Separados nesta caixa e feche a caixa."
                            : "Confira os filtros."}
                    </p>
                  </div>
                )}
              </div>
            )}
          </main>
          {pick.status !== "separated" && (!showBoxList || (!needsBox && !openBox)) && (
            <footer className="bottom">
              <button
                className="primary"
                disabled={busy || (showBoxList && (needsBox || !!openBox))}
                onClick={() => (showBoxList ? setConfirm(true) : setCloseBox(true))}
              >
                {showBoxList ? "Finalizar separação" : "Fechar caixa"}
                <Check size={19} />
              </button>
            </footer>
          )}
        </>
      )}
      {contentsBox && pick && (
        <Sheet
          title={`Caixa ${String(contentsBox.number).padStart(2, "0")} · Fechada`}
          close={() => setBoxContentsId(undefined)}
        >
          <p className="hint">{contentsBox.code} · Conteúdo protegido após o fechamento.</p>
          <div className="details-list">
            {Object.entries(contentsBox.items)
              .filter(([, q]) => q > 0)
              .map(([id, q]) => (
                <div key={id}>
                  <span>{pick.products.find((p) => p.id === id)?.name || id}</span>
                  <strong>{q} un.</strong>
                </div>
              ))}
          </div>
          <button
            className="primary wide"
            onClick={() => {
              setBoxContentsId(undefined);
              showLabel(contentsBox.id);
            }}
          >
            <Tag size={18} />
            Ver etiqueta
          </button>
        </Sheet>
      )}
      {closeBox && pick && openBox && (
        <Sheet
          title={"Fechar caixa " + String(openBox.number).padStart(2, "0")}
          close={() => setCloseBox(false)}
        >
          <h3>{openBox.code}</h3>
          <div className="details-list">
            {Object.entries(openBox.items).map(([id, q]) => (
              <div key={id}>
                <span>{pick.products.find((p) => p.id === id)?.name}</span>
                <strong>{q} un.</strong>
              </div>
            ))}
          </div>
          {pending > 0 && (
            <div className="box-leftovers">
              <strong>
                Ainda {pending === 1 ? "falta 1 produto" : `faltam ${pending} produtos`} nesta
                separação.
              </strong>
            </div>
          )}
          {Object.values(openBox.items).some((q) => q > 0) ? (
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                const id = openBox.id;
                if (await run({ type: "close-box", id: pick.id, by: operator })) {
                  setCloseBox(false);
                  setBoxStep("boxes");
                  setReprint(false);
                  setLabelId(id);
                }
              }}
            >
              Fechar caixa {openBox.code} e gerar etiqueta
            </button>
          ) : (
            <button
              className="secondary wide"
              disabled={busy}
              onClick={async () => {
                if (await run({ type: "discard-box", id: pick.id })) {
                  setCloseBox(false);
                  setBoxStep("boxes");
                }
              }}
            >
              Descartar caixa vazia
            </button>
          )}
        </Sheet>
      )}
      {labelId && pick?.boxes?.some((b) => b.id === labelId && b.provisional) && (
        <Sheet title="Etiqueta aguardando conexão" close={() => setLabelId(undefined)}>
          <p className="hint">
            A caixa está salva neste aparelho. Reconecte para reservar seu código definitivo e
            imprimir a etiqueta.
          </p>
          <button className="secondary wide" onClick={() => setLabelId(undefined)}>
            Continuar separação
          </button>
        </Sheet>
      )}
      {labelBox && pick && (
        <Sheet title="Etiqueta da caixa" close={() => setLabelId(undefined)}>
          <BoxLabel
            box={labelBox}
            store={pick.store}
            operationId={pick.operationId}
            reprint={reprint}
          />
          <p className="hint">
            Conteúdo fechado por {labelBox.closedBy}. O código é mantido em reimpressões.
          </p>
          {!reprint && pick.status !== "separated" && (
            <button
              className="secondary wide"
              onClick={() => {
                setLabelId(undefined);
                setBoxStep("boxes");
              }}
            >
              Voltar às caixas
            </button>
          )}
        </Sheet>
      )}
      {editing && pick && (
        <Sheet
          fullScreen={!shortage}
          title={shortage ? "Registrar falta" : "Separar produto"}
          close={() => {
            setEditing(undefined);
            setShortage(false);
          }}
        >
          <p className="work-context">
            {pick.store} · {openBox?.code}
          </p>
          <ProductPhoto product={editing} />
          <h3 className="edit-name">{editing.name}</h3>
          {shortage ? (
            <>
              <p className="hint">
                Encerrar a separação deste produto com falta? O que já foi colocado nas caixas será
                mantido.
              </p>
              <button
                className="primary"
                disabled={busy || !validQuantity}
                onClick={() => void saveProduct(true)}
              >
                Confirmar falta
              </button>
              <button className="secondary wide" disabled={busy} onClick={() => setShortage(false)}>
                Voltar para separação
              </button>
            </>
          ) : (
            <>
              <div className="quantity-context">
                <div>
                  <span>Solicitado</span>
                  <strong>{editing.requested} un.</strong>
                </div>
                <div>
                  <span>Em caixas fechadas</span>
                  <strong>{closedEditing} un.</strong>
                </div>
              </div>
              <label className="field">
                Nesta caixa · {openBox?.code}
                <div className="counter">
                  <button
                    aria-label="Diminuir quantidade"
                    disabled={busy || Number(qty) <= 0}
                    onClick={() => setQty(String(Math.max(0, Number(qty) - 1)))}
                  >
                    <Minus />
                  </button>
                  <input
                    aria-label="Quantidade nesta caixa"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                  />
                  <button
                    aria-label="Aumentar quantidade"
                    disabled={busy}
                    onClick={() => setQty(String(Number(qty) + 1))}
                  >
                    <Plus />
                  </button>
                </div>
              </label>
              <p className="quantity-after">
                Após salvar, faltará:{" "}
                <strong>
                  {Math.max(0, editing.requested - closedEditing - (Number(qty) || 0))} un.
                </strong>
              </p>
              {Number(qty) + closedEditing > editing.requested && (
                <p className="difference">
                  Quantidade acima do solicitado. O saldo do CD será validado antes de salvar.
                </p>
              )}
              <button
                className="primary"
                disabled={busy || !validQuantity}
                onClick={() => void saveProduct()}
              >
                Salvar na caixa
                <Check size={18} />
              </button>
              {Number(qty) + closedEditing < editing.requested && (
                <details className="task-extra">
                  <summary>Mais opções deste produto</summary>
                  <button
                    className="register-shortage"
                    disabled={busy || !validQuantity}
                    onClick={() => setShortage(true)}
                  >
                    <AlertTriangle size={15} />
                    Registrar falta
                  </button>
                </details>
              )}
            </>
          )}
        </Sheet>
      )}
      {confirm && pick && (
        <Sheet title="Finalizar separação" close={() => setConfirm(false)}>
          <div className="finish-icon">
            <AlertTriangle />
          </div>
          <h3>
            Picklist #{pick.id.replace("-demo", "")} · {pick.products.length} itens
          </h3>
          <p>
            Concluir a separação de <strong>{pick.store}</strong>?
          </p>
          <p className="hint">
            A loja ficará pronta para coleta após a confirmação. Correções posteriores exigem
            revisão da gestão.
          </p>
          {differences.length > 0 && (
            <div className="differences">
              <strong>Diferenças registradas</strong>
              {differences.map((p) => (
                <p key={p.id}>
                  {p.name}
                  <span>
                    {pick.entries[p.id].quantity} de {p.requested}
                  </span>
                </p>
              ))}
            </div>
          )}
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              if (await run({ type: "finish", id: pick.id })) {
                setConfirm(false);
                setActive(undefined);
                setListTab("separated");
                setQuery("");
              }
            }}
          >
            Concluir separação de {pick.store}
          </button>
          <button className="secondary wide" onClick={() => setConfirm(false)}>
            Voltar
          </button>
        </Sheet>
      )}
      {details && (
        <Sheet title="Detalhes da picklist" close={() => setDetails(undefined)}>
          <h3>{details.store}</h3>
          <p className="hint">
            {details.machine} · {details.route}
          </p>
          <p>
            #{details.id.replace("-demo", "")} · {details.category}
          </p>
          <div className="details-list">
            {details.products.map((p) => (
              <div key={p.id}>
                <span>{p.name}</span>
                <strong>{p.requested} un.</strong>
              </div>
            ))}
          </div>
          <p className="hint">
            {connected
              ? "Demanda do VM. O planejamento original fica preservado."
              : "Copia local para teste. Nenhuma alteracao no VM."}
          </p>
        </Sheet>
      )}
      {filters && (
        <Sheet
          title={pick ? "Filtrar produtos" : "Filtrar picklists"}
          close={() => setFilters(false)}
        >
          {pick ? (
            <label className="field">
              Categoria do produto
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {["Todas", ...new Set(pick.products.map((p) => p.category))].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <fieldset className="filter-group">
                <legend>Período</legend>
                <div className="date-range">
                  <label>
                    De
                    <input
                      aria-label="Data inicial"
                      type="date"
                      max={toDate || undefined}
                      value={fromDate}
                      onChange={(e) => setFromDate(e.target.value)}
                    />
                  </label>
                  <label>
                    Até
                    <input
                      aria-label="Data final"
                      type="date"
                      min={fromDate || undefined}
                      value={toDate}
                      onChange={(e) => setToDate(e.target.value)}
                    />
                  </label>
                </div>
              </fieldset>
              <fieldset className="filter-group">
                <legend>Categoria de abastecimento</legend>
                <div className="filter-chips">
                  {[
                    ...new Set([
                      "Pick list de mercearia geral",
                      "Pick lists de bebidas, congelados, ovos e carvão",
                      "Cafe regional",
                      "Pick list de pães",
                      ...(state?.picks.map((p) => p.category) || []),
                    ]),
                  ].map((value) => (
                    <button
                      key={value}
                      aria-pressed={supplies.includes(value)}
                      onClick={() =>
                        setSupplies((xs) =>
                          xs.includes(value) ? xs.filter((x) => x !== value) : [...xs, value],
                        )
                      }
                    >
                      {supplies.includes(value) && <Check size={14} />} {value}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="filter-group">
                <legend>Localização</legend>
                <div className="filter-chips">
                  {[...new Set(state?.picks.map((p) => p.store))].map((value) => (
                    <button
                      key={value}
                      aria-pressed={locations.includes(value)}
                      onClick={() =>
                        setLocations((xs) =>
                          xs.includes(value) ? xs.filter((x) => x !== value) : [...xs, value],
                        )
                      }
                    >
                      {locations.includes(value) && <Check size={14} />} {value}
                    </button>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          <button className="primary" onClick={() => setFilters(false)}>
            Aplicar filtro
          </button>
          <button
            className="secondary wide"
            onClick={() => {
              setCategory("Todas");
              setSupplies([]);
              setLocations([]);
              setFromDate("");
              setToDate("");
            }}
          >
            Limpar filtros
          </button>
        </Sheet>
      )}
      {scanner && pick && (
        <Scanner
          close={() => setScanner(false)}
          found={(code) => {
            const product = pick.products.find((p) => p.barcodes.includes(code) || p.id === code);
            setScanner(false);
            if (product) edit(product, true);
            else setError("Código não encontrado nesta picklist.");
          }}
        />
      )}
      {settings && (
        <Sheet
          title={connected ? "Preferências" : "Configurações do teste"}
          close={() => setSettings(false)}
        >
          <label className="scan-setting">
            <input
              type="checkbox"
              checked={continuousScan}
              onChange={(e) => {
                setContinuousScan(e.target.checked);
                localStorage.setItem("youmart-continuous-scan", String(e.target.checked));
              }}
            />
            <span>
              <strong>Leitura contínua</strong>
              <small>Depois de escanear e salvar, voltar ao leitor automaticamente.</small>
            </span>
          </label>
          <label className="field">
            Nome do operador
            <input
              value={operator}
              disabled={connected}
              onChange={(e) => {
                setOperator(e.target.value);
                localStorage.setItem("youmart-stock-operator", e.target.value);
              }}
            />
          </label>
          {connected ? (
            <p className="hint">Responsável: {userName}. Cada caixa registra seu usuário.</p>
          ) : (
            <button
              className="secondary wide"
              onClick={() => {
                setSettings(false);
                setReset(true);
              }}
            >
              Reiniciar dados do emulador
            </button>
          )}
        </Sheet>
      )}
      {reset && (
        <Sheet title="Reiniciar teste?" close={() => setReset(false)}>
          <p>
            Os registros deste emulador serão apagados. O PWA antigo e os dados do VM serão
            preservados.
          </p>
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              if (await run("reset")) {
                setReset(false);
                setActive(undefined);
                setListTab("pending");
                setQuery("");
                setSupplies([]);
                setLocations([]);
                setFromDate("");
                setToDate("");
              }
            }}
          >
            Reiniciar teste
          </button>
        </Sheet>
      )}
    </div>
  );
}
