/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
  classificarErroAuth,
  criar,
  definirAtivo,
  editar,
  trocarSenha,
  type DepsEquipe,
  type Membro,
} from "./equipe-logica";

const G = { gestorId: "g1", gestorEmail: "gestor@x.com" };
const MEMBRO: Membro = {
  user_id: "u1",
  nome: "Ana",
  email: "ana@x.com",
  perfil: "separador",
  ativo: true,
};

function fake(over: Partial<DepsEquipe> = {}) {
  const chamadas: string[] = [];
  const reg =
    <T>(n: string, v: T) =>
    async (..._a: unknown[]) => {
      chamadas.push(n);
      return v;
    };
  const d: DepsEquipe = {
    acessoNoCadastro: reg("acessoNoCadastro", false),
    buscarMembro: async (id) => {
      chamadas.push("buscarMembro");
      return id === "u1" ? MEMBRO : null;
    },
    authCriar: reg("authCriar", { userId: "novo" }),
    authApagar: reg("authApagar", true),
    authBloquear: async (_id, b) => {
      chamadas.push(b ? "bloquear" : "liberar");
      return true;
    },
    authSenha: reg("authSenha", true),
    dbCriar: reg("dbCriar", true),
    dbEditar: reg("dbEditar", true),
    dbAtivo: reg("dbAtivo", true),
    dbEvento: reg("dbEvento", true),
  };
  return { d: { ...d, ...over }, chamadas };
}

describe("conta fora do módulo", () => {
  test("rejeitada antes de qualquer chamada ao Auth", async () => {
    const { d, chamadas } = fake();
    await expect(trocarSenha(d, { userId: "estranho", senha: "abc12345" }, G)).rejects.toThrow(
      "não encontrado",
    );
    await expect(definirAtivo(d, { userId: "estranho", ativo: false }, G)).rejects.toThrow(
      "não encontrado",
    );
    await expect(
      editar(d, { userId: "estranho", nome: "X", perfil: "motorista" }, G),
    ).rejects.toThrow("não encontrado");
    expect(chamadas.filter((c) => c !== "buscarMembro")).toEqual([]);
  });
});

describe("criação", () => {
  test("falha na consulta de duplicidade não cria conta", async () => {
    const { d, chamadas } = fake({
      acessoNoCadastro: async () => {
        throw new Error("db");
      },
    });
    await expect(
      criar(d, { nome: "A", email: "a@x.com", senha: "abc12345", perfil: "separador" }, G),
    ).rejects.toThrow("Nada foi criado");
    expect(chamadas).not.toContain("authCriar");
  });
  test("o mesmo email pode ter outro perfil", async () => {
    const consultas: string[] = [];
    const { d } = fake({
      acessoNoCadastro: async (email, perfil) => {
        consultas.push(`${email}:${perfil}`);
        return false;
      },
    });
    await expect(
      criar(d, { nome: "A", email: "a@x.com", senha: "abc12345", perfil: "motorista" }, G),
    ).resolves.toEqual({ ok: true });
    expect(consultas).toEqual(["a@x.com:motorista"]);
  });
  test("email já existente no Auth não é vinculado", async () => {
    const { d, chamadas } = fake({ authCriar: async () => ({ erro: "duplicado" as const }) });
    await expect(
      criar(d, { nome: "A", email: "a@x.com", senha: "abc12345", perfil: "separador" }, G),
    ).rejects.toThrow("já possui uma conta");
    expect(chamadas).not.toContain("dbCriar");
  });
  test("falha no perfil desfaz a conta criada", async () => {
    const { d, chamadas } = fake({ dbCriar: async () => false });
    await expect(
      criar(d, { nome: "A", email: "a@x.com", senha: "abc12345", perfil: "separador" }, G),
    ).rejects.toThrow("A conta foi desfeita");
    expect(chamadas).toContain("authApagar");
  });
  test("se o cleanup falha, bloqueia e não diz 'nada foi criado'", async () => {
    const { d, chamadas } = fake({ dbCriar: async () => false, authApagar: async () => false });
    const e = await criar(
      d,
      { nome: "A", email: "a@x.com", senha: "abc12345", perfil: "separador" },
      G,
    ).catch((x: Error) => x);
    expect((e as Error).message).toContain("ficou bloqueada");
    expect((e as Error).message).not.toContain("nada ficou criado");
    expect(chamadas).toContain("bloquear");
  });
  test("cleanup e bloqueio falhando geram alerta de falha grave", async () => {
    const { d } = fake({
      dbCriar: async () => false,
      authApagar: async () => false,
      authBloquear: async () => false,
    });
    await expect(
      criar(d, { nome: "A", email: "a@x.com", senha: "abc12345", perfil: "separador" }, G),
    ).rejects.toThrow("Falha parcial grave");
  });
});

