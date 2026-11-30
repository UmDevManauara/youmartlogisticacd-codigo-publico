import assert from "node:assert/strict";
import {
  merchandiseCounts,
  countLocations,
  pendingSupplyAge,
} from "../src/features/picklist-cd/management-model.ts";
const operation = (id, local, stage, day = "2026-10-29", released = true) => ({
  id,
  local_id: local,
  etapa: stage,
  data_rota: day,
  liberada: released,
  dados: {},
});
const operations = [
  operation("1", "A", "estoque_pronto", "2026-10-26"),
  operation("2", "A", "separacao"),
  operation("3", "B", "coletado"),
  operation("4", "C", "entregue"),
  operation("5", "D", "entregue", "2026-10-26"),
  operation("6", "E", "abastecido"),
  operation("7", "F", "abastecido", "2026-10-26"),
  operation("8", "G", "separacao", "2026-10-29", false),
];
assert.deepEqual(merchandiseCounts(operations, "2026-10-29"), {
  separacao: 2,
  transporte: 2,
  abastecimento: 3,
});
assert.equal(
  pendingSupplyAge(operation("1", "A", "entregue", "2026-10-28"), "2026-10-29"),
  "De ontem",
);
assert.equal(
  pendingSupplyAge(operation("1", "A", "conferindo", "2026-10-26"), "2026-10-29"),
  "Há 3 dias",
);
assert.equal(
  pendingSupplyAge(operation("1", "A", "entregue", "2026-12-31"), "2027-01-01"),
  "De ontem",
);
assert.equal(pendingSupplyAge(operation("1", "A", "abastecido", "2026-10-28"), "2026-10-29"), null);
assert.equal(pendingSupplyAge(operation("1", "A", "entregue", "2026-10-29"), "2026-10-29"), null);
assert.equal(
  countLocations([
    { ...operations[0], local_id: "182548" },
    { ...operations[1], local_id: undefined, dados: { storeId: 182548 } },
  ]),
  1,
);
console.log(
  "PASS: distinct locations, overlapping stages, unreleased separations and dated completed history.",
);
