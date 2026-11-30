import { useCallback, useEffect, useRef, useState } from "react";
import { Clock3, LockKeyhole, Package, Printer, UserRound } from "lucide-react";
import { geralAuth } from "@/lib/geral-auth";
import { cdCall } from "./cd-api";
import { progress, type Operation, type HistoryEvent } from "./management-model";
const dateTime = (s?: string) =>
  s
    ? new Date(s).toLocaleString("pt-BR", {
        timeZone: "America/Manaus",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
export default function OperationInspector({
  operation,
  onReopen,
  busy,
  mode,
}: {
  operation: Operation;
  onReopen: (boxId: string, reason: string) => Promise<void>;
  busy: boolean;
  mode?: "boxes" | "history";
}) {
  const [tab, setTab] = useState<"boxes" | "history">("boxes"),
    [boxId, setBoxId] = useState(""),
    [print, setPrint] = useState(false),
    [reason, setReason] = useState(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [events, setEvents] = useState<HistoryEvent[]>([]),
    [cursor, setCursor] = useState<number | null>(null);
  const frame = useRef<HTMLIFrameElement>(null),
    request = useRef(0);
  const box = operation.dados.boxes?.find((b) => b.id === boxId),
    counts = progress(operation);
  const activeTab = mode || tab;
  useEffect(() => {
    setBoxId("");
    setPrint(false);
    setReason("");
    setEvents([]);
    setCursor(null);
    setError("");
  }, [operation.id]);
  useEffect(() => {
    setPrint(false);
    setReason("");
  }, [boxId, box?.status]);
  const history = useCallback(
    async (after = 0) => {
      const id = ++request.current;
      setLoading(true);
      setError("");
      try {
        const data: { events: HistoryEvent[]; nextCursor: number | null } = await cdCall(
          "history?operationId=" + operation.id + "&after=" + after,
        );
        if (id !== request.current) return;
        setEvents((old) =>
          [
            ...new Map(
              (after ? [...old, ...data.events] : data.events).map((e) => [e.id, e]),
            ).values(),
          ].sort(
            (a, b) =>
              Date.parse(a.at) - Date.parse(b.at) ||
              a.id.localeCompare(b.id, undefined, { numeric: true }),
          ),
        );
        setCursor(data.nextCursor);
      } catch (e) {
        if (id === request.current) setError((e as Error).message);
      } finally {
        if (id === request.current) setLoading(false);
      }
    },
    [operation.id],
  );
  const invalidateHistory = useCallback(() => {
    request.current++;
  }, []);
  useEffect(() => {
    if (activeTab === "history") void history();
    return invalidateHistory;
  }, [history, operation.revisao, operation.pronto_em, activeTab, invalidateHistory]);
  const authenticateFrame = useCallback(async () => {
    const target = frame.current?.contentWindow;
    if (!target) return;
    try {
      const {
        data: { session },
      } = await geralAuth().auth.getSession();
      if (!session) throw Error("Entre novamente na gestão para reimprimir.");
      if (target === frame.current?.contentWindow)
        target.postMessage(
          { type: "ym-cd-label-auth", token: session.access_token },
          location.origin,
        );
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    const receive = (e: MessageEvent) => {
      if (
        e.origin === location.origin &&
        e.source === frame.current?.contentWindow &&
        e.data?.type === "ym-cd-label-ready"
      )
        void authenticateFrame();
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [authenticateFrame]);
  return (
    <section className="cd-inspector">
      {!mode && (
        <nav aria-label="Detalhes da operação">
          <button aria-pressed={tab === "boxes"} onClick={() => setTab("boxes")}>
            <Package size={15} />
            Caixas e pendências
          </button>
          <button aria-pressed={tab === "history"} onClick={() => setTab("history")}>
            <Clock3 size={15} />
            Histórico
          </button>
        </nav>
      )}
      {error && (
        <p className="cd-error" role="alert">
          {error}
        </p>
      )}
      {activeTab === "history" ? (
        <>
          <ol className="cd-history">
            {events.map((event) => (
              <li key={event.id}>
                <i />
                <div>
                  <strong>{event.label}</strong>
                  <small>
                    {event.actor} · {dateTime(event.at)}
                  </small>
                  {event.reason && <p>{event.reason}</p>}
                </div>
              </li>
            ))}
          </ol>
          {loading && <p role="status">Carregando histórico…</p>}
          {!loading && !events.length && <p>Nenhum evento registrado.</p>}
          {cursor !== null && (
            <button disabled={loading} onClick={() => void history(cursor)}>
              Carregar mais registros
            </button>
          )}
        </>
      ) : (
        <>
          {!mode && (
            <div className="cd-operation-facts">
              <span>
                <UserRound size={14} />
                {operation.dados.ownerName || "Sem responsável"}
              </span>
              <span>
                {counts.counted}/{counts.total} unidades em caixas
              </span>
              <span>Pronto: {dateTime(operation.pronto_em || undefined)}</span>
            </div>
          )}
          {!mode && !!counts.shortages.length && (
            <details className="cd-shortages">
              <summary>{counts.shortages.length} produtos encerrados com falta</summary>
              {counts.shortages.map((p) => (
                <p key={p.id}>
                  {p.name}
                  <strong>
                    Faltam {p.requested - (operation.dados.entries[p.id]?.quantity || 0)}
                  </strong>
                </p>
              ))}
            </details>
          )}
          <div className="cd-boxes">
            {operation.dados.boxes?.map((b) => (
              <button key={b.id} aria-pressed={boxId === b.id} onClick={() => setBoxId(b.id)}>
                <Package size={15} />
                {b.kind === "beverage" ? `Fardos · ${b.productName}` : b.code}
                <small>{Object.values(b.items).reduce((n, q) => n + q, 0)} un.</small>
                {b.status === "closed" ? <LockKeyhole size={12} /> : <small>Aberta</small>}
              </button>
            ))}
            {!operation.dados.boxes?.length && <p>Nenhuma caixa criada.</p>}
          </div>
          {box && (
            <section className="cd-box-detail" aria-label={"Conteúdo da caixa " + box.code}>
              <header>
                <h3>{box.kind === "beverage" ? "Bebidas em fardos soltos" : box.code}</h3>
                <span>{box.status === "closed" ? "Fechada" : "Em montagem"}</span>
              </header>
              <p>{box.closedBy && `Fechada por ${box.closedBy} · ${dateTime(box.closedAt)}`}</p>
              {Object.entries(box.items)
                .filter(([, qty]) => qty > 0)
                .map(([id, qty]) => (
                  <div className="cd-box-product" key={id}>
                    <span>
                      {operation.dados.products.find((p) => p.id === id)?.name ||
                        "Produto da demanda original"}
                    </span>
                    <strong>{qty} un.</strong>
                  </div>
                ))}
              {box.kind !== "beverage" && box.status === "closed" && (
                <button onClick={() => setPrint((v) => !v)}>
                  <Printer size={15} />
                  {print ? "Ocultar etiqueta" : "Reimprimir etiqueta"}
                </button>
              )}
              {box.kind !== "beverage" && print && box.status === "closed" && (
                <iframe
                  ref={frame}
                  title={"Etiqueta " + box.code}
                  src={
                    "/separacao/index.html?mode=management-label&operationId=" +
                    encodeURIComponent(operation.id) +
                    "&boxId=" +
                    encodeURIComponent(box.id)
                  }
                  onLoad={() => void authenticateFrame()}
                />
              )}
              {box.kind !== "beverage" && box.status === "closed" &&
                operation.etapa === "separacao" &&
                operation.dados.vmSync?.vmState !== "separated" &&
                !operation.dados.boxes?.some((b) => b.status === "open") && (
                  <form
                    className="cd-reopen"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void onReopen(box.id, reason);
                    }}
                  >
                    <label>
                      Motivo para revisar esta caixa
                      <textarea
                        required
                        minLength={5}
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Explique o que o abastecedor deve conferir"
                      />
                    </label>
                    <button disabled={busy || reason.trim().length < 5}>
                      Devolver caixa para revisão
                    </button>
                  </form>
                )}
            </section>
          )}
        </>
      )}
    </section>
  );
}
