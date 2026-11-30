type Event = {
  event: string;
  at: string;
  message?: string;
  operationId?: string;
  commandId?: string;
  action?: string;
  revision?: number;
  status?: number;
  requestId?: string;
  pending?: number;
};
const key = "ym-cd-diagnostics-v1";
let sending = false;
function read(): Event[] {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]").slice(-80);
  } catch {
    return [];
  }
}
export function safeText(value: string) {
  return value
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(
      /(?:password|senha|access_token|refresh_token|authorization|cookie|code)\s*[:=]\s*[^\s,;]+/gi,
      "[credential]",
    )
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[email]")
    .replace(/[A-Za-z0-9_+\/=-]{64,}/g, "[redacted]")
    .slice(0, 1000);
}
export function reportDiagnostic(event: Omit<Event, "at">) {
  try {
    const events = read();
    // Bound repeated render/network errors without losing the first occurrence.
    const previous = events.at(-1);
    if (
      previous &&
      previous.event === event.event &&
      previous.operationId === event.operationId &&
      previous.message === (event.message ? safeText(event.message) : undefined) &&
      Date.now() - Date.parse(previous.at) < 1000
    )
      return;
    events.push({
      ...event,
      ...(event.message ? { message: safeText(event.message) } : {}),
      at: new Date().toISOString(),
    });
    localStorage.setItem(key, JSON.stringify(events.slice(-80)));
  } catch {
    /* unavailable storage must not block separation */
  }
}
export async function flushDiagnostics() {
  if (sending || !navigator.onLine) return;
  const events = read().slice(0, 20);
  if (!events.length) return;
  sending = true;
  try {
    const response = await fetch("/api/pwa/diagnostics", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "x-youmart-pwa": "1" },
      body: JSON.stringify({ events }),
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) {
      const sent = new Set(events.map((e) => JSON.stringify(e)));
      localStorage.setItem(key, JSON.stringify(read().filter((e) => !sent.has(JSON.stringify(e)))));
    }
  } catch {
    /* retry the bounded queue after reconnecting */
  } finally {
    sending = false;
  }
}
export function startDiagnostics() {
  window.addEventListener("error", (e) =>
    reportDiagnostic({ event: "javascript.error", message: e.message }),
  );
  window.addEventListener("unhandledrejection", (e) =>
    reportDiagnostic({
      event: "javascript.rejection",
      message: e.reason instanceof Error ? e.reason.message : "Unhandled rejection",
    }),
  );
  window.addEventListener("online", () => void flushDiagnostics());
  window.addEventListener("pagehide", () => void flushDiagnostics());
  setInterval(() => void flushDiagnostics(), 10000);
}
