import { test } from "node:test";
import assert from "node:assert/strict";
import { deliveryLocationStatus, localDate } from "../src/lib/driver-contract.ts";
const store = { latitude: -3.119, longitude: -60.0217 };
test("200m geofence uses accuracy and refuses uncertain GPS as presence", () => {
  assert.equal(deliveryLocationStatus({ ...store, accuracy: 10 }, store).exception, false);
  assert.equal(
    deliveryLocationStatus({ ...store, latitude: store.latitude + 0.001, accuracy: 10 }, store)
      .exception,
    false,
  );
  assert.equal(
    deliveryLocationStatus({ ...store, latitude: store.latitude + 0.003, accuracy: 10 }, store)
      .exception,
    true,
  );
  assert.equal(deliveryLocationStatus({ ...store, accuracy: 500 }, store).exception, true);
  assert.equal(
    deliveryLocationStatus({ ...store, latitude: store.latitude + 0.0015, accuracy: 60 }, store)
      .exception,
    true,
  );
  assert.equal(deliveryLocationStatus(null, store).exception, true);
  assert.equal(
    deliveryLocationStatus({ ...store, accuracy: 10 }, { latitude: null, longitude: null })
      .exception,
    true,
  );
});
test("route date uses Manaus across UTC midnight", () => {
  assert.equal(localDate(new Date("2026-10-29T02:30:00Z")), "2026-10-28");
  assert.equal(localDate(new Date("2026-10-29T04:00:00Z")), "2026-10-29");
});
