import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Registro de erros de tela (celular dos contadores e painel). Somente erros. */

const entrada = z.object({
  mensagem: z.string().min(1).max(2000),
  stack: z.string().max(8000).nullish(),
  rota: z.string().max(300).nullish(),
  apelido: z.string().max(120).nullish(),
  codigo: z.string().max(60).nullish(),
  userAgent: z.string().max(500).nullish(),
  versao: z.string().max(120).nullish(),
});

export const registrarErro = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => entrada.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("erros_app").insert({
      mensagem: data.mensagem,
      stack: data.stack ?? null,
      rota: data.rota ?? null,
      apelido: data.apelido ?? null,
      codigo: data.codigo ?? null,
      user_agent: data.userAgent ?? null,
      versao: data.versao ?? null,
    });
    if (error) return { ok: false as const };
    return { ok: true as const };
  });

export type ErroApp = {
  id: string;
  ocorridoEm: string;
  mensagem: string;
  stack: string | null;
  rota: string | null;
  apelido: string | null;
  codigo: string | null;
  userAgent: string | null;
  versao: string | null;
};

export const listarErros = createServerFn({ method: "GET" }).handler(async (): Promise<ErroApp[]> => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("erros_app")
    .select("*")
    .order("ocorrido_em", { ascending: false })
    .limit(200);
  if (error || !data) return [];
  return data.map((l) => ({
    id: l.id,
    ocorridoEm: l.ocorrido_em,
    mensagem: l.mensagem,
    stack: l.stack,
    rota: l.rota,
    apelido: l.apelido,
    codigo: l.codigo,
    userAgent: l.user_agent,
    versao: l.versao,
  }));
});
