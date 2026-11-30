import type { SupabaseClient } from "@supabase/supabase-js";
import { repairPortugueseText } from "./portuguese-text";
import { actionLabel } from "../features/picklist-cd/management-model";
import { occurrenceLabels } from "./occurrences-contract";
import {
  historyPosition,
  historyTab,
  type LogisticsHistoryRow,
  type HistorySource,
} from "./logistics-history";
type Raw = Record<string, any> & {
  acao?: any;
  ator?: any;
  ator_id?: any;
  caixa?: any;
  code?: any;
  codigo?: any;
  conferido_atual?: any;
  conferido_inicial?: any;
  criado_em?: any;
  criado_por?: any;
  dados?: any;
  data?: any;
  data_rota?: any;
  detalhes?: any;
  detectado_por?: any;
  enviado?: any;
  erro?: any;
  error?: any;
  estado?: any;
  faltantes?: any;
  gps?: any;
  id?: any;
  local_nome?: any;
  motivo?: any;
  nome?: any;
  operacao_id?: any;
  origem?: any;
  payload?: any;
  position?: any;
  produto_nome?: any;
  reason?: any;
  registrado_por?: any;
  responsavel?: any;
  rota?: any;
  rota_local_sessao?: any;
  sessao_id?: any;
  simulacao?: any;
  status?: any;
  teste_sessao?: any;
  tipo?: any;
  title?: any;
  usuario_id?: any;
  vm_id?: any;
};
const sources: Record<HistorySource, { table: string; select: string; date: string; op: string }> =
  {
    created: {
      table: "cd_operacoes",
      select: "id,vm_id,local_nome,rota,simulacao,criado_por,criado_em",
      date: "criado_em",
      op: "id",
    },
    operation: {
      table: "cd_eventos",
      select: "id,operacao_id,ator,acao,detalhes,criado_em",
      date: "criado_em",
      op: "operacao_id",
    },
    driver: {
      table: "cd_motorista_eventos",
      select: "id,operacao_id,ator,acao,payload,ocorrido_em,criado_em",
      date: "ocorrido_em",
      op: "operacao_id",
    },
    supply: {
      table: "cd_abastecimento_eventos",
      select: "id,operacao_id,usuario_id,acao,dados,criado_em",
      date: "criado_em",
      op: "operacao_id",
    },
    occurrence: {
      table: "cd_ocorrencias",
      select:
        "id,sessao_id,operacao_id,tipo,caixa,motivo,status,registrado_por,criado_em,position:dados->position,origem:dados->>origem,faltantes:dados->faltantes,entregues:dados->entregues,product:dados->>product,quantity:dados->quantity,tratamento:dados->>tratamento,differences:dados->differences,local_encontrado_nome:dados->>local_encontrado_nome,relato:dados->>relato",
      date: "criado_em",
      op: "operacao_id",
    },
    quantity: {
      table: "cd_erros_operacionais",
      select:
        "id,operacao_id,origem,codigo,produto_nome,enviado,conferido_inicial,conferido_atual,detectado_por,estado,motivo,criado_em",
      date: "criado_em",
      op: "operacao_id",
    },
  };
