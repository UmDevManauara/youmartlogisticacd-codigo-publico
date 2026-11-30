const BASE = "https://southamerica-east1-webyoumart.cloudfunctions.net/quebrasSobrasApi";

export class ErroWebYoumart extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** GET somente leitura na API WebYoumart. Nunca registra o header de autorização. */
export async function getWebYoumart<T>(caminho: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const chave = process.env["WEBYOUMART_QUEBRAS_SOBRAS_API_KEY"];
  if (!chave) throw new ErroWebYoumart(500, "Chave da API WebYoumart não configurada.");
  const url = new URL(BASE + caminho);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  const r = await fetch(url, { headers: { Authorization: `Bearer ${chave.trim()}` } });
  const corpo = (await r.json().catch(() => null)) as { dados?: T; erro?: string } | null;
  if (!r.ok) {
    console.error(`WebYoumart ${caminho} falhou: ${r.status}`);
    throw new ErroWebYoumart(r.status, corpo?.erro ?? `Consulta falhou (${r.status})`);
  }
  if (!corpo || corpo.dados === undefined) throw new ErroWebYoumart(502, "Resposta inválida do WebYoumart.");
  return corpo.dados;
}
