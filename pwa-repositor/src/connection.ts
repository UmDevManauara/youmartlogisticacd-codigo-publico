import { reportDiagnostic } from "./diagnostics";
import { uuid } from "./uuid";
import { removeDeletedSimulations } from "./removed-simulations";
import { apply, type Command, type State, type Pick } from "./domain";

export type User = { id: string; name: string; role: string };
export type Device = { id: string; nome: string; ativo: boolean };
export class NetworkError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/pwa/" + path, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "x-youmart-pwa": "1" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    reportDiagnostic({
      event: "network.error",
      action: path.split("?")[0],
      status: 0,
      message: "Network unavailable",
    });
    throw new NetworkError(0, "Sem conexão. Seu rascunho continua salvo neste aparelho.");
  }
  const value: unknown = await response.json().catch(() => {
    reportDiagnostic({
      event: "api.invalid_response",
      action: path.split("?")[0],
      status: response.status,
      requestId: response.headers.get("x-cd-request-id") ?? undefined,
    });
    throw new NetworkError(
      response.status >= 400 ? response.status : 502,
      "O servidor não respondeu. Tente novamente.",
    );
  });
  const message =
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof value.error === "string"
      ? value.error
      : "";
  if (!response.ok) {
    reportDiagnostic({
      event: "api.error",
      action: path.split("?")[0],
      status: response.status,
      message,
      requestId: response.headers.get("x-cd-request-id") ?? undefined,
    });
    throw new NetworkError(response.status, message || "Não foi possível confirmar a operação.");
  }
  return value as T;
}
export function deviceId() {
  let id = localStorage.getItem("ym-cd-device");
  if (!id) {
    id = uuid();
    localStorage.setItem("ym-cd-device", id);
  }
  return id;
}
type Pending = { id: string; operationId: string; revision: number; command: Command };
type Cache = {
  state: State;
  queue: Pending[];
  error: string;
  blocked: boolean;
  authRequired?: boolean;
};
const empty = (): Cache => ({
  state: { version: 1, picks: [] },
  queue: [],
  error: "",
  blocked: false,
});
let user: User | null = null,
  cache = empty(),
  serial = Promise.resolve(),
  flushing = false,
  syncing = false;
let epoch = 0,
  generation = 0;
