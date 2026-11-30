import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";

export type IndicadorMes = {
  ano: number;
  mes: number;
  sku: number | null;
  totalVm: number | null;
  totalCd: number | null;
  tipos: number | null;
  acurados: number | null;
  divergencias: number | null;
};

export const listarIndicadores = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((d) => z.object({ ano: z.number().int().min(2000).max(2100) }).parse(d))
  .handler(async ({ data }): Promise<IndicadorMes[]> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("indicadores_acuracidade")
      .select("*")
      .eq("ano", data.ano)
      .order("mes");
    if (error) throw new Error(error.message);
    // meses sem lançamento manual são somados das fotos de cada demanda enviada ao VM
    const { data: fotos } = await supabaseAdmin
      .from("acuracidade_demandas")
      .select("*")
      .eq("ano", data.ano);
    const manuais = new Set((rows ?? []).map((r) => r.mes));
    const auto = new Map<number, IndicadorMes>();
    for (const f of fotos ?? []) {
      if (manuais.has(f.mes)) continue;
      const a = auto.get(f.mes) ?? { ano: f.ano, mes: f.mes, sku: 0, totalVm: 0, totalCd: 0, tipos: 0, acurados: 0, divergencias: 0 };
      a.sku = Math.max(a.sku ?? 0, f.sku ?? 0);
      a.totalVm! += f.total_vm; a.totalCd! += f.total_cd; a.tipos! += f.tipos;
      a.acurados! += f.acurados; a.divergencias! += f.divergencias;
      auto.set(f.mes, a);
    }
    return [...(rows ?? []).map((r) => ({
      ano: r.ano,
      mes: r.mes,
      sku: r.sku,
      totalVm: r.total_vm,
      totalCd: r.total_cd,
      tipos: r.tipos,
      acurados: r.acurados,
      divergencias: r.divergencias,
    })), ...auto.values()].sort((a, b) => a.mes - b.mes);
  });

/** Foto da acuracidade de uma demanda, tirada antes do primeiro envio ao VM (não sobrescreve). */
export const registrarAcuracidadeDemanda = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((d) =>
    z
      .object({
        demandaId: z.string().uuid(),
        sku: z.number().int().min(0),
        itens: z.array(z.object({ sistema: z.number().int(), contado: z.number().int() })).max(5000),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const agora = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Manaus" }));
    const acurados = data.itens.filter((i) => i.sistema === i.contado).length;
    const { error } = await supabaseAdmin.from("acuracidade_demandas").upsert(
      {
        demanda_id: data.demandaId,
        ano: agora.getFullYear(),
        mes: agora.getMonth() + 1,
        sku: data.sku,
        total_vm: data.itens.reduce((s, i) => s + i.sistema, 0),
        total_cd: data.itens.reduce((s, i) => s + i.contado, 0),
        tipos: data.itens.length,
        acurados,
        divergencias: data.itens.length - acurados,
      },
      { onConflict: "demanda_id", ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

const n = z.number().int().min(0).nullable();

export const salvarIndicador = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((d) =>
    z
      .object({
        ano: z.number().int().min(2000).max(2100),
        mes: z.number().int().min(1).max(12),
        sku: n,
        totalVm: n,
        totalCd: n,
        acurados: n,
        divergencias: n,
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const tipos =
      data.acurados == null && data.divergencias == null
        ? null
        : (data.acurados ?? 0) + (data.divergencias ?? 0);
    const { error } = await supabaseAdmin.from("indicadores_acuracidade").upsert({
      ano: data.ano,
      mes: data.mes,
      sku: data.sku,
      total_vm: data.totalVm,
      total_cd: data.totalCd,
      tipos,
      acurados: data.acurados,
      divergencias: data.divergencias,
      atualizado_em: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
