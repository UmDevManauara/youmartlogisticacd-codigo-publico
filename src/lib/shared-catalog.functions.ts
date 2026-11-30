import { createServerFn } from "@tanstack/react-start";
import { exigirGestor } from "./geral-auth-middleware";
export const catalogStatus = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .handler(async () => {
    const { operationalDb } = await import("./local-operation.server");
    const db = await operationalDb();
    const [state, run, products, photos] = await Promise.all([
      db.from("cd_catalog_state").select("*").eq("id", true).single(),
      db
        .from("cd_catalog_runs")
        .select("inicio,fim,status,erro")
        .order("inicio", { ascending: false })
        .limit(1)
        .maybeSingle(),
      db.from("cd_catalog_products").select("id", { count: "exact", head: true }),
      db
        .from("cd_catalog_products")
        .select("id", { count: "exact", head: true })
        .not("foto_url", "is", null),
    ]);
    if (state.error || run.error || products.error || photos.error)
      throw Error("Não foi possível consultar o catálogo");
    return { state: state.data, run: run.data, products: products.count, photos: photos.count };
  });
export const refreshCatalog = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .handler(async () => {
    const { operationalDb } = await import("./local-operation.server");
    const db = await operationalDb();
    const r = await db.rpc("cd_catalog_start");
    if (r.error) throw Error("Não foi possível iniciar atualização");
    return { run: r.data };
  });
