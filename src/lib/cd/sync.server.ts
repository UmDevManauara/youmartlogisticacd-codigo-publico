import { recordDiagnostic } from "./diagnostics.server";
import type { CDClient } from "./schema";
import type { Operation, SyncMeta } from "./api.server";
import { desiredLines, readyToFinish } from "./operations";
import { vmstock, VmError } from "./vmstock";
import { assertVmWrite } from "./vm-write-policy";

// A short, resumable batch; never retry a VM write without reading its result.
export async function synchronize(
  db: CDClient,
  initial: Operation,
  token: string,
  makeVm = vmstock,
  requestId?: string,
): Promise<Operation> {
  if (initial.simulacao) {
    const r = await db.rpc("cd_simulacao_sincronizar" as never, { p_op: initial.id } as never);
    if (r.error) throw Error(r.error.message);
    return r.data as unknown as Operation;
  }
  if (initial.teste || initial.teste_sessao || initial.vm_id < 0)
    throw Error("Operações de teste não podem sincronizar com o VM.");
  assertVmWrite(initial.local_id);
  const lock = crypto.randomUUID();
  const claimed = await db.rpc("cd_sync_lock", { p_op: initial.id, p_lock: lock });
  if (claimed.error) throw Error("Não foi possível iniciar a sincronização.");
  if (!claimed.data) return initial;
  let op: Operation = initial;
  let meta: SyncMeta;
  async function store(extra: Record<string, unknown> = {}) {
    const { data, error } = await db
      .from("cd_operacoes")
      .update({
        sync: meta,
        sync_ate: new Date(Date.now() + 120000).toISOString(),
        atualizado_em: new Date().toISOString(),
        ...extra,
      })
      .eq("id", op.id)
      .eq("sync_lock", lock)
      .select("*")
      .single();
    if (error || !data) throw Error("Confirmação pendente. Reconecte para consultar o resultado.");
    const before = JSON.stringify(op.sync);
    op = data as Operation;
    if (before !== JSON.stringify(op.sync))
      await recordDiagnostic(db, {
        ...(requestId ? { requestId } : {}),
        ...(op.responsavel ? { actor: op.responsavel } : {}),
        operationId: op.id,
        origin: "vm",
        event: "sync.state",
        level: ["conflict", "error", "uncertain"].includes(meta.status || "") ? "warn" : "info",
        details: {
          vmId: op.vm_id,
          revision: op.revisao,
          status: meta.status,
          error: meta.error,
          vmState: meta.vmState,
          startIntent: !!meta.startIntent,
          finishIntent: !!meta.finishIntent,
        },
      });
  }
  try {
    const read = await db.from("cd_operacoes").select("*").eq("id", initial.id).single();
    if (read.error || !read.data) throw Error();
    op = read.data;
    // A completed and confirmed operation is immutable from the VM sync point of view.
    // A later credential failure belongs to the device and must not downgrade this result.
    if (
      op.etapa === "estoque_pronto" &&
      op.sync.status === "confirmed" &&
      op.sync.vmState === "separated"
    )
      return op;
    meta = {
      ...op.sync,
      lines: { ...(op.sync.lines || {}) },
      status: "sending",
      error: null,
      at: new Date().toISOString(),
    };
    if (op.dados.status === "pending") {
      meta.status = "pending";
      await store();
      return op;
    }
    const api = makeVm(token, fetch, async (event) => {
      if (event.method === "GET" && !event.failure) return;
      await recordDiagnostic(db, {
        ...(requestId ? { requestId } : {}),
        ...(op.responsavel ? { actor: op.responsavel } : {}),
        operationId: op.id,
        origin: "vm",
        event: "vm.request",
        level: event.failure ? "error" : "info",
        details: { ...event, vmId: op.vm_id },
      });
    });
    const desired = desiredLines(op.dados);
    for (const line of op.original.lines.filter((l) => l.quantity === 0))
      desired[String(line.id)] = { quantity: 0, processed: readyToFinish(op.dados) };
    let detail = await api.detail(op.vm_id);
    let lines = await api.lines(op.vm_id);
    if (!op.sync.vmState || op.sync.status !== "confirmed")
      await recordDiagnostic(db, {
        ...(requestId ? { requestId } : {}),
        ...(op.responsavel ? { actor: op.responsavel } : {}),
        operationId: op.id,
        origin: "vm",
        event: "sync.observed",
        details: {
          vmId: op.vm_id,
          revision: op.revisao,
          vmState: detail.separate_status,
          vmUpdatedAt: detail.updated_at,
          importedState: (op.original.detail as { separate_status?: string })?.separate_status,
          startIntent: !!meta.startIntent,
          processedLines: lines.filter((l) => l.separated).length,
          localStatus: op.dados.status,
        },
      });
    const verify = () =>
      Object.entries(desired).every(([id, d]) => {
        const actual = lines.find((l) => String(l.id) === id);
        return (
          actual &&
          actual.separated === d.processed &&
          (!d.processed || actual.separated_quantity === d.quantity)
        );
      });
    if (detail.id !== op.vm_id || detail.status !== "confirmed") {
      meta.status = "conflict";
      meta.error = "A demanda foi cancelada ou aplicada no VM. A gestão precisa conciliar.";
      await store();
      return op;
    }
    if (detail.separate_status === "separated") {
      if (
        (meta.finishIntent || meta.vmState === "separated") &&
        readyToFinish(op.dados) &&
        verify()
      ) {
        meta.status = "confirmed";
        meta.vmState = "separated";
        await store({
          etapa: "estoque_pronto",
          pronto_em: op.pronto_em || new Date().toISOString(),
        });
      } else {
        meta.status = "conflict";
        meta.error =
          "A separação foi concluída fora deste fluxo. Preserve as caixas e solicite revisão à gestão.";
        await store();
      }
      return op;
    }
    if (
      detail.separate_status === "in_separation" &&
      !meta.startIntent &&
      meta.vmState !== "in_separation"
    ) {
      meta.status = "conflict";
      meta.error =
        "Esta demanda foi iniciada no VM fora do PWA. A gestão precisa revisar antes de continuar.";
      await store();
      return op;
    }
    if (detail.separate_status === "pending") {
      meta.startIntent = true;
      await store();
      await api.start(op.vm_id);
      detail = await api.detail(op.vm_id);
      if (detail.separate_status !== "in_separation") throw Error();
    }
    meta.vmState = detail.separate_status;
    let writes = 0;
    for (const [id, d] of Object.entries(desired)) {
      const current = lines.find((l) => String(l.id) === id),
        before = meta.lines![id] || { quantity: 0, processed: false };
      const original = op.original.lines.find((l) => String(l.id) === id);
      if (!current || !original || current.quantity !== original.quantity) {
        meta.status = "conflict";
        meta.error = "A demanda foi alterada no VM. Confira o pedido original com a gestão.";
        await store();
        return op;
      }
      if (
        current.separated === d.processed &&
        (!d.processed || current.separated_quantity === d.quantity)
      ) {
        meta.lines![id] = d;
        continue;
      }
      if (
        current.separated !== before.processed ||
        (current.separated && (current.separated_quantity || 0) !== before.quantity)
      ) {
        meta.status = "conflict";
        meta.error =
          "Outro usuário alterou uma quantidade no VM. A gestão precisa revisar antes de continuar.";
        await store();
        return op;
      }
      if (writes >= 6) {
        meta.status = "pending";
        await store();
        return op;
      }
      meta.intent = { line: id, desired: d };
      await store();
      if (d.processed)
        await api.save(op.vm_id, Number(id), current.separated_quantity || 0, d.quantity);
      else await api.remove(op.vm_id, Number(id));
      // Confirm the actual persisted result. Lost responses are reconciled on next batch.
      lines = await api.lines(op.vm_id);
      const actual = lines.find((l) => String(l.id) === id);
      if (
        !actual ||
        actual.separated !== d.processed ||
        (d.processed && actual.separated_quantity !== d.quantity)
      )
        throw Error();
      meta.lines![id] = d;
      meta.intent = null;
      writes++;
      await store();
    }
    if (readyToFinish(op.dados)) {
      lines = await api.lines(op.vm_id);
      if (!verify()) throw Error();
      if (lines.some((l) => l.quantity > 0 && !desired[String(l.id)])) {
        meta.status = "conflict";
        meta.error = "Há produtos novos no VM fora do plano importado.";
        await store();
        return op;
      }
      meta.finishIntent = true;
      await store();
      await api.finish(op.vm_id);
      detail = await api.detail(op.vm_id);
      if (detail.separate_status !== "separated") throw Error();
      meta.vmState = "separated";
      meta.status = "confirmed";
      await store({ etapa: "estoque_pronto", pronto_em: op.pronto_em || new Date().toISOString() });
    } else {
      meta.status = "confirmed";
      await store();
    }
    return op;
  } catch (e) {
    meta = {
      ...(op.sync || {}),
      status: e instanceof VmError && [401, 422].includes(e.status) ? "error" : "uncertain",
      error:
        e instanceof VmError
          ? e.message
          : "Resultado pendente de confirmação. Reconecte para consultar antes de novo envio.",
      at: new Date().toISOString(),
    };
    await store().catch(() => undefined);
    return op;
  } finally {
    await db
      .from("cd_operacoes")
      .update({ sync_lock: null, sync_ate: null })
      .eq("id", initial.id)
      .eq("sync_lock", lock);
  }
}
