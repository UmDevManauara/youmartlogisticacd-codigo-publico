import { useEffect, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { listarHistoricoOperacional } from "@/lib/operational-errors.functions";
import { feedStages, type OperationalFeedRow } from "@/lib/operational-feed";
import { errorStates } from "@/lib/operational-errors-contract";
import { QuantityErrorDetail } from "./quantity-error-detail";
import { TransportErrorDetail } from "./transport-error-detail";
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
const before = (day: string, n: number) =>
  new Date(Date.parse(day + "T12:00:00Z") - n * 86400000).toISOString().slice(0, 10);
const when = (day: string) => new Date(day).toLocaleString("pt-BR", { timeZone: "America/Manaus" });
const field = "min-h-10 rounded-xl border border-border bg-background px-3 py-2 text-sm";
const button =
  field + " inline-flex items-center justify-center gap-2 hover:bg-muted disabled:opacity-50";
const states: Record<string, string> = {
  ...errorStates,
  aberta: "Aberta",
  em_tratamento: "Em tratamento",
  autorizada: "Aguardando execução",
  resolvida: "Resolvida",
  recusada: "Recusada",
};
export function OperationalErrors() {
  const [start, setStart] = useState(() => before(today(), 29)),
    [end, setEnd] = useState(today);
  const [mode, setMode] = useState<"all" | "real" | "simulation">("all");
  const [stage, setStage] = useState<"all" | keyof typeof feedStages>("all");
  const [status, setStatus] = useState<"all" | "pending" | "closed">("all");
  const [search, setSearch] = useState(""),
    [query, setQuery] = useState("");
  const [page, setPage] = useState(0),
    [revision, setRevision] = useState(0);
  const [report, setReport] = useState<Awaited<ReturnType<typeof listarHistoricoOperacional>>>();
  const [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [selected, setSelected] = useState<OperationalFeedRow | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setReport(undefined);
    void listarHistoricoOperacional({
      data: { start, end, mode, stage, status, search: query, page },
    })
      .then((r) => {
        if (!cancelled) setReport(r);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [start, end, mode, stage, status, query, page, revision]);
  const refresh = () => setRevision((v) => v + 1);
  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Erros Operacionais</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Faltas, sobras, avarias e problemas registrados na separação, no transporte e no
            abastecimento.
          </p>
        </div>
        <button className={button} onClick={refresh} disabled={loading}>
          <RefreshCw size={16} />
          Atualizar
        </button>
      </header>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Etapa da ocorrência">
        {([["all", "Todos os registros"], ...Object.entries(feedStages)] as const).map(
          ([key, label]) => (
            <button
              key={key}
              className={
                button + (stage === key ? " border-primary bg-primary/10 text-primary" : "")
              }
              aria-pressed={stage === key}
              onClick={() => {
                setStage(key as typeof stage);
                setPage(0);
              }}
            >
              {label}
            </button>
          ),
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background p-3">
        <label className="text-xs">
          De{" "}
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
        </label>
        <label className="text-xs">
          Até{" "}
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
        </label>
        <select
          aria-label="Tratamento"
          className={field}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as typeof status);
            setPage(0);
          }}
        >
          <option value="all">Todos os estados</option>
          <option value="pending">Pendentes de tratamento</option>
          <option value="closed">Encerrados</option>
        </select>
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
          <option value="simulation">Somente simulações</option>
          <option value="real">Somente reais</option>
        </select>
        <label className="flex min-w-52 flex-1 items-center gap-2">
          <Search size={16} />
          <input
            aria-label="Buscar ocorrência"
            placeholder="Loja, caixa, produto, picklist ou pessoa"
            className={field + " w-full"}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-destructive/10 p-4 text-destructive">
          {error}
        </p>
      )}
      <div
        className="overflow-x-auto rounded-xl border border-border bg-background"
        aria-busy={loading}
      >
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              {[
                "Data / etapa",
                "Loja / caixa",
                "O que aconteceu",
                "Registrado por",
                "Tratamento",
                "",
              ].map((h, i) => (
                <th key={i} className="p-3">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report?.rows.map((r) => (
              <tr
                key={r.source + r.id}
                className="border-t border-border align-top hover:bg-muted/30"
              >
                <td className="p-3 whitespace-nowrap">
                  <span className="font-medium">{feedStages[r.stage]}</span>
                  <small className="mt-1 block text-muted-foreground">{when(r.date)}</small>
                  <small className={r.simulation ? "text-blue-700" : "text-muted-foreground"}>
                    {r.simulation === null
                      ? "Origem real/simulada não informada"
                      : r.simulation
                        ? "Simulação"
                        : "Real"}
                  </small>
                </td>
                <td className="p-3">
                  <button
                    className="font-semibold text-primary hover:underline"
                    onClick={() => setSelected(r)}
                  >
                    {r.store}
                  </button>
                  <small className="mt-1 block text-muted-foreground">
                    {r.box ? `Caixa ${r.box}` : "Sem caixa informada"}
                    {r.picklist ? ` · #${r.picklist}` : ""}
                  </small>
                </td>
                <td className="min-w-64 max-w-lg p-3">
                  <p className="font-medium">{r.product}</p>
                  <p className="mt-1 whitespace-pre-wrap">{r.description}</p>
                </td>
                <td className="p-3">{r.actor}</td>
                <td className="p-3">
                  <span
                    className={
                      "inline-block rounded-md px-2 py-1 text-xs " +
                      (r.closed ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900")
                    }
                  >
                    {states[r.state] || r.state}
                  </span>
                </td>
                <td className="p-3">
                  <button
                    className={button}
                    onClick={() => setSelected(r)}
                    aria-label={`Ver detalhes de ${r.store}`}
                  >
                    Detalhes
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && (
          <p role="status" className="p-8 text-center text-sm text-muted-foreground">
            Carregando ocorrências…
          </p>
        )}
        {!loading && !error && !report?.rows.length && (
          <p className="p-8 text-center text-sm text-muted-foreground">
            Nenhuma ocorrência registrada neste período e filtro.
          </p>
        )}
      </div>
      {report && (
        <footer className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>
            {report.total} registros · página {page + 1}
          </span>
          <div className="flex gap-2">
            <button
              className={button}
              disabled={!page || loading}
              onClick={() => setPage((v) => v - 1)}
            >
              Anterior
            </button>
            <button
              className={button}
              disabled={loading || (page + 1) * 50 >= report.total}
              onClick={() => setPage((v) => v + 1)}
            >
              Próxima
            </button>
          </div>
        </footer>
      )}
      <p className="text-xs text-muted-foreground">
        Exibe problemas registrados nos apps. Quem registrou a diferença não é automaticamente
        responsável por ela.
      </p>
      {selected?.source === "quantity" && (
        <QuantityErrorDetail
          key={selected.id}
          id={selected.id}
          origin={selected.stage === "separacao" ? "separacao" : "abastecimento_visita"}
          onClose={() => setSelected(null)}
          onSaved={refresh}
        />
      )}
      {selected?.source === "occurrence" && (
        <TransportErrorDetail
          key={selected.id}
          id={selected.id}
          onClose={() => setSelected(null)}
          onSaved={refresh}
        />
      )}
    </section>
  );
}
