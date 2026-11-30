import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
import {
  plannerSelection,
  savePlannerDay,
  type PlannerData,
  type PlannerRoute,
  type PlannerMember,
  type PublishedDay,
} from "./weekly-routes-contract";
async function db() {
  return (await import("./local-operation.server")).operationalDb();
}
export const incluirLojaPedido = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        planRouteId: z.string().uuid().nullable(),
        sessionId: z.string().uuid().nullable(),
        date: z.string().date(),
        locationId: z.number().int().positive(),
      })
      .parse(x),
  )
  .handler(async ({ context, data }) => {
    const { demandClient } = await import("./cd/vm-demand.server");
    const { integrationReference } = await import("./cd/integration-reference.server");
    const options = await demandClient(
      process.env["VMPAY_TOKEN"] || "",
      fetch,
      integrationReference(context.geralToken),
    ).options();
    const location = options.installations.find((l) => l.locationId === data.locationId);
    if (!location) throw Error("Loja não encontrada no catálogo VM.");
    const { newTestToken, tokenHash } = await import("./driver-test.server");
    const r = await (
      await db()
    ).rpc("cd_incluir_loja_pedido", {
      p_plan: data.planRouteId,
      p_sessao: data.sessionId,
      p_date: data.date,
      p_location: data.locationId,
      p_name: location.name,
      p_actor: context.gestorId,
      p_hash: await tokenHash(newTestToken()),
    });
    if (r.error) throw Error(r.error.message);
    return { sessionId: r.data as string };
  });
export const rotasParaPedidos = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        date: z.string().date(),
        mode: z.enum(["next", "today", "specific"]).default("specific"),
      })
      .parse(x),
  )
  .handler(async ({ data }): Promise<import("./weekly-routes-contract").PicklistRouteOption[]> => {
    const client = await db();
    const fromDate =
      data.mode === "specific"
        ? data.date
        : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
    const loadDate = async (date: string) => {
      const data = { date };
      const { monday } = await import("./weekly-routes-contract");
      const day = new Date(data.date + "T12:00:00Z").getUTCDay();
      const { data: members, error: memberError } = await client
        .from("equipe_operacao_cd")
        .select("user_id,nome")
        .eq("perfil", "motorista")
        .eq("ativo", true);
      const { data: sessions, error: sessionError } = await client
        .from("cd_motorista_testes")
        .select("id,rota")
        .eq("ativo", true)
        .gt("expira_em", new Date().toISOString())
        .contains("rota", { routeOnly: true, date: data.date });
      const plans = await client
        .from("cd_weekly_routes")
        .select("id,responsavel_id")
        .eq("tipo", "caminhao")
        .eq("semana_inicio", monday(data.date));
      if (memberError || sessionError || plans.error)
        throw Error("Não foi possível consultar as rotas locais.");
      const ids = (plans.data || []).map((p) => p.id);
      const stops = ids.length
        ? await client
            .from("cd_route_stops")
            .select("route_id,store_id,ordem")
            .in("route_id", ids)
            .eq("dia_semana", day)
            .order("ordem")
        : { data: [], error: null };
      const links = ids.length
        ? await client
            .from("cd_weekly_route_days")
            .select("route_id,sessao_id")
            .in("route_id", ids)
            .eq("dia_semana", day)
        : { data: [], error: null };
      const locals = await client.from("cd_locais").select("id,nome,vm_location_id");
      if (stops.error || links.error || locals.error)
        throw Error("Não foi possível consultar as lojas das rotas.");
      const options: import("./weekly-routes-contract").PicklistRouteOption[] = [];
      const used = new Set<string>();
      for (const plan of plans.data || []) {
        const member = members?.find((m) => m.user_id === plan.responsavel_id);
        if (!member) continue;
        const stores = (stops.data || [])
          .filter((s) => s.route_id === plan.id)
          .flatMap((s) => {
            const l = locals.data?.find((l) => l.id === s.store_id);
            return l ? [{ id: Number(l.vm_location_id), name: l.nome as string }] : [];
          });
        const linked = links.data?.find((l) => l.route_id === plan.id);
        const session = sessions?.find((s) => s.id === linked?.sessao_id);
        if (session) used.add(session.id);
        options.push({
          key: plan.id,
          sessionId: session?.id || null,
          planRouteId: plan.id,
          day,
          date: data.date,
          name: session?.rota.title || `Rota ${member.nome}`,
          driverName: member.nome,
          stores,
        });
      }
      for (const session of sessions || []) {
        if (
          used.has(session.id) ||
          !members?.some((m) => m.user_id === session.rota.sourceDriverUserId)
        )
          continue;
        options.push({
          key: session.id,
          sessionId: session.id,
          planRouteId: null,
          day,
          date: data.date,
          name: session.rota.title,
          driverName: session.rota.driver.name,
          stores: session.rota.stops.flatMap((s: { vmLocationIds: number[]; name: string }) =>
            s.vmLocationIds.map((id) => ({ id, name: s.name })),
          ),
        });
      }
      const summary = await client.rpc("cd_rotas_resumos");
      if (summary.error) throw Error("Não foi possível conferir a saída dos caminhões.");
      return options.filter((option) => {
        const id =
          option.sessionId || links.data?.find((l) => l.route_id === option.planRouteId)?.sessao_id;
        const state = (summary.data || []).find((s: { id: string }) => s.id === id)?.resumo;
        return option.stores.length > 0 && !state?.trajeto_iniciado && !state?.encerramento;
      });
    };
    if (data.mode !== "next") return loadDate(fromDate);
    const { picklistRouteDates } = await import("./picklist-route-dates.server");
    const dates = await picklistRouteDates(client, fromDate);
    for (const date of dates) {
      const options = await loadDate(date);
      if (options.length) return options;
    }
    return [];
  });
