import { useCallback, useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  detalharErroOperacional,
  analisarErroOperacional,
} from "@/lib/operational-errors.functions";
import { errorStates, errorCauses, type ErrorOrigin } from "@/lib/operational-errors-contract";
type Detail = Awaited<ReturnType<typeof detalharErroOperacional>>;
const when = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Manaus" });
const field = "min-h-10 rounded-xl border border-border bg-background px-3 py-2 text-sm";
const button =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2 text-sm hover:bg-muted disabled:opacity-50";
const origins = {
  separacao: "Histórico da separação",
  abastecimento_visita: "Histórico do abastecimento e visitas",
};
const eventNames: Record<string, string> = {
  divergencia_separacao: "Divergência na separação",
  separacao_corrigida: "Separação corrigida",
  diferenca_confirmada: "Diferença confirmada",
  corrigido_na_recontagem: "Corrigido na recontagem",
  analise_gestor: "Análise da gestão",
};
export function QuantityErrorDetail({
  id,
  origin,
  onClose,
  onSaved,
}: {
  id: string;
  origin: ErrorOrigin;
  onClose: () => void;
  onSaved: () => void;
}) {
  const selected = id;
  const [detail, setDetail] = useState<Detail>();
  const [modalError, setModalError] = useState("");
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState<keyof typeof errorStates>("em_analise");
  const [cause, setCause] = useState<keyof typeof errorCauses>("nao_apurada");
  const [responsible, setResponsible] = useState("");
  const [reason, setReason] = useState("");
  const generation = useRef(0);
  const loadDetail = useCallback(async (id: string) => {
    const n = ++generation.current;
    const d = await detalharErroOperacional({ data: { id } });
    if (n !== generation.current) return;
    setDetail(d);
    setDecision(d.error.estado);
    setCause(d.error.causa);
    setResponsible(d.error.responsavel_id || "");
    setReason(d.error.motivo || "");
  }, []);
  useEffect(() => {
    void loadDetail(id).catch((e) => setModalError(e.message));
    return () => {
      generation.current++;
    };
  }, [id, loadDetail]);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) onClose();
      }}
    >
      <DialogContent className="theme-light max-h-[92dvh] max-w-6xl overflow-y-auto bg-background text-foreground">
        <DialogHeader>
          <DialogTitle>{origins[origin]}</DialogTitle>
          <DialogDescription>Detalhes da diferença e histórico de tratamento.</DialogDescription>
        </DialogHeader>
        {modalError && (
          <p role="alert" className="text-destructive">
            {modalError}
          </p>
        )}
        {!detail ? (
          <p role="status">Carregando registro…</p>
        ) : (
          <>
            <div className="rounded-2xl bg-muted/40 p-4">
              <h3 className="text-lg font-semibold">{detail.error.local_nome}</h3>
              <p className="text-sm">{detail.error.produto_nome}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Picklist #{detail.error.vm_id}
                {detail.error.codigo ? ` · Caixa ${detail.error.codigo}` : ""} ·{" "}
                {when(detail.error.criado_em)}
              </p>
              <div className="mt-4 flex flex-wrap gap-5 text-sm">
                <span>
                  {origin === "separacao" ? "Solicitado" : "Enviado"}: <b>{detail.error.enviado}</b>
                </span>
                <span>
                  {origin === "separacao" ? "Separado inicialmente" : "Conferido inicialmente"}:{" "}
                  <b>{detail.error.conferido_inicial}</b>
                </span>
                <span>
                  Última contagem: <b>{detail.error.conferido_atual}</b>
                </span>
              </div>
              {detail.application && (
                <p className="mt-3 text-xs text-muted-foreground">
                  VM:{" "}
                  {detail.application.estado === "confirmado"
                    ? "aplicação confirmada"
                    : detail.application.estado}
                  {detail.application.erro ? ` · ${detail.application.erro}` : ""}
                </p>
              )}
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <section>
                <h4 className="mb-3 font-semibold">Linha do tempo</h4>
                <ol className="space-y-3">
                  {detail.events.map((e) => (
                    <li key={e.id} className="rounded-xl border border-border p-3 text-sm">
                      <strong>{eventNames[e.acao] || e.acao.replaceAll("_", " ")}</strong>
                      <p className="text-xs text-muted-foreground">
                        {e.nome_ator} · {when(e.criado_em)}
                      </p>
                      {typeof e.dados?.conferido === "number" && (
                        <p className="mt-2">Quantidade conferida: {e.dados.conferido}</p>
                      )}
                      {typeof e.dados?.separado === "number" && (
                        <p className="mt-2">
                          Solicitado: {e.dados.solicitado} · Separado: {e.dados.separado}
                        </p>
                      )}
                      {e.dados?.estado && (
                        <p className="mt-2">
                          {errorStates[e.dados.estado as keyof typeof errorStates]}
                          {e.dados.causa
                            ? ` · ${errorCauses[e.dados.causa as keyof typeof errorCauses]}`
                            : ""}
                        </p>
                      )}
                      {typeof e.dados?.motivo === "string" && (
                        <p className="mt-2 whitespace-pre-wrap">{e.dados.motivo}</p>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
              <form
                className="space-y-3 rounded-2xl border border-border p-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (busy) return;
                  setBusy(true);
                  setModalError("");
                  try {
                    await analisarErroOperacional({
                      data: {
                        id: selected,
                        state: decision,
                        cause,
                        responsible: responsible || null,
                        reason,
                      },
                    });
                    await loadDetail(selected);
                    onSaved();
                  } catch (e) {
                    setModalError((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <h4 className="font-semibold">Análise do gestor</h4>
                <label className="block text-xs">
                  Estado
                  <select
                    aria-label="Estado"
                    className={field + " mt-1 w-full"}
                    value={decision}
                    onChange={(e) => setDecision(e.target.value as typeof decision)}
                  >
                    {Object.entries(errorStates).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs">
                  Causa
                  <select
                    aria-label="Causa"
                    className={field + " mt-1 w-full"}
                    value={cause}
                    onChange={(e) => setCause(e.target.value as typeof cause)}
                  >
                    {Object.entries(errorCauses).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs">
                  Responsável pelo erro
                  <select
                    aria-label="Responsável pelo erro"
                    className={field + " mt-1 w-full"}
                    value={responsible}
                    onChange={(e) => setResponsible(e.target.value)}
                  >
                    <option value="">Não atribuir</option>
                    {detail.members.map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.nome} · {m.perfil}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs">
                  Justificativa
                  <textarea
                    aria-label="Justificativa"
                    className={field + " mt-1 min-h-24 w-full"}
                    required
                    minLength={5}
                    maxLength={2000}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <button
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground hover:opacity-90 disabled:opacity-50"
                  disabled={busy}
                >
                  {busy ? "Salvando…" : "Salvar análise"}
                </button>
                <p className="text-xs text-muted-foreground">
                  A análise não altera estoques ou quantidades conferidas.
                </p>
              </form>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
