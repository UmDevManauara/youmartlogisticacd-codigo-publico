// Native VMstock adapter. No restock or CD inventory-adjustment methods exist here.
const HOST = "https://vmpay.vertitecnologia.com.br";
export class VmError extends Error {
  constructor(
    public status: number,
    public uncertain = false,
    public failure: "network" | "http" | "invalid-response" = status ? "http" : "network",
    readOnly = false,
  ) {
    super(
      status === 401
        ? "A conexão VM foi revogada. Ative novamente este aparelho."
        : status === 422
          ? "O VM recusou a operação. Confira quantidades e estado da demanda."
          : readOnly
            ? "Não foi possível consultar a lista no VM. Tente atualizar novamente; nenhuma alteração foi enviada."
            : "Não foi possível confirmar a resposta do VM. O resultado será consultado antes de novo envio.",
    );
  }
}
export function activationToken(code: string): string {
  let value = code.trim();
  if (value.length > 8192) throw Error("Código de ativação inválido.");
  try {
    if (!value.startsWith("https://")) value = atob(value.replace(/\s/g, ""));
    const url = new URL(value);
    if (
      url.origin !== HOST ||
      !/^\/api\/v1\/vmstock_app\/login\/?$/.test(url.pathname) ||
      url.username ||
      url.password ||
      url.hash ||
      url.searchParams.getAll("access_token").length !== 1
    )
      throw Error();
    const token = url.searchParams.get("access_token")!;
    if (!/^[A-Za-z0-9_.~-]{12,2048}$/.test(token)) throw Error();
    return token;
  } catch {
    throw Error("Use o QR ou código de Ativar novo smartphone, no menu VMstock do VMpay.");
  }
}
export type VmLine = {
  id: number;
  pick_list_id: number;
  quantity: number;
  separated: boolean;
  separated_quantity: number | null;
  category?: { id: number; name: string };
  good: {
    id: number;
    name: string;
    barcodes?: string[];
    image_url?: string;
    weight?: number;
    fractionable?: boolean;
  };
  packing_quantity?: number;
  packing?: { id: number; quantity: number; name: string } | null;
};
export type VmPick = {
  id: number;
  separate_status: string;
  status: string;
  created_at: string;
  updated_at: string;
  location: { id: number; name: string };
  machine?: { id: number; name?: string; asset_number?: string };
  supply_category?: { id: number; name: string };
  routes?: { id: number; name: string }[];
};
export type VmTrace = {
  method: string;
  resource: string;
  status: number;
  elapsedMs: number;
  failure?: string;
  quantity?: number;
  previousQuantity?: number;
};
export function vmstock(
  token: string,
  fetcher: typeof fetch = fetch,
  onTrace?: (event: VmTrace) => Promise<void>,
) {
  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    params: Record<string, string> = {},
  ): Promise<T> {
    const url = new URL("/api/v1/vmstock_app" + path, HOST);
    url.searchParams.set("access_token", token);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    let response: Response;
    const started = Date.now();
    const trace = async (status: number, failure?: string) => {
      if (!onTrace) return;
      const quantities = body as
        { pick_list_item?: { quantity_new?: number; quantity_was?: number } } | undefined;
      await onTrace({
        method,
        resource: path,
        status,
        elapsedMs: Date.now() - started,
        ...(failure ? { failure } : {}),
        ...(typeof quantities?.pick_list_item?.quantity_new === "number"
          ? { quantity: quantities.pick_list_item.quantity_new }
          : {}),
        ...(typeof quantities?.pick_list_item?.quantity_was === "number"
          ? { previousQuantity: quantities.pick_list_item.quantity_was }
          : {}),
      }).catch(() => undefined);
    };
    try {
      response = await fetcher(url, {
        method,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: body === undefined ? null : JSON.stringify(body),
        // Workers rejects redirect:"error" before sending the request. Manual
        // preserves the fixed-host guarantee: every 3xx is rejected below.
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      const code = (e as { cause?: { code?: unknown } })?.cause?.code;
      console.warn("vmstock_request_failed", {
        method,
        resource: path,
        failure: "network",
        elapsedMs: Date.now() - started,
        code: typeof code === "string" && /^[A-Z_0-9]{1,40}$/.test(code) ? code : "UNAVAILABLE",
      });
      await trace(0, "network");
      throw new VmError(0, method !== "GET", "network", method === "GET");
    }
    if (!response.ok) {
      console.warn("vmstock_request_failed", {
        method,
        resource: path,
        failure: "http",
        status: response.status,
        elapsedMs: Date.now() - started,
      });
      await trace(response.status, "http");
      throw new VmError(
        response.status,
        method !== "GET" && response.status >= 500,
        "http",
        method === "GET",
      );
    }
    try {
      const text = await response.text();
      const value = !text && method !== "GET" ? ({} as T) : (JSON.parse(text) as T);
      await trace(response.status);
      return value;
    } catch {
      console.warn("vmstock_request_failed", {
        method,
        resource: path,
        failure: "invalid-response",
        status: response.status,
        elapsedMs: Date.now() - started,
      });
      await trace(response.status, "invalid-response");
      throw new VmError(response.status, method !== "GET", "invalid-response", method === "GET");
    }
  }
  const id = (value: number) => {
    if (!Number.isSafeInteger(value) || value <= 0) throw Error("Identificador VM inválido.");
    return value;
  };
  return {
    login: (name: string) =>
      request<{ operator: { id: number; name: string } }>("POST", "/login", { name }, { name }),
    list: () => request<VmPick[]>("GET", "/pick_lists", undefined, { per_page: "10000" }),
    detail: (pick: number) => request<VmPick>("GET", `/pick_lists/${id(pick)}`),
    lines: (pick: number) =>
      request<VmLine[]>("GET", `/pick_lists/${id(pick)}/items`, undefined, { per_page: "10000" }),
    start: (pick: number) => request("POST", `/pick_lists/${id(pick)}/start_separation`),
    save: (pick: number, line: number, was: number, quantity: number) => {
      if (![was, quantity].every((x) => Number.isSafeInteger(x) && x >= 0))
        throw Error("Quantidade inválida. Produtos fracionáveis precisam de tratamento próprio.");
      return request("POST", `/pick_lists/${id(pick)}/items/${id(line)}`, {
        pick_list_item: { quantity_was: was, quantity_new: quantity },
      });
    },
    remove: (pick: number, line: number) =>
      request("DELETE", `/pick_lists/${id(pick)}/items/${id(line)}`),
    finish: (pick: number) => request("POST", `/pick_lists/${id(pick)}/finish_separation`),
  };
}
