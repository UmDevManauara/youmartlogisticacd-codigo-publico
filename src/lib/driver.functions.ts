import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
import type { DriverRoute } from "./driver-contract";
export type ManagedLocation = {
  id: string;
  storeId: string;
  name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
};
export const listarLocais = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .handler(async ({context}) => {
    const { localLocations, operationalDb } = await import("./local-operation.server");
    return { stores: await localLocations(await operationalDb(),context.geralToken) };
  });
export const salvarLocal = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        storeUuid: z.string().uuid(),
        address: z.string().trim().min(5).max(1000),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      })
      .parse(x),
  )
  .handler(async ({ context, data }) => {
    const { operationalDb } = await import("./local-operation.server");
    const { error } = await (
      await operationalDb()
    ).rpc("cd_salvar_local", {
      p_id: data.storeUuid,
      p_endereco: data.address,
      p_lat: data.latitude,
      p_lng: data.longitude,
      p_ator: context.gestorId,
    });
    if (error) throw Error(error.message);
    return { success: true };
  });
export const evidenciaEntrega = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => z.object({ operationId: z.string().uuid() }).parse(x))
  .handler(async ({ data }) => {
    const { database } = await import("./cd/api.server");
    const db = (await database()) as unknown as import("@supabase/supabase-js").SupabaseClient;
    const { data: load, error } = await db
      .from("cd_motorista_cargas")
      .select(
        "coletadas,entregues,previstas,pendencia,gps,geral_pendente,saiu_em,chegou_em,entregue_em",
      )
      .eq("operacao_id", data.operationId)
      .maybeSingle();
    if (error) throw Error("Não foi possível consultar a comprovação de entrega.");
    return load as {
      coletadas: string[];
      entregues: string[];
      previstas: string[];
      pendencia: string | null;
      gps: {
        distance: number | null;
        exception: boolean;
        position: { accuracy: number } | null;
        reason: string;
        minutesAgo: number;
      } | null;
      geral_pendente: boolean;
      saiu_em: string | null;
      chegou_em: string | null;
      entregue_em: string | null;
    } | null;
  });

export type DriverTestStatus = {
  sessionId: string;
  date: string;
  expiresAt: string;
  route: DriverRoute;
  operationId: string;
  codes: string[];
  stage: string;
  loaded: number;
  unloaded: number;
  outbox: {
    eventId: string;
    payload: {
      action: string;
      phase: string;
      date: string;
      stopId: string;
      occurredAt: string;
      eventId: string;
      minutesAgo: number;
      note: string;
    };
    at: string;
  }[];
};
async function testDb() {
  const { database } = await import("./cd/api.server");
  return (await database()) as unknown as import("@supabase/supabase-js").SupabaseClient;
}
export const prepararTesteMotorista = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .handler(async ({ context }) => {
    const { prepareTest } = await import("./driver-test.server");
    return prepareTest(await testDb(), context.geralToken, context.gestorId);
  });
export const consultarTesteMotorista = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .handler(async ({ context }): Promise<DriverTestStatus | null> => {
    const db = await testDb();
    const { data: session, error } = await db
      .from("cd_motorista_testes")
      .select("id,rota,expira_em")
      .eq("gestor_id", context.gestorId)
      .eq("ativo", true)
      .gt("expira_em", new Date().toISOString())
      .order("criado_em", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw Error("Não foi possível consultar o teste.");
    if (!session) return null;
    const { data: op, error: opError } = await db
      .from("cd_operacoes")
      .select("id,etapa,dados")
      .eq("teste_sessao", session.id)
      .single();
    const { data: load, error: loadError } = await db
      .from("cd_motorista_cargas")
      .select("coletadas,entregues")
      .eq("teste_sessao", session.id)
      .maybeSingle();
    const { data: outbox, error: outError } = await db
      .from("cd_motorista_test_outbox")
      .select("evento_id,payload,criado_em")
      .eq("sessao_id", session.id)
      .order("criado_em");
    if (opError || loadError || outError)
      throw Error("Não foi possível carregar o andamento do teste.");
    return {
      sessionId: session.id,
      date: session.rota.date,
      expiresAt: session.expira_em,
      route: session.rota,
      operationId: op.id,
      codes: (op.dados.boxes as { code: string }[]).map((x) => x.code),
      stage: op.etapa,
      loaded: load?.coletadas.length || 0,
      unloaded: load?.entregues.length || 0,
      outbox: (outbox || []).map((x) => ({
        eventId: x.evento_id,
        payload: x.payload,
        at: x.criado_em,
      })),
    };
  });
export const conectarTesteMotorista = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) => z.object({ sessionId: z.string().uuid() }).parse(x))
  .handler(async ({ data, context }) => {
    const db = await testDb();
    const { newTestToken, tokenHash } = await import("./driver-test.server");
    const token = newTestToken();
    const { data: session, error } = await db
      .from("cd_motorista_testes")
      .update({ token_hash: await tokenHash(token) })
      .eq("id", data.sessionId)
      .eq("gestor_id", context.gestorId)
      .eq("ativo", true)
      .gt("expira_em", new Date().toISOString())
      .select("id")
      .maybeSingle();
    if (error || !session) throw Error("Teste encerrado ou expirado. Prepare um novo teste.");
    return { accessToken: token };
  });
export const encerrarTesteMotorista = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) => z.object({ sessionId: z.string().uuid() }).parse(x))
  .handler(async ({ data, context }) => {
    const db = await testDb();
    const { error } = await db
      .from("cd_motorista_testes")
      .update({ ativo: false })
      .eq("id", data.sessionId)
      .eq("gestor_id", context.gestorId);
    if (error) throw Error("Não foi possível encerrar o teste.");
    return { ok: true };
  });
