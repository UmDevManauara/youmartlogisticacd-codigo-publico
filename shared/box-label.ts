import QRCode from "qrcode";
import assets from "./box-label-assets.json";

export const BOX_LABEL_SIZE = "100 × 50 mm";
export const BOX_LABEL_VERSION = "youmart-box-100x50-v1";
type Glyph = { advance: number; runs: number[][] };
const font = assets.glyphs as Record<string, Glyph>;
const glyph = (c: string) => font[c] || font[c.normalize("NFD")[0]!] || font["?"]!;
const measure = (s: string, size: number) =>
  [...s].reduce((n, c) => n + (glyph(c).advance * size) / 52, 0);
function wrap(s: string, size: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of s.split(/\s+/)) {
    if (measure(line ? line + " " + word : word, size) <= 372) {
      line = line ? line + " " + word : word;
      continue;
    }
    if (line) {
      lines.push(line);
      line = "";
    }
    for (const c of word) {
      if (line && measure(line + c, size) > 372) {
        lines.push(line);
        line = "";
      }
      line += c;
    }
  }
  if (line) lines.push(line);
  return lines;
}
/** Same pixel geometry for preview, thermal printer and desktop history. */
export function renderBoxLabel(store: string, code: string) {
  store = store.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!store || store.length > 180 || !/^[A-Z0-9_-]{1,32}$/i.test(code))
    throw Error("Local ou código de caixa inválido.");
  const bytes = new Uint8Array(40000);
  const dot = (x: number, y: number) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= 0 && x < 800 && y >= 0 && y < 400) bytes[y * 100 + (x >> 3)]! |= 1 << (7 - (x & 7));
  };
  for (const [y, x, n] of assets.background) for (let i = 0; i < n!; i++) dot(x! + i, y!);
  function text(s: string, x: number, baseline: number, size: number) {
    const scale = size / 52;
    for (const c of s) {
      const g = glyph(c);
      for (const [dy, dx, len] of g.runs) {
        const y0 = Math.round(baseline + dy! * scale),
          y1 = Math.max(y0 + 1, Math.round(baseline + (dy! + 1) * scale));
        const x0 = Math.round(x + dx! * scale),
          x1 = Math.round(x + (dx! + len!) * scale);
        for (let y = y0; y < y1; y++) for (let p = x0; p < x1; p++) dot(p, y);
      }
      x += g.advance * scale;
    }
  }
  let size = 52,
    lines = wrap(store, size);
  while (size > 18 && lines.length * size * 1.06 > 168) lines = wrap(store, --size);
  const codeSize = Math.min(30, (30 * 372) / Math.max(372, measure(code, 30)));
  const nameHeight = lines.length * size * 1.06,
    top = 126 + (250 - nameHeight - 22 - codeSize * 1.1) / 2;
  lines.forEach((line, i) => text(line, 24, top + size * 0.84 + i * size * 1.06, size));
  text(code, 24, top + nameHeight + 22 + codeSize * 0.84, codeSize);
  const qr = QRCode.create(code, { errorCorrectionLevel: "M" }).modules;
  const moduleSize = Math.floor(352 / (qr.size + 8)),
    qrSize = moduleSize * qr.size;
  const left = 424 + Math.floor((352 - qrSize) / 2),
    up = 24 + Math.floor((352 - qrSize) / 2);
  for (let y = 0; y < qr.size; y++)
    for (let x = 0; x < qr.size; x++)
      if (qr.get(y, x))
        for (let dy = 0; dy < moduleSize; dy++)
          for (let dx = 0; dx < moduleSize; dx++)
            dot(left + x * moduleSize + dx, up + y * moduleSize + dy);
  let path = "";
  for (let y = 0; y < 400; y++) {
    let start = -1;
    for (let x = 0; x <= 800; x++) {
      const black = x < 800 && (bytes[y * 100 + (x >> 3)]! & (1 << (7 - (x & 7)))) !== 0;
      if (black && start < 0) start = x;
      if (!black && start >= 0) {
        path += `M${start} ${y}h${x - start}v1H${start}z`;
        start = -1;
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 800 400"><rect width="800" height="400" fill="white"/><path d="${path}" fill="black"/></svg>`;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0").toUpperCase()).join("");
  return {
    svg,
    zpl: `^XA\n^PW800\n^LL400\n^LH0,0\n^LT0\n^LS0\n^FO0,0^GFA,40000,40000,100,${hex}^FS\n^PQ1\n^XZ\n`,
    size: BOX_LABEL_SIZE,
    version: BOX_LABEL_VERSION,
  };
}
