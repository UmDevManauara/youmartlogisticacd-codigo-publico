
export type TruckRoute = { locationId: number; routeId: string; label: string };
type RouteDay = {
  target_date: string;
  fallback: boolean;
  route_groups: { route_id: string; label: string; stops: {
    reference_status: string;
    vm_locations: { location_id: number }[];
  }[] }[];
};

export function mapTruckRoutes(day: RouteDay, date: string): TruckRoute[] {
  // The public contract can fall back to last week. Never assign that as this day's route.
  if (day.target_date !== date || day.fallback) return [];
  return day.route_groups.flatMap((r) => r.stops
    .filter((s) => s.reference_status === "ok")
    .flatMap((s) => s.vm_locations.map((v) => ({
      locationId: v.location_id, routeId: r.route_id, label: r.label,
    }))));
}

export function routeForLocation(routes: TruckRoute[], locationId: number): string {
  return [...new Set(routes.filter((r) => r.locationId === locationId).map((r) => r.label))].join(", ");
}

export async function truckRoutes(date: string, fetcher: typeof fetch = fetch): Promise<TruckRoute[]> {
  // Assignment is explicit while testing; never auto-assign a VM import to an ambiguous truck.
  return [];
}
