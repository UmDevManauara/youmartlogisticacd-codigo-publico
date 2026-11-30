import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { exigirGestor } from "./geral-auth-middleware";
import { createVmPickingClient, previewSeparation } from "./vm-picking";
const refSchema = z
  .object({
    id: z.number().int().positive(),
    machineId: z.number().int().positive(),
    installationId: z.number().int().positive(),
  })
  .strict();
function client() {
  return createVmPickingClient(process.env["VMPAY_TOKEN"] || "");
}
export const listarDemandasSeparacao = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((value: unknown) =>
    z
      .object({
        page: z.number().int().positive().optional(),
        perPage: z.number().int().min(1).max(100).optional(),
        separateStatus: z.enum(["pending", "in_separation"]).optional(),
        supplyCategoryId: z.number().int().positive().optional(),
      })
      .strict()
      .parse(value ?? {}),
  )
  .handler(async ({ data }) => client().list(data));
export const consultarDemandaSeparacao = createServerFn({ method: "GET" })
  .middleware([exigirGestor])
  .inputValidator((value: unknown) => refSchema.parse(value))
  .handler(async ({ data }) => client().detail(data));
// POST is only the internal authenticated RPC. The VM transport remains GET-only.
export const simularResultadoSeparacao = createServerFn({ method: "POST" })
  .middleware([exigirGestor])
  .inputValidator((value: unknown) =>
    z
      .object({
        reference: refSchema,
        expectedFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
        items: z
          .array(
            z
              .object({
                lineId: z.number().int().positive(),
                separated: z.number().finite().min(0),
              })
              .strict(),
          )
          .max(5000),
      })
      .strict()
      .parse(value),
  )
  .handler(async ({ data }) => previewSeparation(await client().detail(data.reference), data));
