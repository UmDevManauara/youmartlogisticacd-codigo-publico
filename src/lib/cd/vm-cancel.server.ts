import type { SupabaseClient } from "@supabase/supabase-js";
import { assertVmWrite } from "./vm-write-policy";
import type { Pick } from "../../../pwa-repositor/src/domain";
import { VmError, type VmPick, type VmLine } from "./vmstock";
import { recordDiagnostic } from "./diagnostics.server";
export class VmCancellationError extends Error {}

export function cancellationSnapshot(detail: VmPick, lines: VmLine[]): Pick {
  if (
    !Number.isSafeInteger(detail.id) ||
    !Number.isSafeInteger(detail.location?.id) ||
    !detail.location?.name ||
    detail.status !== "confirmed" ||
    !["pending", "in_separation", "separated"].includes(detail.separate_status) ||
    !Array.isArray(lines) ||
    !lines.length ||
    lines.length > 2000 ||
    new Set(lines.map((l) => l.id)).size !== lines.length
  )
    throw new VmCancellationError(
      "Não foi possível preservar os dados desta picklist antes de cancelar.",
    );
  for (const l of lines)
    if (
      !Number.isSafeInteger(l.id) ||
      l.id <= 0 ||
      l.pick_list_id !== detail.id ||
      !Number.isSafeInteger(l.good?.id) ||
      !l.good?.name ||
      !Number.isFinite(l.quantity) ||
      l.quantity < 0 ||
      (l.separated && (!Number.isFinite(l.separated_quantity) || Number(l.separated_quantity) < 0))
    )
      throw new VmCancellationError(
        "O VM retornou produtos inválidos. Nenhum cancelamento foi enviado.",
      );
  return {
    id: String(detail.id),
    storeId: detail.location.id,
    store: detail.location.name,
    machine: detail.machine?.name || "Instalação VM",
    route: "",
    category: detail.supply_category?.name || "Mercadoria",
    createdAt: detail.created_at,
    status: detail.separate_status as Pick["status"],
    products: lines.map((l) => ({
      id: String(l.id),
      vmProductId: l.good.id,
      name: l.good.name,
      category: l.category?.name || "Sem categoria",
      requested: l.quantity,
      barcodes: l.good.barcodes || [],
    })),
    entries: Object.fromEntries(
      lines
        .filter((l) => l.separated)
        .map((l) => [
          String(l.id),
          {
            quantity: l.separated_quantity!,
            confirmed: true,
            by: "Responsável não informado pelo VM",
            at: detail.updated_at,
          },
        ]),
    ),
    boxes: [],
    packs: [],
  };
}

