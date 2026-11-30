/** Desenha um código de barras EAN-13 / UPC-A como SVG puro (sem dependências). */
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const PARIDADE = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function padraoEan13(valor: string): { bits: string; digitos: string } | null {
  const d = valor.replace(/\D/g, "");
  const digitos = d.length === 12 ? `0${d}` : d.length === 13 ? d : null;
  if (!digitos) return null;
  const n = digitos.split("").map(Number);
  // Não exigimos o dígito verificador: alguns cadastros do VM têm o último dígito
  // divergente, e o desenho serve para comparação visual, não para escaneamento.
  const primeiro = n[0];
  const corpo = n.slice(1);
  let bits = "101";
  for (let i = 0; i < 6; i++) bits += ((PARIDADE[primeiro as number] ?? L)[i] === "L" ? L : G)[corpo[i] as number];
  bits += "01010";
  for (let i = 6; i < 12; i++) bits += R[corpo[i] as number];
  bits += "101";
  return { bits, digitos };
}

export function CodigoBarras({ valor }: { valor: string }) {
  const r = padraoEan13(valor);
  if (!r) return null;
  const barras: { x: number; w: number }[] = [];
  let x = 0;
  while (x < r.bits.length) {
    if (r.bits[x] === "1") {
      let w = 1;
      while (r.bits[x + w] === "1") w++;
      barras.push({ x, w });
      x += w;
    } else x++;
  }
  return (
    <svg
      viewBox="0 0 99 64"
      className="h-auto w-full max-w-[240px] text-foreground"
      role="img"
      aria-label={`Código de barras ${r.digitos}`}
    >
      {barras.map((b, i) => (
        <rect key={i} x={b.x + 2} y={1} width={b.w} height={54} fill="currentColor" />
      ))}
      <text x={3} y={63} fontSize="7" textAnchor="middle" fontFamily="ui-monospace, monospace" fill="currentColor">
        {r.digitos[0]}
      </text>
      <text x={27.5} y={63} fontSize="7" textAnchor="middle" fontFamily="ui-monospace, monospace" fill="currentColor">
        {r.digitos.slice(1, 7)}
      </text>
      <text x={74.5} y={63} fontSize="7" textAnchor="middle" fontFamily="ui-monospace, monospace" fill="currentColor">
        {r.digitos.slice(7)}
      </text>
    </svg>
  );
}
