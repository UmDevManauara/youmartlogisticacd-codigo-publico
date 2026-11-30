import { describe, it, expect } from "vitest";
import QRCode from "qrcode";
import { renderBoxLabel, BOX_LABEL_SIZE } from "../../shared/box-label";
describe("approved 100 x 50 box label", () => {
  it("uses the same complete monochrome pixels in preview and a single-copy ZPL job", () => {
    const label = renderBoxLabel("Reserva das Praias", "RP-000001");
    expect(label.size).toBe(BOX_LABEL_SIZE);
    expect(label.zpl).toContain("^PW800\n^LL400");
    expect(label.zpl).toContain("^PQ1");
    const hex = label.zpl.match(/\^GFA,40000,40000,100,([0-9A-F]+)/)![1]!;
    expect(hex.length).toBe(80000);
    expect(label.svg).toContain('viewBox="0 0 800 400"');
    const data = Uint8Array.from(hex.match(/../g)!, (v) => parseInt(v, 16));
    const pixel = (x: number, y: number) => !!(data[y * 100 + (x >> 3)]! & (1 << (7 - (x & 7))));
    // The quiet zone and every module preserve the actual box identifier.
    const qr = QRCode.create("RP-000001", { errorCorrectionLevel: "M" }).modules;
    const n = Math.floor(352 / (qr.size + 8)),
      x = 424 + Math.floor((352 - qr.size * n) / 2),
      y = 24 + Math.floor((352 - qr.size * n) / 2);
    for (let row = 0; row < qr.size; row++)
      for (let col = 0; col < qr.size; col++)
        expect(pixel(x + col * n + Math.floor(n / 2), y + row * n + Math.floor(n / 2))).toBe(
          !!qr.get(row, col),
        );
    expect(pixel(134, 16)).toBe(true); // upper frame after the logo opening
    expect(pixel(80, 16)).toBe(false);
    expect(pixel(x - 10, y)).toBe(false);
  });
  it("renders accents and long destinations without changing the QR payload", () => {
    const a = renderBoxLabel("Condomínio Ópera de Paris – Torre do Abastecimento", "OP-000001");
    const b = renderBoxLabel("Acácias 2", "OP-000001");
    expect(a.zpl).not.toBe(b.zpl);
    expect(a.zpl.length).toBeLessThan(100000);
    expect(() => renderBoxLabel("Loja", "^XA^XZ")).toThrow();
    expect(() => renderBoxLabel("", "CX-1")).toThrow();
  });
});
