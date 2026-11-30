import { createHash } from "node:crypto";

// This adapter deliberately contains no VM write transport.
const API = "https://vmpay.vertitecnologia.com.br/api/v1";
export type PickReference = { id: number; machineId: number; installationId: number };
export type DemandItem = {
  lineId: number;
  planogramItemId: number;
  productId: number;
  requested: number;
  ignored: boolean;
  ignoreReason: string | null;
  barcodes: string[];
};
export type Demand = {
  reference: PickReference;
  updatedAt: string;
  distributionCenterId: number;
  supplyCategoryId: number;
  separateStatus: string;
  pending: boolean | null;
  items: DemandItem[];
  fingerprint: string;
  readAt: string;
};
export type PickSummary = PickReference & {
  status: string;
  separateStatus: string;
  distributionCenterId: number;
  supplyCategoryId: number;
  createdAt: string;
  routes: { id: number; name: string }[];
};
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Resposta VM inválida.");
  return value as Record<string, unknown>;
}
function id(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0)
    throw Error("Identificador VM inválido.");
  return value;
}
function quantity(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw Error("Quantidade VM inválida.");
  return value;
}
function text(value: unknown): string {
  if (typeof value !== "string") throw Error("Campo VM inválido.");
  return value;
}
export function validateReference(ref: PickReference): PickReference {
  return { id: id(ref.id), machineId: id(ref.machineId), installationId: id(ref.installationId) };
}
export function parseDemand(
  raw: unknown,
  reference: PickReference,
  readAt = new Date().toISOString(),
): Demand {
  const data = object(raw),
    ref = validateReference(reference);
  if (id(data["id"]) !== ref.id) throw Error("Picklist retornada não corresponde à solicitada.");
  if (!Array.isArray(data["items"])) throw Error("VM não retornou os itens da demanda.");
  const items = data["items"].map((value): DemandItem => {
    const x = object(value);
    if (typeof x["ignored"] !== "boolean") throw Error("Item VM sem indicação de ignorado.");
    return {
      lineId: id(x["id"]),
      planogramItemId: id(x["planogram_item_id"]),
      productId: id(x["good_id"]),
      requested: quantity(x["quantity"]),
      ignored: x["ignored"],
      ignoreReason: typeof x["ignore_reason"] === "string" ? x["ignore_reason"] : null,
      barcodes: Array.isArray(x["barcodes"])
        ? x["barcodes"].filter((b): b is string => typeof b === "string")
        : [],
    };
  });
  if (new Set(items.map((x) => x.lineId)).size !== items.length)
    throw Error("VM retornou itens duplicados.");
  const dataForHash = {
    reference: ref,
    updatedAt: text(data["updated_at"]),
    distributionCenterId: id(data["distribution_center_id"]),
    supplyCategoryId: id(data["supply_category_id"]),
    separateStatus: text(data["separate_status"]),
    pending: typeof data["pending"] === "boolean" ? data["pending"] : null,
    items: [...items].sort((a, b) => a.lineId - b.lineId),
  };
  return {
    ...dataForHash,
    items,
    fingerprint: createHash("sha256").update(JSON.stringify(dataForHash)).digest("hex"),
    readAt,
  };
}
export function previewSeparation(
  demand: Demand,
  input: { expectedFingerprint: string; items: { lineId: number; separated: number }[] },
) {
  if (input.expectedFingerprint !== demand.fingerprint)
    throw Error("A demanda mudou no VM. Atualize antes de continuar.");
  if (demand.pending !== true || !["pending", "in_separation"].includes(demand.separateStatus))
    throw Error("Picklist não está disponível para separação.");
  // show_all_items preserves the planogram snapshot; zero-demand lines are not picking tasks.
  const accepted = demand.items.filter((i) => !i.ignored && i.requested > 0),
    byLine = new Map(input.items.map((i) => [id(i.lineId), quantity(i.separated)]));
  if (byLine.size !== input.items.length) throw Error("Resultado contém linhas duplicadas.");
  if (
    byLine.size !== accepted.length ||
    accepted.some((i) => !byLine.has(i.lineId)) ||
    [...byLine.keys()].some((lineId) => !accepted.some((i) => i.lineId === lineId))
  )
    throw Error("Informe uma quantidade para cada linha válida da demanda, inclusive zero.");
  const items = accepted.map((item) => {
    const separated = byLine.get(item.lineId)!;
    if (separated > item.requested)
      throw Error("Excedente exige validação de saldo atual e contrato da VM; envio bloqueado.");
    return { ...item, separated, shortage: item.requested - separated };
  });
  return {
    simulation: true as const,
    vmWritePerformed: false as const,
    canFinalizeVm: false as const,
    reason:
      "Contrato público de finalização VMstock ainda não confirmado. Nenhum saldo ou reserva foi alterado.",
    reference: demand.reference,
    fingerprint: demand.fingerprint,
    items,
    totals: {
      requested: items.reduce((s, i) => s + i.requested, 0),
      separated: items.reduce((s, i) => s + i.separated, 0),
      shortage: items.reduce((s, i) => s + i.shortage, 0),
    },
  };
}
export function createVmPickingClient(token: string, fetcher: typeof fetch = fetch) {
  if (!token.trim()) throw Error("VMPAY_TOKEN não configurado no servidor.");
  async function get(path: string, params: Record<string, string> = {}) {
    const url = new URL(API + path);
    url.searchParams.set("access_token", token);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    let response: Response;
    try {
      response = await fetcher(url, {
        method: "GET",
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(25000),
      });
    } catch {
      throw Error("Não foi possível consultar o VM. Tente novamente.");
    }
    if (!response.ok) throw Error(`Consulta VM recusada (HTTP ${response.status}).`);
    try {
      return (await response.json()) as unknown;
    } catch {
      throw Error("VM retornou resposta inválida.");
    }
  }
  return {
    async list(
      input: {
        page?: number | undefined;
        perPage?: number | undefined;
        separateStatus?: "pending" | "in_separation" | undefined;
        supplyCategoryId?: number | undefined;
      } = {},
    ) {
      const page = input.page ?? 1,
        perPage = input.perPage ?? 50;
      id(page);
      id(perPage);
      if (perPage > 100) throw Error("Limite máximo: 100 picklists por página.");
      const status = input.separateStatus ?? "pending";
      if (!["pending", "in_separation"].includes(status))
        throw Error("Status de separação inválido.");
      const params: Record<string, string> = {
        status: "confirmed",
        separate_status: status,
        page: String(page),
        per_page: String(perPage),
      };
      if (input.supplyCategoryId !== undefined)
        params["supply_category_id"] = String(id(input.supplyCategoryId));
      const raw = await get("/pick_lists", params);
      if (!Array.isArray(raw)) throw Error("Lista VM inválida.");
      const items = raw
        .map((value) => object(value))
        .filter(
          (x) =>
            x["status"] === "confirmed" &&
            x["separate_status"] === status &&
            (input.supplyCategoryId === undefined ||
              x["supply_category_id"] === input.supplyCategoryId),
        )
        .map((x): PickSummary => ({
          id: id(x["id"]),
          machineId: id(x["machine_id"]),
          installationId: id(x["installation_id"]),
          status: text(x["status"]),
          separateStatus: text(x["separate_status"]),
          distributionCenterId: id(x["distribution_center_id"]),
          supplyCategoryId: id(x["supply_category_id"]),
          createdAt: text(x["created_at"]),
          routes: Array.isArray(x["routes"])
            ? x["routes"].map((r) => {
                const route = object(r);
                return { id: id(route["id"]), name: text(route["name"]) };
              })
            : [],
        }));
      return { source: "vm" as const, page, perPage, items, readAt: new Date().toISOString() };
    },
    async detail(reference: PickReference) {
      const ref = validateReference(reference);
      return parseDemand(
        await get(
          `/machines/${ref.machineId}/installations/${ref.installationId}/pick_lists/${ref.id}`,
          { show_all_items: "true" },
        ),
        ref,
      );
    },
  };
}
