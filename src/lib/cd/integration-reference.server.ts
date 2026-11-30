import { z } from "zod";
import { productSchema, planSchema, type DemandReference } from "./vm-demand.server";

const positive = z.number().int().positive();
const catalogSchema = z.object({
  catalogVersion: z.literal(2),
  asOf: z.string().datetime({ offset: true }),
  // Strip any inventory fields even if an upstream implementation includes them.
  products: z.array(productSchema.omit({ inventories: true })).min(1),
});
const optionsSchema = z.object({
  asOf: z.string().datetime({ offset: true }),
  installations: z
    .array(
      z.object({
        id: positive,
        machineId: positive,
        locationId: positive,
        name: z.string(),
        place: z.string(),
      }),
    )
    .min(1),
  categories: z.array(z.object({ id: positive, name: z.string() })).min(1),
});
const planReferenceSchema = z.object({
  asOf: z.string().datetime({ offset: true }),
  plan: planSchema,
  products: z.array(productSchema),
  installation: z.object({
    id: positive,
    machine_id: positive,
    location_id: positive,
    removed_at: z.string().nullable(),
  }),
});
const resolutionSchema = z.object({
  asOf: z.string().datetime({ offset: true }),
  locationId: positive,
  selectedId: positive.nullable(),
  reason: z.enum(["single", "same_planogram", "different_planograms", "unconfirmed"]),
  candidates: z.array(
    z.object({ id: positive, machineId: positive, label: z.string(), virtual: z.boolean() }),
  ),
});
const ENDPOINT = "https://nmkundzzxpwnceoohwlf.supabase.co/functions/v1/cd-demand-reference";

/** Manager-only server-to-server reads. The Geral user token stays in request memory;
 * neither project's service credential is transferred to the other project. */
export function integrationReference(
  token: string,
  fetcher: typeof fetch = fetch,
  now = Date.now,
): DemandReference {
  async function read<T extends { asOf: string }>(
    kind: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
    params: Record<string, number> = {},
    maxAgeHours = 24,
  ): Promise<T | null> {
    try {
      const r = await fetcher(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-youmart-geral-token": token },
        body: JSON.stringify({ kind, ...params }),
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) return null;
      const result = schema.safeParse(await r.json());
      if (!result.success) return null;
      const age = now() - Date.parse(result.data.asOf);
      if (age < -60000 || age > maxAgeHours * 60 * 60 * 1000) return null;
      return result.data;
    } catch {
      // Missing/stale/unavailable reference falls back to the authoritative VM.
      // Never log fetch errors: they may contain credentials.
      return null;
    }
  }
  return {
    catalog: () => read("catalog", catalogSchema, {}, 48),
    options: () => read("options", optionsSchema, {}, 48),
    plan: async (machineId, installationId) => {
      const data = await read("plan", planReferenceSchema, { machineId, installationId });
      if (
        !data ||
        data.installation.id !== installationId ||
        data.installation.machine_id !== machineId ||
        data.installation.removed_at !== null
      )
        return null;
      return data;
    },
    resolveLocation: async (locationId) => {
      const data = await read("resolve", resolutionSchema, { locationId });
      if (
        !data ||
        data.locationId !== locationId ||
        (data.selectedId !== null && !["single", "same_planogram"].includes(data.reason)) ||
        (data.reason === "single" && data.candidates.length !== 1) ||
        (data.selectedId !== null && !data.candidates.some((i) => i.id === data.selectedId))
      )
        return null;
      return data;
    },
  };
}
