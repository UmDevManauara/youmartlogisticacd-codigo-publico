import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { lerHistorico, type Lote } from "./historico";
import { cn } from "@/lib/utils";

const ROTULO: Record<Lote["status"], string> = {
  concluido: "Concluído",
  parcial: "Enviado em parte",
  pendente: "Não enviado",
};

export function AbaHistorico() {
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [aberto, setAberto] = useState<string | null>(null);

  useEffect(() => {
    setLotes(lerHistorico());
  }, []);

  if (lotes.length === 0) {
    return (
      <div className="panel-card flex flex-col items-center rounded-3xl p-12 text-center">
        <History className="h-8 w-8 text-muted-foreground" />
        <p className="mt-3 font-medium">Nenhuma contagem salva ainda</p>
        <p className="text-sm text-muted-foreground">
          As alterações salvas pelo app de contagem aparecem aqui.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Registro guardado neste navegador: data, operador, local, saldo anterior, contagem, diferença e
        situação do envio.
      </p>
      {lotes.map((l) => {
        const enviados = l.alteracoes.filter((a) => a.status === "enviado").length;
        return (
          <div key={l.id} className="panel-card rounded-3xl p-5">
            <button
              className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
              onClick={() => setAberto(aberto === l.id ? null : l.id)}
            >
              <div>
                <p className="font-semibold">{new Date(l.data).toLocaleString("pt-BR")}</p>
                <p className="text-xs text-muted-foreground">
                  {l.localNome} · {l.operador} · {l.alteracoes.length} itens · {enviados} enviados
                  {l.falhas > 0 && ` · ${l.falhas} com falha`}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge
                  className={cn(
                    "rounded-full hover:bg-inherit",
                    l.status === "concluido"
                      ? "bg-accent/15 text-accent"
                      : l.status === "parcial"
                        ? "bg-primary/10 text-primary"
                        : "bg-destructive/10 text-destructive",
                  )}
                >
                  {ROTULO[l.status]}
                </Badge>
                <Badge variant="outline" className="rounded-full">
                  {l.fonte === "vm" ? "VM" : "Demonstrativo"}
                </Badge>
              </div>
            </button>
            {aberto === l.id && (
              <div className="mt-4 divide-y divide-border rounded-2xl border border-border">
                {l.alteracoes.map((a) => {
                  const d = a.depois - a.antes;
                  return (
                    <div key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0 truncate">
                        {a.nome}
                        {a.status === "falhou" && (
                          <span className="ml-2 text-xs text-destructive">
                            falhou{a.erro ? ` — ${a.erro}` : ""}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {a.antes} → <b className="text-foreground">{a.depois}</b>{" "}
                        <span className={cn(d < 0 ? "text-destructive" : "text-accent")}>
                          ({d > 0 ? "+" : ""}
                          {d})
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
