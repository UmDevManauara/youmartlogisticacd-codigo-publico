import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  detalharOcorrencia,
  decidirOcorrencia,
  listarOcorrencias,
} from "@/lib/occurrences.functions";
import { occurrenceLabels } from "@/lib/occurrences-contract";
const field = "w-full rounded-xl border border-border bg-background p-3 text-sm";
const actionLabels: Record<string, string> = {
  assumir: "Assumir tratamento",
  resolver: "Resolver ocorrência",
  recusar: "Recusar solicitação",
  "autorizar-retorno": "Autorizar retorno ao CD",
  "autorizar-parcial": "Autorizar entrega com avaria / parcial",
  "receber-retorno": "Confirmar retorno no CD",
  corrigir: "Aplicar correção",
  "autorizar-transferencia": "Autorizar transferência",
};
const statusLabels: Record<string, string> = {
  aberta: "Aberta",
  em_tratamento: "Em tratamento",
  autorizada: "Aguardando execução",
  resolvida: "Resolvida",
  recusada: "Recusada",
};
const when = (value: string) =>
  new Date(value).toLocaleString("pt-BR", { timeZone: "America/Manaus" });
export function TransportErrorDetail({
  id,
  onClose,
  onSaved,
}: {
  id: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof detalharOcorrencia>> | null>(null);
  const [routes, setRoutes] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    void detalharOcorrencia({ data: { id } })
      .then(async (d) => {
        if (cancelled) return;
        setDetail(d);
        if (d.occurrence.tipo === "transferencia") {
          const r = await listarOcorrencias();
          if (!cancelled) setRoutes(r.routes);
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);
  const selected = detail?.occurrence;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
        <DialogTitle>{selected && occurrenceLabels[selected.tipo]}</DialogTitle>
        <DialogDescription>
          Histórico preservado. Resolver um relato não altera quantidades no VM.
        </DialogDescription>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {!detail && !error && <p role="status">Carregando ocorrência…</p>}
        {selected && (
          <>
            <p>
              <strong>{selected.caixa || "Carga / loja"}</strong> · {statusLabels[selected.status]}
            </p>
            <p>{selected.motivo}</p>
            {selected.dados.faltantes && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
                <p>
                  <strong>Caixas faltantes:</strong> {selected.dados.faltantes.join(", ")}
                </p>
                <p>Descarregadas: {selected.dados.entregues?.join(", ") || "Nenhuma"}</p>
              </div>
            )}
            {selected.dados.product && (
              <p>
                Produto: {selected.dados.product} · {selected.dados.quantity} unidades
              </p>
            )}
            {selected.dados.photo && (
              <img
                className="max-h-80 rounded-xl object-contain"
                src={selected.dados.photo}
                alt="Foto da ocorrência"
              />
            )}
            {selected.dados.differences && (
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Enviado</th>
                    <th>Recebido</th>
                    <th>Diferença</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.dados.differences.map((d) => (
                    <tr key={d.product} className="bg-amber-50 text-amber-950">
                      <td className="p-2">{d.product}</td>
                      <td>{d.sent}</td>
                      <td>{d.received}</td>
                      <td>{d.received - d.sent}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {selected.decisao && (
              <p className="rounded-xl bg-muted p-3">Última decisão: {selected.decisao}</p>
            )}
            {!["resolvida", "recusada"].includes(selected.status) && (
              <form
                key={selected.id}
                className="grid gap-3 rounded-xl border p-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  setBusy(true);
                  setError("");
                  try {
                    await decidirOcorrencia({
                      data: {
                        id: selected.id,
                        eventId: crypto.randomUUID(),
                        action: String(f.get("action")) as "assumir",
                        reason: String(f.get("reason")),
                        destination: String(f.get("destination") || "") || null,
                        code: String(f.get("code") || ""),
                      },
                    });
                    setDetail(await detalharOcorrencia({ data: { id: selected.id } }));
                    onSaved();
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  Ação
                  <select name="action" className={field}>
                    {[
                      "assumir",
                      "recusar",
                      ...(!["transferencia", "correcao", "retorno"].includes(selected.tipo)
                        ? ["resolver"]
                        : []),
                      ...(selected.caixa ? ["autorizar-retorno"] : []),
                      ...(selected.tipo === "avaria" ? ["autorizar-parcial"] : []),
                      ...(selected.dados.tratamento === "retorno_cd" &&
                      selected.status === "autorizada"
                        ? ["receber-retorno"]
                        : []),
                      ...(selected.tipo === "correcao" ? ["corrigir"] : []),
                      ...(selected.tipo === "transferencia" ? ["autorizar-transferencia"] : []),
                    ].map((a) => (
                      <option key={a} value={a}>
                        {actionLabels[a]}
                      </option>
                    ))}
                  </select>
                </label>
                {selected.tipo === "transferencia" && (
                  <label>
                    Caminhão / rota de destino
                    <select name="destination" className={field}>
                      <option value="">Selecione</option>
                      {routes
                        .filter((r) => r.id !== selected.sessao_id)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                {selected.dados.tratamento === "retorno_cd" && (
                  <label>
                    Confira a etiqueta recebida no CD
                    <input name="code" className={field} placeholder={selected.caixa} />
                  </label>
                )}
                <label>
                  Motivo / encaminhamento
                  <textarea
                    className={field}
                    name="reason"
                    minLength={5}
                    maxLength={1000}
                    required
                    placeholder="Descreva a decisão e quem executará o próximo passo"
                  />
                </label>
                {error && (
                  <p className="text-destructive" role="alert">
                    {error}
                  </p>
                )}
                <button
                  disabled={busy}
                  className="rounded-xl bg-primary p-3 text-primary-foreground"
                >
                  {busy ? "Salvando…" : "Registrar decisão"}
                </button>
              </form>
            )}
            <h3 className="font-semibold">Histórico</h3>
            {detail?.history.map((e) => (
              <div className="border-l-2 pl-3 text-sm" key={e.id}>
                <strong>{actionLabels[e.acao] || statusLabels[e.acao] || e.acao}</strong>
                <p>{e.detalhes.motivo}</p>
                <small>
                  {when(e.criado_em)} · {e.ator.slice(0, 8)}
                </small>
              </div>
            ))}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
