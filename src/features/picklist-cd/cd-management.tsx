import { useCallback, useEffect, useState, useRef } from "react";
import {
  Boxes,
  Package,
  RefreshCw,
  Truck,
  UserRound,
  X,
  Check,
  Printer,
  MapPin,
  ClipboardCheck,
  Info,
  MoreVertical,
  ArrowLeft,
  ChevronRight,
} from "lucide-react";
import { cdCall as call } from "./cd-api";
import OperationInspector from "./operation-inspector";
import { ManagementAdjustment } from "./management-adjustment";
import { OccurrenceForm } from "./occurrences";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { listarOcorrencias } from "@/lib/occurrences.functions";
import { occurrenceLabels, type Occurrence } from "@/lib/occurrences-contract";
import { DeliveryEvidence } from "@/features/locations/delivery-evidence";
import { RouteAssignment } from "@/features/routes/route-assignment";
import { RoutePicklistsDialog } from "@/features/routes/route-picklists-dialog";
import {
  operationStatus as status,
  needsAttention as operationNeedsAttention,
  syncDescription,
  type Operation,
  countLocations,
  merchandiseCounts,
  type MerchandiseCounts,
  pendingSupplyAge,
  progress,
  inMerchandiseHistory,
  activeMerchandiseOperation,
} from "./management-model";
import "./cd-management.css";
import { wrongRouteBoxes } from "./route-alerts";
import { openStockHistory } from "@/features/operational-errors/history-navigation";
import { externalVmLabel } from "@/lib/cd/vm-lifecycle";
import {
  MerchandiseHistoryList,
  MerchandiseHistoryDetails,
  historyDay,
} from "./merchandise-history";

type Plan = {
  lineId: string;
  via: "box" | "pack";
  unitsPerPack: number;
  count: number;
  ready: boolean;
  responsible: string;
  remember?: boolean;
};
type ModalPage =
  | "adjust"
  | "supply"
  | "summary"
  | "products"
  | "boxes"
  | "shortages"
  | "history"
  | "route"
  | "info"
  | "sync"
  | "occurrence"
  | "issues"
  | "pool"
  | "check"
  | "evidence";
