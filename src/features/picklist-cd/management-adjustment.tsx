import { useEffect, useRef, useState } from "react";
import { listarRotasLocais, type LocalTruckRoute } from "@/lib/local-routes.functions";
import { cdCall } from "./cd-api";
import type { Operation } from "./management-model";
const stages = [
  ["estoque_pronto", "Aguardando caminhão"],
  ["coletado", "Embarcada"],
  ["transito", "Em trânsito"],
  ["entregue", "Aguardando repositor"],
  ["conferindo", "Em conferência"],
] as const;
export function ManagementAdjustment({
  operation,
  supply,
  onBusy,
  onDone,
}: {
  operation: Operation;
  supply: boolean;
  onBusy: (busy: boolean) => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [target, setTarget] = useState<string>(operation.etapa);
  const [reason, setReason] = useState("");
  const [route, setRoute] = useState("");
  const [routes, setRoutes] = useState<LocalTruckRoute[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const receipt = useRef({ payload: "", id: "" });
  useEffect(() => {
    let live = true;
    if (!supply)
      void listarRotasLocais()
        .then((r) => {
          if (live) setRoutes(r);
        })
        .catch((e) => {
          if (live) setError(e.message);
        });
    return () => {
      live = false;
    };
  }, [supply]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const payload = {
      operationId: operation.id,
      revision: operation.revisao,
      target: supply ? "supply" : target,
      reason: reason.trim(),
      routeId: route || null,
    };
    const serialized = JSON.stringify(payload);
    if (receipt.current.payload !== serialized)
      receipt.current = { payload: serialized, id: crypto.randomUUID() };
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      await cdCall("adjust-stage", { ...payload, commandId: receipt.current.id });
      await onDone(
        supply
          ? "Loja abastecida com sucesso na simulação. Nenhum envio ao VM."
          : "Etapa atualizada. Responsável, motivo e situação anterior registrados no histórico.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="grid gap-4 py-4">
      <p>
        {supply
          ? "Aplicar na loja as quantidades das caixas já separadas, sem usar a conferência do repositor."
          : "Correção excepcional da operação. O histórico anterior será preservado; o motorista receberá a situação corrigida."}
      </p>
      {supply && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
          {operation.simulacao
            ? "Simulação: atualiza somente o estoque de testes do Logística."
            : "Envios reais ao VM estão desativados neste período de testes."}
        </p>
      )}
      {!supply && (
        <>
          <label>
            Nova etapa
            <select
              aria-label="Nova etapa"
              className="mt-1 w-full rounded-lg border p-3"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              disabled={busy}
            >
              {stages.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Rota
            <select
              aria-label="Rota"
              className="mt-1 w-full rounded-lg border p-3"
              value={route}
              onChange={(e) => setRoute(e.target.value)}
              disabled={busy}
            >
              <option value="">Manter a rota atual</option>
              {routes
                .filter(
                  (r) =>
                    !r.summary?.trajeto_iniciado &&
                    !r.summary?.encerramento &&
                    r.route.stops.some((s) =>
                      s.vmLocationIds.includes(
                        Number(operation.local_id || operation.dados.storeId),
                      ),
                    ),
                )
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.route.title} · {r.route.date.split("-").reverse().join("/")}
                  </option>
                ))}
            </select>
          </label>
        </>
      )}
      <label>
        Motivo
        <textarea
          className="mt-1 w-full rounded-lg border p-3"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          minLength={5}
          maxLength={500}
          disabled={busy}
        />
      </label>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {busy && (
        <p role="status">
          {supply ? "Sincronizando o abastecimento simulado…" : "Atualizando a operação…"}
        </p>
      )}
      <button
        type="submit"
        className="primary"
        disabled={
          busy ||
          (supply && !operation.simulacao) ||
          (!supply && target === operation.etapa && !route)
        }
      >
        {busy ? "Aguarde…" : supply ? "Confirmar abastecimento simulado" : "Confirmar alteração"}
      </button>
    </form>
  );
}
