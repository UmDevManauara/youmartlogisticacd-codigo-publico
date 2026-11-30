import { createServerFn } from "@tanstack/react-start";
import { exigirGestor } from "./geral-auth-middleware";
import { z } from "zod";

/** Demandas de contagem dirigida: a gerente cria, a equipe conta pelo celular. */

export type ItemDemanda = {
  id: number;
  nome: string;
  codigo?: string | null;
  categoria?: string | null;
  fabricante?: string | null;
  upc?: string | null;
};

export type StatusDemanda = "aberta" | "em_andamento" | "finalizada" | "aplicada" | "encerrada" | "cancelada";

export type Demanda = {
  id: string;
  codigo: string;
  tipo: "contagem" | "recontagem";
  origemId: string | null;
  parteDe: string | null;
  apelido: string | null;
  localId: number;
  localNome: string;
  titulo: string;
  status: StatusDemanda;
  operador: string | null;
  itens: ItemDemanda[];
  contagens: Record<string, number>;
  aplicados: number[];
  criadoEm: string;
  iniciadoEm: string | null;
  finalizadoEm: string | null;
};

type Linha = {
  id: string;
  codigo: string;
  tipo: string;
  origem_id: string | null;
  parte_de: string | null;
  apelido: string | null;
  local_id: number;
  local_nome: string;
  titulo: string;
  status: string;
  operador: string | null;
  itens: unknown;
  contagens: unknown;
  aplicados: unknown;
  criado_em: string;
  iniciado_em: string | null;
  finalizado_em: string | null;
};


function mapear(l: Linha): Demanda {
  return {
    id: l.id,
    codigo: l.codigo,
    tipo: l.tipo === "recontagem" ? "recontagem" : "contagem",
    origemId: l.origem_id,
    parteDe: l.parte_de,
    apelido: l.apelido,

    localId: l.local_id,
    localNome: l.local_nome,
    titulo: l.titulo,
    status: l.status as StatusDemanda,
    operador: l.operador,
    itens: (Array.isArray(l.itens) ? l.itens : []) as ItemDemanda[],
    contagens: (l.contagens && typeof l.contagens === "object" ? l.contagens : {}) as Record<string, number>,
    aplicados: (Array.isArray(l.aplicados) ? l.aplicados : []) as number[],
    criadoEm: l.criado_em,
    iniciadoEm: l.iniciado_em,
    finalizadoEm: l.finalizado_em,
  };
}

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function novoCodigo() {
  const b = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(b, (x) => ALFABETO[x % ALFABETO.length]).join("");
}

const itemSchema = z.object({
  id: z.number().int(),
  nome: z.string().min(1).max(300),
  codigo: z.string().max(100).nullable().optional(),
  categoria: z.string().max(200).nullable().optional(),
  fabricante: z.string().max(200).nullable().optional(),
  upc: z.string().max(100).nullable().optional(),
});

const contagensSchema = z.record(z.string(), z.number().int().min(0).max(999999));

/* ------------------------------- gerência -------------------------------- */

type NovaLinha = {
  titulo: string;
  local_id: number;
  local_nome: string;
  tipo: "contagem" | "recontagem";
  origem_id?: string | null;
  parte_de?: string | null;
  apelido?: string | null;
  itens: z.infer<typeof itemSchema>[];

};

async function inserirComCodigo(db: Awaited<ReturnType<typeof admin>>, linha: NovaLinha) {
  for (let t = 0; t < 6; t++) {
    const codigo = novoCodigo();
    const { data: row, error } = await db
      .from("demandas_contagem")
      .insert({ ...linha, codigo })
      .select("id, codigo")
      .single();
    if (!error && row) return { id: row.id as string, codigo: row.codigo as string };
    if (error && !String(error.message).includes("duplicate")) {
      console.error("inserirComCodigo", error);
      throw new Error("Não foi possível criar a demanda.");
    }
  }
  throw new Error("Não foi possível gerar um código único.");
}

