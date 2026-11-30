import { z } from "zod";
import { assertVmWrite } from "./vm-write-policy";
import { packsBelowPar } from "../../../shared/picklist-pack-limit";

const positive = z.number().int().positive();
export const inventoriesSchema = z.array(
  z.object({
    distribution_center_id: positive,
    total_quantity: z.number(),
    committed_quantity: z.number(),
  }),
);
export const productSchema = z.object({
  id: positive,
  name: z.string(),
  supply_category_id: positive.nullish(),
  deleted_at: z.string().nullish(),
  ignore_automatic_picklist: z.boolean().nullish(),
  ignore_distribution_center: z.boolean().nullish(),
  packing: z.object({ id: positive, name: z.string(), quantity: z.number().positive() }).nullish(),
  inventories: inventoriesSchema.nullish(),
  unit: z.object({ fractionable: z.boolean().optional() }).optional(),
});
export const planSchema = z.object({
  id: positive,
  items: z.array(
    z.preprocess(
      (value) => {
        // VM omits balances on VirtualCoil (non-stock planogram entries).
        // These entries are excluded from demand suggestions. Keep regular Coil
        // validation strict and never substitute an unknown stock balance with zero.
        if (value && typeof value === "object" && "type" in value && value.type !== "Coil") {
          const item = value as Record<string, unknown>;
          return {
            ...item,
            par_level: item["par_level"] ?? null,
            current_balance: item["current_balance"] ?? null,
          };
        }
        return value;
      },
      z.object({
        id: positive,
        good_id: positive,
        type: z.string(),
        status: z.string(),
        alternative_only: z.boolean().optional(),
        par_level: z.number().nullable(),
        current_balance: z.number().nullable(),
      }),
    ),
  ),
});
export type DemandLine = {
  id: number;
  productId: number;
  name: string;
  par: number;
  balance: number;
  quantity: number;
  targetQuantity?: number;
  rawBalance?: number;
  available?: number | null;
  distributionCenterId?: number | null;
  packing?: { id: number; name: string; quantity: number } | null;
};
export type DemandMode = "par" | "custom";
export type DemandPreview = {
  mode?: DemandMode | undefined;
  source?: "integration" | "vm";
  asOf?: string;
  stockAsOf?: string;
  machineId: number;
  installationId: number;
  categoryId: number;
  planogramId: number;
  fingerprint: string;
  lines: DemandLine[];
  excluded: { name: string; reason: string }[];
};
export type DemandResolution = {
  locationId: number;
  selectedId: number | null;
  reason: "single" | "same_planogram" | "different_planograms" | "unconfirmed";
  candidates: { id: number; machineId: number; label: string; virtual: boolean }[];
};
export type DemandSearchItem = {
  key?: string | undefined;
  mode?: DemandMode | undefined;
  locationId: number;
  categoryId: number;
  installationId?: number | undefined;
};
export type DemandSearchResult = {
  key: string;
  preview?: DemandPreview;
  resolution?: DemandResolution;
  error?: string;
};
export type DemandReference = {
  catalog?(): Promise<{ asOf: string; products: z.infer<typeof productSchema>[] } | null>;
  options(): Promise<{
    asOf: string;
    installations: {
      id: number;
      machineId: number;
      locationId: number;
      name: string;
      place: string;
    }[];
    categories: { id: number; name: string }[];
  } | null>;
  resolveLocation(locationId: number): Promise<DemandResolution | null>;
  plan(
    machineId: number,
    installationId: number,
  ): Promise<{
    asOf: string;
    plan: z.infer<typeof planSchema>;
    products: z.infer<typeof productSchema>[];
    installation: {
      id: number;
      machine_id: number;
      location_id: number;
      removed_at: string | null;
    };
  } | null>;
};
export class DemandError extends Error {
  constructor(
    message: string,
    public status = 502,
    public preview?: DemandPreview,
  ) {
    super(message);
  }
}

