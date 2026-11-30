import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
import { localDrivers, localLocations } from "./local-operation.server";
import type { DriverRoute } from "./driver-contract";
import { reconcileVmOperations } from "./cd/vm-lifecycle.server";
import { externalVmLabel } from "./cd/vm-lifecycle";
export type DepartureState = {
  complete: boolean;
  expected: number;
  missing: number;
  manifest: {
    id: string;
    loja: string;
    pronta: boolean;
    previstas: string[];
    coletadas: string[];
  }[];
  request: {
    id: string;
    status: string;
    motivo: string;
    decisao: string | null;
    solicitado_em: string;
  } | null;
};
export type LocalTruckRoute = {
  id: string;
  route: DriverRoute;
  expiresAt: string;
  departure: DepartureState;
  summary?: { trajeto_iniciado: boolean; encerramento: { status: string; motivo?: string } | null };
};
export type UnroutedSeparation = {
  storeId: string;
  id: string;
  vmId: number;
  name: string;
  date: string;
  stage: string;
  revision: number;
  routeId: string | null;
  routeName: string;
  routeDate?: string;
  hasCollection?: boolean;
  boxCount: number;
};
const input = z.object({
  name: z.string().trim().min(2).max(100),
  date: z.string().date(),
  driverUserId: z.string().uuid(),
});
async function db() {
  const { database } = await import("./cd/api.server");
  return (await database()) as unknown as import("@supabase/supabase-js").SupabaseClient;
}
export const listarRotasLocais = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .handler(async () => {
    const client = await db();
    const { data, error } = await client.rpc("cd_motorista_rotas_saidas");
    if (error) throw Error("Não foi possível consultar as rotas locais.");
    return await Promise.all(
      ((data || []) as LocalTruckRoute[]).map(async (route) => {
        const summary = await client.rpc("cd_rota_resumo", { p_sessao: route.id });
        if (summary.error) throw Error("Não foi possível conferir se a rota está disponível.");
        return { ...route, summary: summary.data } as LocalTruckRoute;
      }),
    );
  });
export const dadosRotaLocal = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .handler(async ({ context }) => {
    const drivers = (await localDrivers(await db())).map((m) => ({
      userId: m.user_id,
      name: m.nome,
      plate: m.placa,
    }));
    const query = (await db())
      .from("cd_operacoes")
      .select("id,vm_id,local_id,local_nome,data_rota,etapa,revisao,rota,rota_local_sessao,dados")
      .eq("teste", false)
      .order("criado_em", { ascending: false })
      .order("id");
    const { data, error } = await query.range(0, 499);
    if (error) throw Error("Não foi possível consultar as separações do Logística.");
    let pageSize = data?.length || 0;
    while (pageSize === 500) {
      const page = await query.range(data!.length, data!.length + 499);
      if (page.error) throw Error("Não foi possível consultar as pendências anteriores.");
      pageSize = page.data?.length || 0;
      data!.push(...(page.data || []));
    }
    const ids = [
      ...new Set((data || []).flatMap((o) => (o.rota_local_sessao ? [o.rota_local_sessao] : []))),
    ];
    const routeDays = new Map<string, string>();
    const collected = new Set<string>();
    for (let offset = 0; offset < ids.length; offset += 100) {
      const source = await (
        await db()
      )
        .from("cd_motorista_testes")
        .select("id,rota")
        .in("id", ids.slice(offset, offset + 100));
      if (source.error) throw Error("Não foi possível conferir os dias das rotas anteriores.");
      for (const row of source.data || []) routeDays.set(row.id, row.rota.date);
    }
    for (let offset = 0; offset < (data?.length || 0); offset += 100) {
      const cargo = await (
        await db()
      )
        .from("cd_motorista_cargas")
        .select("operacao_id")
        .in(
          "operacao_id",
          data!.slice(offset, offset + 100).map((o) => o.id),
        );
      if (cargo.error) throw Error("Não foi possível conferir as cargas já coletadas.");
      for (const row of cargo.data || []) collected.add(row.operacao_id);
    }
    const separations = (data || []).map((o) => ({
      id: o.id,
      storeId: String(o.local_id),
      vmId: o.vm_id,
      name: o.local_nome,
      date: o.data_rota,
      stage: o.etapa,
      revision: o.revisao,
      routeId: o.rota_local_sessao,
      routeName: o.rota,
      routeDate: routeDays.get(o.rota_local_sessao),
      hasCollection: collected.has(o.id),
      boxCount: (o.dados.boxes || []).filter((b: { status: string }) => b.status === "closed")
        .length,
    })) as UnroutedSeparation[];
    return { drivers, separations };
  });
