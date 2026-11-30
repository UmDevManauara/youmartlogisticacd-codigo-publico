import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
export const listarPicklistsDeRota = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => z.object({ date: z.string().date() }).parse(x))
  .handler(async ({ data }) => {
    const { operationalDb } = await import("./local-operation.server");
    const { routeChecklists } = await import("./route-checklist.server");
    return routeChecklists(await operationalDb(), data);
  });
export const conferirManifestoRota = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((x) => z.object({ id: z.string().uuid() }).parse(x))
  .handler(async ({ data }) => {
    const { operationalDb } = await import("./local-operation.server");
    const { routeChecklists } = await import("./route-checklist.server");
    const [manifest] = await routeChecklists(await operationalDb(), data);
    if (!manifest) throw Error("Rota indisponível. Atualize a lista.");
    if (!manifest.ready)
      throw Error(
        "Nem todos os pedidos da rota estão concluídos. Atualize a lista antes de gerar o PDF.",
      );
    return manifest;
  });
