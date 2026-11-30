export const historyTabs = {
  picklist: "Picklist",
  separacao: "Separação",
  caminhao: "Caminhão",
  abastecimento: "Abastecimento",
} as const;
export type HistoryTab = keyof typeof historyTabs;
export type HistorySource =
  "created" | "operation" | "driver" | "supply" | "occurrence" | "quantity";
export type HistoryPosition = {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  capturedAt: string | null;
};
export type LogisticsHistoryRow = {
  late?: boolean;
  plannedDate?: string | null;
  id: string;
  source: HistorySource;
  operationId: string | null;
  tab: HistoryTab;
  action: string;
  title: string;
  date: string;
  store: string;
  route: string;
  picklist: number | null;
  actor: string;
  simulation: boolean | null;
  occurrence: boolean;
  state: string;
  summary: string;
  box: string;
  position: HistoryPosition | null;
};
export function historyPosition(value: unknown): HistoryPosition | null {
  if (!value || typeof value !== "object") return null;
  const p = value as {
    latitude?: unknown;
    longitude?: unknown;
    accuracy?: unknown;
    capturedAt?: unknown;
  };
  if (
    typeof p.latitude !== "number" ||
    typeof p.longitude !== "number" ||
    !Number.isFinite(p.latitude) ||
    !Number.isFinite(p.longitude) ||
    Math.abs(p.latitude) > 90 ||
    Math.abs(p.longitude) > 180
  )
    return null;
  return {
    latitude: p.latitude,
    longitude: p.longitude,
    accuracy:
      typeof p.accuracy === "number" && Number.isFinite(p.accuracy) && p.accuracy >= 0
        ? p.accuracy
        : null,
    capturedAt: typeof p.capturedAt === "string" ? p.capturedAt : null,
  };
}
export function historyTab(action: string): HistoryTab {
  if (
    /abastec|conferencia|conferir-caixa|vm-aplicado|simulacao-aplicada|finalizar-conferencia|finalizacao-solicitada|devolucao-estoque/.test(
      action,
    )
  )
    return "abastecimento";
  if (/^motorista-|^ocorrencia-|descarga|transito|entregar|coletar|embarque/.test(action))
    return "caminhao";
  if (/cancel|^rota-|^import|^liberar$|^simulacao-criada$|picklist/.test(action)) return "picklist";
  return "separacao";
}
export function historySearch(row: LogisticsHistoryRow, query: string) {
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  return normalize(
    [row.store, row.route, row.picklist, row.actor, row.title, row.summary, row.box].join(" "),
  ).includes(normalize(query));
}

export type HistoryStoreRow = {
  key: string;
  operationId: string | null;
  store: string;
  route: string;
  picklist: number | null;
  simulation: boolean | null;
  lastDate: string;
  lastTitle: string;
  lastStage: string;
  events: number;
  openIssues: number;
  done: boolean;
  late: boolean;
};
export type TrajectoryStep = {
  id: string;
  source: HistorySource;
  rawId: string;
  tab: HistoryTab;
  title: string;
  date: string;
  actor: string;
  stage: string;
  issue: boolean;
  note: string;
};
export type StoreDivergence = {
  key: string;
  /** extra = produto fora da picklist; faltou = menos que o previsto; mais = acima do previsto. */
  kind: "extra" | "faltou" | "mais";
  box: string;
  lineId: string;
  product: string;
  image: string | null;
  /** Pedido total do produto na picklist (0 para produto novo). */
  requested: number;
  /** Quanto foi enviado nesta caixa. */
  expected: number;
  counted: number;
  difference: number;
  returned: boolean;
  /** Retrato do pedido; null quando o pedido é anterior ao registro desses números. */
  cdStock: number | null;
  storeBefore: number | null;
  finalBalance: number | null;
  par: number | null;
  referenceAt?: string | null;
};
export type StoreDetail = {
  cleaningPhotos?: { id: string; task: string; url: string; date: string }[];
  items?: {
    box: string;
    lineId: string;
    product: string;
    image: string | null;
    expected: number | null;
    counted: number | null;
    extra: boolean;
  }[];
  referenceNote?: string;
  store: string;
  route: string;
  picklist: number | null;
  simulation: boolean;
  trajectory: { code: string; units: number; steps: TrajectoryStep[] }[];
  general: TrajectoryStep[];
  divergences: StoreDivergence[];
};