export const criarDemanda = createServerFn({ method: "POST" }).middleware([exigirGestor])
  .inputValidator((d) =>
    z
      .object({
        titulo: z.string().trim().min(1).max(120),
        localId: z.number().int(),
        localNome: z.string().min(1).max(200),
        tipo: z.enum(["contagem", "recontagem"]),
        origemId: z.string().uuid().nullable().optional(),
        parteDe: z.string().uuid().nullable().optional(),
        apelido: z.string().trim().max(60).nullable().optional(),
        itens: z.array(itemSchema).min(1).max(5000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const db = await admin();
    return inserirComCodigo(db, {
      titulo: data.titulo,
      local_id: data.localId,
      local_nome: data.localNome,
      tipo: data.tipo,
      origem_id: data.origemId ?? null,
      parte_de: data.parteDe ?? null,
      apelido: data.apelido?.trim() || null,
      itens: data.itens,
    });
  });

/** Uma demanda principal dividida em partes: cada parte tem código e apelido próprios. */
export const criarDemandaDividida = createServerFn({ method: "POST" }).middleware([exigirGestor])
  .inputValidator((d) =>
    z
      .object({
        titulo: z.string().trim().min(1).max(120),
        localId: z.number().int(),
        localNome: z.string().min(1).max(200),
        partes: z
          .array(z.object({ apelido: z.string().trim().max(60).optional(), itens: z.array(itemSchema).min(1) }))
          .min(1)
          .max(20),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const db = await admin();
    const todos = data.partes.flatMap((p) => p.itens);
    const pai = await inserirComCodigo(db, {
      titulo: data.titulo,
      local_id: data.localId,
      local_nome: data.localNome,
      tipo: "contagem",
      itens: todos,
    });
    const partes: { codigo: string; apelido: string | null; qtd: number }[] = [];
    for (let i = 0; i < data.partes.length; i++) {
      const p = data.partes[i]!;
      const apelido = p.apelido?.trim() || `Colaborador ${i + 1}`;
      const filho = await inserirComCodigo(db, {
        titulo: `${data.titulo} — ${apelido}`,
        local_id: data.localId,
        local_nome: data.localNome,
        tipo: "contagem",
        parte_de: pai.id,
        apelido,
        itens: p.itens,
      });
      partes.push({ codigo: filho.codigo, apelido, qtd: p.itens.length });
    }
    return { id: pai.id, codigo: pai.codigo, partes };
  });


export const listarDemandas = createServerFn({ method: "GET" }).middleware([exigirGestor]).handler(async () => {
  const db = await admin();
  const { data, error } = await db
    .from("demandas_contagem")
    .select("*")
    .order("criado_em", { ascending: false })
    .limit(200);
  if (error) {
    console.error("listarDemandas", error);
    return { demandas: [] as Demanda[], erro: "Falha ao ler as demandas." };
  }
  return { demandas: (data as Linha[]).map(mapear), erro: null as string | null };
});

export const cancelarDemanda = createServerFn({ method: "POST" }).middleware([exigirGestor])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const db = await admin();
    /* cancela em cascata: partes e recontagens (inclusive recontagens de recontagens) */
    const ids = new Set<string>([data.id]);
    let fila = [data.id];
    while (fila.length) {
      const { data: filhos } = await db
        .from("demandas_contagem")
        .select("id")
        .or(`origem_id.in.(${fila.join(",")}),parte_de.in.(${fila.join(",")})`);
      fila = (filhos ?? []).map((f) => f.id as string).filter((id) => !ids.has(id));
      fila.forEach((id) => ids.add(id));
    }
    await db
      .from("demandas_contagem")
      .update({ status: "cancelada", atualizado_em: new Date().toISOString() })
      .in("id", [...ids])
      .neq("status", "aplicada");
    return { ok: true, canceladas: ids.size };
  });

export const marcarAplicados = createServerFn({ method: "POST" }).middleware([exigirGestor])
  .inputValidator((d) => z.object({ id: z.string().uuid(), ids: z.array(z.number().int()).max(5000) }).parse(d))
  .handler(async ({ data }) => {
    const db = await admin();
    const { data: row } = await db.from("demandas_contagem").select("*").eq("id", data.id).single();
    if (!row) throw new Error("Demanda não encontrada.");
    const d = mapear(row as Linha);
    const aplicados = [...new Set([...d.aplicados, ...data.ids])];
    // o envio ao VM não fecha a demanda; quem fecha é o gestor ("Finalizar demanda")
    await db
      .from("demandas_contagem")
      .update({ aplicados, atualizado_em: new Date().toISOString() })
      .eq("id", data.id);
    return { ok: true };
  });

/** Gestor encerra a demanda: principal, partes e recontagens saem da lista ativa. */
export const encerrarDemanda = createServerFn({ method: "POST" }).middleware([exigirGestor])
  .inputValidator((d) => z.object({ id: z.string().uuid(), pendentes: z.number().int().min(0) }).parse(d))
  .handler(async ({ data }) => {
    const db = await admin();
    const { data: principal } = await db.from("demandas_contagem").select("aplicados").eq("id", data.id).single();
    const enviados = Array.isArray(principal?.aplicados) ? principal!.aplicados.length : 0;
    /* "Aplicada no VM" só com envio real confirmado e nada pendente; senão fica "encerrada" */
    const statusFinal = data.pendentes === 0 && enviados > 0 ? "aplicada" : "encerrada";
    const ids = new Set<string>([data.id]);
    let fila = [data.id];
    while (fila.length) {
      const { data: filhos } = await db
        .from("demandas_contagem")
        .select("id")
        .or(`origem_id.in.(${fila.join(",")}),parte_de.in.(${fila.join(",")})`);
      fila = (filhos ?? []).map((f) => f.id as string).filter((id) => !ids.has(id));
      fila.forEach((id) => ids.add(id));
    }
    const agora = new Date().toISOString();
    await db
      .from("demandas_contagem")
      .update({ status: statusFinal, atualizado_em: agora })
      .in("id", [...ids])
      .neq("status", "cancelada");
    return { ok: true, status: statusFinal };
  });

/* -------------------------------- equipe --------------------------------- */

/** Lista pública das demandas ativas — sem código, sem itens, sem saldo.
 *  Demandas divididas aparecem pelas partes; a principal fica escondida. */
export const listarDemandasAtivas = createServerFn({ method: "GET" }).handler(async () => {
  const db = await admin();
  const { data, error } = await db
    .from("demandas_contagem")
    .select("id, titulo, tipo, local_nome, status, itens, criado_em, parte_de, apelido")
    .in("status", ["aberta", "em_andamento"])
    .order("criado_em", { ascending: false })
    .limit(200);
  if (error) {
    console.error("listarDemandasAtivas", error);
    return { demandas: [], erro: "Falha ao carregar as demandas." };
  }
  const { data: filhos } = await db.from("demandas_contagem").select("parte_de").not("parte_de", "is", null);
  const pais = new Set((filhos ?? []).map((f) => f.parte_de as string));
  return {
    demandas: data
      .filter((l) => !pais.has(l.id))
      .map((l) => ({
        id: l.id,
        titulo: l.titulo,
        apelido: l.apelido as string | null,
        tipo: l.tipo === "recontagem" ? ("recontagem" as const) : ("contagem" as const),
        localNome: l.local_nome,
        status: l.status,
        qtdItens: Array.isArray(l.itens) ? l.itens.length : 0,
        criadoEm: l.criado_em,
      })),
    erro: null as string | null,
  };
});


/** Só devolve o que a equipe precisa: nunca saldo do sistema. */
export const abrirDemanda = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ codigo: z.string().trim().toUpperCase().length(6), id: z.string().uuid().optional() }).parse(d),
  )
  .handler(async ({ data }) => {
    const db = await admin();
    const { data: row } = await db.from("demandas_contagem").select("*").eq("codigo", data.codigo).maybeSingle();
    /* código válido abre a própria demanda, mesmo se tocaram em outro cartão */
    if (!row) return { ok: false as const, motivo: "Código incorreto. Confira com a logística." };
    const d = mapear(row as Linha);
    if (d.status === "cancelada") return { ok: false as const, motivo: "Esta demanda foi cancelada pela logística." };
    if (d.status === "finalizada" || d.status === "aplicada" || d.status === "encerrada")
      return { ok: false as const, motivo: "Esta demanda já foi finalizada." };
    return {
      ok: true as const,
      demanda: {
        codigo: d.codigo,
        tipo: d.tipo,
        titulo: d.titulo,
        apelido: d.apelido,
        localNome: d.localNome,
        status: d.status,
        itens: d.itens,
        contagens: d.contagens,
        operador: d.operador,
      },

    };
  });

