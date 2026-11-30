import { useEffect, useState } from "react";
import { listarCaixasPendentes, encaminharCaixaPendente } from "@/lib/box-pending.functions";
import { listarRotasLocais, type LocalTruckRoute } from "@/lib/local-routes.functions";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { historyPosition } from "@/lib/logistics-history";
const states: Record<string, string> = {
  aguardando_gestao: "Aguardando gestão",
  recoleta: "Recoleta necessária",
  nova_rota: "Nova rota indicada",
  resolvida: "Resolvida",
};
const field = "rounded-lg border border-border bg-background p-2 text-sm";
export function PendingBoxesHistory({ refreshKey = 0 }: { refreshKey?: number }) {
  const [search, setSearch] = useState(""),
    [state, setState] = useState<"pending" | "all" | "resolvida">("pending"),
    [page, setPage] = useState(0),
    [version, setVersion] = useState(0);
  const [report, setReport] = useState<Awaited<ReturnType<typeof listarCaixasPendentes>>>(),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [selected, setSelected] = useState<any>(null),
    [action, setAction] = useState<"recoleta" | "nova_rota" | "resolvida">("recoleta"),
    [reason, setReason] = useState(""),
    [routeId, setRouteId] = useState(""),
    [routes, setRoutes] = useState<LocalTruckRoute[]>([]),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let stopped = false;
    setLoading(true);
    const timer = setTimeout(() => {
      void listarCaixasPendentes({ data: { search, state, page } })
        .then((r) => {
          if (!stopped) setReport(r);
        })
        .catch((e) => {
          if (!stopped) setError(e.message);
        })
        .finally(() => {
          if (!stopped) setLoading(false);
        });
    }, 200);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [search, state, page, version, refreshKey]);
  useEffect(() => {
    if (!selected) return;
    let stopped = false;
    void listarRotasLocais()
      .then((r) => {
        if (!stopped) setRoutes(r);
      })
      .catch((e) => {
        if (!stopped) setError(e.message);
      });
    return () => {
      stopped = true;
    };
  }, [selected]);
  const location = historyPosition(selected?.occurrence?.position);
  return (
    <section className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Caixas encontradas fora do destino, faltantes, com retorno ou encaminhamento para outra
        rota.
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          aria-label="Buscar caixa pendente"
          className={field + " flex-1"}
          value={search}
          placeholder="Caixa ou loja"
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
        <select
          aria-label="Estado da caixa"
          className={field}
          value={state}
          onChange={(e) => {
            setState(e.target.value as typeof state);
            setPage(0);
          }}
        >
          <option value="pending">Aguardando encaminhamento</option>
          <option value="all">Todas</option>
          <option value="resolvida">Resolvidas</option>
        </select>
        <button className={field} disabled={loading} onClick={() => setVersion((v) => v + 1)}>
          Atualizar
        </button>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40">
            <tr>
              {["Caixa", "Encontrada em", "Destino correto", "Situação", "Rota responsável"].map(
                (t) => (
                  <th key={t} className="p-3">
                    {t}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="p-4">
                  Carregando caixas…
                </td>
              </tr>
            ) : (
              report?.rows.map((r) => (
                <tr
                  key={r.id}
                  className="cursor-pointer border-t border-border hover:bg-muted/30"
                  onClick={() => {
                    setSelected(r);
                    setReason("");
                    setRouteId(r.rota_id || "");
                    setAction(r.estado === "nova_rota" ? "nova_rota" : "recoleta");
                    setError("");
                  }}
                >
                  <td className="p-3">
                    <button className="font-medium text-primary">{r.codigo}</button>
                  </td>
                  <td className="p-3">{r.found?.nome || "Não informado"}</td>
                  <td className="p-3">{r.destination?.nome || "A identificar"}</td>
                  <td className="p-3">
                    <span className="rounded-full bg-orange-100 px-2 py-1 text-xs text-orange-950">
                      {states[r.estado] || r.estado}
                    </span>
                  </td>
                  <td className="p-3">{r.route?.rota?.title || "A definir"}</td>
                </tr>
              ))
            )}
            {!loading && !report?.rows.length && (
              <tr>
                <td colSpan={5} className="p-4 text-muted-foreground">
                  Nenhuma caixa com pendência neste filtro.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {report && !loading && (
        <div className="flex items-center justify-between text-xs">
          <span>{report.total} caixas</span>
          <div className="flex gap-2">
            <button className={field} disabled={!page} onClick={() => setPage((v) => v - 1)}>
              Anterior
            </button>
            <button
              className={field}
              disabled={(page + 1) * 50 >= report.total}
              onClick={() => setPage((v) => v + 1)}
            >
              Próxima
            </button>
          </div>
        </div>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(v) => {
          if (!v && !busy) setSelected(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
          <DialogTitle>Caixa {selected?.codigo}</DialogTitle>
          <DialogDescription>
            Encontrada em {selected?.found?.nome || "local não informado"} · Destino:{" "}
            {selected?.destination?.nome || "a identificar"}
          </DialogDescription>
          <p className="text-sm">{selected?.occurrence?.motivo}</p>
          {selected?.occurrence?.relato && (
            <p className="rounded-xl bg-muted/40 p-3 text-sm">
              Relato: {selected.occurrence.relato}
            </p>
          )}
          {location && (
            <a
              className="text-sm text-primary underline"
              target="_blank"
              rel="noopener noreferrer"
              href={`https://www.google.com/maps?q=${location.latitude},${location.longitude}`}
            >
              Ver localização registrada ↗
            </a>
          )}
          <form
            className="grid gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              setError("");
              try {
                await encaminharCaixaPendente({
                  data: { id: selected.id, action, reason, routeId: routeId || null },
                });
                setSelected(null);
                setVersion((v) => v + 1);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Encaminhamento
              <select
                className={field + " mt-1 w-full"}
                value={action}
                disabled={busy}
                onChange={(e) => setAction(e.target.value as typeof action)}
              >
                <option value="recoleta">Programar recoleta</option>
                <option value="nova_rota">Indicar nova rota</option>
                <option value="resolvida">Confirmar resolução</option>
              </select>
            </label>
            {action !== "resolvida" && (
              <label>
                Rota responsável pelo encaminhamento
                <select
                  className={field + " mt-1 w-full"}
                  value={routeId}
                  disabled={busy}
                  required={action === "nova_rota"}
                  onChange={(e) => setRouteId(e.target.value)}
                >
                  <option value="">A definir</option>
                  {routes
                    .filter((r) => !r.summary?.encerramento)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.route.title} · {r.route.date.split("-").reverse().join("/")}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              Orientação / motivo
              <textarea
                className={field + " mt-1 w-full"}
                value={reason}
                disabled={busy}
                required
                minLength={5}
                maxLength={1000}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <button className={field + " bg-primary text-primary-foreground"} disabled={busy}>
              {busy ? "Salvando…" : "Registrar encaminhamento"}
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
