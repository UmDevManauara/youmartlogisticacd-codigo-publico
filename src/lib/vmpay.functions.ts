import { createServerFn } from "@tanstack/react-start";
import { exigirGestor } from "./geral-auth-middleware";
import { z } from "zod";

const VMPAY_BASE = "https://vmpay.vertitecnologia.com.br/api/v1";
const CD_PADRAO_ID = 2313;
const TEMPO_LIMITE = 25_000;
const CACHE_MS = 5 * 60_000;

export type ItemEstoque = {
  id: number;
  nome: string;
  codigo: string | null;
  categoria: string | null;
  fabricante?: string | null;
  upc?: string | null;
  /** Quantidade já reservada em separações (pick-lists) pendentes. */
  reservado?: number;
  /** Saldo total no CD, antes de descontar reservas (pode ser negativo). */
  total?: number;
  /** Produto sem registro de inventário neste CD. */
  semRegistro?: boolean;
  sistema: number;
};


export type Local = { id: number; nome: string };

export type RespostaEstoque = {
  fonte: "vm" | "demo";
  local: Local;
  itens: ItemEstoque[];
  atualizadoEm: string;
  deCache: boolean;
  erro?: string;
};

const LOCAIS_DEMO: Local[] = [
  { id: CD_PADRAO_ID, nome: "CD Padrão — Manaus" },
  { id: 999001, nome: "CD Demonstrativo" },
];

function demo(): ItemEstoque[] {
  const nomes: [string, string][] = [
    ["Água Mineral 500ml", "Bebidas"],
    ["Coca-Cola Lata 350ml", "Bebidas"],
    ["Guaraná Antarctica 350ml", "Bebidas"],
    ["Red Bull 250ml", "Bebidas"],
    ["Suco Del Valle Uva 1L", "Bebidas"],
    ["Doritos 84g", "Snacks"],
    ["Ruffles Original 76g", "Snacks"],
    ["Chocolate KitKat 41g", "Doces"],
    ["Bis Xtra 45g", "Doces"],
    ["Trident Menta", "Doces"],
    ["Pão de Forma Wickbold", "Padaria"],
    ["Leite Integral Piracanjuba 1L", "Laticínios"],
    ["Iogurte Danone Morango", "Laticínios"],
    ["Café Pilão 500g", "Mercearia"],
    ["Miojo Nissin Galinha", "Mercearia"],
    ["Papel Higiênico Neve 4un", "Limpeza"],
    ["Detergente Ypê 500ml", "Limpeza"],
    ["Sabonete Dove 90g", "Higiene"],
  ];
  return nomes.map(([nome, cat], i) => {
    const sistema = i % 9 === 0 ? 0 : 6 + ((i * 7) % 40);
    return {
      id: 900000 + i,
      nome,
      categoria: cat,
      codigo: String(7891000100000 + i * 137),
      reservado: i % 5 === 0 ? 3 : 0,
      total: sistema + (i % 5 === 0 ? 3 : 0),
      semRegistro: false,
      sistema,
    };
  });
}

/** Requisição à API VM com tempo limite e novas tentativas em falhas transitórias. */
async function pedirVM(
  caminho: string,
  token: string,
  params: Record<string, string> = {},
  init?: RequestInit,
): Promise<Response> {
  const url = new URL(`${VMPAY_BASE}${caminho}`);
  url.searchParams.set("access_token", token);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  let ultimoErro: unknown;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const res = await fetch(url.toString(), {
        ...init,
        signal: AbortSignal.timeout(TEMPO_LIMITE),
      });
      if (res.status >= 500 || res.status === 429) {
        ultimoErro = new Error(`VM indisponível (${res.status})`);
      } else {
        return res;
      }
    } catch (e) {
      ultimoErro = e;
    }
    if (tentativa < 3) await new Promise((r) => setTimeout(r, 600 * tentativa));
  }
  throw ultimoErro instanceof Error ? ultimoErro : new Error("Falha na conexão com o VM");
}

let cache: { cdId: number; at: number; itens: ItemEstoque[] } | null = null;

