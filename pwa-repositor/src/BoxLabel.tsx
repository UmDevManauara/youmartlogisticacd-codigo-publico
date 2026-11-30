import { useEffect, useMemo, useRef, useState } from "react";
import { renderBoxLabel } from "../../shared/box-label";
import { Printer } from "lucide-react";
import type { PackingBox } from "./domain";
import { api } from "./connection";

export default function BoxLabel({
  box,
  store,
  operationId,
  reprint = false,
}: {
  box: PackingBox;
  store: string;
  operationId?: string;
  reprint?: boolean;
}) {
  const [error, setError] = useState(""),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const key = `ym-print:${operationId || "local"}:${box.id}`;
  const mounted = useRef(true),
    inFlight = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [job, setJob] = useState<{ id: string; phase: "pending" | "processed" | "failed" } | null>(
    () => {
      try {
        return JSON.parse(localStorage.getItem(key) || "null");
      } catch {
        return null;
      }
    },
  );
  function record(id: string, phase: "pending" | "processed" | "failed") {
    const value = { id, phase };
    if (mounted.current) setJob(value);
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* The server remains authoritative. */
    }
  }
  const label = useMemo(() => {
    try {
      return {
        src:
          "data:image/svg+xml;charset=utf-8," +
          encodeURIComponent(renderBoxLabel(store, box.code).svg),
        error: "",
      };
    } catch {
      return {
        src: "",
        error: "Não foi possível gerar a etiqueta. Confira o local e o código da caixa.",
      };
    }
  }, [store, box.code]);
  async function print() {
    if (inFlight.current) return;
    if (!operationId) {
      setError("Esta etiqueta ainda não está vinculada à operação do servidor.");
      return;
    }
    setError("");
    setStatus("");
    setBusy(true);
    inFlight.current = true;
    try {
      const result =
        job?.phase === "pending"
          ? { jobId: job.id }
          : await api<{ jobId: string }>("print", { operationId, boxId: box.id });
      record(result.jobId, "pending");
      setStatus("Impressão solicitada. Aguardando o computador.");
      for (let attempt = 0; attempt < 20; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        if (!mounted.current) return;
        const job = await api<{ status: string; error?: string }>(
          "print/status?id=" + encodeURIComponent(result.jobId),
        );
        if (job.status === "impresso") {
          record(result.jobId, "processed");
          setStatus("Processado pelo computador. Confira a etiqueta impressa e fixe na caixa.");
          return;
        }
        if (job.status === "falhou") {
          record(result.jobId, "failed");
          throw Error(job.error || "O computador não conseguiu imprimir.");
        }
      }
      setStatus("Impressão pendente. Consulte novamente quando o computador estiver conectado.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível enviar a etiqueta.");
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <>
      <div className="print-label">
        {label.src && (
          <img
            className="label-artwork"
            src={label.src}
            alt={`Etiqueta ${box.code} para ${store}`}
          />
        )}
      </div>
      {label.error && (
        <p role="alert" className="hint">
          {label.error}
        </p>
      )}
      {error && (
        <p role="alert" className="hint">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="hint label-success">
          {status}
        </p>
      )}
      {!status && job?.phase === "pending" && (
        <p className="hint" role="status">
          Impressão solicitada. Consulte o envio antes de pedir outra etiqueta.
        </p>
      )}
      <button className="primary" disabled={!label.src || busy} onClick={print}>
        <Printer size={18} />
        {busy
          ? "Aguardando computador…"
          : job?.phase === "pending"
            ? "Consultar impressão solicitada"
            : reprint || job?.phase === "processed"
              ? "Reimprimir etiqueta"
              : "Imprimir etiqueta"}
      </button>
      <details className="task-extra">
        <summary>Informações da impressão</summary>
        <p className="hint">
          Formato 100 × 50 mm. O computador confirma o processamento do comando; confira a impressão
          física antes de liberar a caixa.
        </p>
      </details>
    </>
  );
}