const modalTitles: Record<ModalPage, string> = {
  adjust: "Corrigir etapa / rota",
  supply: "Abastecer loja pelo VM",
  summary: "Resumo",
  products: "Produtos",
  boxes: "Caixas e etiquetas",
  shortages: "Produtos com falta",
  history: "Histórico",
  route: "Reprogramar rota",
  info: "Informações",
  sync: "Sincronização VM",
  occurrence: "Registrar ocorrência",
  issues: "Ocorrências em acompanhamento",
  pool: "Devolver ao pool",
  check: "Conferência dos produtos",
  evidence: "Conferência do motorista",
};
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
type View = "separacao" | "transporte" | "abastecimento" | "historico";
const OPEN_STAGES: Record<View, string[]> = {
  separacao: ["separacao", "estoque_pronto", "coletado", "retornado_cd"],
  transporte: ["coletado", "transito"],
  abastecimento: ["entregue", "conferindo"],
  historico: [],
};
function cardCreatedAt(o: Operation) {
  if (!o.criado_em) return o.data_rota.split("-").reverse().join("/");
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Manaus",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(o.criado_em));
}
export default function CDManagement({
  view = "separacao",
  onCounts,
  onReady,
  onLoadError,
  active = true,
}: {
  view?: View;
  onCounts?: ((counts: MerchandiseCounts) => void) | undefined;
  onReady?: ((view: string) => void) | undefined;
  onLoadError?: ((message: string) => void) | undefined;
  active?: boolean | undefined;
}) {
  const loaded = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [initialReady, setInitialReady] = useState(false);
  const [routePicklistsOpen, setRoutePicklistsOpen] = useState(false);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const needsAttention = (operation: Operation) =>
    operationNeedsAttention(operation) || wrongRouteBoxes(occurrences, operation.id).length > 0;
  const [operations, setOperations] = useState<Operation[]>([]),
    [device, setDevice] = useState(""),
    [date, setDate] = useState(() => (view === "historico" ? "" : today())),
    [query, setQuery] = useState(""),
    [attention, setAttention] = useState(false),
    [route, setRoute] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [printerOpen, setPrinterOpen] = useState(false),
    [printers, setPrinters] = useState<
      Array<{
        id: string;
        nome: string;
        codigo_pareamento: string | null;
        ativa: boolean;
        ultimo_contato: string | null;
      }>
    >([]),
    [pairCode, setPairCode] = useState(""),
    [printerName, setPrinterName] = useState("Emissor CD");
  const [selected, setSelected] = useState<string | null>(null),
    [plan, setPlan] = useState<Plan[]>([]),
    [onlyBeverages, setOnlyBeverages] = useState(false),
    [storeCounts, setStoreCounts] = useState<Record<string, number>>({});
  const [modalPage, setModalPage] = useState<ModalPage>("summary"),
    [menuOpen, setMenuOpen] = useState(false),
    [notice, setNotice] = useState("");
  const [poolReason, setPoolReason] = useState("");
  const dialogRef = useRef<HTMLElement>(null),
    pageHeading = useRef<HTMLHeadingElement>(null),
    modalTrigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!selected) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      modalTrigger.current?.focus();
    };
  }, [selected]);
  function go(page: ModalPage) {
    if (!busy) {
      setModalPage(page);
      setMenuOpen(false);
    }
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!selected) return;
    dialogRef.current?.scrollTo({ top: 0 });
    pageHeading.current?.focus();
  }, [selected, modalPage]);
  useEffect(() => {
    if (!selected) return;
    const handle = (event: KeyboardEvent) => {
      if (menuOpen) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (!busy) {
          if (modalPage !== "summary") setModalPage("summary");
          else setSelected(null);
        }
      }
      if (event.key === "Tab") {
        const nodes = [
          ...(dialogRef.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,iframe,[tabindex="0"]',
          ) || []),
        ].filter((el) => el.getClientRects().length);
        const first = nodes[0],
          last = nodes.at(-1);
        if (!first) return;
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            !nodes.includes(document.activeElement as HTMLElement))
        ) {
          event.preventDefault();
          last?.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            !nodes.includes(document.activeElement as HTMLElement))
        ) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [selected, modalPage, busy, menuOpen]);
  const load = useCallback(async () => {
    const [data, registered, issues] = await Promise.all([
      call("operations"),
      call("devices"),
      listarOcorrencias(),
    ]);
    if (!mounted.current) return;
    setOperations(data.operations);
    setOccurrences(
      issues.occurrences.filter(
        (r) =>
          !["resolvida", "recusada"].includes(r.status) &&
          !(
            r.tipo === "divergencia" &&
            r.dados.origem === "App Abastecimento" &&
            data.operations.some(
              (o: Operation) =>
                o.id === r.operacao_id && o.etapa === "abastecido" && o.divergencias_estoque?.total,
            )
          ),
      ),
    );
    onCounts?.({
      ...merchandiseCounts(data.operations, view === "historico" ? today() : date),
      alertasRotaErrada: merchandiseCounts(
        data.operations.filter(
          (o: Operation) => wrongRouteBoxes(issues.occurrences, o.id).length > 0,
        ),
        view === "historico" ? today() : date,
      ),
      historico: countLocations(data.operations.filter(inMerchandiseHistory)),
      ocorrencias: issues.occurrences.filter((r) => !["resolvida", "recusada"].includes(r.status))
        .length,
    });
    setDevice(
      (old) => old || registered.devices.find((d: { ativo: boolean }) => d.ativo)?.id || "",
    );
    loaded.current = true;
    setInitialReady(true);
    onReady?.(view);
  }, [date, onCounts, onReady, view]);
  useEffect(() => {
    let stopped = false;
    const update = () => {
      if (!active && loaded.current) return;
      void load().catch((e) => {
        if (!stopped) {
          setError(e.message);
          if (!loaded.current) onLoadError?.(e.message);
        }
      });
    };
    void update();
    const timer = setInterval(update, 10000);
    window.addEventListener("focus", update);
    window.addEventListener("youmart-departure-updated", update);
    window.addEventListener("youmart-stock-divergences-updated", update);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("youmart-departure-updated", update);
      window.removeEventListener("youmart-stock-divergences-updated", update);
    };
  }, [load, active, onLoadError]);
  const operation = operations.find((o) => o.id === selected);
  const readOnly = view === "historico" || !!(operation && externalVmLabel(operation));
  async function act(work: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function loadPrinters() {
    const data = await call("printers");
    setPrinters(data.printers);
  }
  async function openPrinters() {
    setPrinterOpen(true);
    setError("");
    try {
      await loadPrinters();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function command(o: Operation, action: string, extra: Record<string, unknown> = {}) {
    return call("command", {
      operationId: o.id,
      commandId: crypto.randomUUID(),
      revision: o.revisao,
      action,
      ...extra,
    });
  }
  function open(o: Operation) {
    modalTrigger.current = document.activeElement as HTMLElement;
    setSelected(o.id);
    setModalPage("summary");
    setPoolReason("");
    setMenuOpen(false);
    setNotice("");
    setError("");
    setOnlyBeverages(false);
    const p = o.dados;
    setStoreCounts(
      Object.fromEntries([
        ...p.products.map((x) => [
          x.id,
          p.storeCheck?.entries[x.id] ?? p.entries[x.id]?.quantity ?? 0,
        ]),
        ...(p.packs || []).map((x) => [x.lineId, p.storeCheck?.entries[x.lineId] ?? x.quantity]),
      ]),
    );
    setPlan([
      ...p.products.map((x) => ({
        lineId: x.id,
        via: "box" as const,
        unitsPerPack: x.packSize || 1,
        count: Math.ceil(x.requested / (x.packSize || 1)),
        ready: false,
        responsible: "",
      })),
      ...(p.packs || []).map((x) => ({
        lineId: x.lineId,
        via: "pack" as const,
        unitsPerPack: x.unitsPerPack,
        count: x.count,
        ready: x.ready,
        responsible: x.responsible,
      })),
    ]);
  }
  const visible = operations
    .filter(
      (o) =>
        (view === "historico"
          ? inMerchandiseHistory(o) && (!date || historyDay(o) === date)
          : activeMerchandiseOperation(o, date) &&
            (o.data_rota === date || OPEN_STAGES[view].includes(o.etapa))) &&
        (!attention || needsAttention(o)) &&
        (!route || o.rota === route) &&
        o.dados.store.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    )
    .sort((a, b) => status(a).rank - status(b).rank || a.dados.store.localeCompare(b.dados.store));
  const routes = [
    ...new Set(
      operations
        .filter((o) =>
          view === "historico"
            ? inMerchandiseHistory(o)
            : activeMerchandiseOperation(o, date) &&
              (o.data_rota === date || OPEN_STAGES[view].includes(o.etapa)),
        )
        .map((o) => o.rota)
        .filter(Boolean),
    ),
  ];
  const columns =
    view === "historico"
      ? [
          {
            name: "Aplicados nas lojas",
            icon: Check,
            rows: visible.filter((o) => o.vm_estado?.status === "applied"),
          },
          {
            name: "Cancelados",
            icon: X,
            rows: visible.filter((o) => o.vm_estado?.status === "cancelled"),
          },
        ]
      : view === "separacao"
        ? [
            {
              name: "Separação",
              icon: Boxes,
              rows: visible.filter((o) => o.liberada && o.etapa === "separacao"),
            },
            {
              name: "Aguardando caminhão",
              icon: Package,
              rows: visible.filter((o) => ["estoque_pronto", "coletado"].includes(o.etapa)),
            },
            ...(visible.some((o) => o.etapa === "retornado_cd")
              ? [
                  {
                    name: "Retornados ao CD",
                    icon: Package,
                    rows: visible.filter((o) => o.etapa === "retornado_cd"),
                  },
                ]
              : []),
          ]
        : view === "transporte"
          ? [
              {
                name: "No caminhão",
                icon: Truck,
                rows: visible.filter((o) => ["coletado", "transito"].includes(o.etapa)),
              },
              {
                name: "Mercadoria entregue",
                icon: MapPin,
                rows: visible.filter((o) => o.etapa === "entregue"),
              },
            ]
          : [
              {
                name: "Conferência da loja",
                icon: ClipboardCheck,
                rows: visible.filter((o) => ["entregue", "conferindo"].includes(o.etapa)),
              },
              {
                name: "Abastecimento concluído",
                icon: Check,
                rows: visible.filter((o) => o.etapa === "abastecido"),
              },
            ];
  if (!initialReady)
    return (
      <div role="status" className="rounded-2xl border p-8 text-center text-muted-foreground">
        {error || "Carregando operação do CD…"}
      </div>
    );
  return (
    <section className="cd-live">
      <header className="cd-heading">
        <div>
          <span>OPERAÇÃO DO CD</span>
          <h1>
            {view === "separacao"
              ? "Gestão da separação"
              : view === "transporte"
                ? "Transporte de mercadoria"
                : view === "historico"
                  ? "Histórico de Mercadoria"
                  : "Abastecimento"}
          </h1>
        </div>
        {view === "separacao" && (
          <div className="cd-heading-actions">
            <button onClick={() => void openPrinters()}>
              <Printer size={16} /> Emissores
            </button>
            <button onClick={() => setRoutePicklistsOpen(true)}>
              <Truck size={16} /> Picklist de rota
            </button>
          </div>
        )}
      </header>
      <RoutePicklistsDialog open={routePicklistsOpen} onClose={() => setRoutePicklistsOpen(false)} initialDate={date || today()} />
      <div className="cd-toolbar">
        <input
          type="date"
          aria-label={view === "historico" ? "Data de identificação no Logística" : "Data da rota"}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        {view === "historico" && <button onClick={() => setDate("")}>Todas as datas</button>}
        <select aria-label="Rota" value={route} onChange={(e) => setRoute(e.target.value)}>
          <option value="">Todas as rotas</option>
          {routes.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <input
          aria-label="Buscar loja"
          placeholder="Buscar loja"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button disabled={busy} onClick={() => void act(load)} aria-label="Atualizar">
          <RefreshCw size={16} />
        </button>
      </div>
      <div className="cd-navigation cd-navigation-summary">
        {view !== "historico" && (
          <button aria-pressed={attention} onClick={() => setAttention((v) => !v)}>
            Precisam de atenção ({operations.filter(needsAttention).length})
          </button>
        )}
        <span>
          {countLocations(visible)} locais · {visible.length} pedidos
        </span>
      </div>
      {view === "historico" && (
        <p className="cd-notice">
          Pedidos acompanhados pelo Logística com aplicação ou cancelamento confirmado no VM. A data
          exibida é quando identificamos esse estado; não é a data exata da ação no VM. Abra o
          pedido para consultar seus produtos e registros.
        </p>
      )}
      {view === "separacao" && !device && (
        <p className="cd-notice">
          O primeiro operador precisa entrar no PWA e ativar o aparelho com o QR do VMstock para
          sincronizar a separação.
        </p>
      )}
      {error && (
        <p role="alert" className="cd-error">
          {error}
        </p>
      )}
      {view === "transporte" && (
        <p className="cd-notice">
          Amarelo indica coleta em andamento, laranja indica mercadoria em trânsito e verde confirma
          a entrega à loja.
        </p>
      )}
      {view === "abastecimento" && (
        <p className="cd-notice">
          A entrega aguarda o repositor, passa pela conferência dos produtos e termina com o
          abastecimento concluído.
        </p>
      )}
      {view === "historico" ? (
        <MerchandiseHistoryList
          operations={visible}
          onOpen={open}
          onReset={() => {
            setDate("");
            setRoute("");
            setQuery("");
          }}
        />
      ) : (
        <div className="cd-columns">
          {columns.map((col) => (
            <section className="cd-column" key={col.name}>
              <header>
                <col.icon size={18} />
                <h2>{col.name}</h2>
                <span
                  className={
                    col.rows.some((o) => wrongRouteBoxes(occurrences, o.id).length)
                      ? "cd-urgent-count"
                      : ""
                  }
                  title={
                    col.rows.some((o) => wrongRouteBoxes(occurrences, o.id).length)
                      ? "Há caixa em rota errada nesta coluna"
                      : "Locais distintos"
                  }
                >
                  ({countLocations(col.rows)})
                </span>
              </header>
              <div className="cd-column-body">
                {col.rows.map((o) => {
                  const s =
                    o.etapa === "coletado"
                      ? { label: "Coleta em andamento", rank: 3, tone: "collecting" }
                      : view === "separacao" && o.etapa === "estoque_pronto"
                        ? { label: "Aguardando caminhão", rank: 2, tone: "ready" }
                        : view === "transporte" && o.etapa === "estoque_pronto"
                          ? { label: "Aguardando motorista", rank: 2, tone: "collecting" }
                          : view === "abastecimento" && o.etapa === "entregue"
                            ? { label: "Aguardando repositor", rank: 5, tone: "collecting" }
                            : view === "abastecimento" && o.etapa === "conferindo"
                              ? { label: "Em conferência", rank: 6, tone: "transit" }
                              : status(o);
                  const misplaced = wrongRouteBoxes(occurrences, o.id);
                  const boxes = o.dados.boxes?.filter((b) => b.status === "closed" && b.kind!=="beverage").length || 0;
                  const packs = (o.dados.packs || []).reduce((n, p) => n + p.count, 0)+(o.dados.boxes||[]).filter(b=>b.kind==="beverage").reduce((n,b)=>n+Math.floor(Object.values(b.items).reduce((s,q)=>s+q,0)/Math.max(1,b.unitsPerPack||1)),0);
                  const supplyAge = view === "abastecimento" ? pendingSupplyAge(o, today()) : null;
                  return (
                    <div key={o.id} className="relative">
                      <button
                        style={{ width: "100%" }}
                        className={`cd-card cd-card-${s.tone} ${externalVmLabel(o) ? "cd-card-vm-external" : ""} ${misplaced.length ? "cd-card-route-alert" : ""} ${o.recuperacao_caixa ? "cd-card-recovery" : ""}`}
                        key={o.id}
                        onClick={() => {
                          open(o);
                          if (o.designar_nova_rota) setModalPage("route");
                        }}
                      >
                        <div className="cd-card-status">
                          <i className={s.tone} />
                          {o.recuperacao_caixa ? "Caixa aguardando recoleta" : s.label}
                          <span className="cd-card-tags">
                            {o.simulacao && <span className="cd-simulation-tag">Simulação</span>}
                            <span
                              className={misplaced.length ? "cd-route cd-route-alert" : "cd-route"}
                              title={
                                misplaced.length
                                  ? `Caixas: ${misplaced.join(", ")}. Rota prevista: ${o.rota || "Sem rota"}`
                                  : undefined
                              }
                            >
                              {o.recuperacao_caixa
                                ? o.recuperacao_caixa.codigo
                                : misplaced.length
                                  ? "CAIXA EM ROTA ERRADA"
                                  : o.rota || "Sem rota"}
                            </span>
                          </span>
                        </div>
                        <strong>{o.dados.store}</strong>
                        {o.recuperacao_caixa?.local_encontrado_nome && (
                          <small>Recoletar em {o.recuperacao_caixa.local_encontrado_nome}</small>
                        )}
                        {!o.simulacao && <small>Real · VM</small>}
                        {o.designar_nova_rota && (
                          <span className="cd-reassign-urgent">
                            {o.recuperacao_caixa ? "Reprogramar rota" : "Reprogramar nova rota"}
                          </span>
                        )}
                        {o.abastecimento_app && (
                          <span className="cd-vm-external-badge">
                            {o.abastecimento_app.source === "gestao"
                              ? o.simulacao
                                ? "Abastecida pela gestão · simulação"
                                : "Abastecida pelo VM · gestão"
                              : `App Abastecimento · ${o.abastecimento_app.checked} caixas analisadas`}
                            {o.abastecimento_app.differences
                              ? ` · ${o.abastecimento_app.differences} com diferença`
                              : ""}
                            {o.abastecimento_app.state === "incerto" ? " · VM pendente" : ""}
                          </span>
                        )}
                        {externalVmLabel(o) && (
                          <span className="cd-vm-external-badge">{externalVmLabel(o)}</span>
                        )}
                        {!o.designar_nova_rota &&
                          !externalVmLabel(o) &&
                          view !== "abastecimento" &&
                          o.data_rota < today() &&
                          OPEN_STAGES[view].includes(o.etapa) && (
                            <span className="cd-pending-age">
                              {o.rota_data && o.rota_data >= today()
                                ? `Programada para ${o.rota_data.split("-").reverse().join("/")}`
                                : `Atrasado desde ${(o.rota_data || o.data_rota).split("-").reverse().join("/")}${view === "separacao" && ["separacao", "estoque_pronto"].includes(o.etapa) ? " · Reprogramar rota" : ""}`}
                            </span>
                          )}
                        {supplyAge && (
                          <span
                            className="cd-pending-age"
                            title={`Abastecimento atrasado da operação de ${o.data_rota.split("-").reverse().join("/")}`}
                          >
                            {supplyAge} · Abastecimento atrasado
                          </span>
                        )}
                        {occurrences.some((r) => r.operacao_id === o.id) && (
                          <span className="inline-block rounded-lg bg-amber-100 px-2 py-1 text-xs text-amber-900">
                            ⚠ {occurrences.filter((r) => r.operacao_id === o.id).length}{" "}
                            ocorrência(s) · aguardando resolução
                          </span>
                        )}
                        <div className="cd-card-meta">
                          <span
                            className={misplaced.length ? "cd-urgent-count" : ""}
                            title={
                              misplaced.length
                                ? `${misplaced.length} caixa(s) identificada(s) em rota errada`
                                : undefined
                            }
                          >
                            <Package size={14} />
                            {boxes} caixas
                          </span>
                          <span>{packs} packs</span>
                          <span>Criada em {cardCreatedAt(o)}</span>
                          <small>#{o.vm_id}</small>
                        </div>
                        {o.liberada && (
                          <footer>
                            <UserRound size={13} />
                            {o.dados.ownerName || "Disponível para assumir"}
                            {needsAttention(o) && (
                              <b>
                                {misplaced.length
                                  ? "Revisar caixa em rota errada"
                                  : syncDescription(o)}
                              </b>
                            )}
                          </footer>
                        )}
                      </button>
                      {!!o.divergencias_estoque?.total && (
                        <div
                          className="cd-stock-issue-actions"
                          aria-label={`Divergências de ${o.dados.store}`}
                        >
                          {!!o.divergencias_estoque.extras && (
                            <button
                              className="cd-stock-extra"
                              onClick={() =>
                                openStockHistory({
                                  storeId: String(o.local_id || o.dados.storeId),
                                  storeName: o.dados.store,
                                  simulation: !!o.simulacao,
                                })
                              }
                            >
                              Produto adicionado ({o.divergencias_estoque.extras}) · Tratar
                            </button>
                          )}
                          {!!o.divergencias_estoque.contagem && (
                            <button
                              className="cd-stock-count"
                              onClick={() =>
                                openStockHistory({
                                  storeId: String(o.local_id || o.dados.storeId),
                                  storeName: o.dados.store,
                                  simulation: !!o.simulacao,
                                })
                              }
                            >
                              Diferença de contagem ({o.divergencias_estoque.contagem}) · Tratar
                            </button>
                          )}
                          {!o.divergencias_estoque.pendentes && (
                            <button
                              className="cd-stock-resolved"
                              onClick={() =>
                                openStockHistory({
                                  storeId: String(o.local_id || o.dados.storeId),
                                  storeName: o.dados.store,
                                  simulation: !!o.simulacao,
                                })
                              }
                            >
                              Divergências resolvidas ✓
                            </button>
                          )}
                        </div>
                      )}
                      {!externalVmLabel(o) &&
                        [
                          "estoque_pronto",
                          "coletado",
                          "transito",
                          "entregue",
                          "conferindo",
                        ].includes(o.etapa) && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                className="absolute right-2 top-9 rounded-lg p-2"
                                aria-label={`Mais opções: ${o.dados.store}`}
                              >
                                <MoreVertical size={18} />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onSelect={() => {
                                  open(o);
                                  go("adjust");
                                }}
                              >
                                Voltar / avançar etapa
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() => {
                                  open(o);
                                  go("supply");
                                }}
                              >
                                Abastecer loja pelo VM{o.simulacao ? " · simulação" : ""}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onSelect={() => {
                                  open(o);
                                  go("history");
                                }}
                              >
                                Histórico
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                    </div>
                  );
                })}
                {!col.rows.length && <p className="cd-empty">Nenhuma loja nesta etapa</p>}
              </div>
            </section>
          ))}
        </div>
      )}
      {operation && (
        <div className="cd-overlay">
          <section
            ref={dialogRef}
            className={`cd-dialog ${view === "historico" || (view === "abastecimento" && modalPage === "check") ? "cd-dialog-wide" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={operation.dados.store}
          >
            <header>
              <div>
                <small>
                  Picklist #{operation.vm_id} ·{" "}
                  {operation.simulacao ? "Simulação · sem envio ao VM" : "Real · VM"}
                </small>
                <h2>{operation.dados.store}</h2>
              </div>
              <div className="cd-dialog-tools">
                <button
                  disabled={busy}
                  onClick={() => go("info")}
                  aria-label="Informações da operação"
                >
                  <Info size={18} />
                </button>
                <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
                  <DropdownMenuTrigger asChild>
                    <button disabled={busy} aria-label="Mais opções da mercadoria">
                      <MoreVertical size={18} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="z-[80]"
                    onCloseAutoFocus={(e) => {
                      if (modalPage !== "summary") e.preventDefault();
                    }}
                  >
                    <DropdownMenuItem onSelect={() => go("occurrence")}>
                      Registrar ocorrência
                    </DropdownMenuItem>
                    {view === "separacao" &&
                      !readOnly &&
                      (!operation.rota || operation.rota_local_sessao) &&
                      ["separacao", "estoque_pronto"].includes(operation.etapa) && (
                        <DropdownMenuItem onSelect={() => go("route")}>
                          {operation.rota_local_sessao ? "Reprogramar rota" : "Adicionar à rota"}
                        </DropdownMenuItem>
                      )}
                    <DropdownMenuItem onSelect={() => go("history")}>Histórico</DropdownMenuItem>
                    {!readOnly &&
                      ["estoque_pronto", "coletado", "transito", "entregue", "conferindo"].includes(
                        operation.etapa,
                      ) && (
                        <>
                          <DropdownMenuItem onSelect={() => go("adjust")}>
                            Voltar / avançar etapa
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => go("supply")}>
                            Abastecer loja pelo VM{operation.simulacao ? " · simulação" : ""}
                          </DropdownMenuItem>
                        </>
                      )}
                    {operation.etapa === "separacao" && operation.dados.ownerId && (
                      <DropdownMenuItem disabled={!!readOnly} onSelect={() => go("pool")}>
                        Devolver ao pool
                      </DropdownMenuItem>
                    )}
                    {operation.dados.status !== "pending" &&
                      ["separacao", "estoque_pronto"].includes(operation.etapa) && (
                        <DropdownMenuItem onSelect={() => go("sync")}>
                          {operation.simulacao
                            ? "Conferir separação local"
                            : "Conferir sincronização VM"}
                        </DropdownMenuItem>
                      )}
                  </DropdownMenuContent>
                </DropdownMenu>
                <button disabled={busy} onClick={() => setSelected(null)} aria-label="Fechar">
                  <X />
                </button>
              </div>
            </header>
            <p>
              {view === "historico"
                ? operation.vm_estado?.status === "cancelled"
                  ? "Cancelado no VM"
                  : "Aplicado no VM"
                : view === "transporte" && operation.etapa === "estoque_pronto"
                  ? "Aguardando motorista"
                  : view === "abastecimento" && operation.etapa === "entregue"
                    ? "Aguardando repositor"
                    : status(operation).label}{" "}
              · {(operation.rota || "Sem rota").replace(/ · \d{2}\/\d{2}$/, "")} ·{" "}
              {(operation.rota_data || operation.data_rota).split("-").reverse().join("/")}
            </p>
            <div className="cd-modal-page-heading">
              {modalPage !== "summary" && (
                <button disabled={busy} className="cd-modal-back" onClick={() => go("summary")}>
                  <ArrowLeft size={16} /> Voltar
                </button>
              )}
              <h3
                ref={pageHeading}
                tabIndex={-1}
                className={modalPage === "summary" ? "sr-only" : ""}
              >
                {modalTitles[modalPage]}
              </h3>
            </div>
            {notice && (
              <p role="status" className="cd-modal-notice">
                {notice}
              </p>
            )}
            {view !== "historico" && externalVmLabel(operation) && (
              <div className="cd-vm-external-notice" role="status">
                <strong>{externalVmLabel(operation)}</strong>
                <p>
                  O estado foi confirmado no VM antes de concluir o ciclo local. Esta operação está
                  disponível para consulta; produtos, caixas e histórico foram preservados. A
                  entrega física não foi marcada como concluída.
                </p>
              </div>
            )}
            {error && (
              <p className="cd-error" role="alert">
                {error}
              </p>
            )}
            {(modalPage === "adjust" || modalPage === "supply") && (
              <ManagementAdjustment
                key={`${operation.id}-${modalPage}`}
                operation={operation}
                supply={modalPage === "supply"}
                onBusy={setBusy}
                onDone={async (message) => {
                  await load();
                  go("summary");
                  setNotice(message);
                }}
              />
            )}
            {modalPage === "summary" && (
              <>
                {view === "historico" && <MerchandiseHistoryDetails operation={operation} />}
                {operation.abastecimento_app && (
                  <div className="cd-modal-info">
                    <p>
                      <strong>
                        {operation.abastecimento_app.source === "gestao"
                          ? operation.simulacao
                            ? "Abastecida pela gestão · simulação"
                            : "Abastecida pelo VM · gestão"
                          : "App Abastecimento"}
                      </strong>{" "}
                      · {operation.abastecimento_app.by} · {operation.abastecimento_app.checked}{" "}
                      caixas analisadas · {operation.abastecimento_app.differences} com diferença
                    </p>
                    {operation.abastecimento_app.error && (
                      <p role="status">{operation.abastecimento_app.error}</p>
                    )}
                  </div>
                )}
                {view !== "historico" && (
                  <div className="cd-modal-stats">
                    <strong>
                      {operation.dados.boxes?.length || 0}{" "}
                      {operation.dados.boxes?.length === 1 ? "caixa" : "caixas"}
                    </strong>
                    <span>{progress(operation).counted} unidades separadas</span>
                  </div>
                )}
                {view !== "historico" && !!progress(operation).shortages.length && (
                  <button className="cd-modal-alert" onClick={() => go("shortages")}>
                    {progress(operation).shortages.length}{" "}
                    {progress(operation).shortages.length === 1 ? "produto" : "produtos"} com falta{" "}
                    <ChevronRight size={16} />
                  </button>
                )}
                {view !== "historico" && needsAttention(operation) && (
                  <button className="cd-modal-alert" onClick={() => go("sync")}>
                    {syncDescription(operation)} <ChevronRight size={16} />
                  </button>
                )}
                {!!occurrences.filter((r) => r.operacao_id === operation.id).length && (
                  <button className="cd-modal-alert" onClick={() => go("issues")}>
                    {occurrences.filter((r) => r.operacao_id === operation.id).length} ocorrência(s)
                    em acompanhamento <ChevronRight size={16} />
                  </button>
                )}
                {!!operation.divergencias_estoque?.total && (
                  <button
                    className="cd-modal-alert"
                    onClick={() => {
                      setSelected(null);
                      openStockHistory({
                        storeId: String(operation.local_id || operation.dados.storeId),
                        storeName: operation.dados.store,
                        simulation: !!operation.simulacao,
                      });
                    }}
                  >
                    {operation.divergencias_estoque.pendentes
                      ? `${operation.divergencias_estoque.pendentes} divergência(s) · Tratar no Histórico`
                      : "Divergências resolvidas · Ver no Histórico"}
                    <ChevronRight size={16} />
                  </button>
                )}
                <nav className="cd-modal-links" aria-label="Consultar mercadoria">
                  <button onClick={() => go("boxes")}>
                    <span>
                      <Package size={18} /> Caixas e etiquetas
                    </span>
                    <ChevronRight size={18} />
                  </button>
                  <button onClick={() => go("products")}>
                    <span>
                      <Boxes size={18} />{" "}
                      {operation.dados.status === "pending" && !operation.liberada
                        ? "Produtos e plano de envio"
                        : "Ver produtos"}
                    </span>
                    <ChevronRight size={18} />
                  </button>
                  {view === "abastecimento" && (
                    <button onClick={() => go("check")}>
                      <span>
                        <ClipboardCheck size={18} /> Conferência dos produtos
                      </span>
                      <ChevronRight size={18} />
                    </button>
                  )}
                  {view === "transporte" && (
                    <button onClick={() => go("evidence")}>
                      <span>
                        <Truck size={18} /> Conferência do motorista
                      </span>
                      <ChevronRight size={18} />
                    </button>
                  )}
                </nav>
              </>
            )}
            {(modalPage === "info" || modalPage === "sync") && (
              <p className="cd-sync">
                {syncDescription(operation)}
                {operation.dados.vmSync?.error && <strong>{operation.dados.vmSync.error}</strong>}
              </p>
            )}
            {modalPage === "info" && (
              <div className="cd-modal-info">
                {operation.vm_verificacao_indisponivel && (
                  <p>
                    A conferência do estado atual da picklist no VM está indisponível. Nenhuma
                    aplicação ou exclusão foi presumida; o último estado confirmado foi preservado.
                  </p>
                )}
                <dl>
                  {operation.vm_estado && (
                    <>
                      <dt>Conferido no VM</dt>
                      <dd>
                        {new Date(operation.vm_estado.checkedAt).toLocaleString("pt-BR", {
                          timeZone: "America/Manaus",
                        })}
                      </dd>
                    </>
                  )}
                  <dt>Responsável</dt>
                  <dd>{operation.dados.ownerName || "Sem responsável"}</dd>
                  <dt>Criada em</dt>
                  <dd>{cardCreatedAt(operation)}</dd>
                  <dt>Pronta em</dt>
                  <dd>
                    {operation.pronto_em
                      ? new Date(operation.pronto_em).toLocaleString("pt-BR", {
                          timeZone: "America/Manaus",
                        })
                      : "Ainda não concluída"}
                  </dd>
                </dl>
                {operation.rota_local_sessao && (
                  <p>
                    A rota, a chegada e a entrega ficam no Logística. A separação utiliza dados
                    reais do VM.
                  </p>
                )}
                <p>
                  A data original da separação é preservada. O abastecimento da loja continua sendo
                  uma etapa separada no VM.
                </p>
              </div>
            )}
            {modalPage === "sync" &&
              operation.dados.status !== "pending" &&
              ["separacao", "estoque_pronto"].includes(operation.etapa) && (
                <button
                  disabled={busy || !device || !!readOnly}
                  onClick={() =>
                    void act(async () => {
                      await call("sync", { operationId: operation.id, device });
                      setNotice("Consulta de sincronização concluída.");
                    })
                  }
                >
                  {operation.simulacao ? "Conferir separação local" : "Conferir sincronização VM"}
                </button>
              )}
            {modalPage === "route" && (
              <RouteAssignment
                key={operation.id}
                operationId={operation.id}
                requiresNewRoute={!!operation.designar_nova_rota}
                revision={operation.revisao}
                storeId={operation.dados.storeId || Number(operation.local_id) || undefined}
                initialDate={date}
                currentRouteId={operation.rota_local_sessao}
                currentRouteName={operation.rota}
                onAssigned={async () => {
                  await load();
                  setModalPage("summary");
                  setNotice("Rota atualizada.");
                }}
              />
            )}
            <div hidden={modalPage !== "occurrence"}>
              <OccurrenceForm
                key={operation.id}
                operationId={operation.id}
                onBusyChange={setBusy}
                onSaved={async () => {
                  await load();
                  setModalPage("summary");
                  setNotice("Ocorrência registrada.");
                }}
              />
            </div>
            {modalPage === "issues" && (
              <div className="cd-modal-shortages">
                {occurrences
                  .filter((r) => r.operacao_id === operation.id)
                  .map((r) => (
                    <div key={r.id}>
                      <strong>
                        {occurrenceLabels[r.tipo as keyof typeof occurrenceLabels] || r.tipo}
                      </strong>
                      <span>{r.motivo}</span>
                      {r.decisao && <p>Gestão: {r.decisao}</p>}
                    </div>
                  ))}
                <button onClick={() => go("occurrence")}>Registrar nova ocorrência</button>
              </div>
            )}
            <form
              hidden={modalPage !== "pool"}
              onSubmit={(e) => {
                e.preventDefault();
                void act(async () => {
                  await command(operation, "transferir", { reason: poolReason });
                  setModalPage("summary");
                  setNotice("Mercadoria devolvida ao pool.");
                });
              }}
            >
              <label>
                Motivo
                <textarea
                  value={poolReason}
                  onChange={(e) => setPoolReason(e.target.value)}
                  required
                  minLength={5}
                  maxLength={1000}
                />
              </label>
              <button disabled={busy}>Confirmar devolução ao pool</button>
            </form>
            {modalPage === "shortages" && (
              <div className="cd-modal-shortages">
                {progress(operation).shortages.map((p) => (
                  <div key={p.id}>
                    <strong>{p.name}</strong>
                    <span>
                      {p.requested} solicitados · {operation.dados.entries[p.id]?.quantity || 0}{" "}
                      separados
                    </span>
                    <b>Faltam {p.requested - (operation.dados.entries[p.id]?.quantity || 0)}</b>
                  </div>
                ))}
              </div>
            )}
            {view === "abastecimento" && modalPage === "check" && (
              <div className="cd-store-check">
                <div className="cd-store-check-heading">
                  <div>
                    <h3>Conferência dos produtos</h3>
                    <p>Compare o que saiu da separação com o que chegou à loja.</p>
                  </div>
                  <span>
                    {operation.dados.storeCheck?.checkedBy ||
                      (operation.etapa === "entregue"
                        ? "Aguardando repositor"
                        : "Conferência em andamento")}
                  </span>
                </div>
                <div className="cd-store-check-table">
                  <div className="cd-store-check-head">
                    <span>Produto</span>
                    <span>Enviado</span>
                    <span>Conferido</span>
                    <span>Diferença</span>
                  </div>
                  {[
                    ...operation.dados.products.map((p) => ({
                      id: p.id,
                      name: p.name,
                      category: p.category,
                      imageUrl: p.imageUrl,
                      sent: operation.dados.entries[p.id]?.quantity || 0,
                    })),
                    ...(operation.dados.packs || []).map((p) => ({
                      id: p.lineId,
                      name: p.name,
                      category: p.category || "Pack",
                      imageUrl: p.imageUrl,
                      sent: p.quantity,
                    })),
                  ].map((row) => {
                    const checked = storeCounts[row.id] ?? 0;
                    const difference = checked - row.sent;
                    return (
                      <div
                        className={`cd-store-check-row ${difference ? "has-difference" : ""}`}
                        key={row.id}
                      >
                        {row.imageUrl ? (
                          <img src={row.imageUrl} alt="" />
                        ) : (
                          <span className="cd-store-product-placeholder">
                            <Package size={16} />
                          </span>
                        )}
                        <span>
                          <strong>{row.name}</strong>
                          <small>{row.category}</small>
                        </span>
                        <b>{row.sent}</b>
                        {operation.etapa === "conferindo" && !readOnly ? (
                          <input
                            type="number"
                            min="0"
                            max="100000"
                            value={checked}
                            aria-label={`Conferido ${row.name}`}
                            onChange={(e) =>
                              setStoreCounts((old) => ({
                                ...old,
                                [row.id]: Math.max(0, Number(e.target.value)),
                              }))
                            }
                          />
                        ) : (
                          <b>{operation.dados.storeCheck?.entries[row.id] ?? "—"}</b>
                        )}
                        <b className="cd-store-difference">
                          {operation.dados.storeCheck || operation.etapa === "conferindo"
                            ? difference > 0
                              ? `+${difference}`
                              : difference
                            : "—"}
                        </b>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {view === "transporte" && modalPage === "evidence" && (
              <DeliveryEvidence operationId={operation.id} />
            )}
            <section hidden={modalPage !== "products"}>
              <h3 className="cd-dialog-products-title">
                {!operation.liberada && operation.dados.status === "pending"
                  ? "Plano de envio"
                  : "Produtos e volumes"}
              </h3>
              <div className="cd-plan-tabs">
                <button onClick={() => setOnlyBeverages(false)} aria-pressed={!onlyBeverages}>
                  Lista geral
                </button>
                <button onClick={() => setOnlyBeverages(true)} aria-pressed={onlyBeverages}>
                  Bebidas
                </button>
              </div>
              <div className="cd-product-list">
                {plan.map((p, i) => {
                  const product =
                    operation.dados.products.find((x) => x.id === p.lineId) ||
                    operation.dados.packs?.find((x) => x.lineId === p.lineId);
                  if (!product) return null;
                  if (
                    onlyBeverages &&
                    !(
                      "category" in product &&
                      (product.category || "").toLowerCase().includes("bebida")
                    )
                  )
                    return null;
                  return (
                    <div className="cd-product-row" key={p.lineId}>
                      {product.imageUrl && (
                        <img
                          src={product.imageUrl}
                          alt=""
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.visibility = "hidden";
                          }}
                        />
                      )}
                      <div>
                        <strong>{product.name}</strong>
                        <small>{product.requested} solicitados</small>
                      </div>
                      {!readOnly && !operation.liberada && operation.dados.status === "pending" ? (
                        <>
                          <select
                            aria-label={"Envio de " + product.name}
                            value={p.via}
                            onChange={(e) =>
                              setPlan((old) =>
                                old.map((x, j) =>
                                  j === i ? { ...x, via: e.target.value as "box" | "pack" } : x,
                                ),
                              )
                            }
                          >
                            <option value="box">Caixa</option>
                            <option value="pack">Pack</option>
                          </select>
                          {p.via === "pack" && (
                            <>
                              <input
                                aria-label={"Unidades por pack de " + product.name}
                                type="number"
                                min="1"
                                value={p.unitsPerPack}
                                onChange={(e) =>
                                  setPlan((old) =>
                                    old.map((x, j) =>
                                      j === i
                                        ? {
                                            ...x,
                                            unitsPerPack: Number(e.target.value),
                                            count: Math.ceil(
                                              product.requested /
                                                Math.max(1, Number(e.target.value)),
                                            ),
                                          }
                                        : x,
                                    ),
                                  )
                                }
                              />
                              <span>un./pack</span>
                              <input
                                type="number"
                                min="0"
                                max="10000"
                                aria-label={"Quantidade de packs de " + product.name}
                                value={p.count}
                                onChange={(e) =>
                                  setPlan((old) =>
                                    old.map((x, j) =>
                                      j === i ? { ...x, count: Number(e.target.value) } : x,
                                    ),
                                  )
                                }
                              />
                              <span>
                                packs · {p.count * p.unitsPerPack} un.
                                {p.count * p.unitsPerPack > product.requested
                                  ? ` (+${p.count * p.unitsPerPack - product.requested} excedentes)`
                                  : ""}
                              </span>
                            </>
                          )}
                          <label className="cd-remember">
                            <input
                              type="checkbox"
                              checked={!!p.remember}
                              onChange={(e) =>
                                setPlan((old) =>
                                  old.map((x, j) =>
                                    j === i ? { ...x, remember: e.target.checked } : x,
                                  ),
                                )
                              }
                            />
                            Memorizar envio
                          </label>
                        </>
                      ) : (
                        <span>
                          {p.via === "pack"
                            ? `${p.count} packs × ${p.unitsPerPack}`
                            : `${operation.dados.entries[p.lineId]?.quantity || 0} separados`}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              {!!operation.dados.packs?.length &&
                !readOnly &&
                operation.liberada &&
                operation.etapa === "separacao" && (
                  <div className="cd-packs">
                    <h3>Preparação dos packs</h3>
                    {operation.dados.packs.map((p) => (
                      <form
                        key={p.lineId}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          void act(() =>
                            command(operation, "pack-ready", {
                              lineId: p.lineId,
                              unitsPerPack: Number(f.get("units")),
                              count: Number(f.get("count")),
                              responsible: String(f.get("responsible")),
                              ready: true,
                            }),
                          );
                        }}
                      >
                        <strong>{p.name}</strong>
                        <input
                          name="units"
                          type="number"
                          min="1"
                          max="10000"
                          defaultValue={p.unitsPerPack}
                          aria-label={"Unidades por pack " + p.name}
                          disabled={operation.etapa !== "separacao"}
                        />
                        <input
                          name="count"
                          type="number"
                          min="0"
                          max="10000"
                          defaultValue={p.count}
                          aria-label={"Quantidade de packs " + p.name}
                          disabled={operation.etapa !== "separacao"}
                        />
                        <input
                          name="responsible"
                          placeholder="Responsável"
                          defaultValue={p.responsible}
                          required
                          minLength={2}
                          disabled={operation.etapa !== "separacao"}
                        />
                        <button disabled={busy || operation.etapa !== "separacao"}>
                          {p.ready ? "Atualizar packs" : "Marcar packs prontos"}
                        </button>
                      </form>
                    ))}
                  </div>
                )}
            </section>
            {(modalPage === "boxes" || modalPage === "history") && (
              <OperationInspector
                key={modalPage + operation.id}
                mode={modalPage}
                operation={operation}
                busy={busy || !!readOnly}
                onReopen={(boxId, reason) =>
                  act(() => command(operation, "reabrir", { boxId, reason }))
                }
              />
            )}
            <footer
              className="cd-actions"
              hidden={!!readOnly || !["summary", "products", "check"].includes(modalPage)}
            >
              {operation.liberada &&
                operation.etapa === "separacao" &&
                !operation.dados.products.length &&
                operation.dados.packs?.every((p) => p.ready) && (
                  <button
                    disabled={busy}
                    onClick={() => void act(() => command(operation, "concluir-packs"))}
                  >
                    Concluir preparo dos packs
                  </button>
                )}
              {modalPage === "products" &&
                !operation.liberada &&
                operation.dados.status === "pending" && (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => void act(() => command(operation, "packs", { plan }))}
                    >
                      Salvar plano
                    </button>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void act(() =>
                          (async () => {
                            const result = await command(operation, "packs", { plan });
                            return command(
                              { ...operation, revisao: result.pick.revision },
                              "liberar",
                              { released: true },
                            );
                          })(),
                        )
                      }
                    >
                      Liberar para separação
                    </button>
                  </>
                )}
              {view === "transporte" && operation.etapa === "estoque_pronto" && (
                <button
                  disabled={busy}
                  onClick={() => void act(() => command(operation, "coletar"))}
                >
                  Iniciar conferência das caixas
                </button>
              )}
              {view === "transporte" && operation.etapa === "coletado" && (
                <button
                  disabled={busy}
                  onClick={() => void act(() => command(operation, "iniciar-transito"))}
                >
                  Iniciar trânsito
                </button>
              )}
              {view === "transporte" && operation.etapa === "transito" && (
                <button
                  disabled={busy}
                  onClick={() => void act(() => command(operation, "entregar"))}
                >
                  Confirmar entrega à loja
                </button>
              )}
              {view === "abastecimento" && operation.etapa === "entregue" && (
                <button
                  disabled={busy}
                  onClick={() => void act(() => command(operation, "iniciar-conferencia"))}
                >
                  Iniciar conferência
                </button>
              )}
              {modalPage === "check" &&
                view === "abastecimento" &&
                operation.etapa === "conferindo" && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void act(() =>
                        command(operation, "concluir-abastecimento", { entries: storeCounts }),
                      )
                    }
                  >
                    Concluir abastecimento
                  </button>
                )}
            </footer>
          </section>
        </div>
      )}
      {printerOpen && (
        <div className="cd-printer-backdrop" role="presentation">
          <section
            className="cd-printer-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Emissores de etiqueta"
          >
            <header>
              <div>
                <span>IMPRESSÃO DE ETIQUETAS</span>
                <h2>Emissores cadastrados</h2>
              </div>
              <button aria-label="Fechar" onClick={() => setPrinterOpen(false)}>
                <X size={18} />
              </button>
            </header>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void act(async () => {
                  await call("printers/activate", { code: pairCode, name: printerName });
                  setPairCode("");
                  await loadPrinters();
                });
              }}
            >
              <label>
                Nome deste computador
                <input
                  value={printerName}
                  onChange={(e) => setPrinterName(e.target.value)}
                  minLength={2}
                  required
                />
              </label>
              <label>
                Código mostrado no aplicativo
                <input
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="000000"
                  required
                />
              </label>
              <button disabled={busy || pairCode.length !== 6}>Cadastrar emissor</button>
            </form>
            <div className="cd-printer-list">
              {printers
                .filter((p) => p.ativa)
                .map((p) => (
                  <article key={p.id}>
                    <div>
                      <strong>{p.nome}</strong>
                      <small>
                        {p.ultimo_contato
                          ? `Último contato: ${new Date(p.ultimo_contato).toLocaleString("pt-BR")}`
                          : "Ainda não conectado"}
                      </small>
                    </div>
                    <button
                      onClick={() =>
                        void act(async () => {
                          await call("printers/revoke", { id: p.id });
                          await loadPrinters();
                        })
                      }
                    >
                      Revogar
                    </button>
                  </article>
                ))}
              {!printers.some((p) => p.ativa) && (
                <p>Nenhum emissor ativo. Abra o aplicativo no PC e digite aqui o código exibido.</p>
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