const changed = () => window.dispatchEvent(new Event("ym-cd-change"));
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("youmart-cd-connected", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("users");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function persist() {
  epoch++;
  if (!user) return;
  const id = user.id,
    session = generation;
  const snapshot = structuredClone(cache);
  const db = await database();
  if (session !== generation) {
    db.close();
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("users", "readwrite");
    tx.objectStore("users").put(snapshot, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  if (session === generation) changed();
}
export async function connectUser(value: User) {
  const session = ++generation;
  epoch++;
  user = value;
  const db = await database();
  const next = await new Promise<Cache>((resolve, reject) => {
    const r = db.transaction("users").objectStore("users").get(value.id);
    r.onsuccess = () => resolve(r.result || empty());
    r.onerror = () => reject(r.error);
  });
  db.close();
  if (session !== generation) return;
  cache = next;
  flushing = false;
  syncing = false;
  serial = Promise.resolve();
  cache.authRequired = false;
  changed();
}
export function disconnectUser() {
  generation++;
  epoch++;
  user = null;
  cache = empty();
  flushing = false;
  syncing = false;
  serial = Promise.resolve();
  changed();
}
export function snapshot() {
  return cache.state;
}
export function connectionStatus() {
  return {
    queued: cache.queue.length,
    error: cache.error,
    blocked: cache.blocked,
    authRequired: !!cache.authRequired,
    syncing: flushing || syncing,
    pendingVm: cache.state.picks.filter(
      (p) =>
        p.ownerId === user?.id &&
        p.status !== "pending" &&
        p.stage !== "coletado" &&
        p.vmSync?.status !== "confirmed",
    ).length,
    confirmedVm: cache.state.picks.filter(
      (p) => p.ownerId === user?.id && p.vmSync?.vmState === "separated",
    ).length,
  };
}
export function shouldSyncPick(p: Pick, ownerId?: string) {
  return (
    p.ownerId === ownerId &&
    p.status !== "pending" &&
    p.stage !== "coletado" &&
    p.vmSync?.status !== "confirmed"
  );
}
function replace(pick: Pick) {
  // Never regress a pick to an older server snapshot.
  cache.state.picks = cache.state.picks.map((p) =>
    p.id === pick.id && (p.revision || 0) <= (pick.revision || 0) ? pick : p,
  );
}
// Merge a server snapshot without regressing local picks that are newer.
export function mergeState(server: State, local: State): State {
  const localById = new Map(local.picks.map((p) => [p.id, p]));
  const picks = server.picks.map((sp) => {
    const lp = localById.get(sp.id);
    return lp && (lp.revision || 0) > (sp.revision || 0) ? lp : sp;
  });
  for (const lp of local.picks)
    if (!server.picks.some((sp) => sp.id === lp.id) && (lp.revision || 0) > 0) picks.push(lp);
  return { ...server, picks };
}
export async function refresh() {
  const before = epoch;
  const { state, removedSimulationIds = [] } = await api<{
    state: State;
    removedSimulationIds?: string[];
  }>("operations");
  if (epoch !== before) return;
  if (removedSimulationIds.length) {
    const next = removeDeletedSimulations(cache, removedSimulationIds);
    if (
      next.queue.length !== cache.queue.length ||
      next.state.picks.length !== cache.state.picks.length
    ) {
      cache = next;
      await persist();
    }
  }
  // Unrelated queued drafts must never be overwritten by a server snapshot.
  if (cache.queue.length) {
    void flush();
    return;
  }
  cache.state = mergeState(state, cache.state);
  cache.error = "";
  await persist();
}
export function enqueue(command: Command): Promise<State> {
  const session = generation;
  const work = serial.then(async () => {
    if (session !== generation) throw Error("O acesso foi alterado. Entre novamente.");
    if (cache.blocked) {
      reportDiagnostic({
        event: "draft.blocked",
        action: command.type,
        message: cache.error,
        pending: cache.queue.length,
      });
      throw Error(
        cache.error || "Há um conflito pendente. Revise seu rascunho antes de continuar.",
      );
    }
    const pick = cache.state.picks.find((p) => p.id === command.id);
    if (!pick?.operationId) throw Error("Demanda indisponível.");
    if (command.type === "start" && !navigator.onLine)
      throw Error("Conecte-se para assumir esta loja com segurança.");
    if (command.type !== "start" && pick.ownerId !== user?.id)
      throw Error("Assuma esta loja antes de começar.");
    const cmd =
      command.type === "open-box" ? { ...command, boxId: command.boxId || uuid() } : command;
    const next = apply(cache.state, cmd);
    const updated = next.picks.find((p) => p.id === pick.id)!;
    if (cmd.type === "open-box") {
      const b = updated.boxes!.find((b) => b.id === cmd.boxId)!;
      b.provisional = true;
      b.code = "Aguardando conexão";
    }
    cache.state = next;
    cache.queue.push({
      id: uuid(),
      operationId: pick.operationId,
      revision: pick.revision || 0,
      command: cmd,
    });
    reportDiagnostic({
      event: "command.queued",
      commandId: cache.queue.at(-1)!.id,
      operationId: pick.operationId,
      action: cmd.type,
      revision: pick.revision || 0,
      pending: cache.queue.length,
    });
    await persist();
    await flush();
    return cache.state;
  });
  serial = work.then(
    () => undefined,
    () => undefined,
  );
  return work;
}
export async function flush() {
  if (flushing || syncing || cache.blocked || !navigator.onLine || !user) return;
  flushing = true;
  changed();
  const session = generation;
  try {
    while (cache.queue.length) {
      const q = cache.queue[0];
      if (q.command.type !== "start")
        await api("heartbeat", { operationId: q.operationId, device: deviceId() });
      if (session !== generation) return;
      const { pick } = await api<{ pick: Pick }>("command", {
        operationId: q.operationId,
        commandId: q.id,
        revision: q.revision,
        device: deviceId(),
        action: q.command.type,
        command: q.command,
      });
      if (session !== generation) return;
      reportDiagnostic({
        event: "command.confirmed",
        operationId: q.operationId,
        commandId: q.id,
        action: q.command.type,
        revision: pick.revision,
      });
      cache.queue.shift();
      // Rebase only our own acknowledged commands, never a stale server conflict.
      let state = {
        ...cache.state,
        picks: cache.state.picks.map((p) => (p.id === pick.id ? pick : p)),
      };
      let revision = pick.revision || 0;
      for (const queued of cache.queue.filter((x) => x.operationId === q.operationId)) {
        queued.revision = revision++;
        state = apply(state, queued.command);
        if (queued.command.type === "open-box") {
          const boxId = queued.command.boxId;
          const b = state.picks.find((p) => p.id === pick.id)?.boxes?.find((b) => b.id === boxId);
          if (b) {
            b.provisional = true;
            b.code = "Aguardando conexão";
          }
        }
      }
      cache.state = state;
      cache.error = "";
      await persist();
    }
  } catch (e) {
    if (session !== generation) return;
    const err = e as NetworkError;
    reportDiagnostic({
      event: "sync.error",
      operationId: cache.queue[0]?.operationId,
      commandId: cache.queue[0]?.id,
      action: cache.queue[0]?.command.type,
      message: err.message,
      status: err.status,
      pending: cache.queue.length,
    });
    cache.error = err.message;
    if (err.status === 401 || err.status === 403) cache.authRequired = true;
    if (err.status === 409 || err.status === 400 || err.status === 404) cache.blocked = true;
    await persist();
  } finally {
    if (session === generation) {
      flushing = false;
      changed();
    }
  }
}
export async function sync(force = false) {
  const session = generation;
  await flush();
  if (session !== generation || cache.queue.length || cache.blocked || syncing) return;
  syncing = true;
  changed();
  try {
    for (const p of cache.state.picks.filter((p) => shouldSyncPick(p, user?.id))) {
      await api("heartbeat", { operationId: p.operationId, device: deviceId() });
      if (session !== generation) return;
      if (p.vmSync?.status === "conflict" || (!force && p.vmSync?.status === "error")) continue;
      const { pick } = await api<{ pick: Pick }>("sync", {
        operationId: p.operationId,
        device: deviceId(),
      });
      if (session !== generation) return;
      if (!cache.queue.length) {
        replace(pick);
        await persist();
      }
    }
  } finally {
    if (session === generation) {
      syncing = false;
      changed();
      void flush();
    }
  }
}
export function downloadDraft() {
  const blob = new Blob([JSON.stringify({ user: user?.name, ...cache }, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "rascunho-separacao.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function discardDraft() {
  cache.queue = [];
  cache.blocked = false;
  cache.error = "";
  await refresh();
}