export function suggestDemand(
  plan: z.infer<typeof planSchema>,
  products: z.infer<typeof productSchema>[],
  categoryId: number,
  distributionCenterId: number | null = null,
  mode: DemandMode = "par",
) {
  const goods = new Map(products.map((p) => [p.id, p]));
  const lines: DemandLine[] = [],
    excluded: DemandPreview["excluded"] = [];
  const seen = new Set<number>();
  for (const item of plan.items) {
    if (seen.has(item.id)) throw new DemandError("O VM retornou linhas de planograma duplicadas.");
    seen.add(item.id);
    if (item.status !== "active" || item.type !== "Coil" || item.alternative_only) continue;
    const good = goods.get(item.good_id);
    if (!good)
      throw new DemandError(
        "O cadastro de produtos não contém todos os itens do planograma. Atualize a consulta.",
      );
    if (good.deleted_at) {
      if (good.supply_category_id === categoryId)
        excluded.push({ name: good.name, reason: "Produto excluído no cadastro do VM" });
      continue;
    }
    if (
      good.unit?.fractionable &&
      (good.supply_category_id == null || good.supply_category_id === categoryId)
    ) {
      excluded.push({ name: good.name, reason: "Produto fracionável" });
      continue;
    }
    if (good.supply_category_id !== categoryId) continue;
    const reason =
      mode !== "custom" && good.ignore_automatic_picklist
        ? "Produto excluído da geração automática no VM"
        : good.unit?.fractionable
          ? "Produto fracionável"
          : !Number.isSafeInteger(item.par_level) ||
              !Number.isSafeInteger(item.current_balance) ||
              item.par_level! < 0
            ? "PAR ou saldo sem informação válida em unidades"
            : "";
    if (reason) {
      excluded.push({ name: good.name, reason });
      continue;
    }
    // VM's manual form treats a negative store balance as zero for replenishment.
    const balance = Math.max(0, item.current_balance!);
    const need = Math.max(0, item.par_level! - balance);
    const packing =
      good.packing && Number.isSafeInteger(good.packing.quantity) ? good.packing : null;
    const targetQuantity = packing
      ? packsBelowPar(item.par_level!, balance, packing.quantity)
      : need;
    const controlled = distributionCenterId !== null && !good.ignore_distribution_center;
    if (controlled && !Array.isArray(good.inventories))
      throw new DemandError(
        "O VM não informou o estoque disponível do CD para " + good.name + ". Pesquise novamente.",
      );
    const inventory = good.inventories?.find(
      (i) => i.distribution_center_id === distributionCenterId,
    );
    const available = controlled
      ? Math.max(
          0,
          Math.floor((inventory?.total_quantity ?? 0) - (inventory?.committed_quantity ?? 0)),
        )
      : null;
    const capped =
      mode === "custom"
        ? Math.min(packing ? targetQuantity : 1000000, available ?? 1000000)
        : Math.min(targetQuantity, available ?? targetQuantity);
    const quantity = packing ? Math.floor(capped / packing.quantity) * packing.quantity : capped;
    if (need > 0 || mode === "custom")
      lines.push({
        id: item.id,
        productId: good.id,
        name: good.name,
        par: item.par_level!,
        balance,
        rawBalance: item.current_balance!,
        targetQuantity,
        packing,
        available,
        distributionCenterId,
        quantity,
      });
  }
  lines.sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, "pt-BR"));
  return { lines, excluded };
}

