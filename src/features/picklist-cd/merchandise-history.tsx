import { useEffect, useState } from "react";
import { cdCall } from "./cd-api";
import { type Operation } from "./management-model";

function historyLines(o: Operation) {
  const lines = new Map(
    o.dados.products.map((p) => {
      const entry = o.dados.entries[p.id];
      return [
        p.id,
        {
          id: p.id,
          name: p.name,
          requested: p.requested,
          separated: entry && entry.confirmed !== false ? entry.quantity : undefined,
          checked: o.dados.storeCheck?.entries[p.id],
        },
      ] as const;
    }),
  );
  for (const p of o.dados.packs || [])
    if (!lines.has(p.lineId))
      lines.set(p.lineId, {
        id: p.lineId,
        name: p.name,
        requested: p.requested,
        separated: p.ready ? p.quantity : undefined,
        checked: o.dados.storeCheck?.entries[p.lineId],
      });
  return [...lines.values()];
}

export function historyMethod(o: Operation) {
  if (o.abastecimento_app?.source === "gestao")
    return o.simulacao ? "Gestão · simulação · estoque local" : "Gestão · aplicado pelo VM";
  if (o.simulacao)
    return o.vm_estado?.status === "cancelled"
      ? "Simulação cancelada · Logística"
      : "Simulação · estoque local";
  if (o.abastecimento_app?.state === "confirmado") return "App Abastecimento";
  // Completing the physical journey is not proof of a stock application.
  return o.vm_estado?.status === "cancelled"
    ? "Cancelado no VM"
    : "Aplicação confirmada no VM · origem não informada";
}
export function historyDifference(o: Operation) {
  return historyLines(o).some(
    (p) =>
      (p.separated !== undefined && p.separated !== p.requested) ||
      (p.checked !== undefined && p.checked !== p.separated),
  );
}
export function historyDay(o: Operation) {
  const value =
    o.vm_estado?.identifiedAt || (o.etapa === "abastecido" ? o.abastecimento_app?.at : undefined);
  return value
    ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date(value))
    : "";
}
const time = (value?: string) =>
  value ? new Date(value).toLocaleString("pt-BR", { timeZone: "America/Manaus" }) : "Não informado";

export function MerchandiseHistoryList({
  operations,
  onOpen,
  onReset,
}: {
  operations: Operation[];
  onOpen: (o: Operation) => void;
  onReset: () => void;
}) {
  const [state, setState] = useState("all"),
    [difference, setDifference] = useState("all"),
    [period, setPeriod] = useState("all"),
    [method, setMethod] = useState("all");
  const now = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
  const rows = operations
    .filter(
      (o) =>
        (state === "all" || o.vm_estado?.status === state) &&
        (difference === "all" || historyDifference(o)) &&
        (period === "all" ||
          (period === "today"
            ? historyDay(o) === now
            : !!historyDay(o) &&
              Date.parse(now) >= Date.parse(historyDay(o)) &&
              Date.parse(now) - Date.parse(historyDay(o)) < 7 * 86400000)) &&
        (method === "all" ||
          (method === "vm"
            ? o.vm_estado?.status === "applied" && o.abastecimento_app?.state !== "confirmado"
            : o.abastecimento_app?.state === "confirmado")),
    )
    .sort((a, b) =>
      (b.vm_estado?.identifiedAt || "").localeCompare(a.vm_estado?.identifiedAt || ""),
    );
  return (
    <>
      <div className="cd-toolbar" aria-label="Filtros do histórico">
        <select aria-label="Situação" value={state} onChange={(e) => setState(e.target.value)}>
          <option value="all">Todas as situações</option>
          <option value="applied">Aplicados</option>
          <option value="cancelled">Cancelados</option>
        </select>
        <select aria-label="Período" value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="all">Todo o período</option>
          <option value="today">Identificados hoje</option>
          <option value="week">Últimos 7 dias</option>
        </select>
        <select
          aria-label="Divergências"
          value={difference}
          onChange={(e) => setDifference(e.target.value)}
        >
          <option value="all">Com e sem divergências</option>
          <option value="difference">Somente com diferenças</option>
        </select>
        <select
          aria-label="Forma de aplicação"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
        >
          <option value="all">Todas as formas</option>
          <option value="vm">Confirmado no VM · origem não informada</option>
          <option value="app">Pelo App Abastecimento</option>
        </select>
        <button
          onClick={() => {
            setState("all");
            setDifference("all");
            setPeriod("all");
            setMethod("all");
            onReset();
          }}
        >
          Limpar filtros
        </button>
      </div>
      <div className="cd-history-list">
        <p className="cd-history-count">{rows.length} pedidos</p>
        {rows.map((o) => (
          <button key={o.id} className="cd-history-row" onClick={() => onOpen(o)}>
            <span>
              <strong>{o.dados.store}</strong>
              <small>
                #{o.vm_id} · {o.rota || "Sem rota"}
              </small>
            </span>
            <span>
              {o.vm_estado?.status === "cancelled" ? "Cancelado" : "Aplicado no VM"}
              <small>
                {historyLines(o).length} produtos ·{" "}
                {historyLines(o).reduce((n, p) => n + (p.separated || 0), 0)} un. separadas
                {historyDifference(o) ? " · Com diferenças" : ""}
              </small>
            </span>
            <span>
              <small>Identificado em</small>
              {time(o.vm_estado?.identifiedAt)}
            </span>
            <span aria-hidden="true">›</span>
          </button>
        ))}
        {!rows.length && <p className="cd-empty">Nenhum pedido corresponde aos filtros.</p>}
      </div>
    </>
  );
}

