import { z } from "zod";

export const occurrenceKinds = [
  "fora_rota",
  "avaria",
  "divergencia",
  "transferencia",
  "entrega_frustrada",
  "correcao",
  "retorno",
  "outro",
] as const;
export const occurrenceLabels: Record<string, string> = {
  fora_rota: "Caixa fora da rota",
  avaria: "Avaria",
  divergencia: "Divergência na conferência",
  transferencia: "Transferência de carga",
  entrega_frustrada: "Entrega sem sucesso",
  correcao: "Correção de leitura",
  retorno: "Retorno ao CD",
  outro: "Outra ocorrência",
};
export const occurrenceInput = z
  .object({
    eventId: z.string().uuid(),
    date: z.string().date(),
    operationId: z.string().uuid().nullable(),
    kind: z.enum(occurrenceKinds),
    code: z.string().trim().toUpperCase().max(100).default(""),
    reason: z.string().trim().min(5).max(1000),
    product: z.string().trim().max(200).default(""),
    quantity: z.number().int().min(0).max(100000).default(0),
    photo: z
      .string()
      .max(450000)
      .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
      .nullable()
      .default(null),
    correction: z.enum(["load", "unload"]).nullable().default(null),
    occurredAt: z.string().datetime(),
    position: z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracy: z.number().min(0).max(100000),
      })
      .nullable()
      .default(null),
  })
  .superRefine((x, ctx) => {
    if (x.kind !== "fora_rota" && !x.operationId)
      ctx.addIssue({ code: "custom", message: "Selecione a mercadoria.", path: ["operationId"] });
    if (["avaria", "correcao", "retorno"].includes(x.kind) && !x.code)
      ctx.addIssue({ code: "custom", message: "Informe a caixa.", path: ["code"] });
    if (x.kind === "avaria" && (!x.photo || !x.product || x.quantity < 1))
      ctx.addIssue({
        code: "custom",
        message: "A avaria exige foto, produto e quantidade afetada.",
        path: ["photo"],
      });
    if (x.kind === "correcao" && !x.correction)
      ctx.addIssue({
        code: "custom",
        message: "Escolha a leitura a corrigir.",
        path: ["correction"],
      });
  });
export type Occurrence = {
  id: string;
  sessao_id: string | null;
  destino_sessao: string | null;
  operacao_id: string | null;
  tipo: string;
  caixa: string;
  motivo: string;
  status: string;
  decisao: string | null;
  responsavel: string | null;
  criado_em: string;
  atualizado_em: string;
  registrado_por: string;
  dados: {
    rota_errada?: boolean;
    faltantes?: string[];
    entregues?: string[];
    coletadas?: string[];
    problema_rota?: boolean;
    origem?: string;
    photo?: string | null;
    product?: string;
    quantity?: number;
    correction?: string | null;
    tratamento?: string;
    retorno_recebido_em?: string;
    caixas_transferencia?: string[];
    recebidas?: string[];
    differences?: { product: string; sent: number; received: number }[];
  };
  cd_operacoes?: { local_nome: string; rota: string; etapa: string } | null;
};
export type RouteExceptionSummary = {
  id: string;
  nome: string;
  motorista: string;
  data: string;
  resumo: {
    ocorrencias_abertas: number;
    caixas_pendentes: number;
    entregas_pendentes: number;
    coleta_pendente: boolean;
    lojas_pendentes: number;
    encerramento: { status: string; motivo: string } | null;
  };
};
