import { useCallback, useEffect, useRef, useState } from "react";
import {
  listarSolicitacoesSaida,
  type DepartureNotification,
} from "@/lib/departure-notifications.functions";
import { decidirSaidaRotaLocal } from "@/lib/local-routes.functions";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

const noticeKey = (r: DepartureNotification) => `${r.id}:${r.notifiedAt}`;
export function DepartureNotifications({
  openSignal,
  onCount,
}: {
  openSignal: number;
  onCount: (n: number) => void;
}) {
  const [requests, setRequests] = useState<DepartureNotification[]>([]),
    [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [loadError, setLoadError] = useState("");
  const seen = useRef(new Set<string>()),
    fetching = useRef(false),
    epoch = useRef(0),
    alive = useRef(true),
    mutating = useRef(false);
  const rows = useRef(requests);
  rows.current = requests;
  const current = requests.find((r) => r.id === selected);
  const poll = useCallback(async () => {
    if (fetching.current || mutating.current || document.visibilityState === "hidden") return;
    fetching.current = true;
    const version = epoch.current;
    try {
      const next = await listarSolicitacoesSaida();
      if (!alive.current || version !== epoch.current) return;
      setRequests(next);
      onCount(next.length);
      setLoadError("");
      setSelected((id) => {
        if (id && next.some((r) => r.id === id)) return id;
        const unread = next.find((r) => !seen.current.has(noticeKey(r)));
        return unread?.id || null;
      });
    } catch (e) {
      if (alive.current && version === epoch.current) setLoadError((e as Error).message);
    } finally {
      fetching.current = false;
    }
  }, [onCount]);
  useEffect(() => {
    alive.current = true;
    void poll();
    const timer = setInterval(() => void poll(), 3000);
    const resume = () => void poll();
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      alive.current = false;
      epoch.current++;
      clearInterval(timer);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [poll]);
  useEffect(() => {
    if (!openSignal) return;
    const first = rows.current[0];
    if (first) setSelected(first.id);
    void poll();
  }, [openSignal, poll]);
  useEffect(() => {
    setError("");
  }, [selected]);
  const dismiss = () => {
    if (busy) return;
    if (current) seen.current.add(noticeKey(current));
    setSelected(null);
  };
  async function decide(approve: boolean) {
    if (!current || mutating.current) return;
    mutating.current = true;
    epoch.current++;
    setBusy(true);
    setError("");
    try {
      await decidirSaidaRotaLocal({
        data: { requestId: current.id, approve },
      });
      window.dispatchEvent(new Event("youmart-departure-updated"));
      seen.current.add(noticeKey(current));
      setRequests((old) => old.filter((r) => r.id !== current.id));
      onCount(requests.length - 1);
      setSelected(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      mutating.current = false;
      epoch.current++;
      setBusy(false);
      void poll();
    }
  }
  return (
    <>
      {loadError && !current && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 max-w-sm rounded-xl border bg-background p-3 text-sm shadow"
        >
          {loadError}
          <Button size="sm" variant="ghost" onClick={() => void poll()}>
            Tentar novamente
          </Button>
        </div>
      )}
      <Dialog open={!!current} onOpenChange={(open) => !open && dismiss()}>
        <DialogContent
          className="theme-light max-h-[90dvh] overflow-y-auto bg-background sm:max-w-2xl"
          onEscapeKeyDown={(e) => busy && e.preventDefault()}
          onPointerDownOutside={(e) => busy && e.preventDefault()}
        >
          <DialogTitle>Motorista solicita liberação de saída</DialogTitle>
          <DialogDescription>
            {current?.driver} · {current?.route || "Rota do caminhão"} ·{" "}
            {current?.date?.split("-").reverse().join("/")}
          </DialogDescription>
          {current && (
            <>
              <p className="rounded-xl bg-amber-50 p-3 text-sm">
                <strong>Motivo do motorista</strong>
                <br />
                {current.reason}
              </p>
              <p className="text-xs text-muted-foreground">
                Solicitado em{" "}
                {new Date(current.requestedAt).toLocaleString("pt-BR", {
                  timeZone: "America/Manaus",
                })}
                {current.attempts > 1 ? ` · Reenviado ${current.attempts - 1} vez(es)` : ""} ·{" "}
                {requests.length} pedido(s) aguardando decisão
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left">
                      <th className="p-2">Loja</th>
                      <th className="p-2">Embarcadas</th>
                      <th className="p-2">Pendência</th>
                    </tr>
                  </thead>
                  <tbody>
                    {current.manifest.map((m) => {
                      const missing = m.previstas.filter((c) => !m.coletadas.includes(c));
                      return (
                        <tr
                          key={m.id}
                          className={
                            !m.pronta || missing.length || !m.previstas.length
                              ? "border-b bg-amber-50"
                              : "border-b"
                          }
                        >
                          <td className="p-2 font-medium">{m.loja}</td>
                          <td className="p-2">
                            {m.coletadas.length}/{m.previstas.length}
                          </td>
                          <td className="p-2">
                            {missing.join(", ") ||
                              (!m.pronta
                                ? "Separação ainda não pronta"
                                : !m.previstas.length
                                  ? "Sem caixas disponíveis"
                                  : "Nenhuma")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" disabled={busy} onClick={dismiss}>
                  Depois
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => void decide(false)}>
                  Negar liberação
                </Button>
                <Button disabled={busy} onClick={() => void decide(true)}>
                  {busy ? "Salvando decisão…" : "Permitir liberação"}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
