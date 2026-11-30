/** Regras de gestão dos acessos Operação CD, sem dependência direta do backend (testável com dependências falsas).
 *  Nenhuma função recebe ou registra senha fora da chamada ao Auth. */

export type Gestor = { gestorId: string; gestorEmail: string | null };
export type Membro = {
  user_id: string;
  nome: string;
  email: string;
  perfil: string;
  ativo: boolean;
};

export type DepsEquipe = {
  /** Lança erro se a consulta falhar. */
  acessoNoCadastro(email: string, perfil: string): Promise<boolean>;
  /** Lança erro se a consulta falhar; null = fora do módulo. */
  buscarMembro(userId: string): Promise<Membro | null>;
  authCriar(
    email: string,
    senha: string,
    nome: string,
    perfil: string,
  ): Promise<{ userId: string } | { erro: ErroAuth }>;
  authApagar(userId: string): Promise<boolean>;
  authBloquear(userId: string, bloquear: boolean): Promise<boolean>;
  authSenha(userId: string, senha: string): Promise<boolean>;
  /** Operações atômicas (perfil + evento de auditoria na mesma transação). */
  dbCriar(userId: string, nome: string, email: string, perfil: string, g: Gestor): Promise<boolean>;
  dbEditar(userId: string, nome: string, perfil: string, g: Gestor): Promise<boolean>;
  dbAtivo(userId: string, ativo: boolean, g: Gestor): Promise<boolean>;
  dbEvento(userId: string, acao: "senha_redefinida", g: Gestor): Promise<boolean>;
};

async function exigirMembro(d: DepsEquipe, userId: string) {
  let m: Membro | null;
  try {
    m = await d.buscarMembro(userId);
  } catch {
    throw new Error("Não foi possível consultar o cadastro. Nada foi alterado.");
  }
  if (!m) throw new Error("Acesso não encontrado neste cadastro.");
  return m;
}

export async function criar(
  d: DepsEquipe,
  x: { nome: string; email: string; senha: string; perfil: string },
  g: Gestor,
) {
  let existe: boolean;
  try {
    existe = await d.acessoNoCadastro(x.email, x.perfil);
  } catch {
    throw new Error("Não foi possível verificar o email. Nada foi criado.");
  }
  if (existe) throw new Error("Este email já possui acesso para este perfil.");
  const r = await d.authCriar(x.email, x.senha, x.nome, x.perfil);
  // Resultado incerto: não vincula, apaga nem bloqueia nenhuma conta achada por email.
  if ("erro" in r) throw new Error(MENSAGEM_ERRO_AUTH[r.erro]);
  const userId = r.userId;
  if (await d.dbCriar(userId, x.nome, x.email, x.perfil, g)) return { ok: true as const };
  // Só a conta recém-criada por esta chamada é desfeita.
  if (await d.authApagar(userId))
    throw new Error(
      "Não foi possível salvar o cadastro. A conta foi desfeita; nada ficou criado. Pode tentar de novo.",
    );
  if (await d.authBloquear(userId, true))
    throw new Error(
      "Falha parcial: o cadastro não foi salvo e a conta criada não pôde ser apagada, mas ficou bloqueada. Este email ficará indisponível até o suporte remover a conta.",
    );
  throw new Error(
    "Falha parcial grave: o cadastro não foi salvo e a conta criada não pôde ser apagada nem bloqueada. Não repita; avise o suporte com este email.",
  );
}

export async function editar(
  d: DepsEquipe,
  x: { userId: string; nome: string; perfil: string },
  g: Gestor,
) {
  await exigirMembro(d, x.userId);
  if (!(await d.dbEditar(x.userId, x.nome, x.perfil, g)))
    throw new Error("Não foi possível salvar. Nada foi alterado.");
  return { ok: true as const };
}

export async function definirAtivo(
  d: DepsEquipe,
  x: { userId: string; ativo: boolean },
  g: Gestor,
) {
  await exigirMembro(d, x.userId);
  if (!x.ativo) {
    if (!(await d.authBloquear(x.userId, true)))
      throw new Error("Não foi possível bloquear o login. Nada foi alterado.");
    if (!(await d.dbAtivo(x.userId, false, g)))
      throw new Error(
        "Falha parcial: o login já está bloqueado, mas o cadastro ainda aparece como ativo e sem registro. Clique em Desativar de novo (é seguro repetir).",
      );
    return { ok: true as const };
  }
  if (!(await d.authBloquear(x.userId, false)))
    throw new Error("Não foi possível liberar o login. Nada foi alterado.");
  if (await d.dbAtivo(x.userId, true, g)) return { ok: true as const };
  if (await d.authBloquear(x.userId, true))
    throw new Error(
      "Não foi possível reativar o cadastro. O login continua bloqueado; nada mudou.",
    );
  throw new Error(
    "Falha parcial: o login foi liberado, mas o cadastro continua inativo (o acesso operacional segue negado). Clique em Reativar de novo.",
  );
}

export async function trocarSenha(d: DepsEquipe, x: { userId: string; senha: string }, g: Gestor) {
  await exigirMembro(d, x.userId);
  if (!(await d.authSenha(x.userId, x.senha)))
    throw new Error("Não foi possível definir a nova senha. A senha anterior continua valendo.");
  if (!(await d.dbEvento(x.userId, "senha_redefinida", g)))
    throw new Error(
      "Falha parcial: a nova senha já vale, mas o registro da troca não foi gravado. Não repita a troca.",
    );
  return { ok: true as const };
}

export type ErroAuth =
  | "senha_fraca"
  | "email_invalido"
  | "duplicado"
  | "indisponivel"
  | "configuracao"
  | "incerto"
  | "falha";

/** Mapeia o erro do provedor de login para uma categoria segura (nunca repassa a mensagem crua). */
export function classificarErroAuth(e: {
  code?: string | null;
  status?: number | null;
  name?: string | null;
}): ErroAuth {
  const code = e.code ?? "";
  const status = e.status ?? 0;
  if (code === "weak_password") return "senha_fraca";
  if (code === "email_exists" || code === "user_already_exists" || code === "phone_exists")
    return "duplicado";
  if (code === "email_address_invalid" || code === "email_address_not_authorized")
    return "email_invalido";
  if (
    code === "not_admin" ||
    code === "no_authorization" ||
    code === "bad_jwt" ||
    status === 401 ||
    status === 403
  )
    return "configuracao";
  if (code === "over_request_rate_limit" || status === 429 || status === 503) return "indisponivel";
  if (e.name === "AuthRetryableFetchError" || status === 0 || status === 504 || status >= 500)
    return "incerto";
  return "falha";
}

export const MENSAGEM_ERRO_AUTH: Record<ErroAuth, string> = {
  senha_fraca:
    "Senha recusada por ser fraca ou conhecida em vazamentos. Escolha outra senha, mais longa e menos previsível. Nada foi criado.",
  email_invalido: "Email recusado pelo sistema de login. Confira o endereço. Nada foi criado.",
  duplicado: "Este email já possui uma conta e não pode ser usado aqui. Use outro email.",
  indisponivel:
    "O sistema de login está ocupado no momento. Aguarde um minuto e tente de novo. Nada foi criado.",
  configuracao: "Erro de configuração do servidor de login. Avise o suporte. Nada foi criado.",
  incerto:
    "Confirmação pendente: não foi possível confirmar se a conta foi criada (falha de comunicação). Não repita agora; confira a lista em alguns minutos e, se o acesso não aparecer, avise o suporte antes de tentar de novo.",
  falha: "Não foi possível criar o acesso. Nada foi criado.",
};
