import { z } from "zod";
export type RouteType = "caminhao" | "repositor";
export type ServiceType = "visita" | "abastecimento";
export type PicklistRouteOption = {
  key: string;
  sessionId: string | null;
  planRouteId: string | null;
  day: number;
  date: string;
  name: string;
  driverName: string;
  stores: { id: number; name: string }[];
};
export type PlannerMember = { id: string; nome: string; placa: string; ativo: boolean };
export type PlannerStore = {
  id: string;
  nome: string;
  endereco: string;
  latitude: number | null;
  longitude: number | null;
};
export type PlannerStop = {
  id: string;
  route_id: string;
  store_id: string;
  dia_semana: number;
  ordem: number;
  status: string;
  tipo_servico: ServiceType;
  hora_checkin: string | null;
  hora_checkout: string | null;
};
export type PlannerRoute = {
  id: string;
  tipo: RouteType;
  responsavel_id: string;
  semana_inicio: string;
  revisao: number;
  stops: PlannerStop[];
};
export type PublishedDay = {
  route_id: string;
  dia_semana: number;
  sessao_id: string;
  iniciada: boolean;
};
export type PlannerData = {
  members: PlannerMember[];
  stores: PlannerStore[];
  routes: PlannerRoute[];
  published: PublishedDay[];
};
export const plannerSelection = z.object({
  type: z.enum(["caminhao", "repositor"]),
  week: z.string().date(),
});
export const savePlannerDay = plannerSelection
  .extend({
    memberId: z.string().uuid(),
    day: z.number().int().min(0).max(6),
    revision: z.number().int().min(0),
    stops: z
      .array(z.object({ storeId: z.string().uuid(), service: z.enum(["abastecimento", "visita"]) }))
      .max(100),
  })
  .superRefine((v, c) => {
    if (new Set(v.stops.map((s) => s.storeId)).size !== v.stops.length)
      c.addIssue({
        code: "custom",
        message: "Uma loja não pode aparecer duas vezes no mesmo dia.",
        path: ["stops"],
      });
    if (v.type === "caminhao" && v.stops.some((s) => s.service === "visita"))
      c.addIssue({
        code: "custom",
        message: "Rota de caminhão só admite abastecimento.",
        path: ["stops"],
      });
  });
export const weekDays = [
  { day: 1, label: "Segunda", short: "Seg" },
  { day: 2, label: "Terça", short: "Ter" },
  { day: 3, label: "Quarta", short: "Qua" },
  { day: 4, label: "Quinta", short: "Qui" },
  { day: 5, label: "Sexta", short: "Sex" },
  { day: 6, label: "Sábado", short: "Sáb" },
  { day: 0, label: "Domingo", short: "Dom" },
];
export function shiftDate(date: string, days: number) {
  return new Date(Date.parse(date + "T12:00:00Z") + days * 86400000).toISOString().slice(0, 10);
}
export function monday(date: string) {
  const day = new Date(date + "T12:00:00Z").getUTCDay();
  return shiftDate(date, -((day + 6) % 7));
}
export function dayDate(week: string, day: number) {
  return shiftDate(week, (day + 6) % 7);
}
export function frequencyGroups(data: PlannerData) {
  const count = new Map<string, number>();
  for (const r of data.routes)
    for (const s of r.stops) count.set(s.store_id, (count.get(s.store_id) || 0) + 1);
  return [4, 3, 2, 1, 0].map((n) => ({
    count: n,
    stores: data.stores.filter((s) =>
      n === 4 ? (count.get(s.id) || 0) >= 4 : (count.get(s.id) || 0) === n,
    ),
  }));
}
