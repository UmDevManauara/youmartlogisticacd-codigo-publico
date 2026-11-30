import assert from "node:assert/strict";
import {
  monday,
  dayDate,
  shiftDate,
  savePlannerDay,
  frequencyGroups,
} from "../src/lib/weekly-routes-contract.ts";
assert.equal(monday("2026-10-30"), "2026-10-26");
assert.equal(dayDate("2026-10-26", 0), "2026-11-01");
assert.equal(shiftDate("2026-12-28", 7), "2027-01-04");
const a = "00000000-0000-4000-8000-000000000001",
  b = "00000000-0000-4000-8000-000000000002";
const input = {
  type: "repositor",
  memberId: a,
  week: "2026-10-26",
  day: 2,
  revision: 0,
  stops: [
    { storeId: a, service: "visita" },
    { storeId: b, service: "abastecimento" },
  ],
};
assert.equal(savePlannerDay.safeParse(input).success, true);
assert.equal(savePlannerDay.safeParse({ ...input, type: "caminhao" }).success, false);
assert.equal(
  savePlannerDay.safeParse({ ...input, stops: [input.stops[0], input.stops[0]] }).success,
  false,
);
const frequency = frequencyGroups({
  stores: [
    { id: a, nome: "Mesmo nome" },
    { id: b, nome: "Mesmo nome" },
  ],
  routes: [{ stops: [{ store_id: a }, { store_id: a }] }],
});
assert.equal(frequency.find((g) => g.count === 2).stores[0].id, a);
assert.equal(frequency.find((g) => g.count === 0).stores[0].id, b);
console.log(
  "PASS: Monday-based weeks, Sunday/year boundaries, service types, duplicate-store rejection and UUID frequency identity.",
);
