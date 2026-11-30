import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import type { DemandDraft } from "./demand-batch";
import { demandJournalKey, restoreDemandDrafts, saveDemandDrafts } from "./demand-journal";
export function useDemandJournal(manager: string) {
  const [drafts, setDrafts] = useState<DemandDraft[]>([]),
    [ready, setReady] = useState(false),
    [error, setError] = useState("");
  const current = useRef<DemandDraft[]>([]),
    key = useRef("");
  useEffect(() => {
    setReady(false);
    current.current = [];
    setDrafts([]);
    key.current = "";
    if (!manager) return;
    try {
      const k = demandJournalKey(manager);
      const restored = restoreDemandDrafts(localStorage.getItem(k)).filter(
        (d) => d.state !== "created" || (!!d.routeSessionId && !d.routeLinked),
      );
      current.current = restored;
      key.current = k;
      setDrafts(restored);
      setReady(true);
      setError("");
    } catch {
      setError(
        "Não foi possível recuperar o rascunho salvo. A criação está bloqueada para evitar perda ou duplicação.",
      );
    }
  }, [manager]);
  const update = useCallback((action: SetStateAction<DemandDraft[]>) => {
    const next = typeof action === "function" ? action(current.current) : action;
    current.current = next;
    setDrafts(next);
    try {
      if (!key.current) throw Error();
      saveDemandDrafts(localStorage, key.current, next);
      setError("");
    } catch {
      setError(
        "Não foi possível salvar o progresso neste navegador. Libere espaço ou permita o armazenamento antes de criar pedidos.",
      );
    }
  }, []);
  const checkpoint = useCallback(() => {
    if (!key.current) throw Error("Aguarde a recuperação do rascunho antes de criar.");
    saveDemandDrafts(localStorage, key.current, current.current);
  }, []);
  return { drafts, update, checkpoint, ready, error };
}
