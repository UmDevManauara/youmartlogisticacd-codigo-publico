import type { SupabaseClient } from "@supabase/supabase-js";
export async function supplyMetadata(db: SupabaseClient, ids: string[]) {
  const result = new Map<
    string,
    {
      state: string;
      error: string | null;
      checked: number;
      differences: number;
      at: string;
      by: string;
      source: string;
    }
  >();
  for (let i = 0; i < ids.length; i += 100) {
    const [jobs, checks] = await Promise.all([
      db
        .from("cd_abastecimento_vm")
        .select("operacao_id,estado,erro,atualizado_em,usuario_id,origem")
        .in("operacao_id", ids.slice(i, i + 100)),
      db
        .from("cd_abastecimento_caixas")
        .select("operacao_id,diferencas,confirmado_em,usuario_id")
        .in("operacao_id", ids.slice(i, i + 100)),
    ]);
    if (jobs.error || checks.error)
      throw Error("Não foi possível consultar as conferências do App Abastecimento.");
    const people = [
      ...new Set([...(jobs.data || []), ...(checks.data || [])].map((r) => r.usuario_id)),
    ];
    const members = people.length
      ? await db.from("equipe_operacao_cd").select("user_id,nome").in("user_id", people)
      : { data: [], error: null };
    if (members.error) throw Error("Não foi possível consultar os repositores.");
    for (const id of ids.slice(i, i + 100)) {
      const job = jobs.data?.find((j) => j.operacao_id === id),
        rows = checks.data?.filter((c) => c.operacao_id === id) || [];
      if (!job && !rows.length) continue;
      const actor = job?.usuario_id || rows[0]?.usuario_id;
      result.set(id, {
        state: job?.estado || "conferindo",
        error: job?.erro || null,
        checked: rows.length,
        differences: rows.filter((r) => Object.keys(r.diferencas).length > 0).length,
        at: job?.atualizado_em || rows[0]?.confirmado_em || "",
        by:
          members.data?.find((m) => m.user_id === actor)?.nome ||
          (job?.origem === "gestao" ? "Gestão" : "Repositor"),
        source: job?.origem || "app",
      });
    }
  }
  return result;
}
