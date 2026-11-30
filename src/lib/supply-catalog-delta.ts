export type BarcodeProduct = {
  id: number;
  name: string;
  barcodes: string[];
  imageUrl?: string | null;
};
export function catalogDelta(current: BarcodeProduct[], previous: BarcodeProduct[]) {
  const old = new Map(previous.map((p) => [p.id, p]));
  const ids = new Set(current.map((p) => p.id));
  const same = (a: BarcodeProduct, b: BarcodeProduct) =>
    a.name === b.name &&
    (a.imageUrl || null) === (b.imageUrl || null) &&
    JSON.stringify([...a.barcodes].sort()) === JSON.stringify([...b.barcodes].sort());
  return {
    upsert: current.filter((p) => !old.has(p.id) || !same(p, old.get(p.id)!)),
    removed: previous.filter((p) => !ids.has(p.id)).map((p) => p.id),
  };
}