export function demandClient(
  token: string,
  fetcher: typeof fetch = fetch,
  reference?: DemandReference,
  onSearchFailure?: (details: {
    locationId: number;
    categoryId: number;
    installationId?: number | undefined;
    failure: string;
    fields?: string | undefined;
  }) => Promise<unknown>,
) {
  if (!token)
    throw new DemandError(
      "Configure a credencial da API pública VM (VMPAY_TOKEN) no backend do Logística para criar demandas.",
      503,
    );
  async function request(
    path: string,
    params: Record<string, string> = {},
    body?: unknown,
    allowNotFound = false,
  ): Promise<unknown> {
    const url = new URL("https://vmpay.vertitecnologia.com.br/api/v1" + path);
    url.searchParams.set("access_token", token);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const method = body === undefined ? "GET" : "POST";
    const resource = path.endsWith("/current_planogram")
      ? "o planograma do local"
      : path === "/fractionable_products"
        ? "os produtos fracionáveis"
        : path === "/products"
          ? "o cadastro de produtos"
          : path === "/installations" || /\/installations\/\d+$/.test(path)
            ? "as instalações"
            : "os dados do VM";
    let response: Response;
    for (let attempt = 1; ; attempt++) {
      const started = Date.now();
      try {
        response = await fetcher(url, {
          method,
          headers: { Accept: "application/json", "Content-Type": "application/json" },
          redirect: "manual",
          cache: "no-store",
          signal: AbortSignal.timeout(60000),
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        break;
      } catch (error) {
        const timeout =
          error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
        const code = (error as { cause?: { code?: unknown } })?.cause?.code;
        // Never log the error message/URL/headers: fetch errors can contain the token.
        console.warn("vm_public_request_failed", {
          method,
          resource: path,
          attempt,
          elapsedMs: Date.now() - started,
          failure: timeout ? "timeout" : "network",
          code: typeof code === "string" && /^[A-Z_0-9]{1,40}$/.test(code) ? code : "UNAVAILABLE",
        });
        if (method === "GET" && attempt === 1) continue;
        throw new DemandError(
          method === "GET"
            ? timeout
              ? `O VM demorou para responder ao consultar ${resource}. Tente pesquisar novamente.`
              : `Não foi possível consultar ${resource} na API do VM. Tente pesquisar novamente.`
            : "Resposta da criação não confirmada. Consulte as demandas antes de tentar novamente.",
          timeout ? 504 : 502,
        );
      }
    }
    if (response.status === 404 && allowNotFound) return null;
    if (!response.ok)
      throw new DemandError(
        response.status === 422 || response.status === 409
          ? "O VM recusou a criação: confira se já existe demanda aberta para esta loja e categoria."
          : `A API pública VM respondeu HTTP ${response.status}.`,
        [409, 422].includes(response.status) ? 409 : 502,
      );
    try {
      return await response.json();
    } catch {
      throw new DemandError(
        "O VM não retornou uma resposta válida. Consulte as demandas antes de repetir.",
      );
    }
  }
  async function all(path: string) {
    const rows: unknown[] = [],
      ids = new Set<number>();
    for (let page = 1; page <= 100; page++) {
      const data = z
        .array(z.object({ id: positive }).passthrough())
        // VM public API documents 1000 as its maximum page size. This keeps
        // catalog reads within the hosted runtime's subrequest budget.
        .parse(await request(path, { page: String(page), per_page: "1000" }));
      if (data.some((row) => ids.has(row.id)))
        throw new DemandError(
          "O VM repetiu uma página. A consulta foi interrompida para não mostrar dados incompletos.",
        );
      for (const row of data) ids.add(row.id);
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
    throw new DemandError("A consulta excedeu o limite de paginação. Reduza o escopo no VM.");
  }
  async function options() {
    const cached = await reference?.options();
    if (cached) return cached;
    const [installations, locations, categories] = await Promise.all([
      all("/installations"),
      all("/locations"),
      all("/supply_categories"),
    ]);
    const names = new Map(
      z
        .array(z.object({ id: positive, name: z.string() }))
        .parse(locations)
        .map((l) => [l.id, l.name]),
    );
    return {
      installations: z
        .array(
          z.object({
            id: positive,
            machine_id: positive,
            location_id: positive,
            removed_at: z.string().nullable(),
            place: z.string().nullable().optional(),
          }),
        )
        .parse(installations)
        .filter((i) => i.removed_at === null)
        .map((i) => ({
          id: i.id,
          machineId: i.machine_id,
          locationId: i.location_id,
          name: names.get(i.location_id) || `Local VM ${i.location_id}`,
          place: i.place || "",
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
      categories: z.array(z.object({ id: positive, name: z.string() })).parse(categories),
    };
  }
  const scope = (machineId: number, installationId: number) =>
    `/machines/${positive.parse(machineId)}/installations/${positive.parse(installationId)}`;
  async function resolveLocation(locationId: number): Promise<DemandResolution> {
    positive.parse(locationId);
    const cached = await reference?.resolveLocation(locationId);
    if (cached) return cached;
    const candidates = z
      .array(
        z.object({
          id: positive,
          machine_id: positive,
          location_id: positive,
          removed_at: z.string().nullable(),
          place: z.string().nullish(),
        }),
      )
      .parse(await all("/installations"))
      .filter((i) => i.location_id === locationId && i.removed_at === null)
      .sort((a, b) => a.id - b.id);
    if (!candidates.length)
      throw new DemandError("Este local não tem instalação ativa no VM.", 409);
    if (candidates.length > 20)
      throw new DemandError("Este local tem muitas instalações. Confira o cadastro no VM.", 409);
    const checked = [];
    // Read only the chosen location. Avoid querying every planogram in the catalog.
    for (const candidate of candidates) {
      const [machine, detail, plan] = await Promise.allSettled([
        request(`/machines/${candidate.machine_id}`),
        request(scope(candidate.machine_id, candidate.id)),
        candidates.length > 1
          ? request(scope(candidate.machine_id, candidate.id) + "/current_planogram")
          : Promise.resolve(null),
      ]);
      const m =
        machine.status === "fulfilled"
          ? z.object({ id: positive, asset_number: z.string().nullish() }).safeParse(machine.value)
          : null;
      const d =
        detail.status === "fulfilled"
          ? z
              .object({
                id: positive,
                machine_id: positive,
                location_id: positive,
                removed_at: z.string().nullable(),
                virtual_equipment: z.boolean(),
              })
              .safeParse(detail.value)
          : null;
      const valid =
        d?.success &&
        d.data.id === candidate.id &&
        d.data.machine_id === candidate.machine_id &&
        d.data.location_id === locationId &&
        d.data.removed_at === null;
      const p = plan.status === "fulfilled" ? planSchema.safeParse(plan.value) : null;
      checked.push({
        id: candidate.id,
        machineId: candidate.machine_id,
        label:
          m?.success && m.data.id === candidate.machine_id && m.data.asset_number?.trim()
            ? m.data.asset_number
            : candidate.place || `Instalação ${candidate.id}`,
        virtual: !!valid && d.data.virtual_equipment,
        valid: !!valid,
        signature: p?.success
          ? JSON.stringify({ id: p.data.id, items: [...p.data.items].sort((a, b) => a.id - b.id) })
          : null,
      });
    }
    const confirmed = checked.every(
      (i) => i.valid && (checked.length === 1 || i.signature !== null),
    );
    const same = confirmed && new Set(checked.map((i) => i.signature)).size === 1;
    const automatic = confirmed && (checked.length === 1 || same);
    const preferred = [...checked].sort(
      (a, b) => Number(b.virtual) - Number(a.virtual) || a.id - b.id,
    )[0]!;
    return {
      locationId,
      selectedId: automatic ? preferred.id : null,
      reason: !confirmed
        ? "unconfirmed"
        : checked.length === 1
          ? "single"
          : same
            ? "same_planogram"
            : "different_planograms",
      candidates: checked.map(({ id, machineId, label, virtual }) => ({
        id,
        machineId,
        label,
        virtual,
      })),
    };
  }
  // Shared only within this authenticated request/batch. No cross-user or stale inventory cache.
  let catalogRead: Promise<[unknown[], unknown[]]> | undefined;
  const machineReads = new Map<number, Promise<unknown>>();
  let referenceCatalogRead:
    Promise<{ asOf: string; products: z.infer<typeof productSchema>[] } | null> | undefined;
  let liveStocksRead: Promise<unknown[]> | undefined;
  function readReferenceCatalog() {
    return (referenceCatalogRead ??= reference?.catalog?.() ?? Promise.resolve(null));
  }
  function readLiveStocks() {
    return (liveStocksRead ??= all("/storables"));
  }
  function readCatalog() {
    return (catalogRead ??= Promise.all([all("/products"), all("/fractionable_products")]));
  }
  function readMachine(id: number) {
    let read = machineReads.get(id);
    if (!read) {
      read = request(`/machines/${id}`);
      machineReads.set(id, read);
    }
    return read;
  }
  async function preview(
    machineId: number,
    installationId: number,
    categoryId: number,
    forceLive = false,
    mode: DemandMode = "par",
  ): Promise<DemandPreview> {
    positive.parse(machineId);
    positive.parse(installationId);
    positive.parse(categoryId);
    if (forceLive) {
      catalogRead = undefined;
      machineReads.clear();
      liveStocksRead = undefined;
    }
    const cachedCatalog = !forceLive ? await readReferenceCatalog() : null;
    const [planRaw, catalog, installationRaw, machineRaw, stocksRaw] = await Promise.all([
      request(scope(machineId, installationId) + "/current_planogram"),
      cachedCatalog
        ? Promise.resolve([
            cachedCatalog.products.map(({ inventories: _inventories, ...metadata }) => metadata),
            [],
          ])
        : readCatalog(),
      request(scope(machineId, installationId)),
      readMachine(machineId),
      cachedCatalog ? readLiveStocks() : Promise.resolve(null),
    ]);
    const [productsRaw, fractionableRaw] = catalog;
    const distributionCenterId = z
      .object({ distribution_center_id: positive.nullable() })
      .parse(machineRaw).distribution_center_id;
    const installation = z
      .object({ id: positive, machine_id: positive, removed_at: z.string().nullable() })
      .parse(installationRaw);
    if (
      installation.id !== installationId ||
      installation.machine_id !== machineId ||
      installation.removed_at !== null
    )
      throw new DemandError(
        "A instalação não está ativa ou não pertence à máquina informada.",
        409,
      );
    const plan = planSchema.parse(planRaw),
      products = z.array(productSchema).parse(productsRaw);
    // VM's standard /products listing omits unit. The dedicated documented
    // catalog identifies fractionable goods without guessing from their name.
    const fractionable = z
      .array(z.object({ id: positive, name: z.string(), supply_category_id: positive.nullish() }))
      .parse(fractionableRaw);
    const merged = new Map(products.map((p) => [p.id, p]));
    for (const product of fractionable)
      merged.set(product.id, {
        ...merged.get(product.id),
        ...product,
        unit: { fractionable: true },
      });
    // The VM list endpoint can omit products that remain readable by ID and
    // referenced by an active planogram. Resolve these before filtering category;
    // never skip an unknown product or infer its state from its name.
    const missingIds = [
      ...new Set(
        plan.items
          .filter(
            (i) =>
              i.status === "active" &&
              i.type === "Coil" &&
              !i.alternative_only &&
              !merged.has(i.good_id),
          )
          .map((i) => i.good_id),
      ),
    ];
    if (missingIds.length > 20)
      throw new DemandError(
        "O catálogo do VM omitiu mais de 20 produtos ativos do planograma. Confira o cadastro antes de criar a demanda.",
      );
    for (let offset = 0; offset < missingIds.length; offset += 2) {
      const found = await Promise.all(
        missingIds.slice(offset, offset + 2).map(async (id) => {
          const [regular, fractional] = await Promise.all([
            request(`/products/${id}`, {}, undefined, true),
            request(`/fractionable_products/${id}`, {}, undefined, true),
          ]);
          const raw = regular ?? fractional;
          if (!raw)
            throw new DemandError(
              `O produto VM #${id} está no planograma, mas não está disponível no cadastro. Revise o planograma no VM.`,
            );
          const product = productSchema.parse(raw);
          if (product.id !== id)
            throw new DemandError("O VM retornou um produto diferente do solicitado.");
          return { ...product, ...(fractional ? { unit: { fractionable: true } } : {}) };
        }),
      );
      for (const product of found) merged.set(product.id, product);
    }
    if (cachedCatalog) {
      const stocks = z
        .array(z.object({ id: positive, inventories: inventoriesSchema }))
        .parse(stocksRaw);
      if (new Set(stocks.map((p) => p.id)).size !== stocks.length)
        throw new DemandError("O VM retornou estoques duplicados. Pesquise novamente.");
      const byId = new Map(stocks.map((p) => [p.id, p.inventories]));
      const relevant = new Set(
        plan.items
          .filter((i) => i.status === "active" && i.type === "Coil" && !i.alternative_only)
          .map((i) => i.good_id),
      );
      // Missing stocks are not zero: obtain a live detail or refuse the suggestion.
      for (const id of relevant) {
        const good = merged.get(id);
        if (
          !good ||
          good.deleted_at ||
          good.unit?.fractionable ||
          good.supply_category_id !== categoryId ||
          good.ignore_distribution_center ||
          distributionCenterId === null
        )
          continue;
        let inventories = byId.get(id) ?? good.inventories;
        if (!inventories) {
          const raw = await request(`/storables/${id}`, {}, undefined, true);
          if (!raw)
            throw new DemandError(
              `O VM n\u00e3o informou o estoque do produto #${id}. Pesquise novamente.`,
            );
          const live = z.object({ id: positive, inventories: inventoriesSchema }).parse(raw);
          if (live.id !== id) throw new DemandError("Resposta de estoque inv\u00e1lida.");
          inventories = live.inventories;
        }
        merged.set(id, { ...good, inventories });
      }
    }
    return makePreview(
      machineId,
      installationId,
      categoryId,
      plan,
      [...merged.values()],
      cachedCatalog ? "integration" : "vm",
      cachedCatalog?.asOf ?? new Date().toISOString(),
      distributionCenterId,
      mode,
    );
  }
  async function makePreview(
    machineId: number,
    installationId: number,
    categoryId: number,
    plan: z.infer<typeof planSchema>,
    products: z.infer<typeof productSchema>[],
    source: "integration" | "vm",
    asOf: string,
    distributionCenterId: number | null,
    mode: DemandMode,
  ): Promise<DemandPreview> {
    const suggestion = suggestDemand(plan, products, categoryId, distributionCenterId, mode);
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        JSON.stringify({
          mode,
          machineId,
          installationId,
          categoryId,
          planogramId: plan.id,
          // Availability may change as earlier entries in this batch reserve stock.
          // Validate the selected quantities against live availability separately.
          lines: suggestion.lines.map(
            ({ quantity: _quantity, available: _available, ...line }) => line,
          ),
          excluded: suggestion.excluded,
        }),
      ),
    );
    return {
      mode,
      source,
      asOf,
      stockAsOf: new Date().toISOString(),
      machineId,
      installationId,
      categoryId,
      planogramId: plan.id,
      fingerprint: Array.from(new Uint8Array(bytes))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(""),
      ...suggestion,
    };
  }
  const selection = z
    .array(z.object({ id: positive, quantity: z.number().int().min(0).max(1000000) }))
    .min(1)
    .max(2000);
  async function findRequest(input: {
    machineId: number;
    installationId: number;
    categoryId: number;
    requestId: string;
  }) {
    const tag = `Youmart demanda ${z.string().uuid().parse(input.requestId)}`;
    const rows = z
      .array(
        z.object({
          id: positive,
          notes: z.string().nullable().optional(),
          supply_category_id: positive,
        }),
      )
      .parse(await all(scope(input.machineId, input.installationId) + "/pick_lists"));
    const found = rows.find((p) => p.notes === tag && p.supply_category_id === input.categoryId);
    return found ? { id: found.id, recovered: true } : null;
  }
  async function create(input: {
    mode?: DemandMode | undefined;
    machineId: number;
    installationId: number;
    categoryId: number;
    fingerprint: string;
    requestId: string;
    allowAdditional?: boolean | undefined;
    lines: { id: number; quantity: number }[];
  }) {
    const requestId = z.string().uuid().parse(input.requestId),
      lines = selection.parse(input.lines);
    const tag = `Youmart demanda ${requestId}`;
    const existing = z
      .array(
        z.object({
          id: positive,
          status: z.string(),
          notes: z.string().nullable().optional(),
          supply_category_id: positive,
        }),
      )
      .parse(await all(scope(input.machineId, input.installationId) + "/pick_lists"));
    const replay = existing.find((p) => p.notes === tag);
    if (replay) return { id: replay.id, recovered: true };
    if (
      !input.allowAdditional &&
      existing.some(
        (p) =>
          p.supply_category_id === input.categoryId && !["applied", "cancelled"].includes(p.status),
      )
    )
      throw new DemandError(
        "Já existe uma demanda aberta para esta loja e categoria. Use a demanda existente.",
        409,
      );
    // The cache accelerates browsing only. Never create from a stale snapshot.
    const current = await preview(
      input.machineId,
      input.installationId,
      input.categoryId,
      true,
      input.mode,
    );
    if (
      current.fingerprint !== input.fingerprint ||
      lines.some((l) => {
        const live = current.lines.find((x) => x.id === l.id);
        return live?.available != null && l.quantity > live.quantity;
      })
    )
      throw new DemandError(
        "O saldo ou planograma mudou. A lista foi atualizada com os dados atuais; revise antes de confirmar novamente.",
        409,
        current,
      );
    const allowed = new Map(current.lines.map((l) => [l.id, l.quantity]));
    if (
      new Set(lines.map((l) => l.id)).size !== lines.length ||
      lines.some((l) => !allowed.has(l.id) || l.quantity > allowed.get(l.id)!)
    )
      throw new DemandError("Itens ou quantidades não correspondem à sugestão revisada.", 400);
    const items = lines
      .filter((l) => l.quantity > 0)
      .map((l) => {
        const packing = current.lines.find((x) => x.id === l.id)?.packing;
        if (packing && l.quantity % packing.quantity !== 0)
          throw new DemandError("Informe uma quantidade de packs inteiros.", 400);
        return {
          planogram_item_id: l.id,
          quantity: l.quantity,
          ...(packing ? { packing_quantity: l.quantity / packing.quantity } : {}),
        };
      });
    if (!items.length)
      throw new DemandError("Informe pelo menos um item com quantidade positiva.", 400);
    // Pilot write gate: preserve the real creation implementation below for
    // reactivation. Authorize from a fresh VM installation, never a UI label.
    const identity = z
      .object({ location_id: positive })
      .parse(await request(scope(input.machineId, input.installationId)));
    assertVmWrite(identity.location_id);
    const result = z.object({ id: positive }).parse(
      await request(
        scope(input.machineId, input.installationId) + "/pick_lists",
        {},
        {
          pick_list: {
            planogram_id: current.planogramId,
            supply_category_id: input.categoryId,
            notes: tag,
            items_attributes: items,
          },
        },
      ),
    );
    return { id: result.id, recovered: false };
  }
  async function searchBatch(
    items: DemandSearchItem[],
  ): Promise<{ results: DemandSearchResult[] }> {
    if (
      !items.length ||
      items.length > 50 ||
      new Set(items.map((i) => i.key || `${i.locationId}-${i.categoryId}`)).size !== items.length
    )
      throw new DemandError("Informe até 50 combinações diferentes de local e categoria.", 400);
    const available = await options();
    const resolutions = new Map<number, Promise<DemandResolution>>();
    const results: DemandSearchResult[] = [];
    const search = async (item: DemandSearchItem): Promise<DemandSearchResult> => {
      const key = item.key || `${item.locationId}-${item.categoryId}`;
      try {
        if (!available.categories.some((c) => c.id === item.categoryId))
          throw new DemandError("Categoria indisponível no VM.", 400);
        const candidates = available.installations.filter((i) => i.locationId === item.locationId);
        let selected =
          item.installationId ?? (candidates.length === 1 ? candidates[0]!.id : undefined);
        if (!selected) {
          let resolving = resolutions.get(item.locationId);
          if (!resolving) {
            resolving = resolveLocation(item.locationId);
            resolutions.set(item.locationId, resolving);
          }
          const resolution = await resolving;
          if (!resolution.selectedId) return { key, resolution };
          selected = resolution.selectedId;
        }
        const installation = candidates.find((i) => i.id === selected);
        if (!installation) throw new DemandError("Instalação inválida para este local.", 400);
        return {
          key,
          preview: await preview(
            installation.machineId,
            installation.id,
            item.categoryId,
            false,
            item.mode,
          ),
        };
      } catch (e) {
        const schemaError = e instanceof z.ZodError;
        await onSearchFailure?.({
          locationId: item.locationId,
          categoryId: item.categoryId,
          installationId: item.installationId,
          failure:
            e instanceof DemandError
              ? e.message
              : schemaError
                ? "invalid-response"
                : "unexpected-error",
          fields: schemaError
            ? e.issues
                .slice(0, 10)
                .map((i) => `${i.path.join(".")}:${i.code}`)
                .join(", ")
            : undefined,
        }).catch(() => undefined);
        return {
          key,
          error:
            e instanceof DemandError
              ? e.message
              : schemaError
                ? "O VM retornou dados incompatíveis para esta pesquisa. O diagnóstico foi registrado; nenhum pedido foi criado."
                : "Não foi possível pesquisar os produtos. Nenhum pedido foi criado. Tente novamente.",
        };
      }
    };
    for (let start = 0; start < items.length; start += 2)
      results.push(...(await Promise.all(items.slice(start, start + 2).map(search))));
    return { results };
  }
  return { options, resolveLocation, preview, create, searchBatch, findRequest };
}
