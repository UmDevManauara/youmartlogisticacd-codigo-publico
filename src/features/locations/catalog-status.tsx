import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { catalogStatus, refreshCatalog } from "@/lib/shared-catalog.functions";
import { Button } from "@/components/ui/button";
export function CatalogStatus() {
  const get = useServerFn(catalogStatus),
    start = useServerFn(refreshCatalog);
  const [status, setStatus] = useState<Awaited<ReturnType<typeof get>> | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function load() {
    try {
      setStatus(await get());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Falha ao consultar catálogo");
    }
  }
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 60000);
    return () => clearInterval(timer);
  }, []);
  return (
    <details className="panel-card rounded-2xl p-4">
      <summary className="cursor-pointer font-semibold">
        Catálogo e fotos dos produtos{" "}
        {status ? `· ${status.products} produtos · ${status.photos} fotos salvas` : ""}
      </summary>
      <p className="my-2 text-sm text-muted-foreground">
        Atualização automática a cada hora. Última atualização concluída:{" "}
        {status?.state.ultimo_sucesso
          ? new Date(status.state.ultimo_sucesso).toLocaleString("pt-BR")
          : "primeira carga em andamento"}
        . {status?.run?.status === "running" ? "Atualizando em segundo plano." : ""}
      </p>
      {message && (
        <p role="status" className="mb-2 text-sm">
          {message}
        </p>
      )}
      <Button
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await start();
            setMessage("Atualização solicitada. Os dados atuais permanecem disponíveis.");
            await load();
          } catch (e) {
            setMessage(e instanceof Error ? e.message : "Falha ao solicitar atualização");
          } finally {
            setBusy(false);
          }
        }}
      >
        Atualizar catálogo agora
      </Button>
    </details>
  );
}
