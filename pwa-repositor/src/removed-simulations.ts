import type { State } from "./domain";
export function removeDeletedSimulations<
  T extends { state: State; queue: { operationId: string }[]; blocked: boolean; error: string },
>(cache: T, ids: string[]): T {
  const removed = new Set(ids);
  const removedHead = !!cache.queue[0] && removed.has(cache.queue[0].operationId);
  const queue = cache.queue.filter((q) => !removed.has(q.operationId));
  return {
    ...cache,
    queue,
    state: {
      ...cache.state,
      picks: cache.state.picks.filter((p) => !p.operationId || !removed.has(p.operationId)),
    },
    ...(removedHead ? { blocked: false, error: "" } : {}),
  };
}
