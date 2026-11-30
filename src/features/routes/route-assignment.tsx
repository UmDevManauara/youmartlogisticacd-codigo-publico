import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  listarRotasLocais,
  vincularSeparacaoRotaLocal,
  type LocalTruckRoute,
} from "@/lib/local-routes.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
export function RouteAssignment({
  operationId,
  revision,
  storeId,
  initialDate,
  currentRouteId,
  currentRouteName,
  onAssigned,
  requiresNewRoute = false,
}: {
  operationId: string;
  revision: number;
  storeId: number | undefined;
  initialDate: string;
  currentRouteId?: string | null | undefined;
  currentRouteName?: string;
  onAssigned: () => Promise<void>;
  requiresNewRoute?: boolean;
}) {
  const list = useServerFn(listarRotasLocais),
    bind = useServerFn(vincularSeparacaoRotaLocal);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
  const [date, setDate] = useState(initialDate < today ? today : initialDate),
    [routes, setRoutes] = useState<LocalTruckRoute[]>([]),
    [choice, setChoice] = useState(""),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRoutes(await list());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao consultar rotas");
    } finally {
      setLoading(false);
    }
  }, [list]);
  useEffect(() => {
    void load();
  }, [load]);
  const available = routes.filter(
    (r) =>
      r.route.date === date &&
      r.id !== currentRouteId &&
      !r.summary?.trajeto_iniciado &&
      !r.summary?.encerramento &&
      r.route.stops.some((s) => s.vmLocationIds.includes(storeId || 0)) &&
      r.route.stops.some((s) => s.status !== "concluida"),
  );
  async function save() {
    if (busy || loading || !available.some((r) => r.id === choice)) return;
    setBusy(true);
    setSaved("");
    setError("");
    try {
      await bind({ data: { operationId, revision, sessionId: choice } });
      await onAssigned();
      setChoice("");
      setSaved(
        `Rota atualizada para ${date.split("-").reverse().join("/")}. O motorista verá a carga na nova rota.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao vincular rota");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="my-4 rounded-xl border p-4"
      aria-label={
        requiresNewRoute
          ? "Designar nova rota"
          : currentRouteId
            ? "Reprogramar rota"
            : "Adicionar à rota"
      }
    >
      <h3 className="font-semibold">
        {requiresNewRoute
          ? "Designar nova rota"
          : currentRouteId
            ? "Reprogramar rota"
            : "Adicionar à rota"}
      </h3>
      {currentRouteId && (
        <p className="mt-1 text-sm">
          Rota atual: <strong>{currentRouteName}</strong>. Escolha o novo dia e a rota.
        </p>
      )}
      <p className="mt-1 text-sm text-muted-foreground">
        Só aparecem rotas que atendem esta loja e ainda não iniciaram o trajeto. Caixas já coletadas
        exigem retorno ou transferência autorizada.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Input
          className="w-auto"
          aria-label="Dia da rota"
          type="date"
          min={today}
          disabled={busy}
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            setChoice("");
          }}
        />
        <select
          aria-label="Rota disponível"
          value={choice}
          disabled={busy || loading}
          onChange={(e) => setChoice(e.target.value)}
          className="min-w-40 flex-1 rounded-lg border bg-background p-2"
        >
          <option value="">Selecione a rota</option>
          {available.map((r) => (
            <option key={r.id} value={r.id}>
              {r.route.title} · {r.route.driver.name} · {r.route.driver.plate}
            </option>
          ))}
        </select>
        <Button disabled={!choice || busy || loading} onClick={() => void save()}>
          {busy
            ? "Salvando…"
            : requiresNewRoute
              ? "Confirmar nova rota"
              : currentRouteId
                ? "Confirmar reprogramação"
                : "Adicionar à rota"}
        </Button>
        <Button variant="outline" disabled={busy || loading} onClick={() => void load()}>
          Atualizar rotas
        </Button>
      </div>
      {loading && (
        <p className="mt-2 text-sm" role="status">
          Consultando rotas disponíveis…
        </p>
      )}
      {!loading && !available.length && (
        <p className="mt-2 text-sm text-muted-foreground">
          Nenhuma nova rota disponível neste dia para esta loja. Em Gestão de Rotas → Caminhão,
          programe a loja e salve. A rota fica disponível automaticamente. Depois, volte aqui e
          toque em Atualizar rotas.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {saved && (
        <p className="mt-2 text-sm text-emerald-700" role="status">
          {saved}
        </p>
      )}
    </section>
  );
}