export const salvarProgresso = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        codigo: z.string().trim().toUpperCase().length(6),
        contagens: contagensSchema,
        operador: z.string().trim().max(80).optional(),
        finalizar: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const db = await admin();
    const { data: row } = await db.from("demandas_contagem").select("*").eq("codigo", data.codigo).maybeSingle();
    if (!row) return { ok: false, motivo: "Demanda não encontrada." };
    const d = mapear(row as Linha);
    if (d.status !== "aberta" && d.status !== "em_andamento")
      return { ok: false, motivo: "Esta demanda já foi finalizada." };
    const validos = new Set(d.itens.map((i) => String(i.id)));
    const contagens = Object.fromEntries(Object.entries(data.contagens).filter(([k]) => validos.has(k)));
    if (data.finalizar) {
      const faltam = [...validos].filter((k) => !(k in contagens)).length;
      if (faltam > 0)
        return { ok: false, motivo: `Ainda faltam ${faltam} produtos. Conte todos (use 0 se não houver) para finalizar.` };
    }
    const agora = new Date().toISOString();
    const { error } = await db
      .from("demandas_contagem")
      .update({
        contagens,
        operador: data.operador || d.operador,
        status: data.finalizar ? "finalizada" : "em_andamento",
        iniciado_em: d.iniciadoEm ?? agora,
        finalizado_em: data.finalizar ? agora : null,
        atualizado_em: agora,
      })
      .eq("id", d.id);
    if (error) {
      console.error("salvarProgresso", error);
      return { ok: false, motivo: "Falha ao salvar. Tente de novo." };
    }
    /* parte de uma demanda dividida: a principal reflete o andamento das partes */
    if (d.parteDe) {
      const { data: irmaos } = await db
        .from("demandas_contagem")
        .select("status")
        .eq("parte_de", d.parteDe);
      const ativos = (irmaos ?? []).filter((x) => x.status !== "cancelada");
      const todasFechadas = ativos.length > 0 && ativos.every((x) => x.status === "finalizada" || x.status === "aplicada" || x.status === "encerrada");
      await db
        .from("demandas_contagem")
        .update({
          status: todasFechadas ? "finalizada" : "em_andamento",
          finalizado_em: todasFechadas ? agora : null,
          atualizado_em: agora,
        })
        .eq("id", d.parteDe)
        .in("status", ["aberta", "em_andamento", "finalizada"]);
    }

    return { ok: true, motivo: null };
  });