export const decidirSaidaRotaLocal = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        requestId: z.string().uuid(),
        approve: z.boolean(),
        reason: z.string().trim().max(1000).default(""),
      })
      .parse(x),
  )
  .handler(async ({ data, context }) => {
    const { error } = await (
      await db()
    ).rpc("cd_motorista_decidir_saida", {
      p_id: data.requestId,
      p_gestor: context.gestorId,
      p_aprovar: data.approve,
      p_motivo: data.reason,
    });
    if (error) throw Error(error.message);
    return { ok: true };
  });
export const criarRotaLocal = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) => input.parse(x))
  .handler(async ({ data, context }) => {
    const { newTestToken, tokenHash, TEST_STORE_UUID } = await import("./driver-test.server");
    const currentDb = await db();
    const [locations, members] = await Promise.all([
      localLocations(currentDb),
      localDrivers(currentDb),
    ]);
    const store = locations.find((x) => x.id === TEST_STORE_UUID);
    if (!store) throw Error("Youmart CD não encontrada pelo UUID cadastrado.");
    const driver = members.find(
      (x) => x.user_id === data.driverUserId && x.perfil === "motorista" && x.ativo,
    );
    if (!driver) throw Error("Selecione um motorista ativo do Logística.");
    const ids = store.vmLocationIds;
    if (!ids.length || !ids.every(Number.isSafeInteger))
      throw Error("A loja não possui vínculo VM válido.");
    const token = newTestToken();
    const { data: result, error } = await (
      await db()
    ).rpc("cd_motorista_criar_rota_local", {
      p_gestor: context.gestorId,
      p_hash: await tokenHash(token),
      p_nome: data.name,
      p_data: data.date,
      p_motorista: { userId: driver.user_id, name: driver.nome, plate: driver.placa },
      p_local: { ...store, vmLocationIds: ids },
    });
    if (error) throw Error(error.message);
    return { ...(result as { sessionId: string; route: DriverRoute }), accessToken: token };
  });
export const vincularSeparacaoRotaLocal = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) =>
    z
      .object({
        operationId: z.string().uuid(),
        sessionId: z.string().uuid().nullable(),
        revision: z.number().int().min(0),
      })
      .parse(x),
  )
  .handler(async ({ data, context }) => {
    const client = await db();
    const found = await client
      .from("cd_operacoes")
      .select("id,vm_id,etapa,teste,simulacao")
      .eq("id", data.operationId)
      .single();
    if (found.error || !found.data) throw Error("Separação não encontrada.");
    const [checked] = await reconcileVmOperations(client, [found.data], undefined, undefined, true);
    if (checked && externalVmLabel(checked))
      throw Error(externalVmLabel(checked)! + ". Não é possível reprogramar esta operação.");
    const { error } = await client.rpc("cd_motorista_vincular_rota_local", {
      p_op: data.operationId,
      p_sessao: data.sessionId,
      p_gestor: context.gestorId,
      p_revisao: data.revision,
    });
    if (error) throw Error(error.message);
    return { ok: true };
  });
export const conectarMotoristaRotaLocal = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((x) => z.object({ sessionId: z.string().uuid() }).parse(x))
  .handler(async ({ data }) => {
    const { newTestToken, tokenHash } = await import("./driver-test.server");
    const token = newTestToken();
    const { data: row, error } = await (
      await db()
    )
      .from("cd_motorista_testes")
      .update({ token_hash: await tokenHash(token) })
      .eq("id", data.sessionId)
      .eq("ativo", true)
      .contains("rota", { routeOnly: true })
      .select("id")
      .maybeSingle();
    if (error || !row) throw Error("Rota local indisponível.");
    return { accessToken: token };
  });
