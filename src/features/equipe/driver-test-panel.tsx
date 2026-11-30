import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import QRCode from "qrcode";
import {
  prepararTesteMotorista,
  consultarTesteMotorista,
  conectarTesteMotorista,
  encerrarTesteMotorista,
  type DriverTestStatus,
} from "@/lib/driver.functions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
function Code({ value, label }: { value: string; label: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, { width: 280, margin: 4, errorCorrectionLevel: "M" })
      .then((x) => {
        if (active) setUrl(x);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [value]);
  return (
    <div className="rounded-xl border bg-white p-3 text-center text-slate-900">
      <p className="text-sm font-semibold">{label}</p>
      {url ? (
        <img src={url} alt={label} className="mx-auto aspect-square w-52" />
      ) : (
        <p>Gerando QR…</p>
      )}
      <p className="break-all font-mono text-xs">
        {label === "Conectar celular" ? "Escaneie com a câmera do celular" : value}
      </p>
    </div>
  );
}
export function DriverTestPanel() {
  const create = useServerFn(prepararTesteMotorista),
    get = useServerFn(consultarTesteMotorista),
    connect = useServerFn(conectarTesteMotorista),
    end = useServerFn(encerrarTesteMotorista);
  const [open, setOpen] = useState(false),
    [status, setStatus] = useState<DriverTestStatus | null>(null),
    [link, setLink] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      setStatus(await get());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao consultar teste");
    }
  }, [get]);
  useEffect(() => {
    if (!open) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 10000);
    return () => clearInterval(timer);
  }, [open, refresh]);
  function access(token: string) {
    setLink(new URL("/motorista/index.html#teste=" + token, window.location.origin).href);
  }
  async function prepare() {
    setBusy(true);
    try {
      const fixture = await create();
      access(fixture.accessToken);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao preparar teste");
    } finally {
      setBusy(false);
    }
  }
  async function reconnect() {
    if (!status) return;
    setBusy(true);
    try {
      access((await connect({ data: { sessionId: status.sessionId } })).accessToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao gerar acesso");
    } finally {
      setBusy(false);
    }
  }
  async function finish() {
    if (!status) return;
    if (
      !confirm(
        "Encerrar o acesso a este teste? Os registros serão preservados. Sincronize o celular antes de continuar.",
      )
    )
      return;
    setBusy(true);
    try {
      await end({ data: { sessionId: status.sessionId } });
      setLink("");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao encerrar");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="outline" className="w-full" onClick={() => setOpen(true)}>
        Teste isolado · Youmart CD
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="theme-light max-h-[94dvh] overflow-y-auto bg-background sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Teste do motorista · Youmart CD</DialogTitle>
            <DialogDescription>
              Mesmo aplicativo, leituras e validação de GPS. Os dados de chegada e entrega ficam no
              simulador local, sem enviar ao Youmart Geral ou VM.
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {!status ? (
            <Button onClick={() => void prepare()} disabled={busy}>
              {busy ? "Preparando…" : "Preparar rota e duas caixas de teste"}
            </Button>
          ) : (
            <>
              <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-950">
                <strong>TESTE ATIVO — SOMENTE YOUMART CD</strong>
                <p>
                  {status.date.split("-").reverse().join("/")} · {status.stage} · {status.loaded}/2
                  caixas coletadas · {status.unloaded}/2 descarregadas
                </p>
                <p>
                  {status.outbox.length} mensagem(ns) registrada(s) no simulador. Nenhuma enviada ao
                  Geral.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void refresh()}>
                  Atualizar andamento
                </Button>
                {!link && (
                  <Button disabled={busy} onClick={() => void reconnect()}>
                    Gerar link para conectar celular
                  </Button>
                )}
                <Button variant="outline" disabled={busy} onClick={() => void finish()}>
                  Encerrar teste
                </Button>
              </div>
              {link && (
                <div className="rounded-xl border p-3">
                  <Code value={link} label="Conectar celular" />
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 block text-center text-sm underline"
                  >
                    Abrir teste neste navegador
                  </a>
                  <Button
                    variant="outline"
                    className="mt-2 w-full"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(link)
                        .catch(() => setError("Não foi possível copiar. Use o QR de conexão."))
                    }
                  >
                    Copiar link para o celular
                  </Button>
                </div>
              )}
              <p className="text-sm text-muted-foreground">
                Depois de abrir o aplicativo, use “Registrar caixa” para ler as duas etiquetas
                abaixo. Você pode escaneá-las na tela do computador.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {status.codes.map((code, i) => (
                  <Code key={code} value={code} label={`Caixa de teste ${i + 1}`} />
                ))}
              </div>
              <details>
                <summary className="cursor-pointer text-sm">
                  QR para testar o aviso de caixa errada
                </summary>
                <Code value="OUTRO-CAMINHAO-TESTE" label="Caixa de outro caminhão" />
              </details>
              <details>
                <summary className="cursor-pointer text-sm">
                  Dados que seriam enviados ao Geral
                </summary>
                {status.outbox.length ? (
                  status.outbox.map((e) => (
                    <pre
                      key={e.eventId}
                      className="mt-2 overflow-auto rounded-xl bg-muted p-3 text-xs"
                    >
                      {JSON.stringify(e.payload, null, 2)}
                    </pre>
                  ))
                ) : (
                  <p className="mt-2 text-sm text-muted-foreground">
                    As mensagens aparecerão ao registrar chegada e entrega.
                  </p>
                )}
              </details>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
