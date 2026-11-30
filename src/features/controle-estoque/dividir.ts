import type { ItemEstoque } from "@/lib/vmpay.functions";

/**
 * Divisão inteligente: mantém categorias inteiras com a mesma pessoa sempre que
 * possível, mas respeita cotas exatas — a variação de itens entre colaboradores
 * nunca passa de 1 item (bem abaixo dos 5% pedidos).
 */
export function dividirInteligente(itens: ItemEstoque[], n: number): ItemEstoque[][] {
  const partes: ItemEstoque[][] = Array.from({ length: n }, () => []);
  if (n <= 1) return [[...itens]];

  const base = Math.floor(itens.length / n);
  const resto = itens.length % n;
  const cotas = Array.from({ length: n }, (_, i) => base + (i < resto ? 1 : 0));

  const mapa = new Map<string, ItemEstoque[]>();
  for (const i of itens) {
    const c = i.categoria ?? "Sem categoria";
    mapa.set(c, [...(mapa.get(c) ?? []), i]);
  }
  const blocos = [...mapa.values()].sort((a, b) => b.length - a.length);

  const falta = () => cotas.map((c, i) => c - partes[i]!.length);

  for (const bloco of blocos) {
    let restante = [...bloco];
    while (restante.length) {
      const f = falta();
      let melhor = 0;
      for (let i = 1; i < n; i++) if (f[i]! > f[melhor]!) melhor = i;
      const cabe = f[melhor]!;
      if (cabe <= 0) break;
      partes[melhor]!.push(...restante.slice(0, cabe));
      restante = restante.slice(cabe);
    }
    /* segurança: se sobrou algo, espalha onde houver espaço */
    if (restante.length) {
      for (const i of restante) {
        const f = falta();
        let melhor = 0;
        for (let k = 1; k < n; k++) if (f[k]! > f[melhor]!) melhor = k;
        partes[melhor]!.push(i);
      }
    }
  }

  return partes.filter((p) => p.length > 0);
}

export function resumoCategorias(parte: ItemEstoque[], max = 3) {
  const nomes = [...new Set(parte.map((i) => i.categoria ?? "Sem categoria"))];
  return nomes.length <= max ? nomes.join(", ") : `${nomes.slice(0, max).join(", ")} +${nomes.length - max}`;
}
