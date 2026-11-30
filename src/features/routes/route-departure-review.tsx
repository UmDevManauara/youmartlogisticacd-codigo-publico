import { useState } from "react";
import { MoreVertical } from "lucide-react";
import {
  listarRotasLocais,
  decidirSaidaRotaLocal,
  type LocalTruckRoute,
} from "@/lib/local-routes.functions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
export function RouteDepartureReview({ sessionId, label }: { sessionId: string; label: string }) {
  const [open, setOpen] = useState(false),
    [route, setRoute] = useState<LocalTruckRoute | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function load() {
    setBusy(true);
    setError("");
    try {
      const rows = await listarRotasLocais();
      setRoute(rows.find((r) => r.id === sessionId) || null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function decide(approve: boolean) {
    const request = route?.departure.request;
    if (!request || busy) return;
    setBusy(true);
    setError("");
    try {
      await decidirSaidaRotaLocal({ data: { requestId: request.id, approve } });
      window.dispatchEvent(new Event("youmart-departure-updated"));
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const request = route?.departure.request;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" aria-label={`Opções da rota · ${label}`}>
            <MoreVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              setRoute(null);
              setOpen(true);
              void load();
            }}
          >
            Revisar saída
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent className="theme-light max-h-[90dvh] overflow-auto bg-background sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Revisar saída do caminhão</DialogTitle>
            <DialogDescription>
              {label}. Confira a carga antes de autorizar uma saída incompleta.
            </DialogDescription>
          </DialogHeader>
          {busy && !route ? (
            <p role="status">Consultando solicitação…</p>
          ) : !request ? (
            <p>Nenhuma solicitação de saída incompleta para esta rota.</p>
          ) : (
            <div className="space-y-4">
              <p className="text-sm">
                <strong>
                  {request.status === "pendente"
                    ? "Aguardando decisão"
                    : request.status === "aprovado"
                      ? "Saída aprovada"
                      : request.status === "cancelado"
                        ? "Pedido cancelado automaticamente"
                        : "Saída recusada"}
                </strong>
                <br />
                {request.motivo}
                {request.decisao && (
                  <>
                    <br />
                    Decisão: {request.decisao}
                  </>
                )}
              </p>
              <div className="space-y-2">
                {route!.departure.manifest.map((item) => (
                  <div className="rounded-xl border p-3 text-sm" key={item.id}>
                    <strong>{item.loja}</strong>
                    <p>
                      {item.coletadas.length}/{item.previstas.length} caixas coletadas
                      {!item.pronta ? " · Separação ainda não pronta" : ""}
                    </p>
                    <p className="break-words text-muted-foreground">
                      Faltam:{" "}
                      {item.previstas.filter((code) => !item.coletadas.includes(code)).join(", ") ||
                        (!item.pronta ? "aguardando separação" : "nenhuma caixa")}
                    </p>
                  </div>
                ))}
              </div>
              {request.status === "pendente" && (
                <>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" disabled={busy} onClick={() => void decide(false)}>
                      Recusar
                    </Button>
                    <Button disabled={busy} onClick={() => void decide(true)}>
                      Aprovar saída
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button variant="outline" disabled={busy} onClick={() => void load()}>
            Atualizar solicitação
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
