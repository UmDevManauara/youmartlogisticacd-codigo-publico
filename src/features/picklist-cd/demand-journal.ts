import { z } from "zod";
import type { DemandDraft } from "./demand-batch";
const line = z
  .object({
    id: z.number(),
    productId: z.number(),
    name: z.string(),
    par: z.number(),
    balance: z.number(),
    quantity: z.number(),
    packing: z
      .object({ id: z.number(), name: z.string(), quantity: z.number().positive() })
      .nullish(),
  })
  .passthrough();
const draft = z
  .object({
    key: z.string(),
    requestId: z.string().uuid(),
    locationId: z.number(),
    locationName: z.string(),
    categoryName: z.string(),
    categoryId: z.number(),
    quantities: z.record(z.number().nullable()),
    state: z.enum([
      "empty",
      "queued",
      "searching",
      "search_failed",
      "ready",
      "sending",
      "created",
      "review",
      "uncertain",
      "blocked",
    ]),
    preview: z
      .object({
        machineId: z.number(),
        installationId: z.number(),
        categoryId: z.number(),
        planogramId: z.number(),
        fingerprint: z.string(),
        lines: z.array(line),
        excluded: z.array(z.object({ name: z.string(), reason: z.string() })),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
const snapshot = z.object({ version: z.literal(1), drafts: z.array(draft).max(50) });
export const demandJournalKey = (manager: string) => `youmart-demand-journal-v1:${manager}`;
export function restoreDemandDrafts(raw: string | null): DemandDraft[] {
  if (!raw) return [];
  return snapshot.parse(JSON.parse(raw)).drafts.map((d) => {
    const current = d as unknown as DemandDraft;
    // Never turn an interrupted POST back into an unsent order.
    if (current.state === "sending")
      return {
        ...current,
        state: "uncertain" as const,
        message: "Envio interrompido. Consulte o resultado antes de continuar.",
      };
    if (current.state === "searching") return { ...current, state: "queued" as const };
    // JSON preserves a cleared/invalid numeric input as null; keep it invalid.
    return current;
  });
}
export function saveDemandDrafts(
  storage: Pick<Storage, "setItem" | "getItem">,
  key: string,
  drafts: DemandDraft[],
) {
  const value = JSON.stringify({ version: 1, drafts });
  storage.setItem(key, value);
  if (storage.getItem(key) !== value) throw Error("Não foi possível confirmar o rascunho salvo.");
}
