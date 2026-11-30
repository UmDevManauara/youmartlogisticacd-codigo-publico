import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { evidenciaEntrega } from "@/lib/driver.functions";
export function DeliveryEvidence({ operationId }: { operationId: string }) {
  const fetchEvidence = useServerFn(evidenciaEntrega);
  const [data, setData] = useState<Awaited<ReturnType<typeof evidenciaEntrega>> | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetchEvidence({ data: { operationId } })
      .then((d) => {
        if (active) setData(d);
      })
      .catch(() => {
        if (active)
          setError("Comprovação de entrega indisponível. Atualize para tentar novamente.");
      });
    return () => {
      active = false;
    };
  }, [operationId, fetchEvidence]);
  if (error) return <p className="cd-error">{error}</p>;
  if (!data) return null;
  return (
    <section className="my-4 rounded-xl border p-4">
      <h3 className="font-semibold">Conferência do motorista</h3>
      <p className="mt-1 text-sm">
        {data.coletadas.length}/{data.previstas.length} caixas coletadas · {data.entregues.length}{" "}
        descarregadas
      </p>
      {data.pendencia && <p className="mt-2 text-sm text-amber-800">Pendência: {data.pendencia}</p>}
      {data.gps && (
        <div
          className={`mt-2 rounded-lg p-3 text-sm ${data.gps.exception ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"}`}
        >
          <strong>
            {data.gps.exception
              ? "Entrega registrada fora do local / GPS não confirmado"
              : "Proximidade da loja confirmada"}
          </strong>
          <p>
            Distância: {data.gps.distance === null ? "indisponível" : `${data.gps.distance} m`} ·
            Precisão:{" "}
            {data.gps.position ? `±${Math.round(data.gps.position.accuracy)} m` : "indisponível"}
          </p>
          {data.gps.reason && (
            <p>
              Motivo: {data.gps.reason} · Registrada {data.gps.minutesAgo} min após a entrega.
            </p>
          )}
        </div>
      )}
      {data.geral_pendente && (
        <p className="mt-2 text-xs text-amber-800">Confirmação da rota local pendente.</p>
      )}
    </section>
  );
}
