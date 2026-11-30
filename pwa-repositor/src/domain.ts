import { uuid } from "./uuid";
import violeta from "./data/picklist-vm.json";
import singolare from "./data/picklist-singolare.json";
export type Product = {
  id: string;
  name: string;
  category: string;
  requested: number;
  barcodes: string[];
  available?: number;
  weight?: string;
  imageUrl?: string | undefined;
  vmProductId?: number;
  packSize?: number | undefined;
};
export type Entry = { quantity: number; by: string; at: string; confirmed?: boolean };
export type PackingBox = {
  kind?: "beverage";
  productName?: string;
  unitsPerPack?: number;
  id: string;
  code: string;
  number: number;
  status: "open" | "closed";
  items: Record<string, number>;
  openedAt: string;
  closedAt?: string;
  closedBy?: string;
  closedById?: string;
  provisional?: boolean;
};
export type Pick = {
  routeSessionId?: string | null;
  routeDate?: string;
  simulation?: boolean;
  id: string;
  store: string;
  storeId?: number;
  machine: string;
  route: string;
  category: string;
  createdAt: string;
  status: "pending" | "in_separation" | "separated";
  products: Product[];
  entries: Record<string, Entry>;
  startedAt?: string;
  finishedAt?: string;
  boxes?: PackingBox[];
  boxPrefix?: string;
  operationId?: string;
  revision?: number;
  ownerId?: string | null;
  ownerName?: string;
  reviewReason?: string;
  leaseUntil?: string | null;
  vmSync?: {
    status: string;
    error?: string | null;
    at?: string | undefined;
    vmState?: string | undefined;
  };
  stage?: string;
  packs?: PackPlan[];
  storeCheck?: {
    entries: Record<string, number>;
    startedAt: string;
    finishedAt?: string;
    checkedBy?: string;
  };
};
export type PackPlan = {
  category?: string;
  lineId: string;
  productId: number;
  name: string;
  requested: number;
  imageUrl?: string | undefined;
  unitsPerPack: number;
  count: number;
  quantity: number;
  ready: boolean;
  responsible: string;
};
export type BoxSeries = { abbreviation: string; lastNumber: number };
export type State = {
  routeBeveragesAvailable?: boolean;
  version: 1;
  picks: Pick[];
  boxSeries?: Record<string, BoxSeries>;
};
const knownStoreIds: Record<string, number> = {
  "5990530-demo": 182548,
  "5978138": 195657,
  "5971902": 190234,
};
function storeKey(pick: Pick) {
  const id = pick.storeId ?? knownStoreIds[pick.id];
  return id !== undefined
    ? `vm:${id}`
    : `mock:${pick.store
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim()}`;
}
function defaultSeries(): Record<string, BoxSeries> {
  return {
    "vm:182548": { abbreviation: "YCD", lastNumber: 0 },
    "vm:195657": { abbreviation: "VV", lastNumber: 0 },
    "vm:190234": { abbreviation: "S", lastNumber: 0 },
  };
}
function reserveBoxCode(state: State, pick: Pick) {
  const series = state.boxSeries ?? (state.boxSeries = defaultSeries());
  const key = storeKey(pick);
  if (!series[key]) {
    const words = pick.store
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .match(/[A-Z]+/g) || ["LOCAL"];
    const meaningful = words.filter(
      (w) => !["CONDOMINIO", "RESIDENCIAL", "DO", "DA", "DE", "DOS", "DAS"].includes(w),
    );
    const base = (meaningful.length ? meaningful : words).map((w) => w[0]).join("");
    const used = new Set(Object.values(series).map((s) => s.abbreviation));
    let abbreviation = base,
      index = 0;
    while (used.has(abbreviation)) {
      let suffix = "",
        n = index++;
      do {
        suffix = String.fromCharCode(65 + (n % 26)) + suffix;
        n = Math.floor(n / 26) - 1;
      } while (n >= 0);
      abbreviation = base + suffix;
    }
    series[key] = { abbreviation, lastNumber: 0 };
  }
  const config = series[key];
  const prefix = config.abbreviation + "-";
  const emitted = state.picks
    .flatMap((p) => p.boxes || [])
    .map((b) => b.code)
    .filter((code) => code.startsWith(prefix) && /^\d{6}$/.test(code.slice(prefix.length)))
    .map((code) => Number(code.slice(prefix.length)));
  const number = Math.max(config.lastNumber, 0, ...emitted) + 1;
  if (number > 999999)
    throw Error("Sequência esgotada para este local. Cadastre uma nova série antes de emitir.");
  config.lastNumber = number;
  return `${config.abbreviation}-${String(number).padStart(6, "0")}`;
}
export function resetState(previous?: State): State {
  const next = initialState();
  if (previous?.boxSeries) next.boxSeries = structuredClone(previous.boxSeries);
  return next;
}
const copy = (s: State): State => structuredClone(s);
export function initialState(): State {
  const samples = [violeta, singolare].map((f, i): Pick => ({
    id: String(f.vmPicklistId),
    store: f.storeName,
    storeId: f.vmLocationId,
    machine: `App - ${f.storeName}`,
    route: i ? "Rota B" : "Rota A",
    category: "Picklist de exemplo",
    createdAt: f.createdAt,
    status: "pending",
    entries: {},
    products: f.products.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.categoryName || "Sem categoria",
      requested: p.quantity,
      barcodes: p.barcodes || [],
    })),
  }));
  const test: Pick = {
    id: "5990530-demo",
    store: "Youmart CD",
    storeId: 182548,
    machine: "App - Youmart CD",
    route: "Géssica",
    category: "Pick list de mercearia geral",
    createdAt: "2026-10-15T14:35:04Z",
    status: "pending",
    entries: {},
    products: [
      {
        id: "44541478",
        name: "Pipoca Mitoka Doce 15G",
        category: "Snacks",
        requested: 3,
        barcodes: ["7897412400039"],
        available: 462,
      },
      {
        id: "44541474",
        name: "Pipoca Mitoka Salgada 25G",
        category: "Snacks",
        requested: 3,
        barcodes: ["7897412400121"],
        available: 342,
      },
    ],
  };
  return { version: 1, picks: [test, ...samples], boxSeries: defaultSeries() };
}
export type Command =
  | { type: "open-box"; id: string; boxId?: string }
  | { type: "close-box"; id: string; by: string }
  | { type: "discard-box"; id: string }
  | { type: "start"; id: string }
  | {
      type: "save";
      id: string;
      productId: string;
      quantity: number;
      by: string;
      finishProduct?: boolean;
    }
  | { type: "remove"; id: string; productId: string }
  | { type: "finish"; id: string };
