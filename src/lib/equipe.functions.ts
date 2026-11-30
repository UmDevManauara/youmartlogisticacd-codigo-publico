import { createServerFn } from "@tanstack/react-start";
import { exigirGestor } from "./geral-auth-middleware";
import {
  ativoSchema,
  criarSchema,
  editarSchema,
  senhaNovaSchema,
  type PerfilOperacao,
} from "./equipe-validacao";
import {
  classificarErroAuth,
  criar,
  definirAtivo,
  editar,
  trocarSenha,
  type DepsEquipe,
} from "./equipe-logica";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Acessos da equipe Operação CD (contas operacionais email/senha, sem poder de gestor).
 *  Toda administração fica restrita a usuários cadastrados em equipe_operacao_cd. */

export type MembroEquipe = {
  userId: string;
  nome: string;
  email: string;
  perfil: PerfilOperacao;
  ativo: boolean;
  criadoEm: string;
  atualizadoEm: string;
  origem: "logistica" | "geral";
  telefone: string;
  placa: string;
  modelo: string;
};

const BANIDO = "876000h"; // ~100 anos: bloqueio no próprio Auth

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient;
}

async function deps(
  extra: {
    telefone?: string | undefined;
    placa?: string | undefined;
    modelo?: string | undefined;
  } = {},
): Promise<DepsEquipe> {
  const db = await admin();
  const ok = async (p: PromiseLike<{ error: unknown }>) => {
    try {
      return !(await p).error;
    } catch {
      return false;
    }
  };
  return {
    async acessoNoCadastro(email, perfil) {
      const { data, error } = await db
        .from("equipe_operacao_cd")
        .select("user_id")
        .eq("email", email)
        .eq("perfil", perfil)
        .maybeSingle();
      if (error) throw error;
      return !!data;
    },
    async buscarMembro(userId) {
      const { data, error } = await db
        .from("equipe_operacao_cd")
        .select("user_id,nome,email,perfil,ativo")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    async authCriar(email, senha, nome, perfil) {
      try {
        const [local, dominio] = email.split("@");
        const emailAuth = `${local}+ym-${perfil}@${dominio}`;
        const { data, error } = await db.auth.admin.createUser({
          email: emailAuth,
          password: senha,
          email_confirm: true,
          app_metadata: { modulo: "operacao_cd", perfil, email_acesso: email },
          user_metadata: { full_name: nome },
        });
        if (data?.user && !error) return { userId: data.user.id };
        const e = (error ?? {}) as { code?: string; status?: number; name?: string };
        const cat = classificarErroAuth(e);
        console.warn(
          "[equipe] auth.createUser",
          JSON.stringify({ code: e.code ?? null, status: e.status ?? null, categoria: cat }),
        );
        return { erro: cat };
      } catch (x) {
        console.warn(
          "[equipe] auth.createUser",
          JSON.stringify({
            code: "exception",
            status: null,
            categoria: "incerto",
            tipo: (x as Error)?.name ?? null,
          }),
        );
        return { erro: "incerto" };
      }
    },
    authApagar: (id) => ok(db.auth.admin.deleteUser(id)),
    authBloquear: (id, b) =>
      ok(db.auth.admin.updateUserById(id, { ban_duration: b ? BANIDO : "none" })),
    authSenha: (id, s) => ok(db.auth.admin.updateUserById(id, { password: s })),
    dbCriar: (id, nome, email, perfil, g) =>
      ok(
        db.rpc("equipe_criar_perfil_com_dados", {
          p_user_id: id,
          p_nome: nome,
          p_email: email,
          p_perfil: perfil,
          p_gestor: g.gestorId,
          p_gestor_email: g.gestorEmail ?? "",
          p_telefone: extra.telefone || "",
          p_placa: extra.placa || "",
          p_modelo: extra.modelo || "",
        }),
      ),
    dbEditar: (id, nome, perfil, g) =>
      ok(
        db.rpc("equipe_editar_perfil_com_dados", {
          p_user_id: id,
          p_nome: nome,
          p_perfil: perfil,
          p_gestor: g.gestorId,
          p_gestor_email: g.gestorEmail ?? "",
          p_telefone: extra.telefone || "",
          p_placa: extra.placa || "",
          p_modelo: extra.modelo || "",
        }),
      ),
    dbAtivo: (id, a, g) =>
      ok(
        db.rpc("equipe_definir_ativo", {
          p_user_id: id,
          p_ativo: a,
          p_gestor: g.gestorId,
          p_gestor_email: g.gestorEmail ?? "",
        }),
      ),
    dbEvento: (id, acao, g) =>
      ok(
        db.rpc("equipe_registrar_evento", {
          p_user_id: id,
          p_acao: acao,
          p_gestor: g.gestorId,
          p_gestor_email: g.gestorEmail ?? "",
        }),
      ),
  };
}

export const listarEquipe = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .handler(async ({ context }): Promise<MembroEquipe[]> => {
    const db = await admin();
    const { data, error } = await db
      .from("equipe_operacao_cd")
      .select("user_id,nome,email,perfil,ativo,criado_em,atualizado_em,telefone,placa,modelo")
      .order("nome");
    if (error) throw new Error("Não foi possível carregar os acessos.");
    const locais: MembroEquipe[] = (data ?? []).map((r) => ({
      userId: r.user_id,
      nome: r.nome,
      email: r.email,
      perfil: r.perfil as PerfilOperacao,
      ativo: r.ativo,
      criadoEm: r.criado_em,
      atualizadoEm: r.atualizado_em,
      origem: "logistica",
      telefone: r.telefone || "",
      placa: r.placa || "",
      modelo: r.modelo || "",
    }));
    return locais;
  });

export const criarAcesso = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((d) => criarSchema.parse(d))
  .handler(async ({ data, context }) => {
    return criar(await deps(data), data, context);
  });

export const editarAcesso = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((d) => editarSchema.parse(d))
  .handler(async ({ data, context }) => {
    return editar(await deps(data), data, context);
  });

export const alterarAtivo = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((d) => ativoSchema.parse(d))
  .handler(async ({ data, context }) => {
    return definirAtivo(await deps(), data, context);
  });

export const redefinirSenha = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((d) => senhaNovaSchema.parse(d))
  .handler(async ({ data, context }) => {
    return trocarSenha(await deps(), data, context);
  });
