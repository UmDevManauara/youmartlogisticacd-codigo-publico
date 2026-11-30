import type { SupabaseClient } from "@supabase/supabase-js";
import { stockIssueKey, type StockIssueSummary } from "./stock-issue-types";
export type { StockIssueSummary } from "./stock-issue-types";
export async function stockIssueSummaries(db: SupabaseClient, stores: string[]) {
  const result = new Map<string, StockIssueSummary>();
  const ids = [...new Set(stores)];
  for (let start = 0; start < ids.length; start += 100) {
    const q = db
      .from("cd_divergencias_estoque")
      .select("local_id,simulacao,tipo,ajustado_em")
      .in("local_id", ids.slice(start, start + 100))
      .order("operacao_id")
      .order("caixa")
      .order("linha");
    for (let offset = 0; ; offset += 500) {
      const rows = await q.range(offset, offset + 499);
      if (rows.error)
        throw Error("Não foi possível conferir as pendências de divergência das lojas.");
      for (const row of rows.data || []) {
        const summary = result.get(stockIssueKey(row.local_id, !!row.simulacao)) || {
          extras: 0,
          contagem: 0,
          pendentes: 0,
          resolvidas: 0,
          total: 0,
        };
        summary.total++;
        if (row.ajustado_em) summary.resolvidas++;
        else {
          summary.pendentes++;
          if (row.tipo === "extra") summary.extras++;
          else summary.contagem++;
        }
        result.set(stockIssueKey(row.local_id, !!row.simulacao), summary);
      }
      if ((rows.data?.length || 0) < 500) break;
    }
  }
  return result;
}
