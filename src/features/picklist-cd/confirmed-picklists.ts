import type { Demand } from "./picklist-row";
export type ConfirmedRows = Map<number, { row: Demand; at: number }>;
/** Keep a write acknowledgement until a later read observes its revision.
 * A slow/stale report must not make a confirmed card jump back or disappear. */
export function mergeConfirmedRows(rows: Demand[], confirmed: ConfirmedRows, now = Date.now()) {
  const merged = new Map(rows.map((row) => [row.id, row]));
  for (const [id, ack] of confirmed) {
    const observed = merged.get(id);
    if (
      (observed &&
        (!ack.row.operation ||
          (observed.operation && observed.operation.revisao >= ack.row.operation.revisao))) ||
      now - ack.at > 120000
    ) {
      confirmed.delete(id);
      continue;
    }
    merged.set(id, ack.row);
  }
  return [...merged.values()];
}
