import { stockIssueKey } from "@/lib/stock-issue-types";
import { useEffect, useState } from "react";
import {
  listarDivergenciasEstoque,
  ajustarEstoqueSimulado,
  type StockDivergenceRow,
} from "@/lib/stock-divergences.functions";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { detalharHistoricoLoja } from "@/lib/store-history.functions";
import type { StoreDetail } from "@/lib/logistics-history";
import type { StockHistoryTarget } from "./history-navigation";

const control = "rounded-lg border border-border bg-background px-3 py-2 text-sm";
const date = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Manaus" });
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
export function StockDivergences({
  refreshKey,
  focus,
}: {
  refreshKey: number;
  focus?: StockHistoryTarget | undefined;
}) {
  const [focusStore, setFocusStore] = useState(focus);
  const [start, setStart] = useState(() =>
    new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10),
  );
  const [end, setEnd] = useState(today),
    [status, setStatus] = useState<"pending" | "resolved" | "all">("pending");
  const [search, setSearch] = useState(""),
    [rows, setRows] = useState<StockDivergenceRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null),
    [target, setTarget] = useState<StockDivergenceRow | null>(null);
  const [reason, setReason] = useState(""),
    [physical, setPhysical] = useState(false),
    [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  const [details, setDetails] = useState<Record<string, StoreDetail>>({}),
    [detailLoading, setDetailLoading] = useState(false);
  useEffect(() => {
    if (focus) {
      setFocusStore(focus);
      setStatus("all");
      setSearch("");
      setSelected(null);
    }
  }, [focus]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    listarDivergenciasEstoque({
      data: {
        start,
        end,
        status,
        storeId: focusStore?.storeId,
        simulation: focusStore?.simulation,
      },
    })
      .then((r) => {
        if (active) {
          setRows(r);
          if (focusStore && r.length) setSelected(stockIssueKey(r[0]!.local_id, r[0]!.simulacao));
        }
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [start, end, status, refreshKey, revision, focusStore]);
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const filtered = rows.filter((r) =>
    normalize(`${r.local_nome} ${r.produto} ${r.caixa} ${r.vm_id} ${r.rota}`).includes(
      normalize(search),
    ),
  );
  const groups = new Map<string, StockDivergenceRow[]>();
  filtered.forEach((r) =>
    groups.set(stockIssueKey(r.local_id, r.simulacao), [
      ...(groups.get(stockIssueKey(r.local_id, r.simulacao)) || []),
      r,
    ]),
  );
  const items = filtered.filter((r) => stockIssueKey(r.local_id, r.simulacao) === selected);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    setDetails({});
    setDetailLoading(true);
    const ids = [
      ...new Set(
        rows
          .filter((r) => stockIssueKey(r.local_id, r.simulacao) === selected)
          .map((r) => r.operacao_id),
      ),
    ];
    void (async () => {
      const collected: Record<string, StoreDetail> = {};
      for (let n = 0; n < ids.length; n += 3) {
        const batch = await Promise.all(
          ids
            .slice(n, n + 3)
            .map(
              async (operationId) =>
                [operationId, await detalharHistoricoLoja({ data: { operationId } })] as const,
            ),
        );
        Object.assign(collected, Object.fromEntries(batch));
      }
      if (active) setDetails(collected);
    })()
      .catch((e) => active && setError(e.message))
      .finally(() => active && setDetailLoading(false));
    return () => {
      active = false;
    };
  }, [selected, rows]);
  async function save() {
    if (!target) return;
    setBusy(true);
    setError("");
    try {
      await ajustarEstoqueSimulado({
        data: {
          operationId: target.operacao_id,
          box: target.caixa,
          lineId: target.linha,
          reason,
          physicalReturn: physical,
        },
      });
      setTarget(null);
      setRevision((n) => n + 1);
      window.dispatchEvent(new Event("youmart-stock-divergences-updated"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      {focusStore && (
        <p className="rounded-xl border bg-muted/40 p-3 text-sm">
          <strong>{focusStore.storeName}</strong> · Todas as divergências desta loja, sem limitar
          por data.{" "}
          <button
            className={control}
            onClick={() => {
              setFocusStore(undefined);
              setSelected(null);
              setSearch("");
            }}
          >
            Ver todas as lojas
          </button>
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Ajustes apenas no CD simulado. O saldo da loja já conferido permanece registrado. Nenhum
        ajuste é enviado ao VM.
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          className={control + " min-w-56 flex-1"}
          aria-label="Buscar divergências"
          placeholder="Loja, produto, caixa ou picklist"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <input
          className={control}
          aria-label="De"
          hidden={!!focusStore}
          type="date"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
        <input
          className={control}
          aria-label="Até"
          hidden={!!focusStore}
          type="date"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
        <select
          className={control}
          aria-label="Situação das divergências"
          value={status}
          onChange={(e) => setStatus(e.target.value as typeof status)}
        >
          <option value="pending">Pendentes de ajuste</option>
          <option value="resolved">Ajustadas</option>
          <option value="all">Todas</option>
        </select>
      </div>
      {error && !selected && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status">Carregando divergências…</p>
      ) : (
        <div className="divide-y rounded-xl border border-border">
          {[...groups].map(([id, list]) => (
            <button
              key={id}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-muted"
              onClick={() => {
                setSelected(id);
                setError("");
              }}
            >
              <strong>
                {list[0]!.local_nome}
                <small className="ml-2 font-normal text-muted-foreground">
                  {list[0]!.simulacao ? "Simulação" : "Real"}
                </small>
              </strong>
              <span className="text-muted-foreground">
                {list[0]?.resumo_loja && (
                  <span
                    className={
                      list[0].resumo_loja.pendentes
                        ? "mr-2 font-semibold text-amber-700"
                        : "mr-2 font-semibold text-emerald-700"
                    }
                  >
                    {list[0].resumo_loja.pendentes
                      ? `${list[0].resumo_loja.pendentes} pendente(s)`
                      : "Resolvido ✓"}
                  </span>
                )}
                {list.length} divergências · {new Set(list.map((r) => r.operacao_id)).size} pedidos{" "}
                <span aria-hidden>›</span>
              </span>
            </button>
          ))}
          {!groups.size && (
            <p className="p-4 text-sm text-muted-foreground">Nenhuma divergência neste filtro.</p>
          )}
        </div>
      )}
      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setSelected(null);
            setTarget(null);
            setError("");
          }
        }}
      >
        <DialogContent
          className="theme-light max-h-[90dvh] max-w-6xl overflow-y-auto bg-background text-foreground"
          onPointerDownOutside={(e) => busy && e.preventDefault()}
          onEscapeKeyDown={(e) => busy && e.preventDefault()}
        >
          <DialogTitle>
            {rows.find((r) => stockIssueKey(r.local_id, r.simulacao) === selected)?.local_nome ||
              focusStore?.storeName ||
              "Divergências de estoque"}
          </DialogTitle>
          <DialogDescription>
            Enviado × conferido, por caixa. Ajuste somente a diferença.
          </DialogDescription>
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          {target ? (
            <div className="space-y-4">
              <strong>
                {target.produto} · {target.caixa}
              </strong>
              <p>
                {target.diferenca > 0
                  ? `Retirar ${target.diferenca} un. do CD simulado.`
                  : `Devolver ${-target.diferenca} un. ao CD simulado.`}
              </p>
              <p className="text-sm text-muted-foreground">
                O ajuste considera o saldo de referência do pedido e os ajustes simulados anteriores
                deste produto no mesmo CD. O estoque real permanece intacto.
              </p>
              {target.diferenca < 0 && (
                <label className="flex gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={physical}
                    disabled={busy}
                    onChange={(e) => setPhysical(e.target.checked)}
                  />
                  Confirmo o retorno físico ao CD neste teste.
                </label>
              )}
              <textarea
                className={control + " w-full"}
                aria-label="Motivo do ajuste"
                placeholder="Motivo / observação da gestão"
                value={reason}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <button
                  className={control}
                  disabled={busy}
                  onClick={() => {
                    setTarget(null);
                    setError("");
                  }}
                >
                  Voltar
                </button>
                <button
                  className={control + " bg-primary text-primary-foreground disabled:opacity-50"}
                  disabled={busy || reason.trim().length < 3 || (target.diferenca < 0 && !physical)}
                  onClick={() => void save()}
                >
                  {busy ? "Ajustando…" : "Confirmar ajuste simulado"}
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              {detailLoading && (
                <p role="status" className="pb-2 text-xs text-muted-foreground">
                  Consultando saldos de referência…
                </p>
              )}
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    {[
                      "Produto / caixa",
                      "CD ref.",
                      "Loja antes",
                      "PAR",
                      "Enviado",
                      "Conferido",
                      "Diferença",
                      "Ajuste no CD",
                    ].map((h) => (
                      <th className="p-2" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => {
                    const d = details[r.operacao_id]?.divergences.find(
                      (x) => x.box === r.caixa && x.lineId === r.linha,
                    );
                    return (
                      <tr
                        key={`${r.operacao_id}|${r.caixa}|${r.linha}`}
                        className={
                          r.ajustado_em ? "border-b bg-emerald-50" : "border-b bg-amber-50/60"
                        }
                      >
                        <td className="p-2">
                          <strong>{r.produto}</strong>
                          <div className="text-xs text-muted-foreground">
                            {r.caixa} · #{r.vm_id} · {r.simulacao ? "Simulação" : "Real"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {r.rota}
                            {r.tipo === "extra" ? " · fora da picklist" : ""}
                          </div>
                        </td>
                        <td
                          className="p-2 tabular-nums"
                          title={
                            d?.referenceAt
                              ? `Consulta atual: ${date(d.referenceAt)}`
                              : "Registrado no pedido"
                          }
                        >
                          {d?.cdStock ?? "—"}
                        </td>
                        <td className="p-2 tabular-nums">{d?.storeBefore ?? "—"}</td>
                        <td className="p-2 tabular-nums">{d?.par ?? "—"}</td>
                        <td className="p-2 tabular-nums">{r.enviado}</td>
                        <td className="p-2 tabular-nums">{r.conferido}</td>
                        <td className="p-2 font-semibold tabular-nums">
                          {r.diferenca > 0 ? "+" : ""}
                          {r.diferenca}
                        </td>
                        <td className="p-2">
                          {r.ajustado_em ? (
                            <div>
                              <strong className="text-emerald-800">
                                Ajustado · {r.antes} → {r.depois} un.
                              </strong>
                              <div className="text-xs">
                                {date(r.ajustado_em)} · {r.motivo}
                              </div>
                              <span className="text-xs text-muted-foreground" title={r.ator || ""}>
                                Responsável: {r.ator_nome || r.ator}
                              </span>
                            </div>
                          ) : r.simulacao ? (
                            <button
                              className={control + " whitespace-nowrap"}
                              onClick={() => {
                                setTarget(r);
                                setReason("");
                                setPhysical(false);
                                setError("");
                              }}
                            >
                              {r.diferenca > 0
                                ? `Retirar ${r.diferenca} do CD`
                                : `Devolver ${-r.diferenca} ao CD`}
                            </button>
                          ) : (
                            <span className="text-xs">Ajuste real bloqueado</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!items.length && (
                    <tr>
                      <td colSpan={8} className="p-4">
                        Nenhuma divergência restante neste filtro.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