describe("ativar/desativar", () => {
  test("desativar: bloqueio no Auth acontece antes do cadastro", async () => {
    const { d, chamadas } = fake();
    await definirAtivo(d, { userId: "u1", ativo: false }, G);
    expect(chamadas.slice(1)).toEqual(["bloquear", "dbAtivo"]);
  });
  test("desativar com falha no cadastro mantém login bloqueado e avisa parcial", async () => {
    const { d, chamadas } = fake({ dbAtivo: async () => false });
    await expect(definirAtivo(d, { userId: "u1", ativo: false }, G)).rejects.toThrow(
      "login já está bloqueado",
    );
    expect(chamadas).not.toContain("liberar");
  });
  test("reativar com falha no cadastro volta a bloquear o login", async () => {
    const { d, chamadas } = fake({ dbAtivo: async () => false });
    await expect(definirAtivo(d, { userId: "u1", ativo: true }, G)).rejects.toThrow(
      "continua bloqueado",
    );
    expect(chamadas.slice(1)).toEqual(["liberar", "bloquear"]);
  });
});

describe("auditoria", () => {
  test("troca de senha sem registro não retorna sucesso", async () => {
    const { d } = fake({ dbEvento: async () => false });
    await expect(trocarSenha(d, { userId: "u1", senha: "abc12345" }, G)).rejects.toThrow(
      "Não repita",
    );
  });
  test("edição com falha na transação (perfil+evento) não retorna sucesso", async () => {
    const { d } = fake({ dbEditar: async () => false });
    await expect(editar(d, { userId: "u1", nome: "B", perfil: "motorista" }, G)).rejects.toThrow(
      "Nada foi alterado",
    );
  });
});

describe("erros do provedor de login", () => {
  test("respostas reais do provedor viram categorias seguras", () => {
    // Formato registrado no log: POST /admin/users 422 "Password is known to be weak..."
    expect(classificarErroAuth({ code: "weak_password", status: 422, name: "AuthApiError" })).toBe(
      "senha_fraca",
    );
    expect(classificarErroAuth({ code: "email_exists", status: 422 })).toBe("duplicado");
    expect(classificarErroAuth({ code: "email_address_invalid", status: 400 })).toBe(
      "email_invalido",
    );
    expect(classificarErroAuth({ code: "not_admin", status: 403 })).toBe("configuracao");
    expect(classificarErroAuth({ code: "over_request_rate_limit", status: 429 })).toBe(
      "indisponivel",
    );
    expect(classificarErroAuth({ name: "AuthRetryableFetchError", status: 0 })).toBe("incerto");
    expect(classificarErroAuth({ status: 500, code: "unexpected_failure" })).toBe("incerto");
    expect(classificarErroAuth({ status: 400, code: "validation_failed" })).toBe("falha");
  });
  test("senha fraca: mensagem pede outra senha e não chama o cadastro", async () => {
    const { d, chamadas } = fake({ authCriar: async () => ({ erro: "senha_fraca" as const }) });
    await expect(
      criar(d, { nome: "A", email: "a@x.com", senha: "abc12345", perfil: "separador" }, G),
    ).rejects.toThrow("Escolha outra senha");
    expect(chamadas).not.toContain("dbCriar");
  });
  test("resultado incerto: confirmação pendente, sem dbCriar/authApagar/authBloquear", async () => {
    const { d, chamadas } = fake({ authCriar: async () => ({ erro: "incerto" as const }) });
    const e = await criar(
      d,
      { nome: "A", email: "a@x.com", senha: "abc12345", perfil: "separador" },
      G,
    ).catch((x: Error) => x);
    expect(e).toBeInstanceOf(Error);
    expect((e as Error).message).toContain("Confirmação pendente");
    expect((e as Error).message).not.toContain("Nada foi criado");
    for (const c of ["dbCriar", "authApagar", "bloquear", "liberar"])
      expect(chamadas).not.toContain(c);
  });
});
