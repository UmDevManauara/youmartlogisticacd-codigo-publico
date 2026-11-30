import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { safeDiagnosticText } from "./cd/diagnostics.server";
const event = z.object({
  id: z.string().uuid(),
  event: z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/),
  level: z.enum(["info", "warn", "error"]).default("info"),
  at: z.string().datetime(),
  requestId: z.string().uuid().optional(),
  storeId: z.string().uuid().nullable().optional(),
  operationId: z.string().uuid().nullable().optional(),
  boxCode: z.string().max(80).nullable().optional(),
  details: z
    .object({
      message: z.string().max(1000).optional(),
      resource: z.string().max(40).optional(),
      elapsedMs: z.number().nonnegative().optional(),
      status: z.number().int().optional(),
      barcode: z
        .string()
        .regex(/^\d{1,32}$/)
        .optional(),
      lineId: z.string().max(100).optional(),
      quantity: z.number().int().min(0).max(1000000).optional(),
      count: z.number().int().min(0).optional(),
      changed: z.number().int().min(0).optional(),
      removed: z.number().int().min(0).optional(),
      offline: z.boolean().optional(),
      version: z.string().max(40).optional(),
    })
    .default({}),
});
export function supplyDiagnosticRows(userId: string, raw: unknown) {
  return z
    .object({ events: z.array(event).min(1).max(30) })
    .parse(raw)
    .events.map((e) => ({
      id: e.id,
      request_id: e.requestId || null,
      ator: userId,
      operacao_id: null,
      origem: "pwa",
      evento: "supply." + e.event,
      nivel: e.level,
      detalhes: {
        module: "abastecimento",
        clientAt: e.at,
        storeId: e.storeId || null,
        operationId: e.operationId || null,
        boxCode: e.boxCode ? safeDiagnosticText(e.boxCode) : null,
        ...Object.fromEntries(
          Object.entries(e.details).map(([k, v]) => [
            k,
            typeof v === "string" ? safeDiagnosticText(v) : v,
          ]),
        ),
      },
    }));
}
export async function saveSupplyDiagnostics(db: SupabaseClient, userId: string, raw: unknown) {
  const rows = supplyDiagnosticRows(userId, raw);
  const result = await db
    .from("cd_diagnosticos")
    .upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  if (result.error)
    throw Error("Não foi possível enviar o diagnóstico. Os registros continuam no aparelho.");
  return { saved: rows.map((r) => r.id) };
}