export const listarLocais = createServerFn({ method: "GET" }).middleware([exigirGestor]).handler(
  async (): Promise<{ fonte: "vm" | "demo"; locais: Local[] }> => {
    const token = process.env["VMPAY_TOKEN"];
    if (!token) return { fonte: "demo", locais: LOCAIS_DEMO };
    try {
      const res = await pedirVM("/distribution_centers", token, { per_page: "200" });
      if (!res.ok) throw new Error(`VM respondeu ${res.status}`);
      const lista = (await res.json()) as any[];
      const locais = (Array.isArray(lista) ? lista : [])
        .map((c) => ({ id: Number(c.id), nome: String(c.name ?? `CD ${c.id}`) }))
        .filter((c) => Number.isFinite(c.id) && !/inativo|zerado/i.test(c.nome));
      return { fonte: "vm", locais: locais.length ? locais : [{ id: CD_PADRAO_ID, nome: "CD Padrão" }] };
    } catch {
      return { fonte: "vm", locais: [{ id: CD_PADRAO_ID, nome: "CD Padrão" }] };
    }
  },
);

const estoqueSchema = z.object({
  cdId: z.number().int().optional(),
  forcar: z.boolean().optional(),
});

export const listarEstoqueCD = createServerFn({ method: "GET" }).middleware([exigirGestor])
  .inputValidator((d: unknown) => estoqueSchema.parse(d ?? {}))
  .handler(async ({ data }): Promise<RespostaEstoque> => {
    const cdId = data.cdId ?? CD_PADRAO_ID;
    const token = process.env["VMPAY_TOKEN"];
    const agora = new Date().toISOString();

    if (!token) {
      return {
        fonte: "demo",
        local: LOCAIS_DEMO.find((l) => l.id === cdId) ?? { id: cdId, nome: "CD Demonstrativo" },
        itens: demo(),
        atualizadoEm: agora,
        deCache: false,
      };
    }

    if (!data.forcar && cache && cache.cdId === cdId && Date.now() - cache.at < CACHE_MS) {
      return {
        fonte: "vm",
        local: { id: cdId, nome: cdId === CD_PADRAO_ID ? "CD Padrão" : `CD ${cdId}` },
        itens: cache.itens,
        atualizadoEm: new Date(cache.at).toISOString(),
        deCache: true,
      };
    }

    try {
      const nomes = async (rota: string) => {
        try {
          const r = await pedirVM(rota, token, { per_page: "1000" });
          const l = r.ok ? ((await r.json()) as any[]) : [];
          return new Map<number, string>((Array.isArray(l) ? l : []).map((x) => [Number(x.id), String(x.name)]));
        } catch {
          return new Map<number, string>();
        }
      };
      const [cats, fabs] = await Promise.all([nomes("/categories"), nomes("/manufacturers")]);
      const itens: ItemEstoque[] = [];
      for (let page = 1; page <= 50; page++) {
        const res = await pedirVM("/storables", token, {
          page: String(page),
          per_page: "1000",
        });
        if (!res.ok) throw new Error(`VM respondeu ${res.status}`);
        const lote = (await res.json()) as any[];
        if (!Array.isArray(lote) || lote.length === 0) break;
        for (const s of lote) {
          const inv = Array.isArray(s.inventories)
            ? s.inventories.find((i: any) => i.distribution_center_id === cdId)
            : null;
          itens.push({
            id: Number(s.id),
            nome: s.good?.name ?? s.name ?? `Item ${s.id}`,
            codigo: s.barcode ?? s.good?.barcode ?? s.upc_code ?? null,
            categoria: cats.get(Number(s.category_id)) ?? s.good?.category?.name ?? null,
            fabricante: fabs.get(Number(s.manufacturer_id)) ?? null,
            upc: s.upc_code ?? null,
            reservado: Number(inv?.committed_quantity ?? 0),
            total: Number(inv?.total_quantity ?? 0),
            semRegistro: !inv,
            // saldo disponível = total − reservado em separações pendentes
            sistema: Math.max(
              0,
              Number(inv?.total_quantity ?? 0) - Number(inv?.committed_quantity ?? 0),
            ),
          });
        }
        if (lote.length < 1000) break;
      }
      cache = { cdId, at: Date.now(), itens };
      return {
        fonte: "vm",
        local: { id: cdId, nome: cdId === CD_PADRAO_ID ? "CD Padrão" : `CD ${cdId}` },
        itens,
        atualizadoEm: agora,
        deCache: false,
      };
    } catch (e) {
      if (cache && cache.cdId === cdId) {
        return {
          fonte: "vm",
          local: { id: cdId, nome: cdId === CD_PADRAO_ID ? "CD Padrão" : `CD ${cdId}` },
          itens: cache.itens,
          atualizadoEm: new Date(cache.at).toISOString(),
          deCache: true,
          erro: (e as Error).message,
        };
      }
      return {
        fonte: "demo",
        local: { id: cdId, nome: "CD Demonstrativo" },
        itens: demo(),
        atualizadoEm: agora,
        deCache: false,
        erro: (e as Error).message,
      };
    }
  });

