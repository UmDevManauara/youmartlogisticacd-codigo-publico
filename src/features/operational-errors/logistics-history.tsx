import { useEffect, useState } from "react";
import { Package, Plus, RefreshCw, Search } from "lucide-react";
import { listarHistoricoLojas, detalharHistoricoLoja } from "@/lib/store-history.functions";
import type { HistoryStoreRow, StoreDetail, StoreDivergence } from "@/lib/logistics-history";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { PendingBoxesHistory } from "./pending-boxes-history";
import { StockDivergences } from "./stock-divergences";
import { stockHistoryEvent, takeStockHistoryTarget } from "./history-navigation";
import { HistoryProductsTable } from "./history-products-table";

const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
const when = (value: string) =>
  new Date(value).toLocaleString("pt-BR", {
    timeZone: "America/Manaus",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const field = "min-h-9 rounded-lg border border-border bg-background px-3 py-1.5 text-sm";
const ghost =
  "inline-flex min-h-9 items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-50";

export function LogisticsHistory() {
  const [stockTarget, setStockTarget] = useState(takeStockHistoryTarget);
  const [view, setView] = useState<"stores" | "pending_boxes" | "stock">(
    stockTarget ? "stock" : "stores",
  );
  useEffect(() => {
    const open = () => {
      setStockTarget(takeStockHistoryTarget());
      setView("stock");
    };
    window.addEventListener(stockHistoryEvent, open);
    return () => window.removeEventListener(stockHistoryEvent, open);
  }, []);
  const [start, setStart] = useState(() =>
    new Date(Date.parse(today() + "T12:00:00Z") - 29 * 86400000).toISOString().slice(0, 10),
  );
  const [end, setEnd] = useState(today),
    [mode, setMode] = useState<"all" | "real" | "simulation">("all"),
    [onlyIssues, setOnlyIssues] = useState(false),
    [search, setSearch] = useState(""),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    [revision, setRevision] = useState(0),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [report, setReport] = useState<Awaited<ReturnType<typeof listarHistoricoLojas>>>();
  const [selected, setSelected] = useState<HistoryStoreRow | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search);
      setPage(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    if (view !== "stores") return;
    let stopped = false;
    setLoading(true);
    setError("");
    void listarHistoricoLojas({ data: { start, end, mode, onlyIssues, search: query, page } })
      .then((r) => !stopped && setReport(r))
      .catch((e) => !stopped && setError(e.message))
      .finally(() => !stopped && setLoading(false));
    return () => {
      stopped = true;
    };
  }, [view, start, end, mode, onlyIssues, query, page, revision]);
  const refresh = () => setRevision((v) => v + 1);
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl bg-muted/60 p-1" role="tablist">
          {(
            [
              ["stores", "Lojas"],
              ["stock", "Divergências de estoque"],
              ["pending_boxes", "Caixas com pendências"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={`rounded-lg px-4 py-1.5 text-sm ${view === key ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button className={ghost} disabled={view === "stores" && loading} onClick={refresh}>
          <RefreshCw size={15} /> Atualizar
        </button>
      </header>
      {view === "stock" ? (
        <StockDivergences refreshKey={revision} focus={stockTarget} />
      ) : view === "pending_boxes" ? (
        <PendingBoxesHistory refreshKey={revision} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-56 flex-1 items-center gap-2">
              <Search size={16} className="text-muted-foreground" />
              <input
                className={field + " w-full"}
                aria-label="Buscar no histórico"
                placeholder="Buscar loja, rota, caixa ou pedido"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <input
              aria-label="Início do período"
              type="date"
              className={field}
              value={start}
              onChange={(e) => {
                setStart(e.target.value);
                setPage(0);
              }}
            />
            <input
              aria-label="Fim do período"
              type="date"
              className={field}
              value={end}
              onChange={(e) => {
                setEnd(e.target.value);
                setPage(0);
              }}
            />
            <select
              aria-label="Operações reais ou simuladas"
              className={field}
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as typeof mode);
                setPage(0);
              }}
            >
              <option value="all">Reais e simulações</option>
              <option value="real">Só reais</option>
              <option value="simulation">Só simulações</option>
            </select>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={onlyIssues}
                onChange={(e) => {
                  setOnlyIssues(e.target.checked);
                  setPage(0);
                }}
              />
              Só com pendências
            </label>
          </div>
          {error && (
            <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <ul
            className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-background"
            aria-busy={loading}
          >
            {loading && <li className="p-5 text-sm text-muted-foreground">Carregando…</li>}
            {!loading && !error && !report?.rows.length && (
              <li className="p-5 text-sm text-muted-foreground">Nenhuma loja neste filtro.</li>
            )}
            {!loading &&
              report?.rows.map((r) => (
                <li key={r.key}>
                  <button
                    className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-muted/40 disabled:cursor-default"
                    disabled={!r.operationId}
                    onClick={() => setSelected(r)}
                  >
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm">{r.store}</strong>
                      <span className="block truncate text-xs text-muted-foreground">
                        {r.route}
                        {r.picklist ? ` · #${r.picklist}` : ""}
                        {r.simulation ? " · Simulação" : ""}
                      </span>
                    </span>
                    {r.openIssues > 0 && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-900">
                        {r.openIssues} {r.openIssues === 1 ? "pendência" : "pendências"}
                      </span>
                    )}
                    <span
                      className={`w-28 text-right text-xs ${r.done ? "text-emerald-700" : "text-muted-foreground"}`}
                    >
                      {r.done ? "Abastecida" : r.lastStage}
                    </span>
                    <span className="w-28 text-right text-xs text-muted-foreground">
                      {when(r.lastDate)}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
          {report && !loading && report.total > 0 && (
            <footer className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {report.total} {report.total === 1 ? "loja" : "lojas"} · página {page + 1}
              </span>
              <div className="flex gap-2">
                <button className={ghost} disabled={!page} onClick={() => setPage((p) => p - 1)}>
                  Anterior
                </button>
                <button
                  className={ghost}
                  disabled={(page + 1) * 40 >= report.total}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Próxima
                </button>
              </div>
            </footer>
          )}
        </>
      )}
      {selected?.operationId && (
        <StoreDialog
          row={selected}
          revision={revision}
          onClose={() => setSelected(null)}
          onManage={() => {
            setSelected(null);
            setView("stock");
          }}
        />
      )}
    </section>
  );
}

export function StoreDialog({
  row,
  revision,
  onClose,
  onManage,
}: {
  row: HistoryStoreRow;
  revision: number;
  onClose: () => void;
  onManage: () => void;
}) {
  const [tab, setTab] = useState<"products" | "trajectory" | "divergences" | "cleaning">(
    "products",
  );
  const [allBoxEvents, setAllBoxEvents] = useState(false);
  const [detail, setDetail] = useState<StoreDetail>(),
    [error, setError] = useState("");
  useEffect(() => {
    let stopped = false;
    void detalharHistoricoLoja({ data: { operationId: row.operationId! } })
      .then((d) => !stopped && setDetail(d))
      .catch((e) => !stopped && setError(e.message));
    return () => {
      stopped = true;
    };
  }, [row.operationId, revision]);
  const count = detail?.divergences.length ?? 0;
  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="theme-light max-h-[90dvh] max-w-5xl overflow-y-auto bg-background text-foreground">
          <DialogTitle>{row.store}</DialogTitle>
          <DialogDescription>
            {row.route}
            {row.picklist ? ` · #${row.picklist}` : ""}
            {row.simulation ? " · Simulação" : ""}
          </DialogDescription>
          <div className="flex gap-1 border-b border-border" role="tablist">
            {(
              [
                ["products", "Lista de produtos"],
                ["trajectory", "Divergências das caixas"],
                ...(detail?.cleaningPhotos?.length
                  ? [["cleaning", "Limpeza da loja"] as const]
                  : []),
                ["divergences", `Divergências${detail ? ` (${count})` : ""}`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`-mb-px border-b-2 px-4 py-2 text-sm ${tab === key ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === "cleaning" && (
            <div className="grid gap-4 sm:grid-cols-3">
              {detail?.cleaningPhotos?.map((p) => (
                <a
                  key={p.id}
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-xl border p-3"
                >
                  <strong className="text-sm">{p.task}</strong>
                  <img
                    src={p.url}
                    alt={p.task}
                    className="mt-2 h-48 w-full rounded-lg object-contain"
                  />
                  <p className="mt-2 text-xs text-muted-foreground">{when(p.date)}</p>
                </a>
              ))}
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {!detail && !error && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {detail && tab === "products" && <HistoryProductsTable items={detail.items} />}
          {detail && tab === "trajectory" && (
            <div className="overflow-x-auto">
              <label className="mb-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={allBoxEvents}
                  onChange={(e) => setAllBoxEvents(e.target.checked)}
                />
                Mostrar todos os eventos
              </label>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    {["Caixa", "Data", "Evento", "Responsável", "Detalhes"].map((h) => (
                      <th key={h} className="px-3 py-2">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...detail.trajectory.flatMap((b) =>
                      b.steps.map((s) => ({ box: b.code, step: s })),
                    ),
                    ...detail.general.map((s) => ({ box: "—", step: s })),
                  ]
                    .filter(({ step }) => allBoxEvents || step.issue)
                    .sort((a, b) => b.step.date.localeCompare(a.step.date))
                    .map(({ box, step: s }) => (
                      <tr
                        key={`${box}|${s.id}`}
                        className={`border-b ${s.issue ? "bg-amber-50" : ""}`}
                      >
                        <td className="px-3 py-2 whitespace-nowrap">{box}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{when(s.date)}</td>
                        <td className="px-3 py-2">
                          {s.issue && (
                            <span className="mr-2 rounded bg-amber-100 px-1 text-xs text-amber-900">
                              Ocorrência
                            </span>
                          )}
                          {s.title}
                        </td>
                        <td className="px-3 py-2">{s.actor}</td>
                        <td className="px-3 py-2">{s.note || "—"}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {!detail.trajectory.some((b) => b.steps.some((s) => allBoxEvents || s.issue)) &&
                !detail.general.some((s) => allBoxEvents || s.issue) && (
                  <p className="py-3 text-sm text-muted-foreground">
                    {allBoxEvents
                      ? "Nenhum evento registrado."
                      : "Nenhuma divergência de caixa registrada."}
                  </p>
                )}
            </div>
          )}
          {detail && tab === "divergences" && (
            <div className="space-y-2">
              {!count && (
                <p className="text-sm text-muted-foreground">
                  Nenhuma divergência no abastecimento desta loja.
                </p>
              )}
              {count > 0 && (
                <div className="overflow-x-auto">
                  {detail.referenceNote && (
                    <p className="mb-2 text-xs text-muted-foreground">{detail.referenceNote}</p>
                  )}
                  <table className="w-full border-separate border-spacing-y-1 text-sm">
                    <thead className="text-[11px] text-muted-foreground">
                      <tr className="text-right">
                        <th className="px-2 text-left font-normal">Caixa</th>
                        <th className="w-12" />
                        <th className="px-2 text-left font-normal">Produto</th>
                        {[
                          "CD",
                          "Pedido",
                          "Enviado",
                          "Loja antes",
                          "Conferido",
                          "Saldo final",
                          "Par",
                        ].map((h) => (
                          <th key={h} className="px-2 font-normal whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                        <th className="w-40" />
                      </tr>
                    </thead>
                    <tbody>
                      {detail.divergences.map((d) => (
                        <DivergenceRow key={d.key} d={d} busy={false} onGiveBack={onManage} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {!!detail.divergences.length && (
                <p className="text-xs text-muted-foreground">
                  Resolva os ajustes na aba Divergências de estoque. Os efeitos são somente
                  simulados.
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function DivergenceRow({
  d,
  busy,
  onGiveBack,
}: {
  d: StoreDivergence;
  busy: boolean;
  onGiveBack: () => void;
}) {
  const blue = d.kind !== "faltou";
  const tone = blue ? "bg-sky-50" : "bg-amber-50";
  const num = (v: number | null) => (v === null ? "—" : v);
  const cell = `px-2 py-2 text-right tabular-nums ${tone}`;
  return (
    <tr>
      <td className={`rounded-l-xl px-2 py-2 text-left whitespace-nowrap ${tone}`}>{d.box}</td>
      <td className={`rounded-l-xl pl-2 ${tone}`}>
        {blue && d.kind === "extra" ? (
          <span
            className="grid size-9 place-items-center rounded-full bg-sky-600 text-white"
            aria-label="Produto fora da picklist"
          >
            <Plus size={24} strokeWidth={3} />
          </span>
        ) : d.image ? (
          <img src={d.image} alt="" className="size-9 rounded-lg object-cover" />
        ) : (
          <span className="grid size-9 place-items-center rounded-lg bg-white text-muted-foreground">
            <Package size={18} />
          </span>
        )}
      </td>
      <td className={`px-2 py-2 ${tone}`}>
        <strong className="block max-w-56 truncate text-sm">{d.product}</strong>
        <span className="text-[11px] text-muted-foreground">
          {d.kind === "extra" ? "Não estava na picklist" : ""}
          {d.kind === "mais" ? "Acima do previsto" : ""}
        </span>
      </td>
      <td
        className={cell}
        title={
          d.referenceAt
            ? `Consulta atual: ${new Date(d.referenceAt).toLocaleString("pt-BR")}`
            : "Registrado no pedido"
        }
      >
        {num(d.cdStock)}
      </td>
      <td className={cell}>{d.requested}</td>
      <td className={cell}>{d.expected}</td>
      <td className={cell}>{num(d.storeBefore)}</td>
      <td className={`${cell} font-semibold`}>{d.counted}</td>
      <td className={cell}>{num(d.finalBalance)}</td>
      <td
        className={cell}
        title={
          d.referenceAt
            ? `Consulta atual: ${new Date(d.referenceAt).toLocaleString("pt-BR")}`
            : "Registrado no pedido"
        }
      >
        {num(d.par)}
      </td>
      <td className={`rounded-r-xl py-2 pr-2 text-right ${tone}`}>
        {
          <button
            className={ghost + " border-amber-300 bg-white whitespace-nowrap"}
            disabled={busy}
            onClick={onGiveBack}
          >
            Gerir ajuste
          </button>
        }
      </td>
    </tr>
  );
}