export async function historyRaw(
  db: SupabaseClient,
  source: HistorySource,
  options: { start?: string; end?: string; operationId?: string; id?: string },
) {
  const def = sources[source],
    rows: Raw[] = [];
  for (let offset = 0; ; offset += 300) {
    let q = db.from(def.table).select(def.select).order(def.date, { ascending: false }).order("id");
    if (options.start) q = q.gte(def.date, options.start);
    if (options.end) q = q.lt(def.date, options.end);
    if (options.operationId) q = q.eq(def.op, options.operationId);
    if (options.id) q = q.eq("id", options.id);
    const result = await q.range(offset, offset + 299);
    if (result.error) throw Error("Não foi possível consultar o histórico. Tente atualizar.");
    rows.push(...((result.data || []) as unknown as Raw[]));
    if (rows.length > 50000)
      throw Error("Muitos eventos. Reduza o período para consultar o histórico.");
    if ((result.data?.length || 0) < 300) return rows;
  }
}
const extraLabels: Record<string, string> = {
  "receber-caixa-fisica": "Caixa validada fisicamente na loja",
  "recebimento-sem-entrega-sincronizada":
    "Todas as caixas conferidas sem entrega sincronizada pelo motorista",
  load: "Caixa registrada no embarque",
  "load-store": "Embarque da loja confirmado",
  depart: "Trajeto iniciado",
  arrival: "Chegada à loja registrada",
  unload: "Caixa descarregada",
  deliver: "Entrega finalizada",
  "conferir-caixa": "Caixa conferida",
  "contar-produto": "Contagem de produto por caixa",
  "finalizar-conferencia": "Conferência finalizada",
  "finalizacao-solicitada": "Finalização do abastecimento solicitada",
  "vm-aplicado": "Abastecimento confirmado no VM",
  "simulacao-aplicada": "Abastecimento simulado confirmado",
  "devolucao-estoque-solicitada": "Devolução de faltante ao estoque registrada",
};
export function historyDetails(raw: Raw, source: HistorySource): Raw {
  if (source === "occurrence")
    return (
      raw.dados || {
        position: raw.position,
        origem: raw.origem,
        faltantes: raw.faltantes,
        entregues: raw["entregues"],
        product: raw["product"],
        quantity: raw["quantity"],
        tratamento: raw["tratamento"],
        differences: raw["differences"],
        local_encontrado_nome: raw["local_encontrado_nome"],
        relato: raw["relato"],
      }
    );
  return source === "driver"
    ? { ...(raw.payload || {}), ...(raw.payload?.details || {}) }
    : source === "operation"
      ? raw.detalhes || {}
      : raw.dados || {};
}
export async function readLogisticsHistory(
  db: SupabaseClient,
  options: { start?: string; end?: string; operationId?: string },
) {
  const keys = Object.keys(sources) as HistorySource[];
  const batches = await Promise.all(keys.map((source) => historyRaw(db, source, options)));
  const ops = new Map<string, Raw>(),
    people = new Map<string, { name: string; role?: string }>(),
    routes = new Map<string, Raw>();
  const ids = [
    ...new Set(
      batches
        .flatMap((rows, i) => rows.map((r) => (keys[i] === "created" ? r.id : r.operacao_id)))
        .filter(Boolean),
    ),
  ] as string[];
  for (let i = 0; i < ids.length; i += 100) {
    const r = await db
      .from("cd_operacoes")
      .select(
        "id,vm_id,local_nome,rota,simulacao,criado_por,criado_em,rota_local_sessao,teste_sessao,data_rota",
      )
      .in("id", ids.slice(i, i + 100));
    if (r.error) throw Error("Não foi possível identificar as mercadorias do histórico.");
    for (const op of r.data || []) ops.set(op.id, op);
  }
  const actors = [
    ...new Set(
      batches
        .flatMap((rows) =>
          rows.map(
            (r) => r.ator || r.usuario_id || r.registrado_por || r.detectado_por || r.criado_por,
          ),
        )
        .filter(Boolean),
    ),
  ] as string[];
  for (let i = 0; i < actors.length; i += 100) {
    const r = await db
      .from("equipe_operacao_cd")
      .select("user_id,nome,perfil")
      .in("user_id", actors.slice(i, i + 100));
    if (r.error) throw Error("Não foi possível identificar os responsáveis.");
    for (const p of r.data || []) people.set(p.user_id, { name: p.nome, role: p.perfil });
  }
  const vmIds = [...ops.values()].map((o) => o.vm_id);
  const creators = new Map<number, Raw>();
  for (let i = 0; i < vmIds.length; i += 100) {
    const r = await db
      .from("cd_picklist_criadores")
      .select("vm_id,ator,nome")
      .in("vm_id", vmIds.slice(i, i + 100));
    if (r.error) throw Error("Não foi possível identificar quem criou os pedidos.");
    for (const c of r.data || []) {
      creators.set(c.vm_id, c);
      if (!people.has(c.ator)) people.set(c.ator, { name: c.nome });
    }
  }
  const sessions = [
    ...new Set(
      [...ops.values()]
        .map((o) => o.rota_local_sessao || o.teste_sessao)
        .concat(
          batches[keys.indexOf("occurrence")]!.map((r) => r.sessao_id),
          batches[keys.indexOf("driver")]!.map((r) => r.payload?.route),
        )
        .filter(Boolean),
    ),
  ] as string[];
  for (let i = 0; i < sessions.length; i += 100) {
    const r = await db
      .from("cd_motorista_testes")
      .select("id,ator_id,rota")
      .in("id", sessions.slice(i, i + 100));
    if (r.error) throw Error("Não foi possível identificar as rotas do histórico.");
    for (const s of r.data || []) {
      routes.set(s.id, s.rota);
      if (s.rota?.driver?.name) {
        people.set(s.ator_id, { name: s.rota.driver.name, role: "motorista" });
        people.set(s.rota.driver.userId, { name: s.rota.driver.name, role: "motorista" });
      }
    }
  }
  const rows: LogisticsHistoryRow[] = [];
  const driverEvents = new Set((batches[keys.indexOf("driver")] || []).map((r) => String(r.id)));
  keys.forEach((source, index) => {
    for (const raw of batches[index]!) {
      const operationId = source === "created" ? raw.id : raw.operacao_id;
      const op = ops.get(operationId),
        details = historyDetails(raw, source);
      const actorId =
        raw.ator || raw.usuario_id || raw.registrado_por || raw.detectado_por || raw.criado_por;
      const person = people.get(actorId);
      const action =
        source === "created"
          ? "picklist-created"
          : source === "occurrence"
            ? raw.tipo
            : source === "quantity"
              ? "divergencia"
              : raw.acao;
      // Driver events are the authoritative scans. Other audit events remain when no
      // corresponding driver record exists (for example management corrections).
      if (
        source === "operation" &&
        (action === "simulacao-criada" ||
          action === "ocorrencia-aberta" ||
          action === "descarga-incompleta" ||
          (action.startsWith("motorista-") && driverEvents.has(String(details["comando"]))))
      )
        continue;
      let tab =
        source === "created"
          ? ("picklist" as const)
          : source === "driver"
            ? ("caminhao" as const)
            : source === "supply"
              ? ("abastecimento" as const)
              : historyTab(action);
      if (source === "occurrence")
        tab =
          person?.role === "separador"
            ? "separacao"
            : person?.role === "repositor"
              ? "abastecimento"
              : "caminhao";
      if (source === "quantity") tab = raw.origem === "separacao" ? "separacao" : "abastecimento";
      if (action === "gestao-corrigir-etapa") {
        const stage = details["depois"]?.etapa;
        tab =
          stage === "conferindo"
            ? "abastecimento"
            : ["coletado", "transito", "entregue"].includes(stage)
              ? "caminhao"
              : "separacao";
      }
      let summary = String(raw.motivo || details.reason || details.motivo || details.erro || "");
      if (source === "quantity")
        summary = `${raw.produto_nome}: enviado ${raw.enviado}, conferido ${raw.conferido_inicial}${raw.conferido_atual !== raw.conferido_inicial ? `, recontagem ${raw.conferido_atual}` : ""}`;
      if (details.faltantes?.length)
        summary += " · Caixas faltantes: " + details.faltantes.join(", ");
      if (details["relato"]) summary += " · Relato: " + details["relato"];
      if (action === "motorista-descarga-finalizada-com-falta")
        summary = `Loja finalizada com ${details.faltantes?.length || 0} ${details.faltantes?.length === 1 ? "caixa faltante" : "caixas faltantes"}: ${(details.faltantes || []).join(", ")}`;
      const session = routes.get(
        raw.payload?.route || raw.sessao_id || op?.rota_local_sessao || op?.teste_sessao,
      );
      rows.push({
        plannedDate: op?.data_rota || null,
        late:
          !!op?.data_rota &&
          [
            "vm-aplicado",
            "simulacao-aplicada",
            "concluir-abastecimento",
            "simulacao-abastecida",
            "gestao-abastecer-simulacao",
            "deliver",
            "motorista-deliver",
          ].includes(action) &&
          new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(
            new Date(raw["ocorrido_em"] || raw.criado_em),
          ) > op.data_rota,
        id: String(raw.id),
        source,
        operationId: operationId || null,
        tab,
        action,
        title:
          source === "created"
            ? "Picklist criada / recebida no Logística"
            : source === "occurrence"
              ? occurrenceLabels[action] || action
              : source === "quantity"
                ? "Diferença na contagem"
                : action === "motorista-descarga-finalizada-com-falta"
                  ? "Loja finalizada com caixas faltantes"
                  : extraLabels[action] || actionLabel[action] || action.replaceAll("-", " "),
        date: raw["ocorrido_em"] || raw.criado_em,
        store:
          source === "occurrence" && details["local_encontrado_nome"]
            ? details["local_encontrado_nome"]
            : op?.local_nome || "Problema da rota",
        route: session?.title || op?.rota || "Sem rota",
        picklist: op?.vm_id || null,
        actor:
          person?.name ||
          details.responsavel ||
          details.nome ||
          "Gestão / responsável não identificado",
        simulation: op?.simulacao ?? null,
        occurrence: source === "occurrence" || source === "quantity",
        state: raw.status || raw.estado || "registrado",
        summary: repairPortugueseText(summary),
        box: raw.caixa || raw.codigo || details.code || details.codigo || details.caixa || "",
        position: historyPosition(details.position || details.gps?.position || details.gps),
      });
    }
  });
  return rows.sort(
    (a, b) =>
      b.date.localeCompare(a.date) || `${a.source}:${a.id}`.localeCompare(`${b.source}:${b.id}`),
  );
}