/** Explicit manager confirmation only. There is no automatic retry of DELETE. */
export async function cancelVmPicklist(
  db: SupabaseClient,
  input: { vmId: number; reason: string; actor: { id: string; name: string } },
  native: () => Promise<{ detail: VmPick; lines: VmLine[] }>,
  token = process.env["VMPAY_TOKEN"] || "",
  fetcher: typeof fetch = fetch,
) {
  if (!token)
    throw new VmCancellationError(
      "Conexão pública com o VM indisponível. Nenhum cancelamento foi enviado.",
    );
  const [previous, registered] = await Promise.all([
    db.from("cd_picklist_cancelamentos").select("*").eq("vm_id", input.vmId).maybeSingle(),
    db.from("cd_operacoes").select("id,local_id,original").eq("vm_id", input.vmId).maybeSingle(),
  ]);
  if (previous.error || registered.error)
    throw new VmCancellationError("Não foi possível conferir o cancelamento anterior.");
  if (previous.data?.estado === "confirmado")
    return { status: "done", operationId: previous.data.operacao_id };
  let attempt: number = previous.data?.tentativas || 0;
  async function result(state: string, message?: string) {
    const saved = await db.rpc("cd_cancelamento_resultado", {
      p_vm: input.vmId,
      p_estado: state,
      p_tentativa: attempt,
      p_erro: message || null,
    });
    if (saved.error)
      throw new VmCancellationError(
        "Resultado do VM pendente de registro local. Atualize antes de continuar.",
      );
  }
  async function request(path: string, method = "GET") {
    const url = new URL("https://vmpay.vertitecnologia.com.br/api/v1" + path);
    url.searchParams.set("access_token", token);
    const started = Date.now();
    try {
      const response = await fetcher(url, {
        method,
        cache: "no-store",
        redirect: "manual",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(45000),
      });
      await recordDiagnostic(db as never, {
        origin: "vm",
        event: "picklist.cancel.request",
        actor: input.actor.id,
        level: response.ok ? "info" : "warn",
        details: {
          vmId: input.vmId,
          resource: path,
          method,
          status: response.status,
          elapsedMs: Date.now() - started,
        },
      });
      return response;
    } catch (error) {
      const timeout = error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
      await recordDiagnostic(db as never, {
        origin: "vm",
        event: "picklist.cancel.request",
        actor: input.actor.id,
        level: "error",
        details: {
          vmId: input.vmId,
          resource: path,
          method,
          failure: timeout ? "timeout" : "network",
          elapsedMs: Date.now() - started,
        },
      });
      // The DELETE caller preserves an uncertain intent. GET has not cancelled anything.
      throw new VmCancellationError(
        method === "GET"
          ? timeout
            ? "O VM demorou para responder à conferência do pedido. Nenhum cancelamento foi enviado. Tente novamente."
            : "Não foi possível consultar o pedido no VM. Nenhum cancelamento foi enviado. Tente novamente."
          : "Resposta do cancelamento não confirmada. Consulte o resultado antes de continuar.",
      );
    }
  }
  async function readNative() {
    const started = Date.now();
    try {
      return await native();
    } catch (error) {
      await recordDiagnostic(db as never, {
        origin: "vm",
        event: "picklist.cancel.native",
        actor: input.actor.id,
        level: "error",
        details: {
          vmId: input.vmId,
          method: "GET",
          failure: error instanceof VmError ? error.failure : "unavailable",
          status: error instanceof VmError ? error.status : 0,
          elapsedMs: Date.now() - started,
        },
      });
      throw new VmCancellationError(
        error instanceof VmError && error.status === 401
          ? error.message
          : "Não foi possível ler o pedido no VMstock. Nenhum novo cancelamento foi enviado. Tente novamente.",
      );
    }
  }
  async function json(response: Response, resource: string) {
    try {
      return await response.json();
    } catch {
      await recordDiagnostic(db as never, {
        origin: "vm",
        event: "picklist.cancel.request",
        actor: input.actor.id,
        level: "error",
        details: {
          vmId: input.vmId,
          resource,
          method: "GET",
          failure: "invalid-response",
          status: response.status,
        },
      });
      throw new VmCancellationError(
        "O VM retornou uma resposta inválida ao conferir o pedido. Nenhum novo cancelamento foi enviado.",
      );
    }
  }
  let nativeSnapshot: Awaited<ReturnType<typeof native>> | undefined;
  async function resolveReference() {
    let machine = Number(registered.data?.original?.detail?.machine?.id),
      location = Number(registered.data?.local_id);
    if (
      !Number.isSafeInteger(machine) ||
      machine <= 0 ||
      !Number.isSafeInteger(location) ||
      location <= 0
    ) {
      nativeSnapshot = await readNative();
      if (nativeSnapshot.detail.id !== input.vmId)
        throw new VmCancellationError("O VM retornou uma picklist diferente da solicitada.");
      machine = Number(nativeSnapshot.detail.machine?.id);
      location = Number(nativeSnapshot.detail.location?.id);
    }
    if (!Number.isSafeInteger(machine) || !machine || machine <= 0)
      throw new VmCancellationError(
        "O VM não identificou a máquina deste pedido. Nenhum cancelamento foi enviado.",
      );
    // Resolve this machine and exact store; never scan the global picklist report.
    const resource = `/machines/${machine}/installations`;
    const response = await request(resource);
    if (!response.ok)
      throw new VmCancellationError(
        `O VM respondeu HTTP ${response.status} ao consultar a instalação do pedido. Nenhum cancelamento foi enviado.`,
      );
    const installations = await json(response, resource);
    if (!Array.isArray(installations))
      throw new VmCancellationError(
        "O VM retornou instalações inválidas. Nenhum cancelamento foi enviado.",
      );
    const candidates = installations.filter(
      (i) =>
        i &&
        Number.isSafeInteger(i.id) &&
        i.id > 0 &&
        i.location_id === location &&
        i.removed_at === null &&
        (i.machine_id === undefined || i.machine_id === machine),
    );
    if (candidates.length === 1) return { machine_id: machine, installation_id: candidates[0].id };
    if (!candidates.length || candidates.length > 20)
      throw new VmCancellationError(
        "Não foi possível identificar uma instalação ativa para este pedido. Confira o cadastro no VM.",
      );
    const matches: number[] = [];
    for (const candidate of candidates) {
      const detailPath = `/machines/${machine}/installations/${candidate.id}/pick_lists/${input.vmId}`;
      const detailResponse = await request(detailPath);
      if (detailResponse.status === 404) continue;
      if (!detailResponse.ok)
        throw new VmCancellationError(
          "Não foi possível conferir qual instalação possui este pedido. Nenhum cancelamento foi enviado.",
        );
      const detail = await json(detailResponse, detailPath);
      if (detail?.id !== input.vmId)
        throw new VmCancellationError(
          "O VM retornou um pedido diferente. Nenhum cancelamento foi enviado.",
        );
      matches.push(candidate.id);
    }
    if (matches.length !== 1)
      throw new VmCancellationError(
        "A instalação deste pedido está ambígua. Confira o cadastro no VM antes de cancelar.",
      );
    return { machine_id: machine, installation_id: matches[0] };
  }
  const reference = previous.data?.referencia || (await resolveReference());
  const machine = Number(reference?.machine_id),
    installation = Number(reference?.installation_id);
  if (![machine, installation].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new VmCancellationError(
      "Esta picklist não está aberta no VM ou não possui instalação válida. Atualize a lista.",
    );
  const path = `/machines/${machine}/installations/${installation}/pick_lists/${input.vmId}`;
  const response = await request(path);
  if (response.status === 404 && ["enviando", "incerto"].includes(previous.data?.estado)) {
    // A prior intent plus disappearance in both endpoints confirms cancellation,
    // not a false success caused by a wrong installation or a moved record.
    const global = await request(`/pick_lists/${input.vmId}`);
    const globalBody = global.ok ? await json(global, `/pick_lists/${input.vmId}`) : null;
    const globallyCancelled =
      globalBody?.id === input.vmId && ["cancelled", "canceled"].includes(globalBody.status);
    if (global.status === 404 || globallyCancelled) {
      await result("confirmado");
      return { status: "done", operationId: previous.data.operacao_id };
    }
  }
  if (!response.ok)
    throw new VmCancellationError(
      "Não foi possível confirmar a picklist pendente no VM. Nenhum novo cancelamento foi enviado.",
    );
  const current = await json(response, path);
  if (
    previous.data &&
    ["enviando", "incerto"].includes(previous.data.estado) &&
    current.id === input.vmId &&
    ["cancelled", "canceled"].includes(current.status)
  ) {
    await result("confirmado");
    return { status: "done", operationId: previous.data.operacao_id };
  }
  if (current?.id === input.vmId && ["cancelled", "canceled"].includes(current.status)) {
    if (registered.data) {
      const saved = await db.rpc("cd_registrar_estado_vm", {
        p_op: registered.data.id,
        p_vm: input.vmId,
        p_status: "cancelled",
        p_em: new Date().toISOString(),
      });
      if (saved.error)
        throw new VmCancellationError(
          "A picklist já está cancelada no VM; não foi possível atualizar o histórico local. Atualize a lista.",
        );
    }
    return {
      status: "done",
      external: true,
      operationId: registered.data?.id || null,
      message: `Picklist #${input.vmId} já estava cancelada no VM. Listagem atualizada.`,
    };
  }
  if (
    !current ||
    current.id !== input.vmId ||
    current.status !== "confirmed" ||
    current.pending !== true
  )
    throw new VmCancellationError(
      "Somente picklists pendentes de abastecimento podem ser canceladas. Atualize a lista.",
    );
  const snapshot = nativeSnapshot || (await readNative());
  if (
    snapshot.detail.id !== input.vmId ||
    (snapshot.detail.machine?.id && snapshot.detail.machine.id !== machine)
  )
    throw new VmCancellationError(
      "O VM retornou uma picklist diferente. Nenhum cancelamento foi enviado.",
    );
  const pick = cancellationSnapshot(snapshot.detail, snapshot.lines);
  assertVmWrite(snapshot.detail.location.id);
  const intent = await db.rpc("cd_cancelamento_iniciar", {
    p_vm: input.vmId,
    p_gestor: input.actor.id,
    p_nome: input.actor.name,
    p_motivo: input.reason,
    p_referencia: { machine_id: machine, installation_id: installation },
    p_dados: pick,
    p_original: snapshot,
  });
  if (intent.error) throw new VmCancellationError(intent.error.message);
  if (!intent.data.fresh)
    return {
      status: intent.data.job.estado === "confirmado" ? "done" : "pending",
      message: "Já existe um cancelamento em andamento. Aguarde e consulte novamente.",
      operationId: intent.data.job.operacao_id,
    };
  attempt = intent.data.job.tentativas;
  let deleted: Response;
  try {
    deleted = await request(path, "DELETE");
  } catch {
    await result("incerto", "Resposta do cancelamento não confirmada. Consulte antes de reenviar.");
    return {
      status: "pending",
      message: "Resposta pendente. A separação está bloqueada até conferir o cancelamento.",
    };
  }
  if (deleted.status === 204) {
    await result("confirmado");
    await recordDiagnostic(db as never, {
      origin: "vm",
      event: "picklist.cancelled",
      actor: input.actor.id,
      operationId: intent.data.job.operacao_id,
      details: { vmId: input.vmId, status: 204 },
    });
    return { status: "done", operationId: intent.data.job.operacao_id };
  }
  const refused = [400, 401, 403, 422].includes(deleted.status);
  await result(
    refused ? "recusado" : "incerto",
    `VM retornou HTTP ${deleted.status} no cancelamento.`,
  );
  return {
    status: refused ? "refused" : "pending",
    message: refused
      ? "O VM não autorizou o cancelamento. Atualize e confira o estado da picklist."
      : "O VM não confirmou o cancelamento. A separação foi preservada e está bloqueada para revisão.",
  };
}
