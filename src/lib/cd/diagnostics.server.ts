import type { CDClient } from "./schema";
import { repairPortugueseText } from "../portuguese-text";

export function safeDiagnosticText(value: string): string {
  return repairPortugueseText(value)
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(
      /(?:password|senha|access_token|refresh_token|authorization|cookie|code)\s*[:=]\s*[^\s,;]+/gi,
      "[credential]",
    )
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]")
    .replace(/[A-Za-z0-9_+\/=-]{64,}/g, "[redacted]")
    .slice(0, 1000);
}

type Diagnostic = {
  requestId?: string;
  actor?: string;
  operationId?: string;
  origin: "api" | "vm" | "pwa";
  event: string;
  level?: "info" | "warn" | "error";
  details: Record<string, string | number | boolean | null | undefined>;
};

// Diagnostics must never prevent saving or replace the actual business error.
export async function recordDiagnostic(db: CDClient, event: Diagnostic) {
  try {
    const details = Object.fromEntries(
      Object.entries(event.details).map(([key, value]) => [
        key,
        typeof value === "string" ? safeDiagnosticText(value) : value,
      ]),
    );
    const result = await db.from("cd_diagnosticos").insert({
      request_id: event.requestId ?? null,
      ator: event.actor ?? null,
      operacao_id: event.operationId ?? null,
      origem: event.origin,
      evento: event.event.slice(0, 80),
      nivel: event.level ?? "info",
      detalhes: details,
    });
    if (result.error) {
      console.warn("cd_diagnostic_unavailable", { event: event.event });
      return false;
    }
    return true;
  } catch {
    console.warn("cd_diagnostic_unavailable", { event: event.event });
    return false;
  }
}