export function apply(state: State, cmd: Command, now = new Date().toISOString()): State {
  const next = copy(state),
    pick = next.picks.find((p) => p.id === cmd.id);
  if (!pick) throw Error("Picklist não encontrada.");
  if (pick.status === "separated") throw Error("Separação finalizada: alteração bloqueada.");
  if (cmd.type === "start") {
    if (pick.status === "pending") {
      pick.status = "in_separation";
      pick.startedAt = now;
    }
    return next;
  }
  if (pick.status !== "in_separation") throw Error("Inicie a separação primeiro.");
  if (cmd.type === "open-box") {
    const boxes = pick.boxes || [];
    if (cmd.boxId && boxes.some((b) => b.id === cmd.boxId))
      throw Error("Identificador de caixa já utilizado.");
    if (boxes.some((b) => b.status === "open")) throw Error("Já existe uma caixa aberta.");
    if (
      pick.products.every(
        (p) =>
          pick.entries[p.id] &&
          pick.entries[p.id]!.confirmed !== false &&
          pick.entries[p.id]!.quantity === boxes.reduce((sum, b) => sum + (b.items[p.id] || 0), 0),
      )
    )
      throw Error("Todos os produtos foram tratados. Conclua a separação.");
    const code = reserveBoxCode(next, pick);
    const number = Math.max(0, ...boxes.map((b) => b.number)) + 1;
    pick.boxes = [
      ...boxes,
      {
        id: cmd.boxId || uuid(),
        code,
        number,
        status: "open",
        items: {},
        openedAt: now,
      },
    ];
    return next;
  }
  const openBox = pick.boxes?.find((b) => b.status === "open");
  if (cmd.type === "discard-box") {
    if (!openBox || Object.values(openBox.items).some((q) => q > 0))
      throw Error("Apenas uma caixa vazia pode ser descartada.");
    pick.boxes = pick.boxes!.filter((b) => b.id !== openBox.id);
    return next;
  }
  if (cmd.type === "close-box") {
    if (!openBox || !Object.values(openBox.items).some((q) => q > 0))
      throw Error("Adicione produtos antes de fechar a caixa.");
    if (!cmd.by.trim()) throw Error("Informe o responsável.");
    openBox.status = "closed";
    openBox.closedAt = now;
    openBox.closedBy = cmd.by.trim();
    return next;
  }
  if (cmd.type === "finish") {
    if (openBox) throw Error("Feche ou descarte a caixa aberta antes de finalizar.");
    if (
      pick.products.some(
        (p) =>
          (pick.entries[p.id]?.quantity || 0) !==
          (pick.boxes || []).reduce((sum, b) => sum + (b.items[p.id] || 0), 0),
      )
    )
      throw Error("Há produtos separados ainda não colocados nas caixas.");
    if (pick.products.some((p) => !pick.entries[p.id] || pick.entries[p.id]!.confirmed === false))
      throw Error("Registre todos os produtos. Informe zero para os não enviados.");
    pick.status = "separated";
    pick.finishedAt = now;
    return next;
  }
  const product = pick.products.find((p) => p.id === cmd.productId);
  if (!product) throw Error("Produto não encontrado.");
  if (cmd.type === "remove") {
    if (pick.boxes?.some((b) => b.status === "closed" && (b.items[product.id] || 0) > 0))
      throw Error("Produto em caixa fechada: conteúdo bloqueado.");
    if (openBox) delete openBox.items[product.id];
    delete pick.entries[product.id];
    return next;
  }
  if (!Number.isSafeInteger(cmd.quantity) || cmd.quantity < 0)
    throw Error("Informe uma quantidade inteira válida.");
  const closedQuantity = (pick.boxes || [])
    .filter((b) => b.status === "closed")
    .reduce((sum, b) => sum + (b.items[product.id] || 0), 0);
  if (!openBox) throw Error("Abra uma caixa para colocar os produtos.");
  const total = cmd.quantity + closedQuantity;
  // Excess only when a known stock balance permits it; unknown balance is not permission.
  if (total > product.requested && (product.available === undefined || total > product.available))
    throw Error(
      product.available === undefined
        ? "Saldo do CD indisponível para validar excedente."
        : "Quantidade acima do disponível no CD.",
    );
  if (!cmd.by.trim()) throw Error("Informe o responsável.");
  if (openBox) {
    if (cmd.quantity > 0) openBox.items[product.id] = cmd.quantity;
    else delete openBox.items[product.id];
  }
  pick.entries[product.id] = {
    quantity: total,
    by: cmd.by.trim(),
    at: now,
    confirmed: cmd.finishProduct ?? true,
  };
  return next;
}
