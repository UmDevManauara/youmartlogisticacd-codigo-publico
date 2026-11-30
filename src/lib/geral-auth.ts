import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Login compartilhado com o Youmart Geral: mesmas contas, mesmos papéis.
 *  URL e chave pública (anon) podem ficar no código; nunca a chave de serviço. */
export const GERAL_URL = "https://eszbpfhdgovgoxeulorr.supabase.co";
export const GERAL_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVzemJwZmhkZ292Z294ZXVsb3JyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk0NzQyNjEsImV4cCI6MjA4NTA1MDI2MX0.up9kCvUN7-mWaSNDImCx_GmWQgersb5pNrZIY_Hk0tg";

/** Papéis do Youmart Geral que podem usar o painel de logística. */
export const PAPEIS_PERMITIDOS = ["master", "admin", "logistica_cd"] as const;
export const NOME_PAPEL: Record<string, string> = {
  master: "Master",
  admin: "Administrador",
  logistica_cd: "Logística CD",
};

let cliente: SupabaseClient | null = null;
export function geralAuth(): SupabaseClient {
  if (!cliente)
    cliente = createClient(GERAL_URL, GERAL_ANON_KEY, {
      auth: {
        storageKey: "youmart-geral-auth",
        persistSession: typeof window !== "undefined",
        autoRefreshToken: typeof window !== "undefined",
        storage: typeof window !== "undefined" ? window.localStorage : undefined,
      },
    });
  return cliente;
}

export async function papelDoUsuario(userId: string): Promise<string | null> {
  const { data } = await geralAuth().from("user_roles").select("role").eq("user_id", userId);
  const papeis = (data ?? []).map((r) => String(r.role));
  return PAPEIS_PERMITIDOS.find((p) => papeis.includes(p)) ?? papeis[0] ?? null;
}
