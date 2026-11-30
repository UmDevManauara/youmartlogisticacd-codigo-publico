import type { SupabaseClient } from "@supabase/supabase-js";
import { monday } from "./weekly-routes-contract";

/** Candidate dates come from saved planning, never by publishing or creating routes. */
export async function picklistRouteDates(client: SupabaseClient, from: string) {
  const dates = new Set<string>();
  for (let offset = 0; ; offset += 500) {
    const [plans, sessions] = await Promise.all([
      client
        .from("cd_weekly_routes")
        .select("semana_inicio,cd_route_stops(dia_semana)")
        .eq("tipo", "caminhao")
        .gte("semana_inicio", monday(from))
        .order("id")
        .range(offset, offset + 499),
      client
        .from("cd_motorista_testes")
        .select("rota")
        .eq("ativo", true)
        .contains("rota", { routeOnly: true })
        .gt("expira_em", new Date().toISOString())
        .gte("rota->>date", from)
        .order("id")
        .range(offset, offset + 499),
    ]);
    if (plans.error || sessions.error)
      throw Error("Não foi possível localizar a próxima data de rota.");
    for (const plan of plans.data || []) {
      for (const stop of plan.cd_route_stops || []) {
        const day = new Date(plan.semana_inicio + "T12:00:00Z");
        day.setUTCDate(day.getUTCDate() + ((stop.dia_semana + 6) % 7));
        const date = day.toISOString().slice(0, 10);
        if (date >= from) dates.add(date);
      }
    }
    for (const session of sessions.data || []) {
      if (typeof session.rota?.date === "string" && session.rota.date >= from)
        dates.add(session.rota.date);
    }
    if ((plans.data?.length || 0) < 500 && (sessions.data?.length || 0) < 500) break;
  }
  return [...dates].sort();
}
