export type DriverStop = {
  id: string;
  routeId: string;
  storeUuid: string | null;
  storeId: string;
  name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  status: string;
  checkin: string | null;
  checkout: string | null;
  vmLocationIds: number[];
};
export type DriverRoute = {
  testMode?: boolean;
  testSessionId?: string;
  routeOnly?: boolean;
  title?: string;
  date: string;
  driver: { id: string; userId: string; name: string; plate: string };
  stops: DriverStop[];
};
export type DriverLoad = {
  teste_sessao?: string | null;
  operacao_id: string;
  motorista_id: string;
  usuario_id: string;
  parada_id: string;
  rota_id: string;
  data_rota: string;
  previstas: string[];
  coletadas: string[];
  entregues: string[];
  saiu_em: string | null;
  chegou_em: string | null;
  entregue_em: string | null;
  descarga_finalizada_em?: string | null;
  descarga_faltantes?: string[];
  pendencia: string | null;
  gps: Record<string, unknown> | null;
  geral_pendente: boolean;
};
export type DriverDelivery = {
  beverages?: {
    code: string;
    name: string;
    units: number;
    unitsPerPack: number;
    productId?: number | undefined;
  }[];
  simulation?: boolean;
  id: string;
  stopId: string;
  name: string;
  codes: string[];
  stage: string;
  load: DriverLoad | null;
  blocked: string | null;
};
// A historical VM order is not future cargo. Already collected volumes remain
// visible for accountability even if the VM changes outside the physical flow.
export function driverOperationInCargo(
  vmStatus: string | undefined,
  collected: readonly string[] = [],
) {
  return !["applied", "cancelled", "missing"].includes(vmStatus || "") || collected.length > 0;
}
export function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
) {
  const rad = Math.PI / 180;
  const dlat = (b.latitude - a.latitude) * rad;
  const dlon = (b.longitude - a.longitude) * rad;
  const h =
    Math.sin(dlat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dlon / 2) ** 2;
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h))));
}
export function localDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Manaus",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function deliveryLocationStatus(
  position: { latitude: number; longitude: number; accuracy: number } | null,
  store: { latitude: number | null; longitude: number | null },
) {
  const distance =
    position && store.latitude !== null && store.longitude !== null
      ? distanceMeters(position, {
          latitude: Number(store.latitude),
          longitude: Number(store.longitude),
        })
      : null;
  return {
    distance,
    exception:
      distance === null ||
      !position ||
      position.accuracy > 100 ||
      distance + position.accuracy > 200,
  };
}
