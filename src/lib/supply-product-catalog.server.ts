import { z } from "zod";
import { demandClient, planSchema } from "./cd/vm-demand.server";
export async function resolveSupplyProduct(
  barcode: string,
  locationId: number,
  checkStore: boolean,
  token = process.env["VMPAY_TOKEN"] || "",
  fetcher: typeof fetch = fetch,
) {
  if (!token) throw Error("Não foi possível validar o produto no VM. Tente novamente.");
  const get = async (path: string, params: Record<string, string> = {}) => {
    const url = new URL("https://vmpay.vertitecnologia.com.br/api/v1" + path);
    url.searchParams.set("access_token", token);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let r: Response;
    try {
      r = await fetcher(url, {
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(15000),
        headers: { Accept: "application/json" },
      });
    } catch {
      throw Error("Não foi possível validar o produto no VM. Tente novamente.");
    }
    if (!r.ok) throw Error("Não foi possível validar o produto no VM. Tente novamente.");
    return r.json();
  };
  const result = z
    .array(
      z.object({
        id: z.number().int().positive(),
        name: z.string(),
        barcode: z.string().nullish(),
        additional_barcodes: z
          .array(
            z.union([
              z.string(),
              z.object({ value: z.string() }),
              z.object({ barcode: z.string() }),
            ]),
          )
          .default([]),
        deleted_at: z.string().nullish(),
        unit: z.object({ fractionable: z.boolean().optional() }).optional(),
      }),
    )
    .safeParse(await get("/products", { barcode }));
  if (!result.success)
    throw Error(
      "Não foi possível interpretar o cadastro do produto no VM. Tente novamente ou solicite revisão à gestão.",
    );
  const rows = result.data;
  const matches = rows.filter(
    (p) =>
      !p.deleted_at &&
      [
        p.barcode,
        ...p.additional_barcodes.map((b) =>
          typeof b === "string" ? b : "value" in b ? b.value : b.barcode,
        ),
      ].includes(barcode),
  );
  if (matches.length !== 1) return null;
  const p = matches[0]!;
  if (p.unit?.fractionable) return null;
  if (checkStore) {
    const resolution = await demandClient(token, fetcher).resolveLocation(locationId);
    const installation = resolution.candidates.find((c) => c.id === resolution.selectedId);
    if (!installation)
      throw Error(
        "Não foi possível confirmar o cadastro deste produto na loja. Solicite revisão à gestão.",
      );
    const plan = planSchema.parse(
      await get(
        `/machines/${installation.machineId}/installations/${installation.id}/current_planogram`,
      ),
    );
    if (
      !plan.items.some(
        (i) =>
          i.good_id === p.id &&
          i.type === "Coil" &&
          i.status === "active" &&
          !i.alternative_only &&
          typeof i.par_level === "number" &&
          i.par_level > 0,
      )
    )
      return null;
  }
  return { id: p.id, name: p.name, barcode };
}
