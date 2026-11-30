import type { SupabaseClient } from "@supabase/supabase-js";
import { localDate, type DriverRoute } from "./driver-contract";

export const TEST_STORE_UUID = "c2deb727-6a55-45f5-a295-30099bb82c1a";
export type DriverTestSession = {
  id: string;
  gestor_id: string;
  ator_id: string;
  rota: DriverRoute;
  ativo: boolean;
  expira_em: string;
};
export async function tokenHash(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
export function newTestToken() {
  return [...crypto.getRandomValues(new Uint8Array(32))]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
export async function testSession(
  db: SupabaseClient,
  token: string,
): Promise<DriverTestSession | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const { data, error } = await db
    .from("cd_motorista_testes")
    .select("id,gestor_id,ator_id,rota,ativo,expira_em")
    .eq("token_hash", await tokenHash(token))
    .eq("ativo", true)
    .gt("expira_em", new Date().toISOString())
    .maybeSingle();
  if (error) throw Error("Não foi possível validar o acesso de teste.");
  return data as DriverTestSession | null;
}
export async function prepareTest(db: SupabaseClient, managerToken: string, managerId: string) {
  const { localLocations } = await import("./local-operation.server");
  const stores = await localLocations(db);
  const store = stores.find((s) => s.id === TEST_STORE_UUID && s.name === "Youmart CD");
  if (!store) throw Error("O cadastro exato da Youmart CD não foi encontrado.");
  const accessToken = newTestToken();
  const { data, error } = await db.rpc("cd_motorista_preparar_teste", {
    p_gestor: managerId,
    p_hash: await tokenHash(accessToken),
    p_local: store,
    p_data: localDate(),
  });
  if (error) throw Error(error.message);
  return {
    ...(data as {
      sessionId: string;
      operationId: string;
      codes: string[];
      route: DriverRoute;
      expiresAt: string;
    }),
    accessToken,
  };
}
