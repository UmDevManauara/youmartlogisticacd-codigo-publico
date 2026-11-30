import { useEffect, useState } from "react";
import BoxLabel from "./BoxLabel";
import type { PackingBox } from "./domain";
export default function ManagementLabel() {
  const [token, setToken] = useState(""),
    [label, setLabel] = useState<{ box: PackingBox; store: string; operationId: string } | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.origin === location.origin &&
        event.source === window.parent &&
        event.data?.type === "ym-cd-label-auth" &&
        typeof event.data.token === "string"
      )
        setToken(event.data.token);
    };
    window.addEventListener("message", receive);
    window.parent.postMessage({ type: "ym-cd-label-ready" }, location.origin);
    return () => window.removeEventListener("message", receive);
  }, []);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const query = new URLSearchParams(location.search);
    const params = new URLSearchParams({
      operationId: query.get("operationId") || "",
      boxId: query.get("boxId") || "",
    });
    void fetch("/api/pwa/gestao/label?" + params, {
      cache: "no-store",
      headers: { "x-youmart-geral-token": token },
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw Error(body.error || "Etiqueta indisponível.");
        setLabel(body);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [token]);
  return (
    <main className="management-label">
      <h2>Etiqueta da caixa</h2>
      {error ? (
        <p role="alert">{error}</p>
      ) : label ? (
        <BoxLabel box={label.box} store={label.store} operationId={label.operationId} reprint />
      ) : (
        <p role="status">Carregando etiqueta…</p>
      )}
    </main>
  );
}
