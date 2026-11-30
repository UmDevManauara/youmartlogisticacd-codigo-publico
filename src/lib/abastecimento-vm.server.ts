import type { SupabaseClient } from "@supabase/supabase-js";
import { countsEqualVm } from "./abastecimento-contract";
import { publicOpenPicklists, publicPicklistState } from "./cd/vm-lifecycle.server";
import { recordDiagnostic } from "./cd/diagnostics.server";
import { assertVmWrite } from "./cd/vm-write-policy";
type VmSupplyPick = {
  id: number;
  status: string;
  pending: boolean;
  separate_status?: string;
  items: { id: number; quantity: number; good_id?: number; ignored?: boolean }[];
};
export function sentCounts(manifest: { items: Record<string, number> }[]) {
  const counts: Record<string, number> = {};
  for (const box of manifest)
    for (const [id, quantity] of Object.entries(box.items))
      counts[id] = (counts[id] || 0) + quantity;
  return counts;
}

/** Only GETs are retried. A persisted sending intent can never issue a second POST. */
export async function applySupply(
  db: SupabaseClient,
  op: { id: string; vm_id: number; teste: boolean },
  user: { id: string; name: string },
  token = process.env["VMPAY_TOKEN"] || "",
  fetcher: typeof fetch = fetch,
) {
  // Resolve identity from the database; never trust a mode supplied by the PWA.
  const identity = await db
    .from("cd_operacoes")
    .select("local_id,simulacao")
    .eq("id", op.id)
    .single();
  if (identity.error || !identity.data)
    throw Error("Não foi possível confirmar a origem do abastecimento.");
  if (identity.data.simulacao) {
    const r = await db.rpc("cd_simulacao_abastecer", {
      p_op: op.id,
      p_user: user.id,
      p_nome: user.name,
    });
    if (r.error) throw Error(r.error.message);
    return { status: "done", simulation: true };
  }
  assertVmWrite(identity.data.local_id);
  const extras = await db
    .from("cd_abastecimento_extras")
    .select("quantidade")
    .eq("operacao_id", op.id);
  if (extras.error) throw Error("Não foi possível confirmar os produtos extras.");
  if (Array.isArray(extras.data) && extras.data.some((e) => e.quantidade > 0))
    throw Error(
      "Produtos extras exigem conciliação pela gestão antes de reativar a aplicação real no VM.",
    );
  if (op.teste || op.vm_id <= 0) throw Error("Operações simuladas não podem alterar o VM.");
  const prepared = await db.rpc("cd_abastecimento_preparar", { p_user: user.id, p_op: op.id });
  if (prepared.error) throw Error(prepared.error.message);
  const job = prepared.data.job;
  if (job.estado === "bloqueado") return { status: "review", message: job.erro };
  if (job.estado === "confirmado") return { status: "done" };
  if (!token) throw Error("Conexão com o VM indisponível. A conferência foi preservada.");
  async function mark(state: string, message: string) {
    let change = db
      .from("cd_abastecimento_vm")
      .update({ estado: state, erro: message, atualizado_em: new Date().toISOString() })
      .eq("operacao_id", op.id);
    // A stale VM read must not overwrite another request's newer sending intent.
    if (state === "bloqueado")
      change = change.eq("estado", "preparado").eq("atualizado_em", job.atualizado_em);
    await change.neq("estado", "confirmado");
    await recordDiagnostic(db as never, {
      origin: "vm",
      event: "supply.application",
      operationId: op.id,
      actor: user.id,
      level: "warn",
      details: { state, message, vmId: op.vm_id },
    });
  }
  async function confirm() {
    const saved = await db.rpc("cd_abastecimento_confirmar", { p_op: op.id, p_nome: user.name });
    if (saved.error)
      throw Error(
        "Aplicação no VM confirmada; registro local pendente. Atualize para conferir, sem reenviar.",
      );
    await db.rpc("cd_registrar_estado_vm", {
      p_op: op.id,
      p_vm: op.vm_id,
      p_status: "applied",
      p_em: new Date().toISOString(),
    });
    return { status: "done" };
  }
  async function read(path: string): Promise<VmSupplyPick> {
    const url = new URL("https://vmpay.vertitecnologia.com.br/api/v1" + path);
    url.searchParams.set("access_token", token);
    const response = await fetcher(url, {
      cache: "no-store",
      redirect: "manual",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(45000),
    });
    if (!response.ok) throw Error("Não foi possível conferir o estado do pedido no VM.");
    const value = await response.json();
    if (
      !value ||
      !Number.isSafeInteger(value.id) ||
      !Array.isArray(value.items) ||
      value.items.some(
        (i: { id: unknown; quantity: unknown }) =>
          !Number.isSafeInteger(i.id) ||
          !Number.isSafeInteger(i.quantity) ||
          Number(i.quantity) < 0,
      )
    )
      throw Error("O VM retornou linhas inválidas para conferência do estoque.");
    return value as VmSupplyPick;
  }
  if (["enviando", "incerto"].includes(job.estado) && job.fase === "ajuste") {
    const ref = job.referencia_vm;
    if (
      !ref ||
      ![ref.machine, ref.installation, ref.category].every((n) => Number.isSafeInteger(n) && n > 0)
    )
      throw Error("Referência do ajuste ausente. Solicite revisão à gestão.");
    const actual = await read(
      `/machines/${ref.machine}/installations/${ref.installation}/pick_lists/${op.vm_id}?show_all_items=true`,
    );
    if (
      actual.id !== op.vm_id ||
      actual.pending !== true ||
      !countsEqualVm(actual.items || [], job.contagens)
    )
      return {
        status: "pending",
        message:
          "Ajuste das quantidades ainda não confirmado no VM. A conferência foi preservada; o abastecimento não foi enviado.",
      };
    const saved = await db.rpc("cd_abastecimento_ajuste_confirmar", { p_op: op.id });
    if (saved.error)
      throw Error("Ajuste VM confirmado; registro local pendente. Atualize para consultar.");
    job.estado = "preparado";
    job.fase = "aplicacao";
    job.ajuste_confirmado_em = new Date().toISOString();
  }
  if (["enviando", "incerto"].includes(job.estado)) {
    const state = await publicPicklistState(op.vm_id, token, fetcher);
    if (state === "applied") {
      const ref = job.referencia_vm;
      if (!ref)
        return {
          status: "pending",
          message:
            "Aplicação identificada; a gestão deve conferir as quantidades antes de concluir o registro local.",
        };
      const detail = await read(
        `/machines/${ref.machine}/installations/${ref.installation}/pick_lists/${op.vm_id}?show_all_items=true`,
      );
      if (detail.id === op.vm_id && countsEqualVm(detail.items || [], job.contagens))
        return confirm();
      return {
        status: "review",
        message:
          "Pedido aplicado com quantidades diferentes da conferência. A gestão precisa revisar.",
      };
    }
    return {
      status: "pending",
      message:
        "Envio anterior ainda não confirmado. A gestão deve conferir o VM; o abastecimento não foi reenviado.",
    };
  }
  const rows = await publicOpenPicklists(token, fetcher);
  const ref = rows.find((r) => r["id"] === op.vm_id);
  if (!ref) {
    await mark(
      "bloqueado",
      "A picklist não está aberta no VM. Confira se já foi aplicada fora do app.",
    );
    return { status: "review", message: "Pedido não está aberto no VM; gestão precisa revisar." };
  }
  const machine = Number(ref["machine_id"]),
    installation = Number(ref["installation_id"]),
    category = Number(ref["supply_category_id"]);
  if (![machine, installation, category].every((n) => Number.isSafeInteger(n) && n > 0))
    throw Error("O VM não identificou instalação e categoria do pedido.");
  if (
    rows.some(
      (r) =>
        r["id"] !== op.vm_id &&
        r["machine_id"] === machine &&
        r["installation_id"] === installation &&
        r["supply_category_id"] === category,
    )
  )
    throw Error(
      "Há outro pedido aberto para a mesma instalação e categoria. A gestão precisa revisar.",
    );
  const scope = `/machines/${machine}/installations/${installation}`;
  let detail = await read(`${scope}/pick_lists/${op.vm_id}?show_all_items=true`);
  const expected = job.ajuste_confirmado_em ? job.contagens : sentCounts(job.manifesto || []);
  if (
    detail.id !== op.vm_id ||
    detail.status !== "confirmed" ||
    detail.pending !== true ||
    (!job.ajuste_confirmado_em && detail.separate_status !== "separated") ||
    !countsEqualVm(detail.items || [], expected)
  ) {
    await mark(
      "bloqueado",
      "A picklist mudou fora da conferência. Gestão precisa revisar antes de aplicar.",
    );
    return {
      status: "review",
      message: "Quantidades ou estado do VM divergentes; gestão precisa revisar.",
    };
  }
  if (!countsEqualVm(detail.items || [], job.contagens)) {
    const claimed = await db.rpc("cd_abastecimento_ajuste_iniciar", {
      p_user: user.id,
      p_op: op.id,
      p_escopo: `${machine}:${installation}:${category}`,
      p_antes: {
        id: detail.id,
        status: detail.status,
        pending: detail.pending,
        separate_status: detail.separate_status,
        items: detail.items.map((i) => ({
          id: i.id,
          quantity: i.quantity,
          good_id: i.good_id,
          ignored: i.ignored,
        })),
      },
      p_referencia: { machine, installation, category },
    });
    if (claimed.error) throw Error("Outra finalização está em andamento. Atualize para consultar.");
    if (!claimed.data)
      return { status: "pending", message: "Ajuste já em andamento. Atualize para consultar." };
    const items = detail.items
      .filter((i) => (job.contagens[String(i.id)] ?? 0) !== i.quantity)
      .map((i) => ({ id: i.id, quantity: job.contagens[String(i.id)] ?? 0 }));
    try {
      const url = new URL(
        "https://vmpay.vertitecnologia.com.br/api/v1" + scope + `/pick_lists/${op.vm_id}`,
      );
      url.searchParams.set("access_token", token);
      const response = await fetcher(url, {
        method: "PATCH",
        redirect: "manual",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ pick_list: { items_attributes: items } }),
        signal: AbortSignal.timeout(45000),
      });
      if (!response.ok) {
        await mark(
          "incerto",
          `Ajuste das quantidades retornou HTTP ${response.status}. Confira o pedido antes de qualquer nova tentativa.`,
        );
        return {
          status: "pending",
          message: "O VM não confirmou o ajuste das quantidades. O abastecimento não foi enviado.",
        };
      }
    } catch {
      await mark("incerto", "Resposta do ajuste não confirmada. Consulte o VM antes de reenviar.");
      return {
        status: "pending",
        message: "Ajuste pendente de confirmação. Atualize; nenhum abastecimento foi reenviado.",
      };
    }
    detail = await read(`${scope}/pick_lists/${op.vm_id}?show_all_items=true`);
    if (
      detail.id !== op.vm_id ||
      detail.pending !== true ||
      !countsEqualVm(detail.items || [], job.contagens)
    ) {
      await mark(
        "incerto",
        "O VM não refletiu exatamente as quantidades conferidas. Abastecimento não enviado.",
      );
      return {
        status: "pending",
        message: "Quantidades ainda não confirmadas no VM. A gestão deve revisar.",
      };
    }
    const saved = await db.rpc("cd_abastecimento_ajuste_confirmar", { p_op: op.id });
    if (saved.error)
      throw Error("Ajuste no VM confirmado; registro local pendente. Atualize sem reenviar.");
    await recordDiagnostic(db as never, {
      origin: "vm",
      event: "supply.quantity.adjusted",
      operationId: op.id,
      actor: user.id,
      details: { vmId: op.vm_id, lines: items.length },
    });
  }
  const claimed = await db.rpc("cd_abastecimento_enviar", {
    p_user: user.id,
    p_op: op.id,
    p_escopo: `${machine}:${installation}:${category}`,
  });
  if (claimed.error) throw Error("Outra finalização está em andamento nesta instalação. Atualize.");
  if (!claimed.data)
    return { status: "pending", message: "Finalização já em andamento. Atualize para conferir." };
  let response: Response;
  try {
    const url = new URL("https://vmpay.vertitecnologia.com.br/api/v1" + scope + "/restock");
    url.search = new URLSearchParams({
      access_token: token,
      supply_category_id: String(category),
    }).toString();
    response = await fetcher(url, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ restock_mode: "restock_only" }),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    await mark(
      "incerto",
      "Resposta do abastecimento não confirmada; não reenviar sem consultar o VM.",
    );
    return {
      status: "pending",
      message: "Resposta pendente. Atualize para conferir; nenhum reenvio automático será feito.",
    };
  }
  if (!response.ok) {
    await mark(
      "incerto",
      `VM retornou HTTP ${response.status}. Confira o resultado antes de qualquer nova tentativa.`,
    );
    return {
      status: "pending",
      message: "O VM não confirmou a aplicação. A conferência está salva para revisão.",
    };
  }
  const after = await read(`${scope}/pick_lists/${op.vm_id}`);
  if (
    after.id === op.vm_id &&
    after.status === "applied" &&
    after.pending === false &&
    countsEqualVm(after.items || [], job.contagens)
  )
    return confirm();
  await mark("incerto", "Resposta recebida, mas aplicação ainda não confirmada na consulta do VM.");
  return {
    status: "pending",
    message: "Aguardando confirmação do VM. Atualize para consultar sem reenviar.",
  };
}