export function MerchandiseHistoryDetails({ operation: o }: { operation: Operation }) {
  const [cancellation, setCancellation] = useState<{
    gestor_nome: string;
    motivo: string;
    confirmado_em: string;
  } | null>(null);
  const [creator, setCreator] = useState("Consultando…"),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setCreator("Consultando…");
    setError("");
    setCancellation(null);
    void cdCall("history-details?operationId=" + o.id)
      .then((data) => {
        if (active) {
          setCancellation(data.cancellation || null);
          setCreator(
            data.creator || "Não informado pelo VM / sem registro de criação no Logística",
          );
        }
      })
      .catch(() => {
        if (active) {
          setCreator("Não foi possível consultar");
          setError("O responsável não pôde ser consultado. Os dados abaixo foram preservados.");
        }
      });
    return () => {
      active = false;
    };
  }, [o.id]);
  return (
    <div className="cd-history-details">
      <div className="cd-modal-info">
        <dl>
          <dt>Criado por</dt>
          <dd>{creator}</dd>
          <dt>Forma de encerramento</dt>
          <dd>{cancellation ? "Cancelamento pelo Logística" : historyMethod(o)}</dd>
          <dt>
            {cancellation
              ? "Cancelamento confirmado no Logística"
              : "Data da aplicação / cancelamento no VM"}
          </dt>
          <dd>{cancellation ? time(cancellation.confirmado_em) : "Não informada pela API"}</dd>
          {cancellation && (
            <>
              <dt>Cancelado por</dt>
              <dd>{cancellation.gestor_nome}</dd>
              <dt>Motivo do cancelamento</dt>
              <dd>{cancellation.motivo}</dd>
            </>
          )}
          <dt>Estado identificado no Logística</dt>
          <dd>{time(o.vm_estado?.identifiedAt)}</dd>
          <dt>Separação</dt>
          <dd>{o.dados.ownerName || "Sem responsável informado"}</dd>
          <dt>Conferência na loja</dt>
          <dd>{o.dados.storeCheck?.checkedBy || "Não registrada"}</dd>
        </dl>
      </div>
      {error && <p role="alert">{error}</p>}
      <details className="cd-history-explanation">
        <summary>ⓘ Entenda as quantidades e a origem</summary>
        <p className="cd-notice">
          Solicitado e separado são registros do pedido. Aplicação no VM não comprova entrega física
          nem informa, por si só, a quantidade recebida. Diferenças destacadas comparam solicitado ×
          separado e separado × conferido. Aprovação e quantidades efetivamente aplicadas não são
          presumidas.
        </p>
      </details>
      <div className="cd-history-table-wrap">
        <table className="cd-history-table">
          <thead>
            <tr>
              <th>Produto</th>
              <th>Solicitado</th>
              <th>Separado</th>
              <th>Conferido na loja</th>
              <th>Diferença na separação</th>
              <th>Aprovação / aplicação</th>
            </tr>
          </thead>
          <tbody>
            {historyLines(o).map((p) => {
              const { separated, checked } = p;
              const differs =
                (separated !== undefined && separated !== p.requested) ||
                (checked !== undefined && checked !== separated);
              return (
                <tr key={p.id} className={differs ? "cd-history-difference" : ""}>
                  <th>{p.name}</th>
                  <td>{p.requested}</td>
                  <td>{separated ?? "Não confirmado"}</td>
                  <td>{checked ?? "Não conferido"}</td>
                  <td>{separated === undefined ? "—" : separated - p.requested}</td>
                  <td>Não informada pelo VM</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
