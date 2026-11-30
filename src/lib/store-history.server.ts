import type { SupabaseClient } from "@supabase/supabase-js";
import { boxProducts } from "./abastecimento-contract";
import { readLogisticsHistory } from "./logistics-history.server";
import {
  historyTabs,
  type HistoryStoreRow,
  type StoreDetail,
  type StoreDivergence,
  type TrajectoryStep,
} from "./logistics-history";

const OPEN_STATES = new Set(["aberta", "em_tratamento", "autorizada", "pendente", "em_analise"]);
const DONE_ACTIONS = new Set(["vm-aplicado", "simulacao-aplicada"]);
export const RETURN_ACTION = "devolucao-estoque-solicitada";

/** Uma linha por loja/pedido (operação), com o que importa para decidir se vale abrir. */
export async function storeHistory(
  db: SupabaseClient,
  options: { start: string; end: string },
): Promise<(HistoryStoreRow & { searchText: string })[]> {
  const rows = await readLogisticsHistory(db, options);
  const groups = new Map<string, HistoryStoreRow & { searchText: string }>();
  for (const r of rows) {
    // rows vêm do mais recente para o mais antigo: o primeiro de cada grupo é o último evento.
    const key = r.operationId || `sem-operacao:${r.route}:${r.store}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        operationId: r.operationId,
        store: r.store,
        route: r.route,
        picklist: r.picklist,
        simulation: r.simulation,
        lastDate: r.date,
        lastTitle: r.title,
        lastStage: historyTabs[r.tab],
        events: 0,
        openIssues: 0,
        done: false,
        late: false,
        searchText: "",
      };
      groups.set(key, g);
    }
    g.events++;
    if (r.occurrence && OPEN_STATES.has(r.state)) g.openIssues++;
    if (DONE_ACTIONS.has(r.action)) g.done = true;
    if (r.late) g.late = true;
    g.searchText += ` ${r.actor} ${r.box} ${r.summary}`;
  }
  return [...groups.values()];
}

type Box = { code: string; status?: string; items: Record<string, number> };

export async function storeDetail(db: SupabaseClient, operationId: string): Promise<StoreDetail> {
  const [timeline, op, counted, conferred, extras, returns] = await Promise.all([
    readLogisticsHistory(db, { operationId }),
    db
      .from("cd_operacoes")
      .select("id,vm_id,local_id,local_nome,rota,simulacao,dados")
      .eq("id", operationId)
      .single(),
    db
      .from("cd_abastecimento_itens")
      .select("codigo,linha_id,quantidade")
      .eq("operacao_id", operationId),
    db.from("cd_abastecimento_caixas").select("codigo").eq("operacao_id", operationId),
    db
      .from("cd_abastecimento_extras")
      .select("codigo,produto_id,nome,quantidade,aceito")
      .eq("operacao_id", operationId),
    db
      .from("cd_eventos")
      .select("detalhes")
      .eq("operacao_id", operationId)
      .eq("acao", RETURN_ACTION),
  ]);
  if (op.error || !op.data) throw Error("Não foi possível consultar esta loja.");
  for (const r of [counted, conferred, extras, returns])
    if (r.error) throw Error("Não foi possível consultar a conferência desta loja.");
  const dados = (op.data.dados || {}) as {
    boxes?: Box[];
    products?: { id: string; name: string }[];
    packs?: { lineId: string; name: string }[];
    demandSnapshot?: unknown;
    simulationInitialBalances?: unknown;
  };
  const boxes = (dados.boxes || []).filter((b) => b.status === "closed" || !b.status);
  const returned = new Set(
    (returns.data || []).map((e) => `${e.detalhes?.caixa}|${e.detalhes?.linha}`),
  );
  const countMap = new Map(
    (counted.data || []).map((c) => [`${c.codigo}|${c.linha_id}`, c.quantidade]),
  );
  const conferredBoxes = new Set((conferred.data || []).map((c) => c.codigo));
  for (const c of counted.data || []) conferredBoxes.add(c.codigo);

  const products = (dados.products || []) as {
    id: string;
    name: string;
    requested?: number;
    vmProductId?: number;
    imageUrl?: string;
  }[];
  const snapshot = (dados.demandSnapshot || {}) as Record<
    string,
    { par?: number; balance?: number; cd?: number | null }
  >;
  const initial = (dados.simulationInitialBalances || {}) as Record<string, number>;
  const extraProductIds = (extras.data || []).map((e) => Number(e.produto_id));
  const divergentLines = new Set(
    boxes
      .filter((b) => conferredBoxes.has(b.code))
      .flatMap((b) =>
        Object.entries(b.items || {})
          .filter(([line, expected]) => (countMap.get(`${b.code}|${line}`) ?? 0) !== expected)
          .map(([line]) => line),
      ),
  );
  const missingIds = [
    ...new Set(
      [
        ...products.filter((p) => divergentLines.has(p.id)).map((p) => p.vmProductId),
        ...extraProductIds,
      ].filter(
        (id): id is number =>
          !!id && (snapshot[String(id)]?.cd == null || snapshot[String(id)]?.par == null),
      ),
    ),
  ];
  const { historyStockReferences } = await import("./history-stock-reference.server");
  const refs = await historyStockReferences(db, operationId, Number(op.data.local_id), missingIds);
  const current = new Map(refs.rows.map((r) => [Number(r.produto_id), r]));
  const stock = (vmId: number | undefined, counted: number) => {
    const snap = vmId === undefined ? undefined : snapshot[String(vmId)];
    const before = snap?.balance ?? (vmId === undefined ? undefined : initial[String(vmId)]);
    return {
      cdStock: snap?.cd ?? current.get(vmId!)?.cd_disponivel ?? null,
      storeBefore: before ?? null,
      finalBalance: before === undefined ? null : Math.max(0, before) + counted,
      par: snap?.par ?? current.get(vmId!)?.par ?? null,
      referenceAt:
        snap?.cd == null || snap?.par == null ? (current.get(vmId!)?.consultado_em ?? null) : null,
    };
  };
  const divergences: StoreDivergence[] = [];
  for (const box of boxes) {
    if (!conferredBoxes.has(box.code)) continue;
    let names = new Map<string, string>();
    try {
      names = new Map(boxProducts(box as never, dados as never).map((p) => [p.id, p.name]));
    } catch {
      /* nome indisponível: cai no identificador */
    }
    for (const [lineId, expected] of Object.entries(box.items || {})) {
      const key = `${box.code}|${lineId}`;
      const got = countMap.get(key) ?? 0;
      if (got === expected) continue;
      const line = products.find((p) => p.id === lineId);
      divergences.push({
        key,
        kind: got < expected ? "faltou" : "mais",
        box: box.code,
        lineId,
        product: names.get(lineId) || `Produto ${lineId}`,
        image: line?.imageUrl || null,
        requested: line?.requested ?? expected,
        expected,
        counted: got,
        difference: Math.abs(got - expected),
        returned: returned.has(key),
        ...stock(line?.vmProductId, got),
      });
    }
  }
  // Produto fora da picklist: vem da contagem do abastecedor (linha "extra:<produto>").
  const extraNames = new Map((extras.data || []).map((e) => [String(e.produto_id), e.nome]));
  const seen = new Set<string>();
  const extraRows = [
    ...(counted.data || [])
      .filter((c) => String(c.linha_id).startsWith("extra:"))
      .map((c) => ({
        codigo: c.codigo,
        produto_id: String(c.linha_id).slice(6),
        quantidade: c.quantidade,
      })),
    ...(extras.data || [])
      .filter((e) => e.aceito)
      .map((e) => ({
        codigo: e.codigo,
        produto_id: String(e.produto_id),
        quantidade: e.quantidade,
      })),
  ];
  for (const e of extraRows) {
    const key = `${e.codigo}|extra:${e.produto_id}`;
    if (!e.quantidade || seen.has(key)) continue;
    seen.add(key);
    divergences.push({
      key,
      kind: "extra",
      box: e.codigo,
      lineId: `extra:${e.produto_id}`,
      product: extraNames.get(e.produto_id) || `Produto ${e.produto_id}`,
      image: null,
      requested: 0,
      expected: 0,
      counted: e.quantidade,
      difference: e.quantidade,
      returned: false,
      ...stock(Number(e.produto_id), e.quantidade),
    });
  }
  const order = { extra: 0, faltou: 1, mais: 2 } as const;
  divergences.sort((a, b) => order[a.kind] - order[b.kind] || a.box.localeCompare(b.box));
  // Uma linha por produto/caixa; não soma conferências de caixas diferentes.
  const items: NonNullable<StoreDetail["items"]> = boxes.flatMap((box) =>
    Object.entries(box.items || {}).map(([lineId, expected]) => {
      const product = products.find((p) => p.id === lineId);
      return {
        box: box.code,
        lineId,
        product:
          product?.name ||
          (dados.packs || []).find((p) => p.lineId === lineId)?.name ||
          `Produto ${lineId}`,
        image: product?.imageUrl || null,
        expected,
        counted: countMap.get(`${box.code}|${lineId}`) ?? null,
        extra: false,
      };
    }),
  );
  for (const p of products.filter((p) => !items.some((i) => i.lineId === p.id)))
    items.push({
      box: "—",
      lineId: p.id,
      product: p.name,
      image: p.imageUrl || null,
      expected: null,
      counted: null,
      extra: false,
    });
  for (const d of divergences.filter((d) => d.kind === "extra"))
    items.push({
      box: d.box,
      lineId: d.lineId,
      product: d.product,
      image: d.image,
      expected: 0,
      counted: d.counted,
      extra: true,
    });

  // Trajetória: eventos em ordem cronológica, agrupados por caixa.
  const chrono = [...timeline].reverse();
  const step = (r: (typeof chrono)[number]): TrajectoryStep => ({
    id: r.source + r.id,
    source: r.source,
    rawId: r.id,
    tab: r.tab,
    title: r.title,
    date: r.date,
    actor: r.actor,
    stage: historyTabs[r.tab],
    issue: r.occurrence,
    note: r.summary,
  });
  const byBox = new Map<string, TrajectoryStep[]>();
  const general: TrajectoryStep[] = [];
  for (const r of chrono) {
    if (r.box) (byBox.get(r.box) || byBox.set(r.box, []).get(r.box)!).push(step(r));
    else general.push(step(r));
  }
  const codes = [...new Set([...boxes.map((b) => b.code), ...byBox.keys()])];
  return {
    items,
    store: op.data.local_nome,
    route: op.data.rota,
    picklist: op.data.vm_id,
    simulation: !!op.data.simulacao,
    trajectory: codes.map((code) => ({
      code,
      units: Object.values(boxes.find((b) => b.code === code)?.items || {}).reduce(
        (s, n) => s + n,
        0,
      ),
      steps: byBox.get(code) || [],
    })),
    general,
    divergences,
    referenceNote: refs.note,
  };
}