export const listarPlanejamento = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => plannerSelection.parse(x))
  .handler(async ({ data, context }): Promise<PlannerData> => {
    const client = await db();
    const { localLocations } = await import("./local-operation.server");
    const [members, stores, routes] = await Promise.all([
      client
        .from("equipe_operacao_cd")
        .select("user_id,nome,placa,ativo")
        .eq("perfil", data.type === "caminhao" ? "motorista" : "repositor")
        .order("nome"),
      localLocations(client, context.geralToken),
      client
        .from("cd_weekly_routes")
        .select("*")
        .eq("tipo", data.type)
        .eq("semana_inicio", data.week),
    ]);
    if (members.error || routes.error)
      throw Error("Não foi possível carregar o planejamento local.");
    const ids = (routes.data || []).map((r) => r.id);
    const stops = ids.length
      ? await client.from("cd_route_stops").select("*").in("route_id", ids).order("ordem")
      : { data: [], error: null };
    const days = ids.length
      ? await client
          .from("cd_weekly_route_days")
          .select("route_id,dia_semana,sessao_id")
          .in("route_id", ids)
      : { data: [], error: null };
    if (stops.error || days.error) throw Error("Não foi possível carregar as paradas.");
    const sessions = (days.data || []).map((r) => r.sessao_id);
    const loads = sessions.length
      ? await client.from("cd_motorista_cargas").select("teste_sessao").in("teste_sessao", sessions)
      : { data: [], error: null };
    if (loads.error) throw Error("Não foi possível conferir as coletas em andamento.");
    return {
      members: (members.data || []).map((m) => ({
        id: m.user_id,
        nome: m.nome,
        placa: m.placa,
        ativo: m.ativo,
      })) as PlannerMember[],
      stores: stores.map((s) => ({
        id: s.id,
        nome: s.name,
        endereco: s.address,
        latitude: s.latitude,
        longitude: s.longitude,
      })),
      routes: (routes.data || []).map((r) => ({
        ...r,
        stops: (stops.data || []).filter((p) => p.route_id === r.id),
      })) as PlannerRoute[],
      published: (days.data || []).map((d) => ({
        ...d,
        iniciada: (loads.data || []).some((l) => l.teste_sessao === d.sessao_id),
      })) as PublishedDay[],
    };
  });
export const salvarDiaPlanejamento = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) => savePlannerDay.parse(x))
  .handler(async ({ context, data }) => {
    const r = await (
      await db()
    ).rpc("cd_salvar_dia_semana", {
      p_tipo: data.type,
      p_member: data.memberId,
      p_week: data.week,
      p_day: data.day,
      p_revision: data.revision,
      p_stops: data.stops,
      p_actor: context.gestorId,
    });
    if (r.error) throw Error(r.error.message);
    return { routeId: r.data as string };
  });
export const copiarSemanaPlanejamento = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    plannerSelection.extend({ memberId: z.string().uuid().nullable().default(null) }).parse(x),
  )
  .handler(async ({ context, data }) => {
    const r = await (
      await db()
    ).rpc("cd_copiar_semana", {
      p_tipo: data.type,
      p_week: data.week,
      p_actor: context.gestorId,
      p_member: data.memberId,
    });
    if (r.error) throw Error(r.error.message);
    return { count: r.data as number };
  });
export const publicarDiaPlanejamento = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z.object({ routeId: z.string().uuid(), day: z.number().int().min(0).max(6) }).parse(x),
  )
  .handler(async ({ context, data }) => {
    const { newTestToken, tokenHash } = await import("./driver-test.server");
    const token = newTestToken();
    const r = await (
      await db()
    ).rpc("cd_publicar_dia_semana", {
      p_route: data.routeId,
      p_day: data.day,
      p_actor: context.gestorId,
      p_hash: await tokenHash(token),
    });
    if (r.error) throw Error(r.error.message);
    return { sessionId: r.data as string };
  });
