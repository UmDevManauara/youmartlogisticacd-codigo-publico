import type { SupabaseClient } from "@supabase/supabase-js";
import { demandClient, planSchema, inventoriesSchema } from "./cd/vm-demand.server";
export type HistoryStockReference = {
  produto_id: number;
  cd_disponivel: number | null;
  par: number | null;
  consultado_em: string;
};
export async function historyStockReferences(
  db: SupabaseClient,
  operationId: string,
  locationId: number,
  ids: number[],
  token = process.env["VMPAY_TOKEN"] || "",
  fetcher: typeof fetch = fetch,
): Promise<{ rows: HistoryStockReference[]; note: string }> {
  if (!ids.length) return { rows: [], note: "" };
  const cache = await db
    .from("cd_history_stock_references")
    .select("produto_id,cd_disponivel,par,consultado_em")
    .eq("operacao_id", operationId)
    .in("produto_id", ids);
  const saved = (cache.data || []) as HistoryStockReference[];
  if (
    !cache.error &&
    saved.length === ids.length &&
    saved.every((r) => Date.now() - Date.parse(r.consultado_em) < 300000)
  )
    return {
      rows: saved,
      note: "CD e PAR complementados com consulta atual ao VM; os dados originais do pedido foram preservados.",
    };
  try {
    if (!token) throw Error("VM indisponível");
    const get = async (path: string) => {
      const url = new URL("https://vmpay.vertitecnologia.com.br/api/v1" + path);
      url.searchParams.set("access_token", token);
      const r = await fetcher(url, {
        method: "GET",
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw Error("Referência indisponível");
      return r.json();
    };
    const local = await db.from("cd_locais").select("id").eq("vm_location_id", locationId).single();
    if (local.error) throw Error("Loja indisponível");
    const cached = await db
      .from("cd_catalog_installations")
      .select("id,machine_id")
      .eq("local_id", local.data.id)
      .eq("ativo", true);
    let installation: { id: number; machineId: number } | undefined;
    if (!cached.error && cached.data?.length === 1)
      installation = { id: cached.data[0]!.id, machineId: cached.data[0]!.machine_id };
    else {
      const resolved = await demandClient(token, fetcher).resolveLocation(locationId);
      installation = resolved.candidates.find((i) => i.id === resolved.selectedId);
    }
    if (!installation) throw Error("Instalação indisponível");
    const [machine, rawPlan] = await Promise.all([
      get(`/machines/${installation.machineId}`),
      get(`/machines/${installation.machineId}/installations/${installation.id}/current_planogram`),
    ]);
    const plan = planSchema.parse(rawPlan),
      rows: HistoryStockReference[] = [];
    for (let offset = 0; offset < ids.length; offset += 3) {
      rows.push(
        ...(await Promise.all(
          ids.slice(offset, offset + 3).map(async (id) => {
            const raw = await get(`/products/${id}`);
            if (raw.id !== id) throw Error("Produto diferente");
            const inventories = inventoriesSchema.parse(raw.inventories || []);
            const inventory = inventories.find(
              (i) => i.distribution_center_id === machine.distribution_center_id,
            );
            const coils = plan.items.filter(
              (i) =>
                i.good_id === id &&
                i.type === "Coil" &&
                i.status === "active" &&
                !i.alternative_only,
            );
            return {
              produto_id: id,
              cd_disponivel:
                machine.distribution_center_id == null || raw.ignore_distribution_center
                  ? null
                  : Math.max(
                      0,
                      (inventory?.total_quantity || 0) - (inventory?.committed_quantity || 0),
                    ),
              par:
                coils.length && coils.every((i) => i.par_level !== null)
                  ? coils.reduce((n, i) => n + (i.par_level || 0), 0)
                  : null,
              consultado_em: new Date().toISOString(),
            };
          }),
        )),
      );
    }
    const r = await db
      .from("cd_history_stock_references")
      .upsert(rows.map((row) => ({ ...row, operacao_id: operationId })));
    if (r.error) throw Error("Falha ao guardar consulta");
    return {
      rows,
      note: "CD e PAR complementados com consulta atual ao VM; os dados originais do pedido foram preservados.",
    };
  } catch {
    return {
      rows: saved,
      note: saved.length
        ? "Exibindo a última referência consultada. Não foi possível atualizar CD e PAR no VM agora."
        : "Não foi possível consultar CD e PAR no VM agora. Os valores ausentes não foram substituídos por zero.",
    };
  }
}
