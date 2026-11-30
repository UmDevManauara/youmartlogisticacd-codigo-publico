import { describe, it, expect, vi } from "vitest";
import { mapTruckRoutes, routeForLocation, truckRoutes } from "../../src/lib/cd/truck-routes.server";

describe("truck routes from Geral", () => {
  const day = { target_date: "2026-10-19", fallback: false, route_groups: [
    { route_id: "truck", label: "Motorista — Caminhão", stops: [
      { reference_status: "ok", vm_locations: [{ location_id: 42 }] },
      { reference_status: "store_not_found", vm_locations: [{ location_id: 99 }] },
    ] },
  ] };
  it("matches the authoritative VM location ID and rejects unresolved stores", () => {
    const routes = mapTruckRoutes(day, day.target_date);
    expect(routeForLocation(routes, 42)).toBe("Motorista — Caminhão");
    expect(routeForLocation(routes, 99)).toBe("");
    expect(routeForLocation(routes, 100)).toBe("");
  });
  it("never assigns last week's fallback or another day's route", () => {
    expect(mapTruckRoutes({ ...day, fallback: true }, day.target_date)).toEqual([]);
    expect(mapTruckRoutes(day, "2026-10-20")).toEqual([]);
  });
  it("does not contact Geral while operational integration is paused", async () => {
    const fetcher = vi.fn();
    expect(await truckRoutes(day.target_date, fetcher)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
