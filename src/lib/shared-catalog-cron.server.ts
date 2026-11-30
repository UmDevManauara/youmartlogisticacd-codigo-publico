import { authenticateCronRequest } from "../integrations/supabase/cron-auth";
import { operationalDb } from "./local-operation.server";
import { catalogTick } from "./shared-catalog-worker.server";
export async function runCatalogCron(request: Request, refresh: boolean) {
  const rejected = await authenticateCronRequest(request);
  if (rejected) return rejected;
  const db = await operationalDb();
  try {
    if (refresh) {
      const run = await db.rpc("cd_catalog_start");
      if (run.error) throw Error("Falha ao iniciar catálogo");
      return Response.json({ run: run.data });
    }
    return Response.json(await catalogTick(db));
  } catch {
    return Response.json(
      { error: "Atualização pendente; consulte o diagnóstico do catálogo." },
      { status: 503 },
    );
  }
}
