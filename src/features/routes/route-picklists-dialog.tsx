import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { listarPicklistsDeRota, conferirManifestoRota } from "@/lib/route-checklist.functions";
import type { RouteChecklist } from "@/lib/route-checklist";
import { downloadRouteChecklistPdf } from "./route-checklist-pdf";
export function RoutePicklistsDialog({
  open,
  onClose,
  initialDate,
}: {
  open: boolean;
  onClose: () => void;
  initialDate: string;
}) {
  const list = useServerFn(listarPicklistsDeRota),
    check = useServerFn(conferirManifestoRota);
  const loadedDate = useRef("");
  const [date, setDate] = useState(initialDate),
    [routes, setRoutes] = useState<RouteChecklist[]>([]),
    [loading, setLoading] = useState(true),
    [refreshing, setRefreshing] = useState(false),
    [busy, setBusy] = useState<string | null>(null),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0),
    [notice, setNotice] = useState("");
  useEffect(() => {
    if (open) {
      loadedDate.current = "";
      setDate(initialDate);
      setError("");
      setNotice("");
    }
  }, [open, initialDate]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(loadedDate.current !== date);
    setRefreshing(true);
    list({ data: { date } })
      .then((r) => {
        if (active) {
          loadedDate.current = date;
          setRoutes(r);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => {
      active = false;
    };
  }, [open, date, revision, list]);
  useEffect(() => {
    if (!open || busy) return;
    const timer = setInterval(() => {
      if (!document.hidden) setRevision((r) => r + 1);
    }, 10000);
    return () => clearInterval(timer);
  }, [open, busy]);
  async function generate(id: string) {
    if (busy) return;
    setBusy(id);
    setError("");
    setNotice("");
    try {
      const manifest = await check({ data: { id } });
      await downloadRouteChecklistPdf(manifest);
      setNotice("PDF de checagem gerado.");
    } catch (e) {
      setError((e as Error).message);
      setRevision((r) => r + 1);
    } finally {
      setBusy(null);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value && !busy) onClose();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl"
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <DialogTitle>Picklist de rota</DialogTitle>
        <DialogDescription>
          Confira os pedidos por rota. O PDF é liberado quando toda a separação estiver concluída.
        </DialogDescription>
        <div className="flex items-center gap-2">
          <label className="text-sm">
            Dia da rota{" "}
            <input
              type="date"
              aria-label="Dia da rota"
              className="ml-2 rounded-lg border p-2"
              value={date}
              disabled={!!busy}
              onChange={(e) => {
                setError("");
                setNotice("");
                setDate(e.target.value);
              }}
            />
          </label>
          <button
            className="rounded-lg border px-3 py-2 text-sm"
            disabled={refreshing || !!busy}
            onClick={() => {
              setError("");
              setRevision((r) => r + 1);
            }}
          >
            Atualizar
          </button>
        </div>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-emerald-700">
            {notice}
          </p>
        )}
        {loading ? (
          <p role="status">Conferindo pedidos e volumes das rotas…</p>
        ) : (
          <div className="space-y-3">
            {routes.map((route) => (
              <article className="rounded-xl border p-4" key={route.id}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{route.title}</h3>
                    <p className="text-sm text-muted-foreground">
                      {route.date.split("-").reverse().join("/")} · {route.driver}
                      {route.plate ? " · " + route.plate : ""}
                    </p>
                    <p className="mt-1 text-sm">
                      {route.completed}/{route.total} picklists concluídas · {route.stores.length}{" "}
                      lojas · {route.boxes} caixas · {route.packs} packs
                    </p>
                  </div>
                  <button
                    className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-40"
                    disabled={!route.ready || !!busy}
                    onClick={() => void generate(route.id)}
                  >
                    {busy === route.id
                      ? "Conferindo e gerando PDF…"
                      : "Checagem para o caminhão · PDF"}
                  </button>
                </div>
                {!route.total && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    Nenhuma picklist vinculada a esta rota.
                  </p>
                )}
                {!!route.orders.length && (
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer">Ver pedidos e pendências</summary>
                    <ul className="mt-2 divide-y">
                      {route.orders.map((order) => (
                        <li key={order.id} className="py-2">
                          <strong>{order.store}</strong> · #{order.picklist} ·{" "}
                          {order.ready ? "Concluída" : order.issues.join(" · ")}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            ))}
            {!routes.length && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Nenhuma rota programada para este dia.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