const ajustesSchema = z.object({
  cdId: z.number().int().optional(),
  ajustes: z
    .array(z.object({ id: z.number().int(), delta: z.number().int().min(-100000).max(100000) }))
    .min(1)
    .max(2000),
});

export type ResultadoAjuste = { id: number; ok: boolean; erro?: string };

export const aplicarAjustesCD = createServerFn({ method: "POST" }).middleware([exigirGestor])
  .inputValidator((d: unknown) => ajustesSchema.parse(d))
  .handler(
    async ({
      data,
    }): Promise<{ fonte: "vm" | "demo"; ok: number; resultados: ResultadoAjuste[] }> => {
      const token = process.env["VMPAY_TOKEN"];
      const cdId = data.cdId ?? CD_PADRAO_ID;
      const pedidos = data.ajustes.filter((a) => a.delta !== 0);

      if (!token) {
        return {
          fonte: "demo",
          ok: pedidos.length,
          resultados: pedidos.map((a) => ({ id: a.id, ok: true })),
        };
      }

      const enviarUm = async (a: { id: number; delta: number }): Promise<ResultadoAjuste> => {
        try {
          const res = await pedirVM(`/storables/${a.id}`, token, {}, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              storable: {
                inventories: [{ distribution_center_id: cdId, quantity_delta: a.delta }],
              },
            }),
          });
          return res.ok ? { id: a.id, ok: true } : { id: a.id, ok: false, erro: `Recusado pelo VM (${res.status})` };
        } catch (e) {
          return { id: a.id, ok: false, erro: (e as Error).message };
        }
      };
      // até 6 envios simultâneos
      const resultados: ResultadoAjuste[] = [];
      for (let i = 0; i < pedidos.length; i += 6) {
        resultados.push(...(await Promise.all(pedidos.slice(i, i + 6).map(enviarUm))));
      }
      const ok = resultados.filter((r) => r.ok).length;
      if (ok > 0) cache = null;
      return { fonte: "vm", ok, resultados };
    },
  );

/* ------------------------- código de acesso rotativo ------------------------ */

const JANELA_MS = 30 * 60_000; // novo código a cada 30 minutos

async function codigoDaJanela(janela: number): Promise<string> {
  const { createHmac } = await import("crypto");
  const segredo = process.env["CONTAGEM_SEGREDO"] ?? "youmart-contagem";
  const hash = createHmac("sha256", segredo).update(`contagem:${janela}`).digest();
  const n = hash.readUInt32BE(0) % 1_000_000;
  return String(n).padStart(6, "0");
}

export const obterCodigoAtual = createServerFn({ method: "GET" }).middleware([exigirGestor]).handler(
  async (): Promise<{ codigo: string; expiraEm: string }> => {
    const janela = Math.floor(Date.now() / JANELA_MS);
    return {
      codigo: await codigoDaJanela(janela),
      expiraEm: new Date((janela + 1) * JANELA_MS).toISOString(),
    };
  },
);

const codigoSchema = z.object({ codigo: z.string().min(1).max(64) });

export const validarCodigoContagem = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => codigoSchema.parse(d))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const digitado = data.codigo.replace(/\D/g, "");
    const janela = Math.floor(Date.now() / JANELA_MS);
    // aceita o código atual e o anterior (tolerância para quem recebeu perto da troca)
    for (const j of [janela, janela - 1]) {
      if (digitado === (await codigoDaJanela(j))) return { ok: true };
    }
    return { ok: false };
  });

/* ---------------- foto do produto (sob demanda, pública: só a URL) --------------- */

const fotoCache = new Map<number, string | null>();

export const buscarFotoProduto = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ id: z.number().int().positive() }).parse(d))
  .handler(async ({ data }): Promise<{ url: string | null }> => {
    if (fotoCache.has(data.id)) return { url: fotoCache.get(data.id) ?? null };
    const token = process.env["VMPAY_TOKEN"];
    if (!token) return { url: null };
    try {
      const res = await pedirVM(`/products/${data.id}`, token);
      const p = res.ok ? ((await res.json()) as any) : null;
      const url = typeof p?.image === "string" && /^https:\/\//.test(p.image) ? p.image : null;
      if (fotoCache.size > 3000) fotoCache.clear();
      fotoCache.set(data.id, url);
      return { url };
    } catch {
      return { url: null };
    }
  });
