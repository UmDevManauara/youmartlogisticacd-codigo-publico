export type SupplyBox = {
  kind?: "beverage";
  productName?: string;
  unitsPerPack?: number;
  id: string;
  code: string;
  items: Record<string, number>;
  status: string;
  provisional?: boolean;
};
export function boxProducts(
  box: SupplyBox,
  data: {
    products: { id: string; name: string; imageUrl?: string }[];
    packs?: { lineId: string; name: string }[];
  },
) {
  return Object.keys(box.items).map((id) => {
    const product =
      data.products.find((p) => p.id === id) || data.packs?.find((p) => p.lineId === id);
    if (!product) throw Error("Produto da caixa sem identificação. Solicite revisão à gestão.");
    return {
      id,
      name: product.name,
      ...("imageUrl" in product ? { imageUrl: product.imageUrl } : {}),
    };
  });
}
export function normalizedBoxCode(value: string) {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z0-9]+-[A-Z0-9-]+$/.test(code) || code.length > 80)
    throw Error("QR Code de caixa inválido.");
  return code;
}
export function countsEqualVm(
  items: { id: number; quantity: number; ignored?: boolean }[],
  counts: Record<string, number>,
) {
  return (
    Object.keys(counts).length > 0 &&
    items.every(
      (i) => (!i.ignored || i.quantity === 0) && (counts[String(i.id)] ?? 0) === i.quantity,
    ) &&
    Object.entries(counts).every(
      ([id, q]) => q === 0 || items.some((i) => String(i.id) === id && i.quantity === q),
    )
  );
}
