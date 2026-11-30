import { useEffect, useState } from "react";
import { ArrowLeft, RefreshCw, Check } from "lucide-react";
import { api, deviceId, refresh, sync, connectionStatus } from "./connection";
import type { Pick } from "./domain";
import {
  beverageGroups,
  beverageProducts,
  isBeverage,
  looseDescription,
} from "../../shared/route-beverages";
type Group = ReturnType<typeof beverageGroups>[number];
type Response = {
  route: { id: string; title: string; date: string };
  groups: Group[];
  revisions: Record<string, number>;
};
export default function RouteBeverages({
  picks,
  userId,
  onClose,
}: {
  picks: Pick[];
  userId: string;
  onClose: () => void;
}) {
  const [route, setRoute] = useState<string>(),
    [data, setData] = useState<Response>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [totals, setTotals] = useState<Record<string, string>>({}),
    [counts, setCounts] = useState<Record<string, string>>({}),
    [done, setDone] = useState(false),
    [retryPending, setRetryPending] = useState(false);
  const routes = [
    ...new Map(
      picks
        .filter(
          (p) =>
            p.routeSessionId && beverageProducts(p).some(isBeverage) && p.status !== "separated",
        )
        .map((p) => [
          p.routeSessionId!,
          { id: p.routeSessionId!, title: p.route, date: p.routeDate },
        ]),
    ).values(),
  ];
  const key = (r: string) => `ym-route-beverages:${userId}:${deviceId()}:${r}`;
  async function load(id: string) {
    setBusy(true);
    setError("");
    try {
      await sync();
      if (connectionStatus().queued || connectionStatus().blocked)
        throw Error("Sincronize os registros pendentes antes de abrir a rota.");
      const r = await api<Response>("beverages?routeId=" + id);
      setData(r);
      setRoute(id);
      setRetryPending(!!localStorage.getItem(key(id) + ":pending"));
      const draft = JSON.parse(localStorage.getItem(key(id)) || "{}");
      setTotals(draft.totals || {});
      setCounts(draft.counts || {});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (route) localStorage.setItem(key(route), JSON.stringify({ totals, counts }));
  }, [route, totals, counts]);
  const allocationKey = (a: { operationId: string; lineId: string }) =>
    `${a.operationId}:${a.lineId}`;
  function setTotal(g: Group, value: string) {
    setTotals((t) => ({ ...t, [g.key]: value }));
    if (value !== "" && Number(value) === g.requested)
      setCounts((c) => ({ ...c, ...Object.fromEntries(g.allocations.map((a) => [allocationKey(a), String(a.remaining)])) }));
  }
  const valid = (g: Group) =>
    totals[g.key] !== undefined &&
    totals[g.key] !== "" &&
    Number.isSafeInteger(Number(totals[g.key])) &&
    Number(totals[g.key]) >= 0 &&
    g.allocations.every(
      (a) =>
        counts[allocationKey(a)] !== undefined &&
        counts[allocationKey(a)] !== "" &&
        Number.isSafeInteger(Number(counts[allocationKey(a)])) &&
        Number(counts[allocationKey(a)]) >= 0 &&
        Number(counts[allocationKey(a)]) <= a.remaining,
    ) &&
    g.allocations.reduce((n, a) => n + Number(counts[allocationKey(a)]), 0) ===
      Number(totals[g.key]);
  async function confirm() {
    if (!data || !route || busy) return;
    setBusy(true);
    setError("");
    try {
      const saved = localStorage.getItem(key(route) + ":pending");
      const payload = saved
        ? JSON.parse(saved)
        : {
            routeId: route,
            device: deviceId(),
            commandId: crypto.randomUUID(),
            revisions: data.revisions,
            allocations: data.groups.flatMap((g) =>
              g.allocations.map((a) => ({
                operationId: a.operationId,
                lineId: a.lineId,
                quantity: Number(counts[allocationKey(a)]),
              })),
            ),
          };
      localStorage.setItem(key(route) + ":pending", JSON.stringify(payload));
      setRetryPending(true);
      await api("beverages", payload);
      localStorage.removeItem(key(route) + ":pending");
      localStorage.removeItem(key(route));
      await refresh();
      setDone(true);
    } catch (e) {
      if ((e as { status?: number }).status === 409) {
        localStorage.removeItem(key(route) + ":pending");
        setRetryPending(false);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="beverage-workspace">
      <header className="beverage-header">
        <button
          className="icon"
          disabled={busy}
          onClick={() => {
            if (route && !done) {
              setRoute(undefined);
              setData(undefined);
            } else onClose();
          }}
          aria-label="Voltar"
        >
          <ArrowLeft />
        </button>
        <h1>Separação de bebidas</h1>
        <button
          className="icon"
          aria-label="Atualizar lista"
          disabled={busy || !route}
          onClick={() => route && load(route)}
        >
          <RefreshCw />
        </button>
      </header>
      {busy && (
        <p className="beverage-loading" role="status">
          Aguarde, confirmando a rota…
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {done ? (
        <section className="beverage-success">
          <Check />
          <h2>Bebidas separadas</h2>
          <p>
            Quantidades registradas nos pedidos de cada loja. A sincronização continuará pelo fluxo
            existente.
          </p>
          <button className="primary" onClick={onClose}>
            Voltar à separação
          </button>
        </section>
      ) : !route ? (
        <main>
          <p>Escolha a rota e confira a quantidade de packs.</p>
          {routes.map((r) => (
            <button
              key={r.id}
              className="beverage-route"
              disabled={busy}
              onClick={() => load(r.id)}
            >
              <strong>{r.title}</strong>
              <small>{r.date?.split("-").reverse().join("/")}</small>
            </button>
          ))}
          {!routes.length && (
            <p>
              Nenhuma rota com bebidas pendentes. Vincule e libere os pedidos para o App Separação.
            </p>
          )}
        </main>
      ) : (
        data && (
          <>
            <main>
              <p>
                {data.route.title} · {data.route.date?.split("-").reverse().join("/")}
              </p>
              {data.groups.map((g) => (
                <section className="beverage-product" key={g.key}>
                  <h2>{g.name}</h2>
                  <p>
                    {looseDescription(g.requested, g.unitsPerPack)} previstos · {g.unitsPerPack}{" "}
                    un./fardo
                  </p>
                  <label>
                    {g.unitsPerPack > 1 ? "Quantidade de packs" : "Quantidade de unidades"}
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max={g.unitsPerPack > 1 ? Math.floor(g.requested / g.unitsPerPack) : g.requested}
                      step="1"
                      disabled={busy || retryPending}
                      value={totals[g.key] === undefined || totals[g.key] === "" ? "" : Math.floor(Number(totals[g.key]) / g.unitsPerPack)}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v !== "" && (!Number.isSafeInteger(Number(v)) || Number(v) < 0)) return;
                        setTotal(g, v === "" ? "" : String(Number(v) * g.unitsPerPack + (Number(totals[g.key] || 0) % g.unitsPerPack)));
                      }}
                    />
                  </label>
                  {g.unitsPerPack > 1 && g.requested % g.unitsPerPack !== 0 && (
                    <label>Unidades avulsas
                      <input type="number" inputMode="numeric" min="0" max={g.unitsPerPack - 1} step="1" disabled={busy || retryPending}
                        value={totals[g.key] === undefined ? "" : Number(totals[g.key] || 0) % g.unitsPerPack}
                        onChange={(e) => setTotal(g, String(Math.floor(Number(totals[g.key] || 0) / g.unitsPerPack) * g.unitsPerPack + Number(e.target.value)))} />
                    </label>
                  )}
                  {totals[g.key] && (
                    <small>{looseDescription(Number(totals[g.key]), g.unitsPerPack)}</small>
                  )}
                  <details
                    open={totals[g.key] !== undefined && Number(totals[g.key]) !== g.requested}
                  >
                    <summary>Distribuição por loja{valid(g) ? " · ✓" : ""}</summary>
                    <p>
                      Em caso de falta, informe quanto será enviado a cada loja. A soma deve bater
                      com o total contado.
                    </p>
                    {g.allocations.map((a) => (
                      <label key={allocationKey(a)} className="beverage-allocation">
                        <span>
                          {a.store}
                          <small>Pedido: {a.remaining} un.</small>
                        </span>
                        <input
                          type="number"
                          inputMode="numeric"
                          aria-label={`${g.name} para ${a.store}`}
                          min="0"
                          max={a.remaining}
                          disabled={busy || retryPending}
                          value={counts[allocationKey(a)] ?? ""}
                          onChange={(e) =>
                            setCounts((c) => ({ ...c, [allocationKey(a)]: e.target.value }))
                          }
                        />
                      </label>
                    ))}
                  </details>
                </section>
              ))}
              {!data.groups.length && (
                <p>Não há bebidas pendentes nesta rota. Pedidos novos aparecem ao atualizar.</p>
              )}
            </main>
            <footer className="beverage-dock">
              <button
                className="primary wide"
                disabled={
                  busy ||
                  (!retryPending && (!data.groups.length || data.groups.some((g) => !valid(g))))
                }
                onClick={confirm}
              >
                {retryPending
                  ? "Consultar confirmação anterior"
                  : "Confirmar separação das bebidas"}
              </button>
            </footer>
          </>
        )
      )}
    </div>
  );
}
