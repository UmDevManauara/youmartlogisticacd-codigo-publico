/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { criarSchema, editarSchema, senhaSchema } from "./equipe-validacao";

describe("acessos da equipe", () => {
  test("só aceita perfis Separador, Motorista e Repositor", () => {
    const base = { nome: "Ana Lima", email: "ana@x.com", senha: "abc12345" };
    expect(criarSchema.safeParse({ ...base, perfil: "motorista", placa: "ABC1D23" }).success).toBe(
      true,
    );
    expect(criarSchema.safeParse({ ...base, perfil: "motorista" }).success).toBe(false);
    expect(criarSchema.safeParse({ ...base, perfil: "admin" }).success).toBe(false);
    expect(criarSchema.safeParse({ ...base, perfil: "logistica_cd" }).success).toBe(false);
  });
  test("senha com no mínimo 8 caracteres, letras e números", () => {
    expect(senhaSchema.safeParse("abc1234").success).toBe(false);
    expect(senhaSchema.safeParse("abcdefgh").success).toBe(false);
    expect(senhaSchema.safeParse("abcd1234").success).toBe(true);
  });
  test("email é normalizado e validado", () => {
    const r = criarSchema.parse({
      nome: "Ana",
      email: " ANA@X.COM ",
      senha: "abc12345",
      perfil: "separador",
    });
    expect(r.email).toBe("ana@x.com");
    expect(
      criarSchema.safeParse({ nome: "Ana", email: "ana", senha: "abc12345", perfil: "separador" })
        .success,
    ).toBe(false);
  });
  test("edição exige id válido", () => {
    expect(editarSchema.safeParse({ userId: "x", nome: "Ana", perfil: "separador" }).success).toBe(
      false,
    );
  });
});
