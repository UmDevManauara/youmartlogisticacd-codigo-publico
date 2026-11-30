import { GERAL_ANON_KEY, GERAL_URL } from "./geral-auth";
import type { PerfilOperacao } from "./equipe-validacao";
import { GERAL_OPERATIONAL_ENABLED } from "./integration-mode";

export type MembroGeral = {
  userId: string;
  nome: string;
  email: string;
  perfil: Extract<PerfilOperacao, "motorista" | "repositor">;
  ativo: boolean;
  criadoEm: string;
  atualizadoEm: string;
  telefone: string;
  placa: string;
  modelo: string;
};

async function chamar<T>(token: string, body: Record<string, unknown>): Promise<T> {
  if (!GERAL_OPERATIONAL_ENABLED)
    throw Error("Integração da equipe com o Geral está pausada. Use os acessos do Logística.");
  const response = await fetch(`${GERAL_URL}/functions/v1/logistics-team`, {
    method: "POST",
    headers: {
      apikey: GERAL_ANON_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok || payload.error)
    throw new Error(payload.error || "Falha ao acessar a equipe do Youmart Geral.");
  return payload;
}

export const equipeGeral = {
  listar: (token: string) =>
    chamar<{ members: MembroGeral[] }>(token, { action: "list" }).then((x) => x.members),
  criar: (token: string, data: Record<string, unknown>) =>
    chamar(token, { action: "create", ...data }),
  editar: (token: string, data: Record<string, unknown>) =>
    chamar(token, { action: "update", ...data }),
  ativo: (token: string, userId: string, ativo: boolean) =>
    chamar(token, { action: "set-active", userId, ativo }),
  senha: (token: string, userId: string, senha: string) =>
    chamar(token, { action: "reset-password", userId, senha }),
};
