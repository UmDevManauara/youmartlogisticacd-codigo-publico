import type { SupabaseClient } from "@supabase/supabase-js";

import { lifecycleStatus, type VmLifecycle, type VmLifecycleStatus } from "./vm-lifecycle";
export type LifecycleOperation = {
  simulacao?: boolean;
  id: string;
  vm_id: number;
  etapa: string;
  teste?: boolean;
  vm_estado?: VmLifecycle | null;
};
const HOST = "https://vmpay.vertitecnologia.com.br/api/v1";
const TTL = 60000;
const failures = new Map<number, number>();
async function read(
  path: string,
  token: string,
  fetcher: typeof fetch,
  params: Record<string, string> = {},
) {
  const url = new URL(HOST + path);
  url.search = new URLSearchParams({ access_token: token, ...params }).toString();
  return fetcher(url, {
    method: "GET",
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });
}
export async function publicPicklistState(
  id: number,
  token: string,
  fetcher: typeof fetch = fetch,
): Promise<VmLifecycleStatus> {
  if (!token) throw Error("Conexão pública com o VM indisponível.");
  const response = await read(`/pick_lists/${id}`, token, fetcher);
  if (response.status === 404) return "missing";
  if (!response.ok) throw Error("Não foi possível confirmar o estado da picklist no VM.");
  const body = await response.json();
  const status = lifecycleStatus(body, id);
  if (status) return status;
  // The report detail omits status even for a closed picklist. Resolve the exact
  // installation through the documented report, then read its richer detail.
  // pending=false alone is never proof of application.
  if (body.id === id && body.pending === false && typeof body.updated_at === "string") {
    for (let page = 1; page <= 20; page++) {
      const report = await read("/pick_lists", token, fetcher, {
        updated_since: body.updated_at,
        updated_until: body.updated_at,
        per_page: "100",
        page: String(page),
      });
      if (!report.ok) break;
      const rows = await report.json();
      if (!Array.isArray(rows)) break;
      const reference = rows.find((r) => r.id === id);
      if (reference) {
        const confirmed = lifecycleStatus(reference, id);
        if (confirmed) return confirmed;
      }
      if (
        reference &&
        Number.isSafeInteger(reference.machine_id) &&
        reference.machine_id > 0 &&
        Number.isSafeInteger(reference.installation_id) &&
        reference.installation_id > 0
      ) {
        const detail = await read(
          `/machines/${reference.machine_id}/installations/${reference.installation_id}/pick_lists/${id}`,
          token,
          fetcher,
        );
        if (detail.ok) {
          const resolved = lifecycleStatus(await detail.json(), id);
          if (resolved) return resolved;
        }
        break;
      }
      if (rows.length < 100) break;
    }
  }
  throw Error("O VM retornou um estado não reconhecido para a picklist.");
}
export async function publicOpenPicklists(token: string, fetcher: typeof fetch = fetch) {
  if (!token)
    throw Error(
      "A conexão pública com o VM não está configurada para conferir os pedidos abertos.",
    );
  const rows = new Map<number, Record<string, unknown>>();
  for (let page = 1; page <= 100; page++) {
    const response = await read("/pick_lists", token, fetcher, {
      pending_only: "true",
      per_page: "100",
      page: String(page),
    });
    if (!response.ok)
      throw Error(`Não foi possível consultar os pedidos abertos no VM (HTTP ${response.status}).`);
    const list: unknown = await response.json();
    if (!Array.isArray(list)) throw Error("O VM retornou uma lista inválida de pedidos abertos.");
    for (const row of list) {
      if (
        row &&
        typeof row === "object" &&
        Number.isSafeInteger(row.id) &&
        row.id > 0 &&
        lifecycleStatus(row, row.id) === "open"
      )
        rows.set(row.id, row);
    }
    if (list.length < 100) return [...rows.values()];
  }
  throw Error(
    "A lista de pedidos do VM ultrapassou o limite de consulta. Nenhum resultado parcial será exibido.",
  );
}
export async function reconcileVmOperations<T extends LifecycleOperation>(
  db: SupabaseClient,
  operations: T[],
  token: string = process.env["VMPAY_TOKEN"] || "",
  fetcher: typeof fetch = fetch,
  force = false,
): Promise<T[]> {
  const targets = operations.filter((o) => !o.teste && o.vm_id > 0);
  if (!targets.length) return operations;
  const known = new Map<string, VmLifecycle>();
  for (let offset = 0; offset < targets.length; offset += 100) {
    const result = await db
      .from("cd_vm_estados")
      .select("operacao_id,status,verificado_em")
      .in(
        "operacao_id",
        targets.slice(offset, offset + 100).map((o) => o.id),
      );
    if (result.error) throw Error("Não foi possível conferir o estado externo das picklists.");
    for (const row of result.data || [])
      known.set(row.operacao_id, { status: row.status, checkedAt: row.verificado_em });
  }
  const pending = targets.filter(
    (o) =>
      !o.simulacao && o.vm_id < 8000000000000 &&
      token &&
      (force || Date.now() - Date.parse(known.get(o.id)?.checkedAt || "1970-01-01") >= TTL) &&
      (force || Date.now() - (failures.get(o.vm_id) || 0) > 15000),
  );
  for (let offset = 0; offset < pending.length; offset += 4) {
    await Promise.all(
      pending.slice(offset, offset + 4).map(async (op) => {
        const checkedAt = new Date().toISOString();
        let status: VmLifecycleStatus | null = null;
        try {
          status = await publicPicklistState(op.vm_id, token, fetcher);
        } catch {
          /* Never log a URL or token. A failed read is not an application or deletion. */
        }
        if (!status) {
          failures.set(op.vm_id, Date.now());
          return;
        }
        const result = await db.rpc("cd_registrar_estado_vm", {
          p_op: op.id,
          p_vm: op.vm_id,
          p_status: status,
          p_em: checkedAt,
        });
        if (result.error)
          throw Error(
            "O estado do VM foi consultado, mas não foi possível registrar a conferência.",
          );
        const row = result.data;
        known.set(op.id, { status: row.status, checkedAt: row.verificado_em });
        failures.delete(op.vm_id);
      }),
    );
  }
  // The observation log records detection, not the time of the action in VM.
  for (let offset = 0; offset < targets.length; offset += 100) {
    for (let page = 0; ; page += 300) {
      const events = await db
        .from("cd_vm_estados_eventos")
        .select("operacao_id,status,verificado_em")
        .in(
          "operacao_id",
          targets.slice(offset, offset + 100).map((o) => o.id),
        )
        .order("verificado_em", { ascending: false })
        .order("id", { ascending: false })
        .range(page, page + 299);
      if (events.error) throw Error("Não foi possível carregar as datas do histórico VM.");
      for (const event of events.data || []) {
        const state = known.get(event.operacao_id);
        if (state && state.status === event.status && !state.identifiedAt)
          state.identifiedAt = event.verificado_em;
      }
      if (!events.data || events.data.length < 300) break;
    }
  }
  return operations.map((op) => ({
    ...op,
    vm_estado: known.get(op.id) || null,
    vm_verificacao_indisponivel:
      !op.teste && !op.simulacao && op.etapa !== "abastecido" && (!token || failures.has(op.vm_id)),
  }));
}
