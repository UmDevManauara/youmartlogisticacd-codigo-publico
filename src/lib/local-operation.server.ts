import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { DriverRoute } from "./driver-contract";
export type LocalOperator = {
  user_id: string;
  nome: string;
  email: string;
  perfil: string;
  ativo: boolean;
  telefone: string;
  placa: string;
  modelo: string;
};
export async function operationalDb(): Promise<SupabaseClient> {
  const { database } = await import("./cd/api.server");
  return (await database()) as unknown as SupabaseClient;
}
export function localAuthClient() {
  const url = process.env["SUPABASE_URL"],
    key = process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !key) throw Error("Backend do Logística não configurado.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
export async function localDrivers(db: SupabaseClient) {
  const { data, error } = await db
    .from("equipe_operacao_cd")
    .select("user_id,nome,email,perfil,ativo,telefone,placa,modelo")
    .eq("perfil", "motorista")
    .eq("ativo", true)
    .order("nome");
  if (error) throw Error("Não foi possível consultar os motoristas do Logística.");
  return data as LocalOperator[];
}
export async function requireLocalDriver(db: SupabaseClient, id: string) {
  const { data, error } = await db
    .from("equipe_operacao_cd")
    .select("user_id,nome,email,perfil,ativo,telefone,placa,modelo")
    .eq("user_id", id)
    .eq("perfil", "motorista")
    .eq("ativo", true)
    .maybeSingle();
  if (error || !data) throw Error("Seu acesso de motorista não está ativo no Logística.");
  return data as LocalOperator;
}
export async function syncLocationCatalog(db:SupabaseClient, installations:{locationId:number;name:string}[]) {
  const unique=new Map<number,string>();
  for(const location of installations) {
    if(!Number.isSafeInteger(location.locationId) || location.locationId<=0 || !location.name.trim()) throw Error("Catálogo de lojas inválido.");
    if(!unique.has(location.locationId)) unique.set(location.locationId,location.name.trim());
  }
  const rows=[...unique].map(([vm_location_id,nome])=>({vm_location_id,nome}));
  for(let i=0;i<rows.length;i+=100) {
    const r=await db.from("cd_locais").upsert(rows.slice(i,i+100),{onConflict:"vm_location_id",ignoreDuplicates:true});
    if(r.error) throw Error("Não foi possível carregar o catálogo de lojas no Logística.");
  }
}
export async function localLocations(db: SupabaseClient, managerToken?:string) {
  // Manager catalog reads only. Never imports routes, staff or VM movements.
  // Existing local identities, addresses and map coordinates are preserved.
  if(managerToken) {
    const {demandClient}=await import("./cd/vm-demand.server");
    const {integrationReference}=await import("./cd/integration-reference.server");
    const catalog=await demandClient(process.env["VMPAY_TOKEN"] || "",fetch,integrationReference(managerToken)).options();
    await syncLocationCatalog(db,catalog.installations);
  }
  const synced = await db.rpc("cd_locais_sincronizar_operacoes");
  if (synced.error) throw Error("Não foi possível atualizar os locais das separações.");
  const { data, error } = await db
    .from("cd_locais")
    .select("id,vm_location_id,nome,endereco_completo,latitude,longitude")
    .order("nome");
  if (error) throw Error("Não foi possível consultar os locais do Logística.");
  return (data || []).map((x) => ({
    id: String(x.id),
    storeId: String(x.vm_location_id),
    name: String(x.nome),
    address: String(x.endereco_completo || ""),
    latitude: x.latitude === null ? null : Number(x.latitude),
    longitude: x.longitude === null ? null : Number(x.longitude),
    vmLocationIds: [Number(x.vm_location_id)],
  }));
}
export function emptyDriverRoute(driver: LocalOperator, date: string): DriverRoute {
  return {
    date,
    driver: { id: driver.user_id, userId: driver.user_id, name: driver.nome, plate: driver.placa },
    stops: [],
  };
}
