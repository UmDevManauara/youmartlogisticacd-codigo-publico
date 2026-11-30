import { z } from "zod";

/** Regras dos acessos operacionais do CD — compartilhadas entre tela e servidor. */
export const PERFIS_OPERACAO = ["separador", "motorista", "repositor"] as const;
export type PerfilOperacao = (typeof PERFIS_OPERACAO)[number];
export const NOME_PERFIL: Record<PerfilOperacao, string> = {
  separador: "Separador",
  motorista: "Motorista",
  repositor: "Repositor",
};

export const nomeSchema = z.string().trim().min(2, "Nome muito curto").max(100, "Nome muito longo");
export const emailSchema = z.string().trim().toLowerCase().email("Email inválido").max(255);
export const senhaSchema = z
  .string()
  .min(8, "A senha precisa de pelo menos 8 caracteres")
  .max(72, "A senha pode ter no máximo 72 caracteres")
  .regex(/[A-Za-z]/, "A senha precisa ter letras")
  .regex(/[0-9]/, "A senha precisa ter números");
export const perfilSchema = z.enum(PERFIS_OPERACAO);
export const idSchema = z.string().uuid();
export const telefoneSchema = z.string().trim().max(20, "Telefone muito longo").default("");
export const placaSchema = z.string().trim().min(5, "Informe a placa").max(10, "Placa inválida");
export const modeloSchema = z.string().trim().max(100, "Modelo muito longo").default("");

export const criarSchema = z
  .object({
    nome: nomeSchema,
    email: emailSchema,
    senha: senhaSchema,
    perfil: perfilSchema,
    telefone: telefoneSchema.optional(),
    placa: z.string().trim().max(10).optional(),
    modelo: modeloSchema.optional(),
  })
  .superRefine((x, ctx) => {
    if (x.perfil === "motorista" && !placaSchema.safeParse(x.placa ?? "").success)
      ctx.addIssue({ code: "custom", path: ["placa"], message: "Informe uma placa válida" });
  });
export const editarSchema = z
  .object({
    userId: idSchema,
    nome: nomeSchema,
    perfil: perfilSchema,
    telefone: telefoneSchema.optional(),
    placa: z.string().trim().max(10).optional(),
    modelo: modeloSchema.optional(),
  })
  .superRefine((x, ctx) => {
    if (x.perfil === "motorista" && !placaSchema.safeParse(x.placa ?? "").success)
      ctx.addIssue({ code: "custom", path: ["placa"], message: "Informe uma placa válida" });
  });
export const ativoSchema = z.object({ userId: idSchema, ativo: z.boolean() });
export const senhaNovaSchema = z.object({ userId: idSchema, senha: senhaSchema });
